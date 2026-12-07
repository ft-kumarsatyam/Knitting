import { resolve } from 'node:path';

/** The knitting-sender folder. */
export const SENDER_ROOT = resolve(import.meta.dirname, '../..');

/** Administrator credentials for the sender Postgres container (owned by devops; never printed). */
export const ADMIN_ENV_FILE = resolve(SENDER_ROOT, '../local/sender-db.env');

/** Generated secrets and owner settings for this service (git-ignored, mode 600). */
export const LOCAL_ENV_FILE = resolve(SENDER_ROOT, '.env.local');

export const MIGRATIONS_DIR = resolve(SENDER_ROOT, 'migrations');

export const APP_DATABASE = 'knitting_sender';
export const TEST_DATABASE = 'knitting_sender_test';
export const APP_DB_ROLE = 'knitting_sender_app';
export const TEST_DB_ROLE = 'knitting_sender_app_test';
export const SERVICE_GROUP_ROLE = 'knitting_sender_service';
