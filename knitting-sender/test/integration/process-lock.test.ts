import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';

import { prepareStart } from '../../src/core/startup.ts';
import { silentLogger } from '../../src/core/logger.ts';
import { acquireProcessLock } from '../../src/db/process-lock.ts';
import { createHarness, key, OWNER, type Harness } from '../helpers/harness.ts';

// G2 M3: a second `npm start` must not run recovery while the first is sending.

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});

afterAll(() => h.close());

beforeEach(() => h.reset());

const settings = () => inject('db').app;

describe('one sender process per database', () => {
  it('a second process cannot take the lock until the first releases it', async () => {
    const first = await acquireProcessLock(settings());
    expect(first).not.toBeNull();

    expect(await acquireProcessLock(settings())).toBeNull();

    await first!.release();
    const again = await acquireProcessLock(settings());
    expect(again).not.toBeNull();
    await again!.release();
  });

  it('start-up refuses before recovery when another sender holds the lock; the in-flight send stays sending', async () => {
    await h.enableSending();
    const { message } = await h.approved();
    let startupError: unknown;
    h.hooks.afterReserve = async () => {
      startupError = await prepareStart({ settings: settings(), service: h.makeService(), logger: silentLogger }).catch((error) => error);
      expect(await h.status(message.id)).toBe('sending');
    };
    const running = await prepareStart({ settings: settings(), service: h.service, logger: silentLogger });

    try {
      expect(await h.service.send(message.id, key(), OWNER)).toMatchObject({ result: 'sent' });
    } finally {
      await running.lock.release();
    }

    expect(startupError).toBeInstanceOf(Error);
    expect((startupError as Error).message).toMatch(/already running/);
    expect(await h.auditActions(message.id)).not.toContain('send.recovered_unknown');
  });

  it('start-up with the lock free recovers interrupted sends and keeps holding the lock', async () => {
    await h.enableSending();
    const { message } = await h.approved();
    h.hooks.afterReserve = async () => {
      throw new Error('simulated crash');
    };
    await expect(h.service.send(message.id, key(), OWNER)).rejects.toThrow('simulated crash');

    const started = await prepareStart({ settings: settings(), service: h.makeService(), logger: silentLogger });

    try {
      expect(started.recovered).toBe(1);
      expect(await h.status(message.id)).toBe('unknown');
      expect(await acquireProcessLock(settings())).toBeNull();
    } finally {
      await started.lock.release();
    }
  });

  it('reports a lost lock connection so the process can stop', async () => {
    let lost: Error | null = null;
    const lock = await acquireProcessLock(settings(), (error) => {
      lost = error;
    });
    expect(lock).not.toBeNull();

    await h.admin.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'knitting-sender-lock' AND datname = current_database()",
    );
    await expect.poll(() => lost, { timeout: 5000 }).toBeInstanceOf(Error);

    const next = await acquireProcessLock(settings());
    expect(next).not.toBeNull();
    await next!.release();
    await lock!.release();
  });
});
