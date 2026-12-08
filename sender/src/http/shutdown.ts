import type { FastifyInstance } from 'fastify';

import type { Logger } from '../core/logger.ts';
import type { SenderService } from '../core/service.ts';
import type { Db } from '../db/pool.ts';
import type { ProcessLock } from '../db/process-lock.ts';

export type ShutdownDeps = {
  app: FastifyInstance;
  service: SenderService;
  lock: ProcessLock;
  db: Db;
  logger: Logger;
  /** How long a send already waiting on Gmail may keep waiting for the answer. Then it is recorded as `unknown`. */
  graceMs?: number;
  /** Time to save those results and let their pages reach the browser. */
  finishMs?: number;
};

export type ShutdownResult = {
  /** Sends that were waiting on Gmail when the grace period ended; recorded as `unknown` (code `stopped`). */
  interrupted: string[];
  /** Sends whose result could not be saved in time; they stay `sending` and the next start makes them `unknown`. */
  unsaved: string[];
};

export const STOP_GRACE_MS = 5_000;
const FINISH_MS = 2_000;
/** Lets responses that are already written reach the browser before every socket is closed. */
const FLUSH_MS = 250;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Stops the sender in a few seconds (T10).
 *
 * 1. No new reservation is made, the server stops listening and idle keep-alive sockets close.
 * 2. A send already talking to Gmail gets up to `graceMs` for its answer. After that the
 *    sender stops waiting: the message becomes `unknown`, keeps its reservation, is logged,
 *    and the owner checks Gmail Sent before resolving it. It is never retried.
 * 3. Every remaining socket is closed, including ones that never sent a request (a browser's
 *    spare connection), which `app.close()` alone waits on for over a minute.
 * 4. The process lock is released and the pool closed.
 */
export const shutdown = async (deps: ShutdownDeps): Promise<ShutdownResult> => {
  const { app, service, lock, db, logger } = deps;
  const graceMs = deps.graceMs ?? STOP_GRACE_MS;
  const finishMs = deps.finishMs ?? FINISH_MS;
  const result: ShutdownResult = { interrupted: [], unsaved: [] };

  service.beginStop();
  const closing = app.close();
  const waiting = service.inFlightSends();

  if (waiting.length > 0) {
    logger.warn('stopping: waiting for Gmail to answer sends in progress', { messageIds: waiting, seconds: graceMs / 1000 });
  }

  if (!(await service.waitForSends(graceMs))) {
    result.interrupted = service.interruptGmailWaits();

    if (result.interrupted.length > 0) {
      logger.warn('stopped before Gmail answered: marked unknown, never retried. Check Gmail Sent, then resolve each one on its review page', {
        messageIds: result.interrupted,
      });
    }

    if (!(await service.waitForSends(finishMs))) {
      result.unsaved = service.inFlightSends();
      logger.error('could not save these send results before stopping: they stay "sending" and become unknown on the next start', {
        messageIds: result.unsaved,
      });
    }
  }

  await Promise.race([closing, delay(FLUSH_MS)]);
  app.server.closeAllConnections();
  await closing;
  await lock.release();
  await db.end();

  return result;
};

/**
 * The same signal again within this long of the first is the same press, not a second one (T16).
 * Under `npm start` one Ctrl+C arrives twice a few milliseconds apart: the terminal signals the
 * whole process group and npm forwards its own copy. A person pressing again takes far longer.
 */
export const REPEAT_WINDOW_MS = 500;

/**
 * Ctrl+C (SIGINT) and SIGTERM run `stop` once, then exit. A second signal exits at once;
 * any send still running is logged, and the next start turns it into `unknown`. A copy of
 * the first signal arriving within `REPEAT_WINDOW_MS` is ignored, so the stop still waits
 * for a send already talking to Gmail.
 */
export const handleStopSignals = (options: {
  service: SenderService;
  logger: Logger;
  stop: () => Promise<unknown>;
  exit?: (code: number) => void;
  signals?: NodeJS.EventEmitter;
  now?: () => number;
}): void => {
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const signals = options.signals ?? process;
  const now = options.now ?? (() => performance.now());
  let first: { signal: string; at: number } | null = null;

  const onSignal = (signal: string) => {
    if (first) {
      if (signal === first.signal && now() - first.at < REPEAT_WINDOW_MS) {
        options.logger.info('same stop signal again at once: one press, still stopping', { signal });

        return;
      }


      const running = options.service.inFlightSends();
      options.logger.error('second stop signal: exiting now', {
        signal,
        ...(running.length > 0 ? { messageIds: running, note: 'these stay "sending" and become unknown on the next start' } : {}),
      });
      exit(1);

      return;
    }

    first = { signal, at: now() };
    options.logger.info('stopping knitting-sender', { signal });
    options.stop().then(
      () => exit(0),
      (error: Error) => {
        options.logger.error('stop failed; exiting', { error: error.message });
        exit(1);
      },
    );
  };

  signals.on('SIGINT', onSignal);
  signals.on('SIGTERM', onSignal);
};
