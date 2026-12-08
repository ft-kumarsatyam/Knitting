import type pg from 'pg';

import { SenderService } from '../../src/core/service.ts';
import { MemoryCrm, type MemoryDraftInput } from '../../src/crm/memory-crm.ts';
import type { Db } from '../../src/db/pool.ts';
import { FakeGmail } from '../../src/gmail/fake-gmail.ts';
import { silentLogger } from '../../src/core/logger.ts';
import { adminClient, appPool, resetData } from './db.ts';

export const OWNER = 'owner';
export const FROM = 'owner@knitting.test';

export type Harness = Awaited<ReturnType<typeof createHarness>>;

/** A sender service on the test database with an in-memory CRM, fake Gmail and a settable clock. */
export const createHarness = async (options: { poolSize?: number } = {}) => {
  const db: Db = appPool(options.poolSize ?? 40);
  const admin: pg.Client = await adminClient();
  const crm = new MemoryCrm();
  const gmail = new FakeGmail({ fromAddress: FROM });
  const clock = { now: new Date('2026-03-15T06:00:00Z') };
  const hooks: { afterReserve?: (messageId: string) => Promise<void> } = {};

  const makeService = () =>
    new SenderService({
      db,
      crm,
      gmail,
      clock: () => clock.now,
      fromAddress: FROM,
      gmailTimeoutMs: 300,
      logger: silentLogger,
      hooks,
    });

  const harness = {
    db,
    admin,
    crm,
    gmail,
    clock,
    hooks,
    service: makeService(),
    makeService,

    async reset() {
      await resetData(admin);
      crm.drafts.clear();
      crm.writes.length = 0;
      crm.unreachable = false;
      crm.failWrites = false;
      crm.clearOutcomes();
      gmail.mode = 'accept';
      gmail.delayMs = 0;
      gmail.calls = 0;
      gmail.sent.length = 0;
      clock.now = new Date('2026-03-15T06:00:00Z');
      delete hooks.afterReserve;
    },

    async close() {
      await db.end();
      await admin.end();
    },

    enableSending: () => harness.service.setSendingEnabled(true, OWNER),

    /** Draft in the CRM, opened in the sender (pending_approval). */
    async pending(input: MemoryDraftInput = {}) {
      const draft = crm.add(input);
      const message = await harness.service.openForReview(draft.id, OWNER);

      return { draft, message };
    },

    /** Draft opened and approved by the owner. */
    async approved(input: MemoryDraftInput = {}) {
      const { draft, message } = await harness.pending(input);
      const approved = await harness.service.approve(message.id, message.contentHash, OWNER);

      return { draft, message: approved };
    },

    async setQuota(monthKey: string, accepted: number, reserved = 0) {
      await admin.query(
        `INSERT INTO monthly_quota (month_key, accepted, reserved) VALUES ($1, $2, $3)
         ON CONFLICT (month_key) DO UPDATE SET accepted = $2, reserved = $3`,
        [monthKey, accepted, reserved],
      );
    },

    async quota(monthKey: string) {
      const { rows } = await admin.query('SELECT accepted, reserved FROM monthly_quota WHERE month_key = $1', [monthKey]);

      return rows[0] ?? { accepted: 0, reserved: 0 };
    },

    async reservations(messageId?: string) {
      const { rows } = await admin.query(
        `SELECT idempotency_key, message_id, month_key, to_char(day_key, 'YYYY-MM-DD') AS day_key, state
           FROM send_reservation WHERE $1::uuid IS NULL OR message_id = $1 ORDER BY created_at`,
        [messageId ?? null],
      );

      return rows;
    },

    async status(messageId: string) {
      return (await harness.service.getMessage(messageId)).status;
    },

    async auditActions(messageId?: string) {
      const { rows } = await admin.query(
        'SELECT action FROM audit_event WHERE $1::uuid IS NULL OR message_id = $1 ORDER BY id',
        [messageId ?? null],
      );

      return rows.map((row) => row.action as string);
    },
  };

  return harness;
};

let counter = 0;

/** A valid idempotency key. */
export const key = (): string => `key-${Date.now().toString(36)}-${(counter++).toString().padStart(6, '0')}`;
