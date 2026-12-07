import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';

import type { Logger } from '../../src/core/logger.ts';
import type { SenderService } from '../../src/core/service.ts';
import { handleStopSignals } from '../../src/http/shutdown.ts';

// T10: one Ctrl+C stops cleanly; a second one exits at once and names any send still running.
// T16: the same signal repeated within milliseconds (npm start) is still one press.

const setup = (inFlight: string[]) => {
  const signals = new EventEmitter();
  let nowMs = 1_000_000;
  const exits: number[] = [];
  const logged: { level: string; fields: Record<string, unknown> }[] = [];
  const logger: Logger = {
    info: (_m, fields = {}) => logged.push({ level: 'info', fields }),
    warn: (_m, fields = {}) => logged.push({ level: 'warn', fields }),
    error: (_m, fields = {}) => logged.push({ level: 'error', fields }),
  };
  let stops = 0;
  let finishStop: () => void = () => undefined;
  const service = { inFlightSends: () => inFlight } as unknown as SenderService;

  handleStopSignals({
    service,
    logger,
    signals,
    exit: (code) => exits.push(code),
    now: () => nowMs,
    stop: () => {
      stops += 1;
      return new Promise<void>((resolve) => {
        finishStop = resolve;
      });
    },
  });

  return {
    signals,
    exits,
    logged,
    stops: () => stops,
    finishStop: () => finishStop(),
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
};

describe('stop signals (T10)', () => {
  it('runs stop once for SIGINT and exits 0 when it finishes', async () => {
    const t = setup([]);

    t.signals.emit('SIGINT', 'SIGINT');
    expect(t.stops()).toBe(1);
    expect(t.exits).toEqual([]);

    t.finishStop();
    await new Promise((r) => setImmediate(r));
    expect(t.exits).toEqual([0]);
  });

  it('exits 1 at once on a second signal and logs the sends still running', () => {
    const t = setup(['m-1']);

    t.signals.emit('SIGINT', 'SIGINT');
    t.signals.emit('SIGTERM', 'SIGTERM');

    expect(t.stops()).toBe(1);
    expect(t.exits).toEqual([1]);
    expect(t.logged.some((line) => line.level === 'error' && JSON.stringify(line.fields).includes('m-1'))).toBe(true);
  });

  // T16: under `npm start` one Ctrl+C arrives twice (the terminal signals the process group and npm forwards it).
  it('treats the same signal repeated at once as one press: keeps waiting for the in-flight send, then exits 0', async () => {
    const t = setup(['m-1']);

    t.signals.emit('SIGINT', 'SIGINT');
    t.advance(5);
    t.signals.emit('SIGINT', 'SIGINT');

    expect(t.stops()).toBe(1);
    expect(t.exits).toEqual([]);
    expect(t.logged.some((line) => line.level === 'error')).toBe(false);

    t.finishStop();
    await new Promise((r) => setImmediate(r));
    expect(t.exits).toEqual([0]);
  });

  it('a real second Ctrl+C, pressed after the repeat window, still exits 1 at once', () => {
    const t = setup(['m-1']);

    t.signals.emit('SIGINT', 'SIGINT');
    t.advance(5);
    t.signals.emit('SIGINT', 'SIGINT');
    t.advance(1_000);
    t.signals.emit('SIGINT', 'SIGINT');

    expect(t.stops()).toBe(1);
    expect(t.exits).toEqual([1]);
    expect(t.logged.some((line) => line.level === 'error' && JSON.stringify(line.fields).includes('m-1'))).toBe(true);
  });
});
