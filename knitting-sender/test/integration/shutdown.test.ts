import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { connect, createServer, type Socket } from 'node:net';
import { resolve } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';

import { hashPassword } from '../../src/auth/password.ts';
import { silentLogger, type Logger } from '../../src/core/logger.ts';
import { SenderService } from '../../src/core/service.ts';
import type { Db } from '../../src/db/pool.ts';
import { acquireProcessLock, type ProcessLock } from '../../src/db/process-lock.ts';
import { buildApp } from '../../src/http/app.ts';
import { shutdown } from '../../src/http/shutdown.ts';
import { appPool } from '../helpers/db.ts';
import { createHarness, FROM, key, OWNER, type Harness } from '../helpers/harness.ts';

// T10: Ctrl+C must stop the sender within a few seconds even while a socket is
// connected, release the process lock, and never drop an in-flight Gmail send silently.

const PASSWORD = 'correct horse battery staple';

let h: Harness;
let passwordHash: string;

beforeAll(async () => {
  h = await createHarness();
  passwordHash = await hashPassword(PASSWORD);
});

afterAll(() => h.close());

beforeEach(() => h.reset());

// Senders a failed test left running: force them down so the next test gets the lock.
const running: { app: FastifyInstance; lock: ProcessLock; db: Db }[] = [];

afterEach(async () => {
  for (const sender of running.splice(0)) {
    sender.app.server.closeAllConnections();
    await sender.app.close().catch(() => undefined);
    await sender.lock.release();
    await sender.db.end().catch(() => undefined);
  }
});

type Logged = { level: string; message: string; fields: Record<string, unknown> };

const recordingLogger = (): Logger & { lines: Logged[] } => {
  const lines: Logged[] = [];

  return {
    lines,
    info: (message, fields = {}) => lines.push({ level: 'info', message, fields }),
    warn: (message, fields = {}) => lines.push({ level: 'warn', message, fields }),
    error: (message, fields = {}) => lines.push({ level: 'error', message, fields }),
  };
};

const freePort = async (): Promise<number> => {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  server.close();
  await once(server, 'close');

  return port;
};

/** A running sender of its own (own pool, own lock) on the test database, sharing the harness CRM and fake Gmail. */
const startSender = async (
  options: { gmailTimeoutMs?: number; logger?: Logger; hooks?: { afterReserve?: (messageId: string) => Promise<void> } } = {},
) => {
  const db: Db = appPool(5);
  const logger = options.logger ?? silentLogger;
  const service = new SenderService({
    db,
    crm: h.crm,
    gmail: h.gmail,
    clock: () => h.clock.now,
    fromAddress: FROM,
    gmailTimeoutMs: options.gmailTimeoutMs ?? 300,
    logger,
    hooks: options.hooks,
  });
  const lock = (await acquireProcessLock(inject('db').app)) as ProcessLock;
  expect(lock).not.toBeNull();
  const port = await freePort();
  const host = `127.0.0.1:${port}`;
  const app: FastifyInstance = await buildApp({
    service,
    db,
    clock: () => h.clock.now,
    logger,
    settings: { allowedHosts: [host], cookieSecure: false, crmPublicUrl: 'http://localhost:2020', fakeOutboxPath: '' },
  });
  await app.listen({ host: '127.0.0.1', port });
  running.push({ app, lock, db });

  return { db, service, lock, app, port, host, logger };
};

/** A TCP connection that sends nothing, as a browser's spare connection does. Resolves once the server has accepted it. */
const openSilentSocket = async (port: number, server?: Server): Promise<{ socket: Socket; closed: Promise<unknown> }> => {
  const accepted = server ? once(server, 'connection') : Promise.resolve();
  const socket = connect(port, '127.0.0.1');
  const closed = new Promise((resolveClosed) => socket.once('close', resolveClosed));
  socket.on('error', () => undefined);
  await once(socket, 'connect');
  await accepted;

  return { socket, closed };
};

const lockIsFree = async (): Promise<boolean> => {
  const again = await acquireProcessLock(inject('db').app);

  if (!again) return false;
  await again.release();

  return true;
};

const timed = async <T>(work: Promise<T>): Promise<{ value: T; ms: number }> => {
  const start = Date.now();
  const value = await work;

  return { value, ms: Date.now() - start };
};

/** Fails instead of hanging the whole run when shutdown never returns. */
const within = <T>(ms: number, work: Promise<T>): Promise<T> =>
  Promise.race([work, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`did not finish within ${ms} ms`)), ms))]);

const waitForStatus = async (messageId: string, status: string): Promise<void> => {
  for (let i = 0; i < 100; i += 1) {
    if ((await h.status(messageId)) === status) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`message never reached ${status}`);
};

describe('stopping the sender (T10)', () => {
  it('stops within a few seconds while a socket that sent nothing is connected, and frees the process lock', async () => {
    const sender = await startSender();
    const { closed } = await openSilentSocket(sender.port, sender.app.server);

    const { ms } = await timed(within(5_000, shutdown({ ...sender })));

    expect(ms).toBeLessThan(3_000);
    await within(1_000, closed);
    expect(await lockIsFree()).toBe(true);
  });

  it('waits for a send that Gmail answers within the grace period, records it, then stops', async () => {
    await h.enableSending();
    const sender = await startSender({ gmailTimeoutMs: 5_000 });
    const { message } = await h.approved();
    h.gmail.delayMs = 400;
    const sending = sender.service.send(message.id, key(), OWNER);
    await waitForStatus(message.id, 'sending');

    const result = await within(5_000, shutdown({ ...sender, graceMs: 3_000 }));

    expect(await sending).toMatchObject({ result: 'sent' });
    expect(result).toEqual({ interrupted: [], unsaved: [] });
    expect(await h.status(message.id)).toBe('sent');
    expect(h.gmail.calls).toBe(1);
    expect(await lockIsFree()).toBe(true);
  });

  it('records a send still waiting on Gmail after the grace period as unknown, logs it, and never retries it', async () => {
    await h.enableSending();
    const logger = recordingLogger();
    const sender = await startSender({ gmailTimeoutMs: 60_000, logger });
    const { message } = await h.approved();
    h.gmail.mode = 'timeout';
    const sending = sender.service.send(message.id, key(), OWNER);
    await waitForStatus(message.id, 'sending');

    const { value: result, ms } = await timed(within(5_000, shutdown({ ...sender, graceMs: 300 })));

    expect(ms).toBeLessThan(3_000);
    expect(result).toEqual({ interrupted: [message.id], unsaved: [] });
    expect(await sending).toMatchObject({ result: 'unknown', code: 'stopped' });
    expect(await h.status(message.id)).toBe('unknown');
    expect(await h.reservations(message.id)).toMatchObject([{ state: 'unknown' }]);
    expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 1 });
    expect(await h.auditActions(message.id)).toContain('send.unknown');
    expect(h.gmail.calls).toBe(1);
    expect(logger.lines.some((line) => line.level !== 'info' && JSON.stringify(line.fields).includes(message.id))).toBe(true);
    expect(await lockIsFree()).toBe(true);
  });

  it('interrupts a send reserved just before stop began that had not reached Gmail when the grace period ended', async () => {
    await h.enableSending();
    const logger = recordingLogger();
    let reachedReservation!: () => void;
    const reserved = new Promise<void>((resolveReserved) => (reachedReservation = resolveReserved));
    let letItContinue!: () => void;
    const held = new Promise<void>((resolveHeld) => (letItContinue = resolveHeld));
    // The reservation commits before stop begins; the send is then held until after the grace period.
    const sender = await startSender({
      gmailTimeoutMs: 60_000,
      logger,
      hooks: {
        afterReserve: async () => {
          reachedReservation();
          await held;
        },
      },
    });
    const { message } = await h.approved();
    h.gmail.mode = 'timeout';
    const sending = sender.service.send(message.id, key(), OWNER);
    await reserved;

    const stopping = within(6_000, shutdown({ ...sender, graceMs: 200, finishMs: 2_000 }));
    // Let the held send carry on only after the grace period ended and waits were interrupted.
    setTimeout(letItContinue, 400);
    const { value: result, ms } = await timed(stopping);

    expect(ms).toBeLessThan(3_000);
    expect(result).toEqual({ interrupted: [message.id], unsaved: [] });
    expect(await sending).toMatchObject({ result: 'unknown', code: 'stopped' });
    expect(h.gmail.calls).toBe(0);
    expect(await h.status(message.id)).toBe('unknown');
    expect(await h.reservations(message.id)).toMatchObject([{ state: 'unknown' }]);
    expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 1 });
    expect((await h.service.getMessage(message.id)).resultDetail).toContain('before Gmail was asked');
    expect(logger.lines.some((line) => line.level !== 'info' && JSON.stringify(line.fields).includes(message.id))).toBe(true);
    expect(await lockIsFree()).toBe(true);
  });

  it('refuses a send asked for once stopping has begun, before anything is reserved', async () => {
    await h.enableSending();
    const sender = await startSender();
    const { message } = await h.approved();

    sender.service.beginStop();

    expect(await sender.service.send(message.id, key(), OWNER)).toEqual({ result: 'blocked', reason: 'stopping' });
    expect(await h.reservations(message.id)).toEqual([]);
    expect(await h.status(message.id)).toBe('approved');
    expect(h.gmail.calls).toBe(0);
    await shutdown({ ...sender });
  });

  it('answers the browser that pressed Send before closing its connection', async () => {
    await h.enableSending();
    await h.admin.query("INSERT INTO owner_account (login, password_hash) VALUES ('owner', $1)", [passwordHash]);
    const sender = await startSender({ gmailTimeoutMs: 5_000 });
    const base = `http://${sender.host}`;
    const field = (body: string, name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(body)![1]!;
    const cookie = (res: Response, name: string) => res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))!.split(';')[0]!;
    const form = (values: Record<string, string>) => ({
      method: 'POST',
      redirect: 'manual' as const,
      headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(values).toString(),
    });

    const loginPage = await fetch(`${base}/login`);
    const loginHtml = await loginPage.text();
    const loggedIn = await fetch(`${base}/login`, {
      ...form({ password: PASSWORD, login_csrf: field(loginHtml, 'login_csrf'), next: '/' }),
      headers: { ...form({}).headers, cookie: cookie(loginPage, 'knitting_sender_login') },
    });
    const session = cookie(loggedIn, 'knitting_sender_session');
    const { message } = await h.approved();
    const confirm = await (await fetch(`${base}/messages/${message.id}/send`, { headers: { cookie: session } })).text();
    h.gmail.delayMs = 500;
    // The owner reads the page before pressing (review finding M3: a press within 1.5 seconds is ignored).
    h.clock.now = new Date(h.clock.now.getTime() + 2_000);

    const pressed = fetch(`${base}/messages/${message.id}/send`, {
      ...form({
        csrf: field(confirm, 'csrf'),
        approvalId: field(confirm, 'approvalId'),
        contentHash: field(confirm, 'contentHash'),
        idempotencyKey: field(confirm, 'idempotencyKey'),
        shown: field(confirm, 'shown'),
      }),
      headers: { ...form({}).headers, cookie: session },
    });
    await waitForStatus(message.id, 'sending');
    const stopping = within(5_000, shutdown({ ...sender, graceMs: 3_000 }));

    const answer = await pressed;
    expect(answer.status).toBe(303);
    await stopping;
    expect(await h.status(message.id)).toBe('sent');
  });
});

describe('Ctrl+C on a running sender process (T10)', () => {
  const startChild = async () => {
    const child = spawn(process.execPath, [resolve(import.meta.dirname, '../helpers/stop-child.ts')], {
      env: { ...process.env, STOP_DB: JSON.stringify(inject('db').app) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const state = { output: '' };

    try {
      const port = await within(
        15_000,
        new Promise<number>((resolvePort, reject) => {
          child.stdout!.on('data', (chunk: Buffer) => {
            state.output += chunk.toString();
            const match = /PORT (\d+)/.exec(state.output);
            if (match) resolvePort(Number(match[1]));
          });
          child.once('exit', (code) => reject(new Error(`child exited early with ${code}`)));
        }),
      );

      return { child, port, state };
    } catch (error) {
      child.kill('SIGKILL');
      throw error;
    }
  };

  // T16: `npm start` delivers one Ctrl+C twice (process group + npm forwarding). That is one press, not a forced exit.
  it('treats SIGINT delivered twice back to back as one press and stops cleanly with exit 0', async () => {
    const { child } = await startChild();

    try {
      const exited = once(child, 'exit');

      child.kill('SIGINT');
      child.kill('SIGINT');
      const [code] = await within(8_000, exited);

      expect(code).toBe(0);
      expect(await lockIsFree()).toBe(true);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
  });

  it('exits within a few seconds after SIGINT while a silent socket is connected', async () => {
    const { child, port, state } = await startChild();

    try {
      const { closed } = await openSilentSocket(port);
      await within(
        5_000,
        new Promise<void>((accepted) => {
          const check = () => (state.output.includes('ACCEPTED') ? accepted() : setTimeout(check, 10));
          check();
        }),
      );
      const exited = once(child, 'exit');

      child.kill('SIGINT');
      const { value, ms } = await timed(within(8_000, exited));

      expect(value[0]).toBe(0);
      expect(ms).toBeLessThan(5_000);
      await within(1_000, closed);
      expect(await lockIsFree()).toBe(true);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
  });
});
