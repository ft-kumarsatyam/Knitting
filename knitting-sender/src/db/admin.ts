import pg from 'pg';

import { adminConnectionFromEnv, readEnvFile, type ConnectionSettings } from './env-file.ts';
import { migrate } from './migrate.ts';
import { ADMIN_ENV_FILE, SERVICE_GROUP_ROLE } from './paths.ts';

export const loadAdminSettings = (): ConnectionSettings => {
  const env = readEnvFile(ADMIN_ENV_FILE);

  if (Object.keys(env).length === 0) {
    throw new Error(`No administrator settings found in ${ADMIN_ENV_FILE}.`);
  }

  return adminConnectionFromEnv(env);
};

export const connectAdmin = async (settings: ConnectionSettings, database = settings.database): Promise<pg.Client> => {
  const client = new pg.Client({ ...settings, database, application_name: 'knitting-sender-admin' });
  await client.connect();

  return client;
};

const quoteIdent = (name: string): string => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error('Unexpected identifier.');

  return `"${name}"`;
};

const quoteLiteral = (value: string): string => `'${value.replace(/'/g, "''")}'`;

export const ensureDatabase = async (admin: pg.Client, name: string): Promise<boolean> => {
  const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);

  if (exists.rowCount) return false;

  await admin.query(`CREATE DATABASE ${quoteIdent(name)}`);

  return true;
};

export const ensureServiceGroup = async (admin: pg.Client): Promise<void> => {
  await admin.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${SERVICE_GROUP_ROLE}') THEN
      CREATE ROLE ${SERVICE_GROUP_ROLE} NOLOGIN;
    END IF;
  END $$`);
};

/** Creates or updates a login role that only has the service grants. Never a superuser. */
export const ensureLoginRole = async (admin: pg.Client, role: string, password: string): Promise<void> => {
  await ensureServiceGroup(admin);

  const exists = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
  const verb = exists.rowCount ? 'ALTER' : 'CREATE';

  // DDL cannot take bind parameters; the password is generated locally and quoted.
  await admin.query(
    `${verb} ROLE ${quoteIdent(role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT PASSWORD ${quoteLiteral(password)}`,
  );
  await admin.query(`GRANT ${SERVICE_GROUP_ROLE} TO ${quoteIdent(role)}`);
};

export const restrictDatabase = async (admin: pg.Client, database: string): Promise<void> => {
  await admin.query(`REVOKE ALL ON DATABASE ${quoteIdent(database)} FROM PUBLIC`);
  await admin.query(`GRANT CONNECT ON DATABASE ${quoteIdent(database)} TO ${SERVICE_GROUP_ROLE}`);
};

/** Drops and rebuilds the sender schema. Refuses any database whose name does not end in _test. */
export const resetTestSchema = async (admin: pg.Client): Promise<void> => {
  const { rows } = await admin.query<{ db: string }>('SELECT current_database() AS db');

  if (!rows[0]?.db.endsWith('_test')) throw new Error('Refusing to reset a database that is not a test database.');

  await admin.query('DROP SCHEMA IF EXISTS sender CASCADE');
  await migrate(admin);
};
