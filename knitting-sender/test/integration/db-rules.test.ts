import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { pgCode, withTx, type Actor, type Db } from '../../src/db/pool.ts';
import { ALLOWED_TRANSITIONS, MESSAGE_STATUSES, type MessageStatus } from '../../src/core/states.ts';
import { adminClient, appPool, resetData } from '../helpers/db.ts';

let db: Db;
let admin: pg.Client;

beforeAll(async () => {
  db = appPool(5);
  admin = await adminClient();
});

afterAll(async () => {
  await db.end();
  await admin.end();
});

beforeEach(() => resetData(admin));

const HASH = 'a'.repeat(64);

const insertDraft = async (): Promise<string> => {
  const id = randomUUID();

  await withTx(db, 'owner', (tx) =>
    tx.query(
      `INSERT INTO message (id, crm_message_id, from_address, to_address, subject, body, contact_method_id,
                            draft_version, content_hash, contact_verification)
       VALUES ($1, $2, 'owner@example.test', 'p@example.test', 'S', 'B', 'cm', 1, $3, 'VALID')`,
      [id, `crm-${id}`, HASH],
    ),
  );

  return id;
};

const setStatus = (id: string, status: MessageStatus, actor: Actor | 'nobody') =>
  actor === 'nobody'
    ? db.query('UPDATE message SET status = $2 WHERE id = $1', [id, status])
    : withTx(db, actor, (tx) => tx.query('UPDATE message SET status = $2 WHERE id = $1', [id, status]));

/** Satisfies the precondition the database requires for entering `to`. */
const prepare = async (id: string, to: MessageStatus): Promise<void> => {
  if (to === 'approved') {
    await db.query("INSERT INTO approval (message_id, content_hash, approved_by) VALUES ($1, $2, 'owner')", [id, HASH]);
  }

  if (to === 'sending') {
    await db.query("INSERT INTO monthly_quota (month_key) VALUES ('2026-03') ON CONFLICT DO NOTHING");
    await db.query(
      `INSERT INTO send_reservation (idempotency_key, message_id, month_key, day_key, created_at)
       VALUES ($1, $2, '2026-03', '2026-03-15', now())`,
      [randomUUID(), id],
    );
  }
};

const PATH: Record<MessageStatus, MessageStatus[]> = {
  draft: [],
  pending_approval: ['pending_approval'],
  approved: ['pending_approval', 'approved'],
  rejected: ['pending_approval', 'rejected'],
  sending: ['pending_approval', 'approved', 'sending'],
  sent: ['pending_approval', 'approved', 'sending', 'sent'],
  failed: ['pending_approval', 'approved', 'sending', 'failed'],
  unknown: ['pending_approval', 'approved', 'sending', 'unknown'],
  cancelled: ['cancelled'],
  bounced: ['pending_approval', 'approved', 'sending', 'sent', 'bounced'],
  replied: ['pending_approval', 'approved', 'sending', 'sent', 'replied'],
};

const actorFor = (from: MessageStatus, to: MessageStatus): Actor =>
  ALLOWED_TRANSITIONS.find(([f, t]) => f === from && t === to)![2];

const messageIn = async (status: MessageStatus): Promise<string> => {
  const id = await insertDraft();
  let current: MessageStatus = 'draft';

  for (const next of PATH[status]) {
    await prepare(id, next);
    await setStatus(id, next, actorFor(current, next));
    current = next;
  }

  return id;
};

const statusOf = async (id: string) =>
  (await db.query<{ status: MessageStatus }>('SELECT status FROM message WHERE id = $1', [id])).rows[0]!.status;

describe('CONTRACT section 5 in the database', () => {
  it('lists exactly the contract transitions in allowed_transition', async () => {
    const { rows } = await db.query('SELECT from_status, to_status, actor FROM allowed_transition');

    expect(rows.map((row) => [row.from_status, row.to_status, row.actor]).sort()).toEqual(
      ALLOWED_TRANSITIONS.map((row) => [...row]).sort(),
    );
  });

  describe.each(ALLOWED_TRANSITIONS)('allowed: %s -> %s by %s', (from, to, actor) => {
    it('succeeds for the right actor', async () => {
      const id = await messageIn(from);
      await prepare(id, to);
      await setStatus(id, to, actor);
      expect(await statusOf(id)).toBe(to);
    });

    it('is refused for the other actor and with no actor', async () => {
      const id = await messageIn(from);
      await prepare(id, to);

      for (const wrong of [actor === 'owner' ? 'system' : 'owner', 'nobody'] as const) {
        const error = await setStatus(id, to, wrong).catch((caught) => caught);
        expect(pgCode(error)).toBe('KS002');
      }

      expect(await statusOf(id)).toBe(from);
    });
  });

  const forbidden = MESSAGE_STATUSES.flatMap((from) =>
    MESSAGE_STATUSES.filter((to) => to !== from && !ALLOWED_TRANSITIONS.some(([f, t]) => f === from && t === to)).map(
      (to) => [from, to] as const,
    ),
  );

  it('has 106 forbidden pairs to check', () => {
    expect(forbidden).toHaveLength(11 * 10 - ALLOWED_TRANSITIONS.length);
  });

  it.each(forbidden)('forbidden: %s -> %s is refused for every actor', async (from, to) => {
    const id = await messageIn(from);

    for (const actor of ['owner', 'system'] as const) {
      const error = await setStatus(id, to, actor).catch((caught) => caught);
      expect(pgCode(error)).toBe('KS001');
    }

    expect(await statusOf(id)).toBe(from);
  });

  it('only accepts new messages as draft', async () => {
    const error = await withTx(db, 'owner', (tx) =>
      tx.query(
        `INSERT INTO message (crm_message_id, status, from_address, to_address, subject, body, contact_method_id,
                              draft_version, content_hash, contact_verification)
         VALUES ('x', 'sent', 'o@example.test', 'p@example.test', 'S', 'B', 'cm', 1, $1, 'VALID')`,
        [HASH],
      ),
    ).catch((caught) => caught);

    expect(pgCode(error)).toBe('KS001');
  });

  it('refuses approved without an approval for the current content', async () => {
    const id = await messageIn('pending_approval');
    const error = await setStatus(id, 'approved', 'owner').catch((caught) => caught);

    expect(pgCode(error)).toBe('KS004');
  });

  it('refuses an approval whose hash does not match the message', async () => {
    const id = await messageIn('pending_approval');
    const error = await db
      .query("INSERT INTO approval (message_id, content_hash, approved_by) VALUES ($1, $2, 'owner')", [id, 'b'.repeat(64)])
      .catch((caught) => caught);

    expect(pgCode(error)).toBe('KS004');
  });

  it('refuses sending without an open reservation', async () => {
    const id = await messageIn('approved');
    const error = await setStatus(id, 'sending', 'owner').catch((caught) => caught);

    expect(pgCode(error)).toBe('KS004');
  });

  it('refuses failed for a message that has a Gmail message id (Gmail accepted it)', async () => {
    const id = await messageIn('unknown');
    await db.query("UPDATE message SET gmail_message_id = 'gmail-123' WHERE id = $1", [id]);

    const error = await setStatus(id, 'failed', 'owner').catch((caught) => caught);
    expect(pgCode(error)).toBe('23514');
    expect(await statusOf(id)).toBe('unknown');

    await setStatus(id, 'sent', 'owner');
    expect(await statusOf(id)).toBe('sent');
  });

  it('refuses content edits once approved, and voids the approval when content changes', async () => {
    const id = await messageIn('approved');
    const edit = await withTx(db, 'owner', (tx) =>
      tx.query("UPDATE message SET body = 'changed', content_hash = $2 WHERE id = $1", [id, 'c'.repeat(64)]),
    ).catch((caught) => caught);
    expect(pgCode(edit)).toBe('KS003');

    await withTx(db, 'system', (tx) =>
      tx.query(
        "UPDATE message SET status = 'pending_approval', body = 'changed', content_hash = $2 WHERE id = $1",
        [id, 'c'.repeat(64)],
      ),
    );

    const { rows } = await db.query('SELECT voided_at, void_reason FROM approval WHERE message_id = $1', [id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].voided_at).not.toBeNull();
    expect(rows[0].void_reason).toBe('content changed');
  });
});

describe('quota and reservation rules in the database', () => {
  it('enforces accepted + reserved <= 400 with a check constraint, also for a new reservation', async () => {
    await admin.query("INSERT INTO monthly_quota (month_key, accepted, reserved) VALUES ('2026-03', 399, 1)");
    const blocked = await admin
      .query("UPDATE monthly_quota SET reserved = reserved + 1 WHERE month_key = '2026-03'")
      .catch((caught) => caught);

    expect(pgCode(blocked)).toBe('23514');

    const id = await messageIn('approved');
    const overCap = await db
      .query(
        `INSERT INTO send_reservation (idempotency_key, message_id, month_key, day_key, created_at)
         VALUES ('key-00000400', $1, '2026-03', '2026-03-15', now())`,
        [id],
      )
      .catch((caught) => caught);

    expect(pgCode(overCap)).toBe('23514');
  });

  it('the service cannot write the quota counters directly (G2 L1)', async () => {
    await db.query("INSERT INTO monthly_quota (month_key) VALUES ('2026-03')");

    for (const sql of [
      "UPDATE monthly_quota SET reserved = reserved + 1 WHERE month_key = '2026-03'",
      "UPDATE monthly_quota SET accepted = 0 WHERE month_key = '2026-03'",
      "INSERT INTO monthly_quota (month_key, accepted, reserved) VALUES ('2026-04', 0, 0)",
      "DELETE FROM monthly_quota WHERE month_key = '2026-03'",
    ]) {
      expect(pgCode(await db.query(sql).catch((caught) => caught)), sql).toBe('42501');
    }

    // It can still create the month row and lock it.
    await withTx(db, 'system', (tx) => tx.query("SELECT accepted FROM monthly_quota WHERE month_key = '2026-03' FOR UPDATE"));
  });

  it('a trigger on send_reservation keeps the counters (G2 L1)', async () => {
    await db.query("INSERT INTO monthly_quota (month_key) VALUES ('2026-03')");
    const counters = async () =>
      (await admin.query("SELECT accepted, reserved FROM monthly_quota WHERE month_key = '2026-03'")).rows[0];
    const reserve = (messageId: string, idempotencyKey: string) =>
      db.query(
        `INSERT INTO send_reservation (idempotency_key, message_id, month_key, day_key, created_at)
         VALUES ($1, $2, '2026-03', '2026-03-15', now())`,
        [idempotencyKey, messageId],
      );
    const move = (idempotencyKey: string, state: string) =>
      db.query('UPDATE send_reservation SET state = $2 WHERE idempotency_key = $1', [idempotencyKey, state]);
    const [a, b, c] = [await messageIn('approved'), await messageIn('approved'), await messageIn('approved')];

    await reserve(a, 'key-0000000a');
    await reserve(b, 'key-0000000b');
    await reserve(c, 'key-0000000c');
    expect(await counters()).toEqual({ accepted: 0, reserved: 3 });

    await move('key-0000000a', 'accepted');
    expect(await counters()).toEqual({ accepted: 1, reserved: 2 });

    await move('key-0000000b', 'released');
    expect(await counters()).toEqual({ accepted: 1, reserved: 1 });

    await move('key-0000000c', 'unknown');
    expect(await counters()).toEqual({ accepted: 1, reserved: 1 });

    await move('key-0000000c', 'accepted');
    expect(await counters()).toEqual({ accepted: 2, reserved: 0 });

    // provider_result changes alone do not touch the counters
    await db.query("UPDATE send_reservation SET provider_result = 'x' WHERE idempotency_key = 'key-0000000c'");
    expect(await counters()).toEqual({ accepted: 2, reserved: 0 });
  });

  it('allows one live reservation per message and one use of each idempotency key', async () => {
    const id = await messageIn('approved');
    const other = await messageIn('approved');
    await db.query("INSERT INTO monthly_quota (month_key) VALUES ('2026-03')");
    const insert = (messageId: string, key: string) =>
      db.query(
        `INSERT INTO send_reservation (idempotency_key, message_id, month_key, day_key, created_at)
         VALUES ($1, $2, '2026-03', '2026-03-15', now())`,
        [key, messageId],
      );

    await insert(id, 'key-00000001');
    expect(pgCode(await insert(id, 'key-00000002').catch((caught) => caught))).toBe('23505');
    expect(pgCode(await insert(other, 'key-00000001').catch((caught) => caught))).toBe('23505');
  });

  it('never deletes a reservation', async () => {
    const id = await messageIn('sending');
    const error = await db.query('DELETE FROM send_reservation WHERE message_id = $1', [id]).catch((caught) => caught);

    expect(error).toBeInstanceOf(Error);
  });

  it('keeps a new install disabled', async () => {
    const { rows } = await db.query('SELECT sending_enabled, daily_limit FROM settings');

    expect(rows).toEqual([{ sending_enabled: false, daily_limit: 10 }]);
  });
});

describe('audit_event is append-only for the service user', () => {
  it('lets the service insert and read but not update, delete or truncate', async () => {
    await db.query("INSERT INTO audit_event (actor, action) VALUES ('system', 'test')");

    for (const statement of ["UPDATE audit_event SET action = 'x'", 'DELETE FROM audit_event', 'TRUNCATE audit_event']) {
      const error = await db.query(statement).catch((caught) => caught);
      expect(pgCode(error)).toBe('42501');
    }

    expect((await db.query('SELECT count(*)::int AS n FROM audit_event')).rows[0].n).toBe(1);
  });

  it('refuses updates even for the table owner (trigger)', async () => {
    await admin.query("INSERT INTO audit_event (actor, action) VALUES ('system', 'test')");
    const error = await admin.query("UPDATE audit_event SET action = 'x'").catch((caught) => caught);

    expect(error).toBeInstanceOf(Error);
  });

  it('gives the service no way to change the owner password or the transition table', async () => {
    for (const statement of [
      "INSERT INTO owner_account (login, password_hash) VALUES ('owner', 'x')",
      "INSERT INTO allowed_transition VALUES ('sent', 'draft', 'system')",
    ]) {
      expect(pgCode(await db.query(statement).catch((caught) => caught))).toBe('42501');
    }
  });
});
