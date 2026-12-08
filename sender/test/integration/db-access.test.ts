import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { connectAdmin, connectableRoles, ensureLoginRole, restrictDatabase } from '../../src/db/admin.ts';
import { pgCode } from '../../src/db/pool.ts';
import { SERVICE_GROUP_ROLE, TEST_DATABASE, TEST_DB_ROLE } from '../../src/db/paths.ts';

// G2 M2: only the one login role meant for a database may connect to it, and
// db:setup repairs databases set up the old way (CONNECT granted to the group).
// Uses a scratch *_test database; never touches knitting_sender.

const SCRATCH_DB = 'knitting_sender_acl_check_test';
const ALLOWED = 'knitting_sender_acl_allowed_test';
const OTHER = 'knitting_sender_acl_other_test';
const passwords = { [ALLOWED]: randomBytes(18).toString('base64url'), [OTHER]: randomBytes(18).toString('base64url') };

let server: pg.Client;

const tryConnect = async (user: string, database: string): Promise<string | null> => {
  const { admin } = inject('db');
  const client = new pg.Client({ ...admin, user, password: passwords[user as keyof typeof passwords], database });

  try {
    await client.connect();
    return null;
  } catch (error) {
    return pgCode(error) ?? 'error';
  } finally {
    await client.end().catch(() => undefined);
  }
};

beforeAll(async () => {
  server = await connectAdmin(inject('db').admin);
  await server.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)`);
  await server.query(`CREATE DATABASE ${SCRATCH_DB}`);
  await ensureLoginRole(server, ALLOWED, passwords[ALLOWED]);
  await ensureLoginRole(server, OTHER, passwords[OTHER]);
  // The old setup: PUBLIC default plus CONNECT for the whole service group, and a stray direct grant.
  await server.query(`GRANT CONNECT ON DATABASE ${SCRATCH_DB} TO ${SERVICE_GROUP_ROLE}`);
  await server.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${SCRATCH_DB} TO ${OTHER}`);
});

afterAll(async () => {
  await server.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB} WITH (FORCE)`);
  await server.query(`DROP ROLE IF EXISTS ${ALLOWED}`);
  await server.query(`DROP ROLE IF EXISTS ${OTHER}`);
  await server.end();
});

describe('database CONNECT is limited to one login role', () => {
  it('before the repair, another service login could connect (the G2 finding)', async () => {
    expect(await tryConnect(OTHER, SCRATCH_DB)).toBeNull();
  });

  it('restrictDatabase revokes PUBLIC, the group and stray grants, and allows only the named role', async () => {
    await restrictDatabase(server, SCRATCH_DB, ALLOWED);

    expect(await tryConnect(OTHER, SCRATCH_DB)).toBe('42501');
    expect(await tryConnect(ALLOWED, SCRATCH_DB)).toBeNull();
    expect(await connectableRoles(server, SCRATCH_DB)).toEqual([ALLOWED]);

    // Running it again changes nothing.
    await restrictDatabase(server, SCRATCH_DB, ALLOWED);
    expect(await connectableRoles(server, SCRATCH_DB)).toEqual([ALLOWED]);
  });

  it('refuses to finish when some other login could still connect through role membership', async () => {
    await server.query(`GRANT ${ALLOWED} TO ${OTHER}`);

    try {
      await expect(restrictDatabase(server, SCRATCH_DB, ALLOWED)).rejects.toThrow(new RegExp(OTHER));
    } finally {
      await server.query(`REVOKE ${ALLOWED} FROM ${OTHER}`);
    }
  });

  it('the test database admits only the test role (global setup applies the same rule)', async () => {
    expect(await connectableRoles(server, TEST_DATABASE)).toEqual([TEST_DB_ROLE]);
  });
});
