import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createHarness, key, OWNER, type Harness } from '../helpers/harness.ts';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(() => h.close());

beforeEach(() => h.reset());

const MONTH = '2026-03';

describe('send transaction checks (CONTRACT section 6, master plan section 14)', () => {
  it('sends an approved message once Gmail accepts, and counts it', async () => {
    await h.enableSending();
    const { message } = await h.approved();

    const outcome = await h.service.send(message.id, key(), OWNER);

    expect(outcome).toMatchObject({ result: 'sent' });
    expect(h.gmail.calls).toBe(1);
    expect(await h.quota(MONTH)).toEqual({ accepted: 1, reserved: 0 });
    const sent = await h.service.getMessage(message.id);
    expect(sent).toMatchObject({ status: 'sent', gmailMessageId: expect.stringMatching(/^fake-/) });
    expect(sent.sentAt).toBeInstanceOf(Date);
    expect((await h.reservations(message.id))[0]).toMatchObject({ state: 'accepted', month_key: MONTH });
  });

  it('1. kill switch: a new install is disabled and blocks an approved send', async () => {
    const { message } = await h.approved();

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'kill_switch' });
    expect(h.gmail.calls).toBe(0);
    expect(await h.status(message.id)).toBe('approved');
    expect(await h.reservations()).toEqual([]);
  });

  it('1. kill switch: turning it off again blocks sends', async () => {
    await h.enableSending();
    await h.service.setSendingEnabled(false, OWNER);
    const { message } = await h.approved();

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'kill_switch' });
    expect(h.gmail.calls).toBe(0);
  });

  it('2. approval: a message that was never approved cannot be sent', async () => {
    await h.enableSending();
    const { message } = await h.pending();

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'not_approved' });
    expect(h.gmail.calls).toBe(0);
  });

  it('2. approval: approving needs the hash the owner was shown', async () => {
    const { message } = await h.pending();

    await expect(h.service.approve(message.id, 'f'.repeat(64), OWNER)).rejects.toMatchObject({ code: 'hash_mismatch' });
    expect(await h.status(message.id)).toBe('pending_approval');
  });

  it('3. suppression: a suppressed recipient is blocked even when approved', async () => {
    await h.enableSending();
    const { message } = await h.approved({ to: 'Blocked@Example.test' });
    await h.service.addSuppression('  blocked@example.TEST ', 'opt_out', OWNER);

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'suppressed' });
    expect(h.gmail.calls).toBe(0);
    expect(await h.quota(MONTH)).toEqual({ accepted: 0, reserved: 0 });
  });

  it('4. quota: 399 accepted + 0 reserved lets one send reserve', async () => {
    await h.enableSending();
    await h.setQuota(MONTH, 399, 0);
    const { message } = await h.approved();

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    expect(await h.quota(MONTH)).toEqual({ accepted: 400, reserved: 0 });
  });

  it('4. quota: 400 accepted blocks any new send', async () => {
    await h.enableSending();
    await h.setQuota(MONTH, 400, 0);
    const { message } = await h.approved();

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'monthly_cap' });
    expect(h.gmail.calls).toBe(0);
  });

  it('4. quota: 399 accepted + 1 reserved blocks another send', async () => {
    await h.enableSending();
    await h.setQuota(MONTH, 399, 1);
    const { message } = await h.approved();

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'monthly_cap' });
    expect(await h.quota(MONTH)).toEqual({ accepted: 399, reserved: 1 });
  });

  it('5. daily pacing: the default of 10 per Asia/Kolkata day blocks the 11th', async () => {
    await h.enableSending();

    for (let index = 0; index < 10; index++) {
      const { message } = await h.approved();
      expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    }

    const { message } = await h.approved();
    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'daily_limit' });
    expect(h.gmail.calls).toBe(10);
  });

  it('5. daily pacing: a lower limit set by the owner applies', async () => {
    await h.enableSending();
    await h.service.setDailyLimit(1, OWNER);
    const first = await h.approved();
    const second = await h.approved();

    expect(await h.service.send(first.message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    expect(await h.service.send(second.message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'daily_limit' });
  });

  it('5. daily pacing must be a whole number from 1 to 20 (lead decision) and cannot lift the monthly cap', async () => {
    for (const bad of [0, 21, 401, 2.5, Number.NaN]) {
      await expect(h.service.setDailyLimit(bad, OWNER)).rejects.toMatchObject({ code: 'invalid_input' });
    }
    await h.service.setDailyLimit(20, OWNER);
    expect((await h.service.settings()).dailyLimit).toBe(20);
  });

  it('6. idempotency: a repeated key never sends twice', async () => {
    await h.enableSending();
    const { message } = await h.approved();
    const sendKey = key();

    expect(await h.service.send(message.id, sendKey, OWNER)).toMatchObject({ result: 'sent' });
    expect(await h.service.send(message.id, sendKey, OWNER)).toEqual({ result: 'duplicate', status: 'sent' });
    expect(h.gmail.calls).toBe(1);
    expect(await h.quota(MONTH)).toEqual({ accepted: 1, reserved: 0 });
  });

  it('6. idempotency: a sent message cannot be sent again with a new key', async () => {
    await h.enableSending();
    const { message } = await h.approved();

    await h.service.send(message.id, key(), OWNER);
    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'not_approved' });
    expect(h.gmail.calls).toBe(1);
  });

  it('6. idempotency: a key used for one message cannot be used for another', async () => {
    await h.enableSending();
    const first = await h.approved();
    const second = await h.approved();
    const sendKey = key();

    await h.service.send(first.message.id, sendKey, OWNER);
    expect(await h.service.send(second.message.id, sendKey, OWNER)).toEqual({ result: 'blocked', reason: 'key_reused' });
    expect(await h.status(second.message.id)).toBe('approved');
  });

  it('refuses malformed idempotency keys', async () => {
    await h.enableSending();
    const { message } = await h.approved();

    await expect(h.service.send(message.id, 'bad key!', OWNER)).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('invalid or unverified address: send blocked and approval voided', async () => {
    await h.enableSending();
    const { draft, message } = await h.approved();
    h.crm.edit(draft.id, (d) => {
      d.contactMethod!.verificationState = 'RISKY';
    });

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'contact_not_valid' });
    expect(await h.status(message.id)).toBe('pending_approval');
    expect(h.gmail.calls).toBe(0);
  });

  it('a draft to a non-Valid address can be opened, but not approved (CONTRACT 3a) and never sent', async () => {
    await h.enableSending();
    const { message } = await h.pending({ verificationState: 'UNVERIFIED' });

    expect(message.contactVerification).toBe('UNVERIFIED');
    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({ code: 'address_not_proven' });
    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'not_approved' });
    expect(h.gmail.calls).toBe(0);
  });

  it('cannot open a draft whose contact is not an email address', async () => {
    const profile = h.crm.add({ methodType: 'PROFILE_LINK' });
    const notAnAddress = h.crm.add({ to: 'https://example.test/in/someone' });
    const missing = h.crm.add();
    h.crm.edit(missing.id, (d) => {
      d.contactMethod = null;
    });

    for (const draft of [profile, notAnAddress, missing]) {
      await expect(h.service.openForReview(draft.id, OWNER)).rejects.toMatchObject({ code: 'invalid_draft' });
    }
  });

  it('CRM unreachable at send time means no send', async () => {
    await h.enableSending();
    const { message } = await h.approved();
    h.crm.unreachable = true;

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'crm_unreachable' });
    expect(await h.status(message.id)).toBe('approved');
    expect(h.gmail.calls).toBe(0);
  });

  it('a CRM status value can never permit a send', async () => {
    await h.enableSending();
    const { draft, message } = await h.pending();
    h.crm.edit(draft.id, (d) => {
      d.senderStatus = 'APPROVED';
    });

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'not_approved' });
    expect(h.gmail.calls).toBe(0);
  });

  it('writes audit events for approval, reservation and send', async () => {
    await h.enableSending();
    const { message } = await h.approved();
    await h.service.send(message.id, key(), OWNER);

    expect(await h.auditActions(message.id)).toEqual([
      'message.opened',
      'message.approved',
      'send.reserved',
      'send.accepted',
    ]);
    expect(await h.auditActions()).toContain('settings.sending_enabled');
  });
});
