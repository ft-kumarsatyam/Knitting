import { randomBytes } from 'node:crypto';
import type { TestProject } from 'vitest/node';

import { connectAdmin, ensureDatabase, ensureLoginRole, loadAdminSettings, resetTestSchema } from '../../src/db/admin.ts';
import type { ConnectionSettings } from '../../src/db/env-file.ts';
import { TEST_DATABASE, TEST_DB_ROLE } from '../../src/db/paths.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    db: { admin: ConnectionSettings; app: ConnectionSettings };
  }
}

/** Rebuilds the separate test database (never knitting_sender) and a test-only login role. */
export default async function setup(project: TestProject): Promise<void> {
  const settings = loadAdminSettings();
  const server = await connectAdmin(settings);
  const appPassword = randomBytes(18).toString('base64url');

  try {
    await ensureDatabase(server, TEST_DATABASE);
    await ensureLoginRole(server, TEST_DB_ROLE, appPassword);
  } finally {
    await server.end();
  }

  const admin = await connectAdmin(settings, TEST_DATABASE);

  try {
    await resetTestSchema(admin);
  } finally {
    await admin.end();
  }

  project.provide('db', {
    admin: { ...settings, database: TEST_DATABASE },
    app: { ...settings, user: TEST_DB_ROLE, password: appPassword, database: TEST_DATABASE },
  });
}
