import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { pgCode, withTx } from '../../src/db/pool.ts';
import { createHarness, key, OWNER, type Harness } from '../helpers/harness.ts';

// Review finding M3: an opt-out or bounce recorded as a pipeline entry outcome in the CRM
// must stop the sender. On every fresh CRM read (approve, send confirmation, send) the sender
// looks for a pipeline entry with outcome OPT_OUT or BOUNCED that is the draft's own entry,
// belongs to the recipient person, or belongs to a contact method with the same address under
// the sender's variant rule. If those entries cannot be read, nothing is approved or sent.
// A CRM value can only stop a send here, never allow one.

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(() => h.close());

beforeEach(() => h.reset());

const TO = 'asha.rao@gmail.com';
const PERSON = 'person-asha';
const MONTH = '2026-03';

describe('approve refuses a recipient with an opt-out or bounce recorded in the CRM', () => {
  it('an opt-out on a pipeline entry of the recipient person', async () => {
    h.crm.addPipelineEntry({ personId: PERSON, outcome: 'OPT_OUT' });
    const { message } = await h.pending({ to: TO, personId: PERSON });

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({
      code: 'recipient_outcome',
      message: expect.stringMatching(/A pipeline entry for this person in Knitting records an opt-out\..*Nothing was approved\.$/),
    });
    expect(await h.status(message.id)).toBe('pending_approval');
    expect(await h.service.activeApproval(message.id)).toBeNull();
    expect(await h.service.getMessage(message.id)).toMatchObject({ recipientOutcome: 'OPT_OUT', recipientOutcomeMatch: 'person' });
  });

  it('a bounce on the draft’s own pipeline entry', async () => {
    const entry = h.crm.addPipelineEntry({ personId: null, outcome: 'BOUNCED' });
    const { message } = await h.pending({ to: TO, pipelineEntryId: entry.id });

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({
      code: 'recipient_outcome',
      message: expect.stringContaining('The pipeline entry of this draft in Knitting records a bounce.'),
    });
    expect(await h.service.getMessage(message.id)).toMatchObject({
      recipientOutcome: 'BOUNCED',
      recipientOutcomeMatch: 'draft',
      recipientOutcomeEntryId: entry.id,
    });
  });

  for (const variant of ['asharao@gmail.com', 'Asha.Rao+jobs@GoogleMail.com', ' a.s.h.a.r.a.o@gmail.com ']) {
    it(`an opt-out on another person whose contact method is the variant ${JSON.stringify(variant)}`, async () => {
      h.crm.addContactMethod({ address: variant, personId: 'person-other' });
      h.crm.addPipelineEntry({ personId: 'person-other', outcome: 'OPT_OUT' });
      const { message } = await h.pending({ to: TO, personId: PERSON });

      await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({ code: 'recipient_outcome' });
      expect(await h.service.getMessage(message.id)).toMatchObject({ recipientOutcomeMatch: 'address' });
    });
  }

  it('reads the CRM again at approve: an opt-out recorded after the page loaded blocks approval', async () => {
    const entry = h.crm.addPipelineEntry({ personId: PERSON, outcome: 'NONE' });
    const { message } = await h.pending({ to: TO, personId: PERSON });
    expect(message.recipientOutcome).toBeNull();

    h.crm.setOutcome(entry.id, 'OPT_OUT');

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({ code: 'recipient_outcome' });
    expect(await h.status(message.id)).toBe('pending_approval');
  });

  it('pipeline entries that cannot be read approve nothing', async () => {
    const { message } = await h.pending({ to: TO, personId: PERSON });
    h.crm.outcomesUnreachable = true;

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({ code: 'crm_unreachable' });
    expect(await h.status(message.id)).toBe('pending_approval');
    expect(await h.service.activeApproval(message.id)).toBeNull();
  });

  it('opening a draft whose pipeline entries cannot be read is refused as unreachable', async () => {
    const draft = h.crm.add({ to: TO, personId: PERSON });
    h.crm.outcomesUnreachable = true;

    await expect(h.service.openForReview(draft.id, OWNER)).rejects.toMatchObject({ code: 'crm_unreachable' });
    expect(await h.service.findByCrmId(draft.id)).toBeNull();
  });

  for (const outcome of ['NONE', 'POSITIVE_REPLY', 'NEUTRAL_REPLY', 'REJECTION', 'REFERRAL', 'INTERVIEW', 'NO_RESPONSE']) {
    it(`does not block for the outcome ${outcome}`, async () => {
      h.crm.addPipelineEntry({ personId: PERSON, outcome });
      const { message } = await h.pending({ to: TO, personId: PERSON });

      await expect(h.service.approve(message.id, message.contentHash, OWNER)).resolves.toMatchObject({ status: 'approved' });
    });
  }

  it('does not block for an opt-out of a different address or person', async () => {
    h.crm.addContactMethod({ address: 'asha.rao@gmail.co', personId: 'person-a' });
    h.crm.addContactMethod({ address: 'asha.rao@example.test', personId: 'person-b' });
    h.crm.addPipelineEntry({ personId: 'person-a', outcome: 'OPT_OUT' });
    h.crm.addPipelineEntry({ personId: 'person-b', outcome: 'BOUNCED' });
    const { message } = await h.pending({ to: TO, personId: PERSON });

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).resolves.toMatchObject({ status: 'approved' });
  });

  it('an outcome changed back in the CRM clears the block on the next read', async () => {
    const entry = h.crm.addPipelineEntry({ personId: PERSON, outcome: 'OPT_OUT' });
    const { message } = await h.pending({ to: TO, personId: PERSON });
    h.crm.setOutcome(entry.id, 'NO_RESPONSE');

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).resolves.toMatchObject({
      status: 'approved',
      recipientOutcome: null,
    });
  });
});

describe('the send checks read the pipeline outcomes again', () => {
  it('an opt-out recorded after approval blocks the send, withdraws the approval and never calls Gmail', async () => {
    await h.enableSending();
    const entry = h.crm.addPipelineEntry({ personId: PERSON, outcome: 'NONE' });
    const { message } = await h.approved({ to: TO, personId: PERSON });
    h.crm.setOutcome(entry.id, 'OPT_OUT');

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'recipient_outcome' });
    expect(h.gmail.calls).toBe(0);
    expect(await h.status(message.id)).toBe('pending_approval');
    expect(await h.service.activeApproval(message.id)).toBeNull();
    expect(await h.reservations(message.id)).toEqual([]);
    expect(await h.quota(MONTH)).toEqual({ accepted: 0, reserved: 0 });

    const history = await h.service.history(message.id);
    expect(history.find((event) => event.action === 'approval.voided')?.details).toMatchObject({
      reason: 'recipient_outcome',
      outcome: 'OPT_OUT',
      match: 'person',
    });
    expect(history.find((event) => event.action === 'send.blocked')?.details).toMatchObject({ reason: 'recipient_outcome' });
    expect(await h.service.getMessage(message.id)).toMatchObject({ recipientOutcome: 'OPT_OUT' });
  });

  it('a bounce recorded on a variant of the address after approval blocks the send', async () => {
    await h.enableSending();
    const { message } = await h.approved({ to: TO, personId: PERSON });
    // An earlier email to a variant of the address, on a pipeline entry with no person.
    const old = h.crm.addContactMethod({ address: 'AshaRao+old@googlemail.com', personId: null });
    const entry = h.crm.addPipelineEntry({ personId: null, outcome: 'BOUNCED' });
    h.crm.addEarlierMessage({ contactMethodId: old.id, pipelineEntryId: entry.id });

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'recipient_outcome' });
    expect(h.gmail.calls).toBe(0);
  });

  it('pipeline entries that cannot be read at send mean no send', async () => {
    await h.enableSending();
    const { message } = await h.approved({ to: TO, personId: PERSON });
    h.crm.outcomesUnreachable = true;

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'crm_unreachable' });
    expect(h.gmail.calls).toBe(0);
    expect(await h.reservations(message.id)).toEqual([]);
    expect(await h.quota(MONTH)).toEqual({ accepted: 0, reserved: 0 });
  });

  it('sends when no opt-out or bounce is recorded, and keeps what was checked', async () => {
    await h.enableSending();
    h.crm.addPipelineEntry({ personId: PERSON, outcome: 'POSITIVE_REPLY' });
    const { message } = await h.approved({ to: TO, personId: PERSON });

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    expect(await h.service.getMessage(message.id)).toMatchObject({ status: 'sent', recipientOutcome: null });
  });

  it('two sends at once after an opt-out: neither reserves or calls Gmail', async () => {
    await h.enableSending();
    const entry = h.crm.addPipelineEntry({ personId: PERSON, outcome: 'NONE' });
    const { message } = await h.approved({ to: TO, personId: PERSON });
    h.crm.setOutcome(entry.id, 'BOUNCED');

    const results = await Promise.all([h.service.send(message.id, key(), OWNER), h.service.send(message.id, key(), OWNER)]);

    expect(results.every((result) => result.result === 'blocked')).toBe(true);
    expect(h.gmail.calls).toBe(0);
    expect(await h.reservations(message.id)).toEqual([]);
  });
});

describe('the database refuses to approve or send past a recorded opt-out or bounce', () => {
  const pendingWithOutcome = async (): Promise<{ id: string; hash: string }> => {
    const { message } = await h.pending({ to: TO, personId: PERSON });
    await h.admin.query("UPDATE message SET recipient_outcome = 'OPT_OUT', recipient_outcome_match = 'person' WHERE id = $1", [message.id]);

    return { id: message.id, hash: message.contentHash };
  };

  it('no approval can be stored while the last CRM read shows one', async () => {
    const { id, hash } = await pendingWithOutcome();

    const error = await h.db
      .query("INSERT INTO approval (message_id, content_hash, approved_by) VALUES ($1, $2, 'owner')", [id, hash])
      .catch((caught) => caught);

    expect(pgCode(error)).toBe('KS004');
    expect(await h.service.activeApproval(id)).toBeNull();
  });

  it('a message cannot be sending with one recorded', async () => {
    await h.enableSending();
    const { message } = await h.approved({ to: TO, personId: PERSON });
    await h.db.query("INSERT INTO monthly_quota (month_key) VALUES ($1) ON CONFLICT DO NOTHING", [MONTH]);

    const error = await withTx(h.db, 'owner', async (tx) => {
      await tx.query(
        `INSERT INTO send_reservation (idempotency_key, message_id, month_key, day_key, created_at)
         VALUES ($1, $2, $3, '2026-03-15', now())`,
        [randomUUID(), message.id, MONTH],
      );
      await tx.query("UPDATE message SET status = 'sending', recipient_outcome = 'BOUNCED' WHERE id = $1", [message.id]);
    }).catch((caught) => caught);

    expect(pgCode(error)).toBe('23514');
    expect(await h.status(message.id)).toBe('approved');
  });

  it('only the two blocking outcomes can be stored', async () => {
    const { message } = await h.pending({ to: TO });

    const error = await h.admin
      .query("UPDATE message SET recipient_outcome = 'NO_RESPONSE' WHERE id = $1", [message.id])
      .catch((caught) => caught);

    expect(pgCode(error)).toBe('23514');
  });
});
