import { existsSync, readFileSync } from 'node:fs';

export type ConnectionSettings = {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
};

export const parseEnvFile = (text: string): Record<string, string> => {
  const values: Record<string, string> = {};

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();

    if (line === '' || line.startsWith('#')) continue;

    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);

    if (!match) continue;

    let value = match[2]!.trim();

    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }

    values[match[1]!] = value;
  }

  return values;
};

/** Reads an env file if present. Values are never logged. */
export const readEnvFile = (path: string): Record<string, string> =>
  existsSync(path) ? parseEnvFile(readFileSync(path, 'utf8')) : {};

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 55440;

/**
 * Builds the administrator connection from `local/sender-db.env`.
 * Accepts DATABASE_URL, or the POSTGRES_* names of the postgres image, or PG* names.
 */
export const adminConnectionFromEnv = (env: Record<string, string | undefined>): ConnectionSettings => {
  const url = env.SENDER_DATABASE_URL ?? env.DATABASE_URL;
  let settings: ConnectionSettings;

  if (url) {
    const parsed = new URL(url);

    settings = {
      host: parsed.hostname || DEFAULT_HOST,
      port: parsed.port ? Number(parsed.port) : DEFAULT_PORT,
      user: decodeURIComponent(parsed.username),
      password: decodeURIComponent(parsed.password),
      database: decodeURIComponent(parsed.pathname.replace(/^\//, '')) || 'postgres',
    };
  } else {
    const user = env.POSTGRES_USER ?? env.PGUSER;
    const password = env.POSTGRES_PASSWORD ?? env.PGPASSWORD;
    const missing = [
      user ? null : 'POSTGRES_USER (or PGUSER)',
      password ? null : 'POSTGRES_PASSWORD (or PGPASSWORD)',
    ].filter(Boolean);

    if (missing.length > 0) {
      throw new Error(`The sender database env file is missing: ${missing.join(', ')}.`);
    }

    settings = {
      host: env.POSTGRES_HOST ?? env.PGHOST ?? DEFAULT_HOST,
      port: Number(env.POSTGRES_PORT ?? env.PGPORT ?? DEFAULT_PORT),
      user: user!,
      password: password!,
      database: env.POSTGRES_DB ?? env.PGDATABASE ?? user!,
    };
  }

  if (!LOCAL_HOSTS.has(settings.host)) {
    throw new Error('The sender database must be on the local machine (127.0.0.1).');
  }

  // The container publishes 5432 on host port 55440; an in-container port in the file is not usable here.
  if (settings.port === 5432) settings.port = DEFAULT_PORT;

  return settings;
};
