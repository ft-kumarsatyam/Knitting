import type { ConnectionSettings } from '../db/env-file.ts';
import { acquireProcessLock, type ProcessLock } from '../db/process-lock.ts';
import type { Logger } from './logger.ts';
import type { SenderService } from './service.ts';

export class AlreadyRunningError extends Error {
  constructor() {
    super('Another knitting-sender is already running on this database. Stop it before starting a new one.');
  }
}

/**
 * Start-up order that keeps recovery safe: take the process lock first, then
 * turn interrupted `sending` messages into `unknown`. Without the lock a second
 * `npm start` could mark a send that is still in flight as interrupted.
 */
export const prepareStart = async (deps: {
  settings: ConnectionSettings;
  service: SenderService;
  logger: Logger;
  onLockLost?: (error: Error) => void;
}): Promise<{ lock: ProcessLock; recovered: number }> => {
  const lock = await acquireProcessLock(deps.settings, deps.onLockLost);

  if (!lock) throw new AlreadyRunningError();

  try {
    const recovered = await deps.service.recoverInterruptedSends();

    if (recovered > 0) {
      deps.logger.warn('interrupted sends marked unknown; check Gmail Sent before resolving', { count: recovered });
    }

    return { lock, recovered };
  } catch (error) {
    await lock.release();
    throw error;
  }
};
