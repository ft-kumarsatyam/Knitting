import { isAbsolute, resolve } from 'node:path';

import { adminConnectionFromEnv, readEnvFile, type ConnectionSettings } from './db/env-file.ts';
import { ADMIN_ENV_FILE, APP_DATABASE, APP_DB_ROLE, LOCAL_ENV_FILE, SENDER_ROOT } from './db/paths.ts';
import { parseFrameAncestor } from './http/frame.ts';

/**
 * Settings come from sender/.env.local (git-ignored), overridden by the
 * process environment. Names are listed in README.md and docs/OWNER_TASKS.md.
 */
export type Config = {
  host: '127.0.0.1';
  port: number;
  allowedHosts: string[];
  cookieSecure: boolean;
  /** SENDER_FRAME_ANCESTOR: the one CRM origin that may show the sender inside its page, or null (never framed). */
  frameAncestor: string | null;
  fromAddress: string;
  /** RESUME_FOLDER: an absolute path to a folder of resume PDFs to pick from on the review page, or null (off). */
  resumeFolder: string | null;
  crm:
    | { mode: 'fake'; file: string }
    | { mode: 'twenty'; url: string; apiKey: string };
  crmPublicUrl: string;
  gmail:
    | { mode: 'fake'; outboxFile: string }
    | { mode: 'google'; clientId: string; clientSecret: string; redirectUri: string };
  gmailTimeoutMs: number;
  db: ConnectionSettings;
  encryptionKey: string;
};

const required = (env: Record<string, string | undefined>, name: string): string => {
  const value = env[name];

  if (!value) throw new Error(`Set ${name} in sender/.env.local (see README.md).`);

  return value;
};

/** GMAIL_TIMEOUT_SECONDS: a plain number of seconds from 1 to 120 (default 20). */
const gmailTimeoutMs = (raw: string | undefined): number => {
  if (raw === undefined) return 20_000;

  const seconds = /^\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;

  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 120) {
    throw new Error('GMAIL_TIMEOUT_SECONDS must be a number of seconds from 1 to 120.');
  }

  return Math.round(seconds * 1000);
};

/** RESUME_FOLDER: empty or unset is off. Anything else must be an absolute path, so it never depends on where the sender was started. */
export const resumeFolder = (raw: string | undefined): string | null => {
  const value = raw?.trim();

  if (!value) return null;
  if (!isAbsolute(value)) throw new Error('RESUME_FOLDER must be an absolute path, for example /Users/you/Desktop/Resumes (no ~).');

  return resolve(value);
};

export const loadConfig = (
  overrides: Record<string, string | undefined> = process.env,
  files: { local: string; admin: string } = { local: LOCAL_ENV_FILE, admin: ADMIN_ENV_FILE },
): Config => {
  const env: Record<string, string | undefined> = {
    ...readEnvFile(files.local),
    ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)),
  };
  const port = Number(env.SENDER_PORT ?? 3100);
  const adminEnv = readEnvFile(files.admin);
  const admin = Object.keys(adminEnv).length > 0 ? adminConnectionFromEnv(adminEnv) : { host: '127.0.0.1', port: 55440 };
  const crmMode = env.KNITTING_CRM_MODE ?? 'fake';
  const gmailMode = env.GMAIL_MODE ?? 'fake';

  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('SENDER_PORT must be a port number above 1023.');
  if (crmMode !== 'fake' && crmMode !== 'twenty') throw new Error('KNITTING_CRM_MODE must be fake or twenty.');
  if (gmailMode !== 'fake' && gmailMode !== 'google') throw new Error('GMAIL_MODE must be fake or google.');

  const fromAddress = gmailMode === 'google' ? required(env, 'SENDER_FROM_ADDRESS') : (env.SENDER_FROM_ADDRESS ?? 'you@your-domain.example');

  return {
    host: '127.0.0.1',
    port,
    allowedHosts: (env.SENDER_ALLOWED_HOSTS ?? `127.0.0.1:${port}`).split(',').map((h) => h.trim()).filter(Boolean),
    cookieSecure: env.SENDER_COOKIE_SECURE === 'true',
    frameAncestor: parseFrameAncestor(env.SENDER_FRAME_ANCESTOR),
    fromAddress: fromAddress.trim().toLowerCase(),
    resumeFolder: resumeFolder(env.RESUME_FOLDER),
    crm:
      crmMode === 'twenty'
        ? { mode: 'twenty', url: env.KNITTING_CRM_URL ?? 'http://localhost:2020', apiKey: required(env, 'KNITTING_CRM_API_KEY') }
        : { mode: 'fake', file: resolve(SENDER_ROOT, env.SENDER_FAKE_CRM_FILE ?? 'data/fake-crm.json') },
    crmPublicUrl: env.KNITTING_CRM_PUBLIC_URL ?? env.KNITTING_CRM_URL ?? 'http://localhost:2020',
    gmail:
      gmailMode === 'google'
        ? {
            mode: 'google',
            clientId: required(env, 'GOOGLE_OAUTH_CLIENT_ID'),
            clientSecret: required(env, 'GOOGLE_OAUTH_CLIENT_SECRET'),
            redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI ?? `http://127.0.0.1:${port}/oauth/google/callback`,
          }
        : { mode: 'fake', outboxFile: resolve(SENDER_ROOT, env.SENDER_FAKE_OUTBOX_FILE ?? 'data/fake-outbox.jsonl') },
    gmailTimeoutMs: gmailTimeoutMs(env.GMAIL_TIMEOUT_SECONDS),
    db: {
      host: admin.host,
      port: admin.port,
      user: APP_DB_ROLE,
      password: required(env, 'SENDER_DB_PASSWORD'),
      database: APP_DATABASE,
    },
    encryptionKey: required(env, 'SENDER_ENCRYPTION_KEY'),
  };
};
