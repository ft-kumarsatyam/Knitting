import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';

import { MIGRATIONS_DIR } from './paths.ts';

/** Applies plain SQL files from migrations/ in name order, each in its own transaction. Returns names applied. */
export const migrate = async (admin: pg.Client, directory = MIGRATIONS_DIR, schema: 'sender' | 'providers' = 'sender'): Promise<string[]> => {
  await admin.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  await admin.query(
    `CREATE TABLE IF NOT EXISTS ${schema}.schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`,
  );

  const done = new Set(
    (await admin.query<{ name: string }>(`SELECT name FROM ${schema}.schema_migrations`)).rows.map((row) => row.name),
  );
  const files = readdirSync(directory)
    .filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name))
    .sort();
  const applied: string[] = [];

  for (const name of files) {
    if (done.has(name)) continue;

    await admin.query('BEGIN');

    try {
      await admin.query(readFileSync(join(directory, name), 'utf8'));
      await admin.query(`INSERT INTO ${schema}.schema_migrations (name) VALUES ($1)`, [name]);
      await admin.query('COMMIT');
      applied.push(name);
    } catch (error) {
      await admin.query('ROLLBACK');
      throw new Error(`Migration ${name} failed: ${(error as Error).message}`);
    }
  }

  return applied;
};
