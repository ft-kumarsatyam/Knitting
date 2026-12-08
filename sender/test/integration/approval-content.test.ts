import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { contentHash } from '../../src/core/content-hash.ts';
import { createHarness, FROM, key, OWNER, type Harness } from '../helpers/harness.ts';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(() => h.close());

beforeEach(() => h.reset());

describe('approval bound to the content hash', () => {
  it('stores a snapshot and the CONTRACT section 4 hash when the owner opens a draft', async () => {
    const { draft, message } = await h.pending({ to: ' Person@Example.TEST ', body: 'Hi\r\nthere' });

    expect(message).toMatchObject({
      status: 'pending_approval',
      toAddress: 'person@example.test',
      body: 'Hi\nthere',
      contentHash: contentHash({
        from: FROM,
        to: 'person@example.test',
        subject: draft.subject,
        body: 'Hi\nthere',
        contactMethodId: draft.contactMethod!.id,
        draftVersion: 1,
      }),
    });
  });

  it('records who approved, when, and which hash', async () => {
    const { message } = await h.approved();
    const approval = await h.service.activeApproval(message.id);

    expect(approval).toMatchObject({ contentHash: message.contentHash, approvedBy: OWNER });
    expect(approval!.approvedAt).toBeInstanceOf(Date);
  });

  it('CRM edit after approval: send is blocked, approval voided, message back to pending_approval', async () => {
    await h.enableSending();
    const { draft, message } = await h.approved();
    h.crm.edit(draft.id, (d) => {
      d.body = 'Edited after approval';
      d.draftVersion = 2;
    });

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'content_changed' });

    const after = await h.service.getMessage(message.id);
    expect(after.status).toBe('pending_approval');
    expect(after.body).toBe('Edited after approval');
    expect(after.contentHash).not.toBe(message.contentHash);
    expect(await h.service.activeApproval(message.id)).toBeNull();
    expect(h.gmail.calls).toBe(0);
    expect(await h.reservations()).toEqual([]);

    // The old approval cannot be replayed against the new content.
    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({
      code: 'hash_mismatch',
    });
    const reapproved = await h.service.approve(message.id, after.contentHash, OWNER);
    expect(await h.service.send(reapproved.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    expect(h.gmail.sent[0]!.body).toBe('Edited after approval');
  });

  it.each([
    ['subject', (d: { subject: string }) => (d.subject = 'New subject')],
    ['recipient', (d: { contactMethod: { value: string } | null }) => (d.contactMethod!.value = 'other@example.test')],
    ['contact method', (d: { contactMethod: { id: string } | null }) => (d.contactMethod!.id = 'cm-other')],
    ['draft version only', (d: { draftVersion: number }) => (d.draftVersion = 9)],
  ])('a change of %s after approval blocks the send', async (_label, change) => {
    await h.enableSending();
    const { draft, message } = await h.approved();
    h.crm.edit(draft.id, change as never);

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'content_changed' });
    expect(h.gmail.calls).toBe(0);
  });

  it('re-opening an approved draft whose CRM content changed voids the approval', async () => {
    const { draft, message } = await h.approved();
    h.crm.edit(draft.id, (d) => {
      d.subject = 'Changed';
    });

    const reopened = await h.service.openForReview(draft.id, OWNER);

    expect(reopened.id).toBe(message.id);
    expect(reopened.status).toBe('pending_approval');
    expect(await h.service.activeApproval(message.id)).toBeNull();
  });

  it('re-opening an approved draft with unchanged content keeps the approval', async () => {
    const { draft, message } = await h.approved();
    const reopened = await h.service.openForReview(draft.id, OWNER);

    expect(reopened.status).toBe('approved');
    expect((await h.service.activeApproval(message.id))?.contentHash).toBe(message.contentHash);
  });

  it('refuses subjects with line breaks; an empty body can be opened but not approved', async () => {
    const bad = h.crm.add({ subject: 'Hi\nBcc: x@example.test' });
    const empty = h.crm.add({ body: '   ' });

    await expect(h.service.openForReview(bad.id, OWNER)).rejects.toMatchObject({ code: 'invalid_draft' });
    const opened = await h.service.openForReview(empty.id, OWNER);
    await expect(h.service.approve(opened.id, opened.contentHash, OWNER)).rejects.toMatchObject({
      code: 'invalid_draft',
    });
  });

  it('keeps the approved subject and body so the page can show them after a CRM edit', async () => {
    const { draft, message } = await h.approved({ subject: 'Original subject' });
    h.crm.edit(draft.id, (d) => {
      d.subject = 'Changed subject';
    });
    await h.service.openForReview(draft.id, OWNER);

    expect(await h.service.lastVoidedApproval(message.id)).toMatchObject({
      approvedSubject: 'Original subject',
      voidReason: 'content changed',
    });
  });

  it('send carries the approval id and hash the confirmation page showed; a mismatch sends nothing', async () => {
    await h.enableSending();
    const { message } = await h.approved();
    const approval = (await h.service.activeApproval(message.id))!;

    expect(
      await h.service.send(message.id, key(), OWNER, { approvalId: approval.id, contentHash: 'e'.repeat(64) }),
    ).toEqual({ result: 'blocked', reason: 'approval_changed' });
    expect(
      await h.service.send(message.id, key(), OWNER, {
        approvalId: '00000000-0000-4000-8000-000000000000',
        contentHash: approval.contentHash,
      }),
    ).toEqual({ result: 'blocked', reason: 'approval_changed' });
    expect(h.gmail.calls).toBe(0);
    expect(
      await h.service.send(message.id, key(), OWNER, { approvalId: approval.id, contentHash: approval.contentHash }),
    ).toMatchObject({ result: 'sent' });
  });

  it('the reservation recomputes the hash from the stored content: a changed row sends nothing (G2 L2)', async () => {
    await h.enableSending();
    const { message } = await h.approved();

    // Bypass the database rules the way only an administrator could.
    await h.admin.query('SET session_replication_role = replica');
    try {
      await h.admin.query("UPDATE message SET body = 'Changed behind the approval' WHERE id = $1", [message.id]);
    } finally {
      await h.admin.query('SET session_replication_role = DEFAULT');
    }

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'content_changed' });
    expect(h.gmail.calls).toBe(0);
    expect(await h.reservations(message.id)).toEqual([]);
    expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 0 });
  });

  it('reject and cancel need the hash the page showed', async () => {
    const { message } = await h.pending();

    await expect(h.service.reject(message.id, OWNER, { contentHash: 'd'.repeat(64) })).rejects.toMatchObject({
      code: 'hash_mismatch',
    });
    await expect(h.service.cancel(message.id, OWNER, { contentHash: 'd'.repeat(64) })).rejects.toMatchObject({
      code: 'hash_mismatch',
    });
    await h.service.reject(message.id, OWNER, { contentHash: message.contentHash, reason: 'Too generic' });
    const history = await h.service.history(message.id);
    expect(history.at(-1)).toMatchObject({ action: 'message.rejected', details: { reason: 'Too generic' } });
  });

  it('reject and cancel end the message; neither can be sent', async () => {
    await h.enableSending();
    const rejected = await h.pending();
    const cancelled = await h.approved();

    await h.service.reject(rejected.message.id, OWNER);
    await h.service.cancel(cancelled.message.id, OWNER);

    for (const id of [rejected.message.id, cancelled.message.id]) {
      expect(await h.service.send(id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'not_approved' });
    }

    expect(await h.service.activeApproval(cancelled.message.id)).toBeNull();
    expect(h.gmail.calls).toBe(0);
  });
});
