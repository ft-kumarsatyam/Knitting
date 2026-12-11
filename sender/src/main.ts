// `npm start`: the approval page and sender on http://127.0.0.1:3100 (this machine only).
import { loadConfig } from './config.ts';
import { systemClock } from './core/clock.ts';
import { consoleLogger } from './core/logger.ts';
import { SenderService } from './core/service.ts';
import { AlreadyRunningError, prepareStart } from './core/startup.ts';
import { FileCrm } from './crm/file-crm.ts';
import { TwentyCrm } from './crm/twenty-crm.ts';
import type { CrmClient } from './crm/types.ts';
import { SecretBox } from './crypto/secret-box.ts';
import { createPool } from './db/pool.ts';
import { DbCredentialStore } from './gmail/credential-store.ts';
import { FakeGmail } from './gmail/fake-gmail.ts';
import { GoogleGmail } from './gmail/google-gmail.ts';
import type { GmailSender } from './gmail/types.ts';
import { buildApp, type AppSettings } from './http/app.ts';
import { handleStopSignals, shutdown } from './http/shutdown.ts';

const config = loadConfig();
const logger = consoleLogger;
const db = createPool(config.db, 10, (error) => {
  // An idle connection was dropped (for example a database restart). The pool opens a new one when needed.
  logger.warn('database connection dropped; it will reconnect on the next request', { error: error.message });
});
const box = new SecretBox(config.encryptionKey);
const store = new DbCredentialStore(db, box);

const crm: CrmClient =
  config.crm.mode === 'twenty' ? new TwentyCrm({ baseUrl: config.crm.url, apiKey: config.crm.apiKey }) : new FileCrm(config.crm.file);

const gmail: GmailSender =
  config.gmail.mode === 'google'
    ? new GoogleGmail({ clientId: config.gmail.clientId, clientSecret: config.gmail.clientSecret, store })
    : new FakeGmail({ fromAddress: config.fromAddress, outboxFile: config.gmail.outboxFile });

const service = new SenderService({
  db,
  crm,
  gmail,
  clock: systemClock,
  fromAddress: config.fromAddress,
  gmailTimeoutMs: config.gmailTimeoutMs,
  logger,
});

// One sender per database: take the process lock (held until exit), then turn
// anything left in `sending` by a crash into `unknown`, keeping its reservation.
const started = await prepareStart({
  settings: config.db,
  service,
  logger,
  onLockLost: (error) => {
    logger.error('lost the process lock connection; stopping so a second sender cannot overlap', { error: error.message });
    process.exit(1);
  },
}).catch(async (error: Error) => {
  logger.error(error instanceof AlreadyRunningError ? error.message : 'start-up failed', { error: error.message });
  await db.end();
  process.exit(1);
});

const settings: AppSettings = {
  allowedHosts: config.allowedHosts,
  cookieSecure: config.cookieSecure,
  frameAncestor: config.frameAncestor,
  resumeFolder: config.resumeFolder,
  crmPublicUrl: config.crmPublicUrl,
  fakeOutboxPath: config.gmail.mode === 'fake' ? config.gmail.outboxFile : '',
  ...(config.gmail.mode === 'google'
    ? {
        oauth: {
          store,
          config: {
            clientId: config.gmail.clientId,
            clientSecret: config.gmail.clientSecret,
            redirectUri: config.gmail.redirectUri,
            expectedEmail: config.fromAddress,
          },
        },
      }
    : {}),
};

const app = await buildApp({ service, db, clock: systemClock, logger, settings });

// Copy status to the CRM in the background. Never changes the sender's record.
const sync = setInterval(() => {
  service.syncCrm().catch((error: Error) => logger.warn('crm write-back failed', { error: error.message }));
}, 15_000);

await app.listen({ host: config.host, port: config.port });
logger.info('knitting-sender listening', {
  url: `http://${config.host}:${config.port}`,
  crm: crm.kind,
  framedBy: config.frameAncestor ?? 'nobody (framing refused)',
  gmail: gmail.kind === 'fake' ? 'fake (test mode)' : 'google',
});

// Ctrl+C stops within a few seconds even with a browser connected (T10). A send already
// waiting on Gmail gets a short grace period, then is recorded as unknown, never dropped.
handleStopSignals({
  service,
  logger,
  stop: async () => {
    clearInterval(sync);
    await shutdown({ app, service, lock: started.lock, db, logger });
  },
});
