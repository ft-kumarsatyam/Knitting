import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { SecretBox } from '../../src/crypto/secret-box.ts';
import type { Db } from '../../src/db/pool.ts';
import { DbCredentialStore } from '../../src/gmail/credential-store.ts';
import { adminClient, appPool, resetData } from '../helpers/db.ts';

let db: Db;
let admin: pg.Client;

beforeAll(async () => {
  db = appPool(2);
  admin = await adminClient();
});

afterAll(async () => {
  await db.end();
  await admin.end();
});

beforeEach(() => resetData(admin));

describe('Gmail credential at rest', () => {
  it('stores the refresh token encrypted, never in plain text, and reads it back', async () => {
    const store = new DbCredentialStore(db, new SecretBox(randomBytes(32).toString('base64')));
    await store.save({ email: 'owner@example.test', refreshToken: '1//plain-refresh-token' });

    const { rows } = await admin.query('SELECT * FROM gmail_credential');
    expect(JSON.stringify(rows)).not.toContain('plain-refresh-token');
    expect(rows[0].scope).toBe('https://www.googleapis.com/auth/gmail.send');
    expect(await store.load()).toEqual({ email: 'owner@example.test', refreshToken: '1//plain-refresh-token' });

    await store.remove();
    expect(await store.load()).toBeNull();
  });

  it('cannot be read with a different key', async () => {
    await new DbCredentialStore(db, new SecretBox(randomBytes(32).toString('base64'))).save({
      email: 'owner@example.test',
      refreshToken: 'token',
    });

    await expect(new DbCredentialStore(db, new SecretBox(randomBytes(32).toString('base64'))).load()).rejects.toThrow();
  });
});
