import { resolve } from 'node:path';

import { SENDER_ROOT } from '../db/paths.ts';

/** Its own settings file, database, login and key: nothing here can reach the sender's data. */
export const PROVIDERS_ENV_FILE = resolve(SENDER_ROOT, '.env.providers');
export const PROVIDERS_MIGRATIONS = resolve(SENDER_ROOT, 'providers-migrations');
export const PROVIDERS_DATABASE = 'knitting_providers';
export const PROVIDERS_TEST_DATABASE = 'knitting_providers_test';
export const PROVIDERS_ROLE = 'knitting_providers_app';
export const PROVIDERS_TEST_ROLE = 'knitting_providers_app_test';
export const PROVIDERS_GROUP = 'knitting_providers_service';
