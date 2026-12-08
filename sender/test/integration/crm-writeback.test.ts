import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createHarness, key, OWNER, type Harness } from '../helpers/harness.ts';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(() => h.close());

beforeEach(async () => {
  await h.reset();
  await h.enableSending();
});

describe('status written back to the CRM (CONTRACT section 2, step 4)', () => {
  it('writes the sender status, sent time and Gmail ids back after a send', async () => {
    const { draft, message } = await h.approved();
    await h.service.send(message.id, key(), OWNER);
    await h.service.syncCrm();

    const last = h.crm.writes.filter((write) => write.id === draft.id).at(-1)!;
    const sent = await h.service.getMessage(message.id);
    expect(last.update).toEqual({
      senderStatus: 'SENT',
      sentAt: sent.sentAt!.toISOString(),
      gmailMessageId: sent.gmailMessageId,
      gmailThreadId: sent.gmailThreadId,
    });
    expect(h.crm.drafts.get(draft.id)!.senderStatus).toBe('SENT');
  });

  it('a failed write-back is retried later and never changes the sender record', async () => {
    const { draft, message } = await h.approved();
    h.crm.failWrites = true;
    await h.service.send(message.id, key(), OWNER);
    const result = await h.service.syncCrm();

    expect(result.failed).toBeGreaterThan(0);
    const afterFailure = await h.service.getMessage(message.id);
    expect(afterFailure.status).toBe('sent');
    expect(afterFailure.crmSyncAttempts).toBeGreaterThan(0);

    // Not yet due: backoff.
    h.crm.failWrites = false;
    expect((await h.service.syncCrm()).synced).toBe(0);

    h.clock.now = new Date(h.clock.now.getTime() + 60 * 60 * 1000);
    expect((await h.service.syncCrm()).synced).toBe(1);
    expect(h.crm.drafts.get(draft.id)!.senderStatus).toBe('SENT');
    expect((await h.service.getMessage(message.id)).status).toBe('sent');
  });

  it('a status edited in the CRM changes nothing in the sender', async () => {
    const { draft, message } = await h.pending();
    h.crm.edit(draft.id, (d) => {
      d.senderStatus = 'SENT';
    });

    await h.service.openForReview(draft.id, OWNER);
    await h.service.syncCrm();

    expect(await h.status(message.id)).toBe('pending_approval');
    expect(h.gmail.calls).toBe(0);
  });
});
