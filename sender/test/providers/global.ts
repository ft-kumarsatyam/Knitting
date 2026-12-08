import { randomBytes } from 'node:crypto';

import { connectAdmin, ensureDatabase, ensureLoginRole, loadAdminSettings, restrictDatabase } from '../../src/db/admin.ts';
import type { ConnectionSettings } from '../../src/db/env-file.ts';
import { migrate } from '../../src/db/migrate.ts';
import { PROVIDERS_GROUP, PROVIDERS_MIGRATIONS, PROVIDERS_TEST_DATABASE, PROVIDERS_TEST_ROLE } from '../../src/providers/paths.ts';

/** Rebuilds the providers test database. Never touches knitting_providers. */
export const setupProvidersDb = async (): Promise<{ admin: ConnectionSettings; app: ConnectionSettings }> => {
  const settings = loadAdminSettings();
  const password = randomBytes(18).toString('base64url');
  const server = await connectAdmin(settings);

  try {
    await ensureDatabase(server, PROVIDERS_TEST_DATABASE);
    await ensureLoginRole(server, PROVIDERS_TEST_ROLE, password, PROVIDERS_GROUP);
  } finally {
    await server.end();
  }

  const admin = await connectAdmin(settings, PROVIDERS_TEST_DATABASE);

  try {
    await restrictDatabase(admin, PROVIDERS_TEST_DATABASE, PROVIDERS_TEST_ROLE);
    await admin.query('DROP SCHEMA IF EXISTS providers CASCADE');
    await migrate(admin, PROVIDERS_MIGRATIONS, 'providers');
  } finally {
    await admin.end();
  }

  return {
    admin: { ...settings, database: PROVIDERS_TEST_DATABASE },
    app: { ...settings, user: PROVIDERS_TEST_ROLE, password, database: PROVIDERS_TEST_DATABASE },
  };
};
