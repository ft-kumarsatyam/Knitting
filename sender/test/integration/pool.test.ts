import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { createPool } from '../../src/db/pool.ts';
import { adminClient } from '../helpers/db.ts';

// T6: Postgres dropping a connection must not end the process. Without an
// 'error' listener, node-postgres re-throws it as an uncaught exception.

let admin: pg.Client;

beforeAll(async () => {
  admin = await adminClient();
});

afterAll(() => admin.end());

const terminate = (pid: number) => admin.query('SELECT pg_terminate_backend($1)', [pid]);

describe('database pool survives dropped connections', () => {
  it('an idle connection dropped by Postgres is reported, and the pool keeps working', async () => {
    const errors: Error[] = [];
    const pool = createPool(inject('db').app, 2, (error) => errors.push(error));

    try {
      const pid = (await pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      await terminate(pid);
      await expect.poll(() => errors.length, { timeout: 5000 }).toBeGreaterThan(0);

      expect((await pool.query<{ ok: number }>('SELECT 1 AS ok')).rows[0]!.ok).toBe(1);
    } finally {
      await pool.end();
    }
  });

  it('a checked-out connection dropped between queries does not throw an uncaught error', async () => {
    const pool = createPool(inject('db').app, 2, () => undefined);

    try {
      const client = await pool.connect();
      const pid = (await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      await terminate(pid);
      await expect(client.query('SELECT 1')).rejects.toBeInstanceOf(Error);
      client.release(true);

      expect((await pool.query<{ ok: number }>('SELECT 1 AS ok')).rows[0]!.ok).toBe(1);
    } finally {
      await pool.end();
    }
  });
});
