import { createHash, randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AttachmentRefused } from '../../src/core/attachment.ts';
import { contentHash } from '../../src/core/content-hash.ts';
import { pgCode, withTx } from '../../src/db/pool.ts';
import { createHarness, FROM, key, OWNER, type Harness } from '../helpers/harness.ts';
import { otherPdf, pdf } from '../helpers/pdf.ts';

// Resume attachments (OUTREACHOS_MASTER_BLUEPRINT 11.2 and 11.3, JOB_HUNT_SYSTEM section 9, CONTRACT 4 and 6).
// The approval covers the file's hash; adding, replacing or removing it withdraws the approval; at send
// time, inside the send transaction, the stored bytes are hashed again and must match.

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(() => h.close());

beforeEach(() => h.reset());

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const RESUME = pdf('', 'BT (Asha Rao, backend engineer) Tj ET');
const NAME = 'Asha-Rao-Backend-Northwind.pdf';

const attach = (messageId: string, content = RESUME, filename = NAME) => h.service.attachFile(messageId, { filename, content }, OWNER);

/** Pending message with the resume attached. */
const pendingWithFile = async (content = RESUME) => {
  const { draft, message } = await h.pending();
  const { message: withFile } = await attach(message.id, content);

  return { draft, message: withFile };
};

/** Approved message with the resume attached. */
const approvedWithFile = async (content = RESUME) => {
  const { draft, message } = await pendingWithFile(content);

  return { draft, message: await h.service.approve(message.id, message.contentHash, OWNER) };
};

const storedRows = async (messageId: string) =>
  (await h.admin.query('SELECT id, filename, size_bytes, content_sha256 FROM message_attachment WHERE message_id = $1', [messageId])).rows;

describe('attaching a PDF to a draft', () => {
  it('stores it privately with the message and puts its name, size and SHA-256 into the content hash', async () => {
    const { draft, message } = await h.pending();
    const { message: withFile, withdrawn } = await attach(message.id);

    expect(withdrawn).toBe(false);
    expect(withFile.status).toBe('pending_approval');
    expect(withFile.attachment).toMatchObject({ filename: NAME, size: RESUME.length, sha256: sha(RESUME) });
    expect(withFile.contentHash).toBe(
      contentHash({
        from: FROM,
        to: withFile.toAddress,
        subject: draft.subject,
        body: draft.body,
        contactMethodId: draft.contactMethod!.id,
        draftVersion: draft.draftVersion,
        attachment: { filename: NAME, size: RESUME.length, sha256: sha(RESUME) },
      }),
    );
    expect(withFile.contentHash).not.toBe(message.contentHash);

    const stored = await h.service.attachmentContent(message.id);
    expect(stored!.content.equals(RESUME)).toBe(true);
    expect(await h.auditActions(message.id)).toContain('attachment.added');
  });

  it('keeps the file and the approval when the page refreshes the draft from Knitting', async () => {
    const { draft, message } = await approvedWithFile();
    const refreshed = await h.service.openForReview(draft.id, OWNER);

    expect(refreshed.status).toBe('approved');
    expect(refreshed.contentHash).toBe(message.contentHash);
    expect(refreshed.attachment?.sha256).toBe(sha(RESUME));
    expect(await h.service.activeApproval(message.id)).toMatchObject({ contentHash: message.contentHash });
  });

  it('a Knitting edit to a draft with a file still withdraws the approval, and the file stays attached', async () => {
    await h.enableSending();
    const { draft, message } = await approvedWithFile();
    h.crm.edit(draft.id, (d) => {
      d.body = 'Edited after approval';
      d.draftVersion = 2;
    });

    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'content_changed' });

    const after = await h.service.getMessage(message.id);
    expect(after.status).toBe('pending_approval');
    expect(after.attachment?.sha256).toBe(sha(RESUME));
    expect(after.contentHash).toBe(
      contentHash({
        from: FROM,
        to: after.toAddress,
        subject: after.subject,
        body: 'Edited after approval',
        contactMethodId: after.contactMethodId,
        draftVersion: 2,
        attachment: { filename: NAME, size: RESUME.length, sha256: sha(RESUME) },
      }),
    );
  });

  it('refuses a file that is not a safe PDF and stores nothing', async () => {
    const { message } = await h.pending();

    for (const [filename, content, problem] of [
      ['Resume.pdf', Buffer.from('not a pdf'), 'not_pdf'],
      ['Resume".pdf', RESUME, 'bad_name'],
      ['Resume.pdf', Buffer.alloc(0), 'missing'],
    ] as const) {
      const attempt = h.service.attachFile(message.id, { filename, content }, OWNER);

      await expect(attempt).rejects.toBeInstanceOf(AttachmentRefused);
      await expect(attempt).rejects.toMatchObject({ problem });
    }

    expect(await storedRows(message.id)).toEqual([]);
    expect((await h.service.getMessage(message.id)).contentHash).toBe(message.contentHash);
  });

  it('refuses a change made from a page that showed different content', async () => {
    const { message } = await h.pending();

    await expect(h.service.attachFile(message.id, { filename: NAME, content: RESUME }, OWNER, { contentHash: 'f'.repeat(64) })).rejects.toMatchObject({
      code: 'hash_mismatch',
    });
    await expect(h.service.removeAttachment(message.id, OWNER, { contentHash: 'f'.repeat(64) })).rejects.toMatchObject({ code: 'hash_mismatch' });
  });
});

describe('the approval covers the file', () => {
  it('records the approved file hash and name with the approval', async () => {
    const { message } = await approvedWithFile();

    expect(await h.service.activeApproval(message.id)).toMatchObject({
      contentHash: message.contentHash,
      approvedAttachmentSha256: sha(RESUME),
      approvedAttachmentFilename: NAME,
    });
  });

  it.each([
    ['adding a file', async (id: string) => attach(id)],
    ['replacing the file', async (id: string) => attach(id, otherPdf('v2'), 'Asha-Rao-v2.pdf')],
    ['removing the file', async (id: string) => h.service.removeAttachment(id, OWNER)],
  ])('%s withdraws the approval', async (label, change) => {
    const { message } = label === 'adding a file' ? await h.approved() : await approvedWithFile();
    const { message: after, withdrawn } = await change(message.id);

    expect(withdrawn).toBe(true);
    expect(after.status).toBe('pending_approval');
    expect(after.contentHash).not.toBe(message.contentHash);
    expect(await h.service.activeApproval(message.id)).toBeNull();
    expect(await h.service.lastVoidedApproval(message.id)).toMatchObject({ contentHash: message.contentHash });

    const events = await h.service.history(message.id);
    expect(events.filter((e) => e.action === 'approval.voided').at(-1)?.details).toMatchObject({ reason: 'attachment_changed' });

    // The old approval cannot be replayed against the new file.
    await expect(h.service.approve(message.id, message.contentHash, OWNER)).rejects.toMatchObject({ code: 'hash_mismatch' });
  });

  it('replacing keeps only the new file; removing deletes the stored bytes', async () => {
    const { message } = await pendingWithFile();
    const v2 = otherPdf('v2');

    await attach(message.id, v2, 'Asha-Rao-v2.pdf');
    expect(await storedRows(message.id)).toEqual([expect.objectContaining({ filename: 'Asha-Rao-v2.pdf', content_sha256: sha(v2) })]);

    const { message: removed } = await h.service.removeAttachment(message.id, OWNER);
    expect(removed.attachment).toBeNull();
    expect(await storedRows(message.id)).toEqual([]);
    expect(await h.auditActions(message.id)).toEqual(expect.arrayContaining(['attachment.added', 'attachment.replaced', 'attachment.removed']));
  });

  it('removing the file brings back the hash of the message without it', async () => {
    const { message } = await h.pending();
    await attach(message.id);
    const { message: removed } = await h.service.removeAttachment(message.id, OWNER);

    expect(removed.contentHash).toBe(message.contentHash);
  });

  it.each(['sending', 'sent', 'unknown', 'failed', 'rejected', 'cancelled'] as const)('cannot change the file once the email is %s', async (state) => {
    await h.enableSending();
    const { message } = await approvedWithFile();

    if (state === 'rejected') {
      await h.service.removeAttachment(message.id, OWNER);
      await h.service.reject(message.id, OWNER);
    } else if (state === 'cancelled') {
      await h.service.cancel(message.id, OWNER);
    } else if (state === 'sending') {
      // Between the committed reservation and the Gmail call the message is `sending`.
      let changed: unknown = null;
      h.hooks.afterReserve = async () => {
        changed = await attach(message.id, otherPdf('late'), 'Late.pdf').catch((error: unknown) => error);
      };
      await h.service.send(message.id, key(), OWNER);
      expect(changed).toMatchObject({ code: 'invalid_state' });
      expect(h.gmail.sent[0]!.attachment!.content.equals(RESUME)).toBe(true);
      return;
    } else {
      h.gmail.mode = state === 'sent' ? 'accept' : state === 'unknown' ? 'server-error' : 'refuse';
      await h.service.send(message.id, key(), OWNER);
    }

    expect(await h.status(message.id)).toBe(state);
    await expect(attach(message.id, otherPdf('late'), 'Late.pdf')).rejects.toMatchObject({ code: 'invalid_state' });
    await expect(h.service.removeAttachment(message.id, OWNER)).rejects.toMatchObject({ code: 'invalid_state' });
  });
});

describe('sending with a file (CONTRACT section 6)', () => {
  beforeEach(() => h.enableSending());

  it('sends the approved file as an attachment with its exact name and bytes', async () => {
    const { message } = await approvedWithFile();

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    expect(h.gmail.sent).toHaveLength(1);
    expect(h.gmail.sent[0]!.attachment).toMatchObject({ filename: NAME, contentType: 'application/pdf' });
    expect(h.gmail.sent[0]!.attachment!.content.equals(RESUME)).toBe(true);
    // The sent file is kept with the sent message.
    expect((await h.service.attachmentContent(message.id))!.content.equals(RESUME)).toBe(true);
  });

  it('an email without a file still sends as plain text', async () => {
    const { message } = await h.approved();

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    expect(h.gmail.sent[0]!.attachment).toBeUndefined();
  });

  it('an approval made before attachments existed (no file columns set) stays valid and sends', async () => {
    const { message } = await h.pending();
    // As an approval row written by the earlier version: no approved_attachment_* values.
    await withTx(h.db, 'owner', async (tx) => {
      await tx.query("INSERT INTO approval (message_id, content_hash, approved_by) VALUES ($1, $2, 'owner')", [message.id, message.contentHash]);
      await tx.query("UPDATE message SET status = 'approved' WHERE id = $1", [message.id]);
    });

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
  });

  it('hashes the stored bytes again inside the send transaction: changed bytes are never sent', async () => {
    const { message } = await approvedWithFile();
    const tampered = Buffer.from(RESUME);
    tampered[tampered.length - 20] = 0x41;

    // Simulates a change that bypassed every database rule (only the administrator can do this).
    await h.admin.query('ALTER TABLE message_attachment DISABLE TRIGGER USER');
    await h.admin.query('ALTER TABLE message_attachment DROP CONSTRAINT message_attachment_hash_matches');

    try {
      await h.admin.query('UPDATE message_attachment SET content = $2 WHERE message_id = $1', [message.id, tampered]);

      expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'attachment_mismatch' });
      expect(h.gmail.calls).toBe(0);
      expect(await h.reservations()).toEqual([]);
      expect(await h.status(message.id)).toBe('approved');
    } finally {
      await h.admin.query('UPDATE message_attachment SET content = $2 WHERE message_id = $1', [message.id, RESUME]);
      await h.admin.query(
        "ALTER TABLE message_attachment ADD CONSTRAINT message_attachment_hash_matches CHECK (encode(sha256(content), 'hex') = content_sha256)",
      );
      await h.admin.query('ALTER TABLE message_attachment ENABLE TRIGGER USER');
    }
  });

  it('kill switch, suppression and the monthly cap still stop an email with a file', async () => {
    const { message } = await approvedWithFile();

    await h.service.setSendingEnabled(false, OWNER);
    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'kill_switch' });
    await h.enableSending();

    await h.service.addSuppression(message.toAddress, 'opt_out', OWNER);
    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'suppressed' });
    await h.service.removeSuppression(message.toAddress, OWNER, 'test');

    await h.setQuota('2026-03', 400, 0);
    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'monthly_cap' });
    expect(h.gmail.calls).toBe(0);
  });

  it('a timeout with a file becomes unknown, keeps its reservation and is not retried', async () => {
    const { message } = await approvedWithFile();
    h.gmail.mode = 'timeout';

    expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'unknown', code: 'timeout' });
    expect(await h.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'not_approved' });
    expect(h.gmail.calls).toBe(1);
    expect((await h.reservations(message.id)).map((r) => r.state)).toEqual(['unknown']);
  });
});

describe('database rules for attachments', () => {
  const insertRow = (messageId: string, overrides: Record<string, unknown> = {}) => {
    const row = { id: randomUUID(), filename: NAME, size: RESUME.length, sha: sha(RESUME), content: RESUME, ...overrides };

    return withTx(h.db, 'owner', (tx) =>
      tx.query(
        `INSERT INTO message_attachment (id, message_id, filename, size_bytes, content_sha256, content, added_by)
         VALUES ($1, $2, $3, $4, $5, $6, 'owner')`,
        [row.id, messageId, row.filename, row.size, row.sha, row.content],
      ),
    );
  };

  const codeOf = async (work: Promise<unknown>) => {
    try {
      await work;
      return null;
    } catch (error) {
      return pgCode(error);
    }
  };

  it('a stored file can never be changed in place', async () => {
    const { message } = await pendingWithFile();

    expect(await codeOf(h.db.query('UPDATE message_attachment SET filename = $2 WHERE message_id = $1', [message.id, 'Other.pdf']))).toBe('42501');
  });

  it.each([
    ['bytes that do not match the hash', { sha: 'a'.repeat(64) }, '23514'],
    ['a size that does not match the bytes', { size: 7 }, '23514'],
    ['bytes that are not a PDF', { content: Buffer.from('<html>'), size: 6, sha: sha(Buffer.from('<html>')) }, '23514'],
    ['an unsafe filename', { filename: 'a"\r\nb.pdf' }, '23514'],
  ])('refuses a row with %s', async (_label, overrides, code) => {
    const { message } = await h.pending();

    expect(await codeOf(insertRow(message.id, overrides))).toBe(code);
  });

  it('refuses a new file for an approved or sent message', async () => {
    const { message } = await h.approved();

    expect(await codeOf(insertRow(message.id))).toBe('KS006');
  });

  it('refuses a message whose file details differ from the stored file', async () => {
    const { message } = await h.pending();
    const id = randomUUID();
    await insertRow(message.id, { id });

    expect(
      await codeOf(
        withTx(h.db, 'owner', (tx) =>
          tx.query(
            'UPDATE message SET attachment_id = $2, attachment_filename = $3, attachment_size = $4, attachment_sha256 = $5 WHERE id = $1',
            [message.id, id, NAME, RESUME.length, 'b'.repeat(64)],
          ),
        ),
      ),
    ).toBe('23503');
  });

  it('refuses a file belonging to another message', async () => {
    const { message: one } = await h.pending();
    const { message: two } = await h.pending();
    const id = randomUUID();
    await insertRow(one.id, { id });

    expect(
      await codeOf(
        withTx(h.db, 'owner', (tx) =>
          tx.query(
            'UPDATE message SET attachment_id = $2, attachment_filename = $3, attachment_size = $4, attachment_sha256 = $5 WHERE id = $1',
            [two.id, id, NAME, RESUME.length, sha(RESUME)],
          ),
        ),
      ),
    ).toBe('23503');
  });

  it('refuses changing the file of an approved message without leaving approved', async () => {
    const { message } = await approvedWithFile();

    expect(
      await codeOf(
        withTx(h.db, 'owner', (tx) =>
          tx.query('UPDATE message SET attachment_id = NULL, attachment_filename = NULL, attachment_size = NULL, attachment_sha256 = NULL WHERE id = $1', [
            message.id,
          ]),
        ),
      ),
    ).toBe('KS003');
  });

  it('refuses an approval whose file hash is not the message file', async () => {
    const { message } = await pendingWithFile();

    expect(
      await codeOf(
        h.db.query(
          "INSERT INTO approval (message_id, content_hash, approved_by, approved_attachment_sha256) VALUES ($1, $2, 'owner', $3)",
          [message.id, message.contentHash, 'c'.repeat(64)],
        ),
      ),
    ).toBe('KS004');
    expect(
      await codeOf(h.db.query("INSERT INTO approval (message_id, content_hash, approved_by) VALUES ($1, $2, 'owner')", [message.id, message.contentHash])),
    ).toBe('KS004');
  });

  it('the file of a sent email cannot be deleted', async () => {
    await h.enableSending();
    const { message } = await approvedWithFile();
    await h.service.send(message.id, key(), OWNER);

    expect(await codeOf(withTx(h.db, 'owner', (tx) => tx.query('DELETE FROM message_attachment WHERE message_id = $1', [message.id])))).toBe('KS006');
  });
});

describe('attachments under concurrency (master plan section 14)', () => {
  beforeEach(async () => {
    await h.enableSending();
    await h.service.setDailyLimit(20, OWNER);
  });

  it('one slot left: 20 parallel sends of emails with files, exactly one reserves and it carries its own file', async () => {
    await h.setQuota('2026-03', 399, 0);
    h.gmail.delayMs = 30;
    const files = Array.from({ length: 20 }, (_, i) => otherPdf(`file-${i}`));
    const messages = await Promise.all(files.map((file) => approvedWithFile(file)));

    const outcomes = await Promise.all(messages.map(({ message }) => h.service.send(message.id, key(), OWNER)));
    const sentIndex = outcomes.findIndex((o) => o.result === 'sent');

    expect(outcomes.filter((o) => o.result === 'sent')).toHaveLength(1);
    expect(outcomes.filter((o) => o.result === 'blocked' && o.reason === 'monthly_cap')).toHaveLength(19);
    expect(h.gmail.sent[0]!.attachment!.content.equals(files[sentIndex]!)).toBe(true);
    expect(await h.quota('2026-03')).toEqual({ accepted: 400, reserved: 0 });
  });

  it('Send racing a file replacement, 20 times: only the approved file is ever sent', async () => {
    for (let round = 0; round < 20; round++) {
      await h.reset();
      await h.enableSending();
      const { message } = await approvedWithFile();
      const replacement = otherPdf(`replacement-${round}`);

      const [outcome, change] = await Promise.allSettled([
        h.service.send(message.id, key(), OWNER),
        attach(message.id, replacement, 'Replacement.pdf'),
      ]);

      if (outcome.status === 'fulfilled' && outcome.value.result === 'sent') {
        expect(h.gmail.sent[0]!.attachment!.content.equals(RESUME)).toBe(true);
        expect(change.status).toBe('rejected');
      } else {
        expect(h.gmail.calls).toBe(0);
        expect(change.status).toBe('fulfilled');
        expect(await h.status(message.id)).toBe('pending_approval');
      }
    }
  });

  it('Approve racing a file change, 20 times: an approved email always has an approval covering its file', async () => {
    for (let round = 0; round < 20; round++) {
      await h.reset();
      const { message } = await h.pending();

      await Promise.allSettled([h.service.approve(message.id, message.contentHash, OWNER), attach(message.id)]);

      const now = await h.service.getMessage(message.id);
      const approval = await h.service.activeApproval(message.id);

      if (now.status === 'approved') {
        expect(approval).toMatchObject({ contentHash: now.contentHash, approvedAttachmentSha256: now.attachment?.sha256 ?? null });
      } else {
        expect(approval).toBeNull();
      }
    }
  });
});
