import pg from 'pg';

import type { ConnectionSettings } from './env-file.ts';

export type Actor = 'owner' | 'system';
export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export const createPool = (settings: ConnectionSettings, max = 10): Db =>
  new pg.Pool({
    ...settings,
    max,
    options: '-c search_path=sender',
    application_name: 'knitting-sender',
    connectionTimeoutMillis: 5_000,
  });

/**
 * Runs `work` in one transaction. The actor is visible to the database rules
 * (allowed_transition.actor) for this transaction only.
 */
export const withTx = async <T>(db: Db, actor: Actor, work: (tx: Tx) => Promise<T>): Promise<T> => {
  const tx = await db.connect();

  try {
    await tx.query('BEGIN');
    await tx.query("SELECT set_config('knitting.actor', $1, true)", [actor]);
    const result = await work(tx);
    await tx.query('COMMIT');

    return result;
  } catch (error) {
    await tx.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    tx.release();
  }
};

/** Postgres error code helper. */
export const pgCode = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : undefined;
