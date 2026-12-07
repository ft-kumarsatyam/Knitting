// Child process for the crash test: reserves a send, then kills itself with
// SIGKILL before Gmail is called. Nothing after the kill runs.
import { SenderService } from '../../src/core/service.ts';
import { silentLogger } from '../../src/core/logger.ts';
import { MemoryCrm } from '../../src/crm/memory-crm.ts';
import { createPool } from '../../src/db/pool.ts';
import { FakeGmail } from '../../src/gmail/fake-gmail.ts';

const db = createPool(JSON.parse(process.env.CRASH_DB!), 2);
const crm = new MemoryCrm([JSON.parse(process.env.CRASH_CRM_DRAFT!)]);
const gmail = new FakeGmail({ fromAddress: 'owner@knitting.test' });

const service = new SenderService({
  db,
  crm,
  gmail,
  clock: () => new Date('2026-03-15T06:00:00Z'),
  fromAddress: 'owner@knitting.test',
  gmailTimeoutMs: 300,
  logger: silentLogger,
  hooks: {
    afterReserve: async () => {
      process.kill(process.pid, 'SIGKILL');
      await new Promise(() => undefined);
    },
  },
});

await service.send(process.env.CRASH_MESSAGE_ID!, `crash-${Date.now()}`, 'owner');
