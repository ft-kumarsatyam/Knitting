// Child process for the Ctrl+C test (T10): a sender on the TEST database wired
// exactly as src/main.ts wires its stop signals. Prints its port, then waits.
import { silentLogger, type Logger } from '../../src/core/logger.ts';
import { SenderService } from '../../src/core/service.ts';
import { prepareStart } from '../../src/core/startup.ts';
import { MemoryCrm } from '../../src/crm/memory-crm.ts';
import type { ConnectionSettings } from '../../src/db/env-file.ts';
import { createPool } from '../../src/db/pool.ts';
import { FakeGmail } from '../../src/gmail/fake-gmail.ts';
import { buildApp } from '../../src/http/app.ts';
import { handleStopSignals, shutdown } from '../../src/http/shutdown.ts';

const settings = JSON.parse(process.env.STOP_DB!) as ConnectionSettings;

if (!settings.database.endsWith('_test')) throw new Error('The stop test must use the test database.');

const logger: Logger = process.env.STOP_VERBOSE ? (await import('../../src/core/logger.ts')).consoleLogger : silentLogger;
const db = createPool(settings, 4);
const service = new SenderService({
  db,
  crm: new MemoryCrm(),
  gmail: new FakeGmail({ fromAddress: 'owner@knitting.test' }),
  clock: () => new Date(),
  fromAddress: 'owner@knitting.test',
  gmailTimeoutMs: 20_000,
  logger,
});
const started = await prepareStart({ settings, service, logger });
const app = await buildApp({
  service,
  db,
  clock: () => new Date(),
  logger,
  settings: { allowedHosts: ['127.0.0.1'], cookieSecure: false, crmPublicUrl: 'http://localhost:2020', fakeOutboxPath: '' },
});

await app.listen({ host: '127.0.0.1', port: 0 });
app.server.on('connection', () => process.stdout.write('ACCEPTED\n'));

handleStopSignals({ service, logger, stop: () => shutdown({ app, service, lock: started.lock, db, logger }) });

const address = app.server.address();
process.stdout.write(`PORT ${typeof address === 'object' && address ? address.port : 0}\n`);
