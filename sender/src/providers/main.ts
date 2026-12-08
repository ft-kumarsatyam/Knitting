// `npm run providers`: Integrations & Providers on http://127.0.0.1:3200 (this machine only).
import { adminConnectionFromEnv, readEnvFile } from '../db/env-file.ts';
import { ADMIN_ENV_FILE } from '../db/paths.ts';
import { systemClock } from '../core/clock.ts';
import { consoleLogger as logger } from '../core/logger.ts';
import { SecretBox } from '../crypto/secret-box.ts';
import { createPool } from '../db/pool.ts';
import { buildProvidersApp } from './app.ts';
import { PROVIDERS_DATABASE, PROVIDERS_ENV_FILE, PROVIDERS_ROLE } from './paths.ts';

const env: Record<string, string | undefined> = { ...readEnvFile(PROVIDERS_ENV_FILE), ...process.env };
const required = (name: string): string => {
  const value = env[name];

  if (!value) throw new Error(`${name} is missing. Run npm run providers:setup.`);

  return value;
};
const port = Number(env.PROVIDERS_PORT ?? 3200);
const adminEnv = readEnvFile(ADMIN_ENV_FILE);
const server = Object.keys(adminEnv).length > 0 ? adminConnectionFromEnv(adminEnv) : { host: '127.0.0.1', port: 55440 };
const db = createPool(
  { host: server.host, port: server.port, user: PROVIDERS_ROLE, password: required('PROVIDERS_DB_PASSWORD'), database: PROVIDERS_DATABASE },
  10,
  (error) => logger.warn('database connection dropped; it will reconnect', { error: error.message }),
  'providers',
);
const app = await buildProvidersApp({
  db,
  box: new SecretBox(required('PROVIDERS_ENCRYPTION_KEY')),
  clock: systemClock,
  logger,
  serviceToken: required('PROVIDERS_SERVICE_TOKEN'),
  allowedHosts: (env.PROVIDERS_ALLOWED_HOSTS ?? `127.0.0.1:${port}`).split(',').map((host) => host.trim()),
  cookieSecure: env.PROVIDERS_COOKIE_SECURE === 'true',
});

await app.listen({ host: '127.0.0.1', port });
logger.info('knitting-providers listening', { url: `http://127.0.0.1:${port}` });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => db.end()).then(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
