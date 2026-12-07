import { describe, expect, it } from 'vitest';

import { adminConnectionFromEnv, parseEnvFile } from '../../src/db/env-file.ts';

describe('env file parsing', () => {
  it('reads KEY=VALUE lines, quotes, export prefixes, and skips comments', () => {
    const parsed = parseEnvFile(
      ['# comment', '', 'A=1', 'export B="two words"', "C='x=y'", 'D = spaced ', 'E=has#hash'].join('\n'),
    );

    expect(parsed).toEqual({ A: '1', B: 'two words', C: 'x=y', D: 'spaced', E: 'has#hash' });
  });
});

describe('admin connection from the sender-db env file', () => {
  it('accepts the POSTGRES_* names used by the postgres image', () => {
    const conn = adminConnectionFromEnv({ POSTGRES_USER: 'u', POSTGRES_PASSWORD: 'p', POSTGRES_DB: 'd' });

    expect(conn).toMatchObject({ host: '127.0.0.1', port: 55440, user: 'u', password: 'p', database: 'd' });
  });

  it('accepts a DATABASE_URL', () => {
    const conn = adminConnectionFromEnv({ DATABASE_URL: 'postgres://u:p%40ss@127.0.0.1:55440/d' });

    expect(conn).toMatchObject({ user: 'u', password: 'p@ss', database: 'd', port: 55440 });
  });

  it('refuses hosts other than the local machine', () => {
    expect(() => adminConnectionFromEnv({ DATABASE_URL: 'postgres://u:p@db.example.com:5432/d' })).toThrow(/local/);
  });

  it('names the missing keys without echoing values', () => {
    expect(() => adminConnectionFromEnv({ POSTGRES_PASSWORD: 'secret-value' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('secret-value') }),
    );
  });
});
