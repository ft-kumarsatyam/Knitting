import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { CrmContactMethod } from '../../src/crm/types.ts';
import { createHarness, key, OWNER, type Harness } from '../helpers/harness.ts';

// CONTRACT section 3a: at approve, send confirmation and inside the send checks, a fresh
// read of the contact method must show VALID, a stated origin that is not a guess, who
// checked it and when, and that the checked address is the recipient.

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(() => h.close());

beforeEach(() => h.reset());

const TO = 'asha@northwind.example';

type Change = Partial<Pick<CrmContactMethod, 'verificationState' | 'source' | 'verificationProvider' | 'verifiedAt' | 'verifiedAddress'>>;

const UNPROVEN: [string, Change, string][] = [
  ['not VALID', { verificationState: 'RISKY' }, 'not Valid'],
  ['a pattern guess', { source: 'PATTERN_GUESS' }, 'pattern guess'],
  ['an origin nobody stated', { source: null }, 'does not say where the address came from'],
  ['no verification provider', { verificationProvider: null }, 'no record of who checked it and when'],
  ['no verifiedAt', { verifiedAt: null }, 'no record of who checked it and when'],
  ['no verifiedAddress', { verifiedAddress: null }, 'which address was checked'],
  ['a verifiedAddress for another address', { verifiedAddress: 'asha.rao@northwind.example' }, 'was for asha.rao@northwind.example'],
];

describe('the memory CRM gives a fully checked address by default', () => {
  it('fills source, provider, time and the checked address for a VALID contact', async () => {
    const draft = h.crm.add({ to: ' Asha@Northwind.example ' });

    expect(draft.contactMethod).toMatchObject({
      verificationState: 'VALID',
      source: expect.any(String),
      verificationProvider: expect.any(String),
      verifiedAt: expect.any(String),
      verifiedAddress: TO,
    });
  });

  it('stores what it read on the snapshot', async () => {
    const { message } = await h.pending({ to: TO, source: 'HUNTER', verifiedAddress: TO });

    expect(message).toMatchObject({ contactSource: 'HUNTER', contactVerifiedAddress: TO });
  });
});

describe('approve needs a proven address (CONTRACT 3a)', () => {
  for (const [label, change, words] of UNPROVEN) {
    it(`refuses ${label} and approves nothing`, async () => {
      const { message } = await h.pending({ to: TO, ...change });

      await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({
        code: 'address_not_proven',
        message: expect.stringContaining(words),
      });
      expect(await h.status(message.id)).toBe('pending_approval');
      expect(await h.service.activeApproval(message.id)).toBeNull();
    });
  }

  it('accepts a verifiedAddress that differs only in case and spaces', async () => {
    const { message } = await h.pending({ to: TO, verifiedAddress: '  ASHA@northwind.example ' });

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).resolves.toMatchObject({ status: 'approved' });
  });

  it('reads the CRM again at approve: a check cleared after the page loaded blocks approval', async () => {
    const { draft, message } = await h.pending({ to: TO });
    h.crm.edit(draft.id, (d) => {
      d.contactMethod!.verifiedAddress = null;
    });

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({ code: 'address_not_proven' });
    expect(await h.service.getMessage(message.id)).toMatchObject({ status: 'pending_approval', contactVerifiedAddress: null });
  });

  it('reads the CRM again at approve: a check added after the page loaded allows approval', async () => {
    const { draft, message } = await h.pending({ to: TO, verificationState: 'UNVERIFIED' });
    h.crm.edit(draft.id, (d) => {
      Object.assign(d.contactMethod!, {
        verificationState: 'VALID',
        source: 'PUBLIC_PAGE',
        verificationProvider: 'Hunter',
        verifiedAt: '2026-03-14T05:00:00.000Z',
        verifiedAddress: TO,
      });
    });

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).resolves.toMatchObject({ status: 'approved' });
  });

  it('CRM unreachable at approve means no approval', async () => {
    const { message } = await h.pending({ to: TO });
    h.crm.unreachable = true;

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({ code: 'crm_unreachable' });
    expect(await h.status(message.id)).toBe('pending_approval');
  });

  it('a CRM text edit after the page loaded is a hash mismatch at approve, not a silent approval of the old text', async () => {
    const { draft, message } = await h.pending({ to: TO });
    h.crm.edit(draft.id, (d) => {
      d.body = 'Edited in the CRM';
    });

    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({ code: 'hash_mismatch' });
    expect(await h.service.getMessage(message.id)).toMatchObject({ status: 'pending_approval', body: 'Edited in the CRM' });
  });
});

describe('the send checks need a proven address on a fresh read (CONTRACT 3a)', () => {
  for (const [label, change] of UNPROVEN) {
    it(`blocks ${label} after approval, withdraws the approval and never calls Gmail`, async () => {
      await h.enableSending();
      const { draft, message } = await h.approved({ to: TO });
      h.crm.edit(draft.id, (d) => {
        Object.assign(d.contactMethod!, change);
      });

      expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'contact_not_valid' });
      expect(h.gmail.calls).toBe(0);
      expect(await h.status(message.id)).toBe('pending_approval');
      expect(await h.reservations(message.id)).toEqual([]);
      expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 0 });
    });
  }

  it('records which rule failed when it withdraws the approval', async () => {
    await h.enableSending();
    const { draft, message } = await h.approved({ to: TO });
    h.crm.edit(draft.id, (d) => {
      d.contactMethod!.source = 'PATTERN_GUESS';
    });

    await h.service.send(message.id, key(), OWNER);

    const voided = (await h.service.history(message.id)).find((event) => event.action === 'approval.voided');
    expect(voided?.details).toMatchObject({ reason: 'contact_not_valid', problem: 'guessed' });
    expect(await h.service.getMessage(message.id)).toMatchObject({ contactSource: 'PATTERN_GUESS' });
  });

  it('keeps what was checked at send on the record', async () => {
    await h.enableSending();
    const { draft, message } = await h.approved({ to: TO, verificationProvider: 'Hunter' });
    h.crm.edit(draft.id, (d) => {
      d.contactMethod!.verificationProvider = 'Prospeo';
      d.contactMethod!.verifiedAt = '2026-03-15T05:00:00.000Z';
    });

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    expect(await h.service.getMessage(message.id)).toMatchObject({
      status: 'sent',
      contactVerificationProvider: 'Prospeo',
      contactVerifiedAt: new Date('2026-03-15T05:00:00.000Z'),
      contactVerifiedAddress: TO,
    });
  });
});
