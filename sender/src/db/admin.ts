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

export const ensureServiceGroup = async (admin: pg.Client, group = SERVICE_GROUP_ROLE): Promise<void> => {
  await admin.query(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${group}') THEN
      CREATE ROLE ${group} NOLOGIN;
    END IF;
  END $$`);
};

/** Creates or updates a login role that only has the service grants. Never a superuser. */
export const ensureLoginRole = async (admin: pg.Client, role: string, password: string, group = SERVICE_GROUP_ROLE): Promise<void> => {
  await ensureServiceGroup(admin, group);

  const exists = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
  const verb = exists.rowCount ? 'ALTER' : 'CREATE';

  // DDL cannot take bind parameters; the password is generated locally and quoted.
  await admin.query(
    `${verb} ROLE ${quoteIdent(role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT PASSWORD ${quoteLiteral(password)}`,
  );
  await admin.query(`GRANT ${group} TO ${quoteIdent(role)}`);
};

/** Non-superuser login roles that can connect to `database`, directly or through membership. */
export const connectableRoles = async (admin: pg.Client, database: string): Promise<string[]> => {
  const { rows } = await admin.query<{ rolname: string }>(
    `SELECT r.rolname FROM pg_roles r
      WHERE r.rolcanlogin AND NOT r.rolsuper AND has_database_privilege(r.oid, $1, 'CONNECT')
      ORDER BY r.rolname`,
    [database],
  );

  return rows.map((row) => row.rolname);
};

/**
 * Only `allowedRole` (one login role) may connect to `database`. Repairs older
 * setups: revokes PUBLIC, the service group and any other direct grant, then
 * checks that no other non-superuser login can still connect, and throws if one can.
 * Table grants still come from the service group; without CONNECT they are unusable.
 */
export const restrictDatabase = async (admin: pg.Client, database: string, allowedRole: string): Promise<string[]> => {
  const db = quoteIdent(database);
  const { rows } = await admin.query<{ grantee: string }>(
    `SELECT DISTINCT pg_get_userbyid(acl.grantee) AS grantee
       FROM pg_database d, aclexplode(d.datacl) acl
      WHERE d.datname = $1 AND acl.grantee <> 0 AND acl.grantee <> d.datdba`,
    [database],
  );
  const revoked: string[] = [];

  await admin.query(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC`);

  for (const { grantee } of rows) {
    if (grantee === allowedRole) continue;
    await admin.query(`REVOKE ALL ON DATABASE ${db} FROM ${quoteIdent(grantee)}`);
    revoked.push(grantee);
  }

  await admin.query(`GRANT CONNECT ON DATABASE ${db} TO ${quoteIdent(allowedRole)}`);

  const others = (await connectableRoles(admin, database)).filter((role) => role !== allowedRole);

  if (others.length > 0) {
    throw new Error(`Other logins can still connect to ${database}: ${others.join(', ')}. Remove their membership in ${allowedRole}.`);
  }

  return revoked;
};

/** Drops and rebuilds the sender schema. Refuses any database whose name does not end in _test. */
export const resetTestSchema = async (admin: pg.Client): Promise<void> => {
  const { rows } = await admin.query<{ db: string }>('SELECT current_database() AS db');

  if (!rows[0]?.db.endsWith('_test')) throw new Error('Refusing to reset a database that is not a test database.');

  await admin.query('DROP SCHEMA IF EXISTS sender CASCADE');
  await migrate(admin);
};
