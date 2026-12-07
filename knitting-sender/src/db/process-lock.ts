import pg from 'pg';

import type { ConnectionSettings } from './env-file.ts';

/** Session advisory lock key for "a sender process is running on this database" ('KNIT'). */
export const SENDER_PROCESS_LOCK_KEY = 0x4b4e4954;

export type ProcessLock = { release(): Promise<void> };

/**
 * Takes the sender's session advisory lock on its own connection, held for the
 * life of the process. Returns null when another process holds it. Postgres
 * releases it when the connection ends, including on a crash. `onLost` is
 * called if that connection fails, so the process can stop instead of running
 * without the lock.
 */
export const acquireProcessLock = async (
  settings: ConnectionSettings,
  onLost: (error: Error) => void = () => undefined,
): Promise<ProcessLock | null> => {
  const client = new pg.Client({ ...settings, application_name: 'knitting-sender-lock' });
  let released = false;

  client.on('error', (error) => {
    if (!released) onLost(error);
  });
  client.on('end', () => {
    if (!released) onLost(new Error('the process lock connection closed'));
  });

  await client.connect();

  try {
    const { rows } = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [SENDER_PROCESS_LOCK_KEY]);

    if (!rows[0]?.locked) {
      released = true;
      await client.end();

      return null;
    }
  } catch (error) {
    released = true;
    await client.end().catch(() => undefined);
    throw error;
  }

  return {
    async release() {
      if (released) return;
      released = true;
      await client.query('SELECT pg_advisory_unlock($1)', [SENDER_PROCESS_LOCK_KEY]).catch(() => undefined);
      await client.end().catch(() => undefined);
    },
  };
};
