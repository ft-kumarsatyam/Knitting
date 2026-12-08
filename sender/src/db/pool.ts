import pg from 'pg';

import type { ConnectionSettings } from './env-file.ts';

export type Actor = 'owner' | 'system';
export type Db = pg.Pool;
export type Tx = pg.PoolClient;

/**
 * The service's connection pool. Postgres may drop a connection at any time
 * (restart, idle timeout, pg_terminate_backend). node-postgres turns that into an
 * 'error' event, and an 'error' event without a listener ends the process (T6).
 * - idle connections: the pool drops them and calls `onIdleError`; the next query opens a new one;
 * - checked-out connections: the query in progress (or the next one) rejects, and that
 *   rejection is handled where the query was made, so the event itself is ignored here.
 * The process lock (process-lock.ts) uses its own client and still stops the process when lost.
 */
export const createPool = (
  settings: ConnectionSettings,
  max = 10,
  onIdleError: (error: Error) => void = () => undefined,
  schema: 'sender' | 'providers' = 'sender',
): Db => {
  const pool = new pg.Pool({
    ...settings,
    max,
    options: `-c search_path=${schema}`,
    application_name: `knitting-${schema}`,
    connectionTimeoutMillis: 5_000,
  });

  pool.on('error', onIdleError);
  pool.on('connect', (client) => {
    client.on('error', () => undefined);
  });

  return pool;
};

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
