import pg from 'pg';
import { inject } from 'vitest';

import { createPool, type Db } from '../../src/db/pool.ts';

/** Pool connected as the limited test role (same grants as the service). */
export const appPool = (max = 40): Db => {
  const { app } = inject('db');

  if (!app.database.endsWith('_test')) throw new Error('Tests must use the test database.');

  return createPool(app, max);
};

/** Administrator connection to the test database, for setup and inspection only. */
export const adminClient = async (): Promise<pg.Client> => {
  const { admin } = inject('db');
  const client = new pg.Client({ ...admin, options: '-c search_path=sender' });
  await client.connect();

  return client;
};

/** Empties every table between tests. The audit truncate guard is lifted only for this. */
export const resetData = async (admin: pg.Client): Promise<void> => {
  await admin.query(`
    BEGIN;
    ALTER TABLE audit_event DISABLE TRIGGER audit_event_no_truncate;
    TRUNCATE audit_event, send_reservation, approval, message_attachment, message, monthly_quota, suppression, session,
             gmail_credential, owner_account RESTART IDENTITY;
    ALTER TABLE audit_event ENABLE TRIGGER audit_event_no_truncate;
    UPDATE settings SET sending_enabled = false, daily_limit = 10, sending_changed_at = NULL;
    COMMIT;
  `);
};
