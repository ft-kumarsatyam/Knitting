// `npm run providers:setup`: database, limited login, secrets (.env.providers, mode 600) and
// migrations for Integrations & Providers. Safe to run again. Secrets are never printed.
import { randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync } from 'node:fs';

import { connectAdmin, ensureDatabase, ensureLoginRole, loadAdminSettings, restrictDatabase } from '../src/db/admin.ts';
import { readEnvFile } from '../src/db/env-file.ts';
import { migrate } from '../src/db/migrate.ts';
import {
  PROVIDERS_DATABASE, PROVIDERS_ENV_FILE, PROVIDERS_GROUP, PROVIDERS_MIGRATIONS, PROVIDERS_ROLE,
} from '../src/providers/paths.ts';

const main = async (): Promise<void> => {
  const settings = loadAdminSettings();
  const values = existsSync(PROVIDERS_ENV_FILE) ? readEnvFile(PROVIDERS_ENV_FILE) : {};
  const generate: Record<string, () => string> = {
    PROVIDERS_DB_PASSWORD: () => randomBytes(24).toString('base64url'),
    PROVIDERS_ENCRYPTION_KEY: () => randomBytes(32).toString('base64'),
    PROVIDERS_SERVICE_TOKEN: () => randomBytes(32).toString('base64url'),
  };

  for (const [name, make] of Object.entries(generate)) {
    if (values[name]) continue;
    values[name] = make();
    appendFileSync(PROVIDERS_ENV_FILE, `${name}=${values[name]}\n`, { mode: 0o600 });
  }

  chmodSync(PROVIDERS_ENV_FILE, 0o600);

  const server = await connectAdmin(settings);

  try {
    await ensureDatabase(server, PROVIDERS_DATABASE);
    await ensureLoginRole(server, PROVIDERS_ROLE, values.PROVIDERS_DB_PASSWORD!, PROVIDERS_GROUP);
  } finally {
    await server.end();
  }

  const database = await connectAdmin(settings, PROVIDERS_DATABASE);

  try {
    await restrictDatabase(database, PROVIDERS_DATABASE, PROVIDERS_ROLE);
    const applied = await migrate(database, PROVIDERS_MIGRATIONS, 'providers');
    console.log(applied.length ? `migrations applied: ${applied.join(', ')}` : 'migrations: up to date');
  } finally {
    await database.end();
  }

  console.log('Providers database ready. Next: npm run providers:set-password');
};

main().catch((error: Error) => {
  console.error(`providers:setup failed: ${error.message}`);
  process.exit(1);
});
