// Part B review L6: the process always exits. A close that hangs is cut off by a hard timer, and an
// unexpected error tries to close the run before it exits non-zero.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createShutdown, HARD_EXIT_MS } from '../src/shutdown.ts';

const harness = (close: () => Promise<void>) => {
  const exits: number[] = [];
  const said: string[] = [];
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  const shutdown = createShutdown({
    close,
    exit: (code) => {
      exits.push(code);
    },
    say: (message) => said.push(message),
    setTimer: (fn, ms) => {
      const timer = { fn, ms, cleared: false };

      timers.push(timer);

      return timer;
    },
    clearTimer: (timer) => {
      (timer as { cleared: boolean }).cleared = true;
    },
  });

  return { shutdown, exits, said, timers };
};

const tick = () => new Promise((resolve) => setImmediate(resolve));

describe('shutting down', () => {
  it('the hard limit is 15 seconds', () => {
    assert.equal(HARD_EXIT_MS, 15_000);
  });

  it('closes the run and exits 0 when the client closes stdin', async () => {
    let closed = 0;
    const { shutdown, exits, timers } = harness(async () => {
      closed += 1;
    });

    await shutdown.stop();

    assert.equal(closed, 1);
    assert.deepEqual(exits, [0]);
    assert.equal(timers.length, 1);
    assert.equal(timers[0]!.ms, HARD_EXIT_MS);
    assert.equal(timers[0]!.cleared, true);
  });

  it('exits non-zero when the close hangs and the hard timer fires', async () => {
    const { shutdown, exits, said, timers } = harness(() => new Promise<void>(() => undefined));
    const done = shutdown.stop();

    await tick();
    assert.deepEqual(exits, []);

    timers[0]!.fn();
    assert.deepEqual(exits, [1]);
    assert.match(said.join('\n'), /did not finish within 15 seconds/);
    // The hung close never settles; the process has already gone.
    void done;
  });

  it('does not close twice, and a second signal does not start another timer', async () => {
    let closed = 0;
    const { shutdown, timers } = harness(async () => {
      closed += 1;
    });

    await Promise.all([shutdown.stop(), shutdown.stop(), shutdown.stop()]);
    assert.equal(closed, 1);
    assert.equal(timers.length, 1);
  });

  it('exits 0 even when the close fails, and says so', async () => {
    const { shutdown, exits, said } = harness(async () => {
      throw new Error('the CRM did not answer');
    });

    await shutdown.stop();
    assert.deepEqual(exits, [0]);
    assert.match(said.join('\n'), /could not close the run/);
  });
});

describe('an unexpected error', () => {
  it('tries to close the run, then exits 1', async () => {
    let closed = 0;
    const { shutdown, exits, said } = harness(async () => {
      closed += 1;
    });

    await shutdown.fail('stopped on an unexpected error: boom');

    assert.equal(closed, 1);
    assert.deepEqual(exits, [1]);
    assert.match(said.join('\n'), /unexpected error: boom/);
  });

  it('exits 1 after the hard limit when the close hangs', async () => {
    const { shutdown, exits, timers } = harness(() => new Promise<void>(() => undefined));

    void shutdown.fail('x');
    await tick();
    assert.deepEqual(exits, []);
    timers[0]!.fn();
    assert.deepEqual(exits, [1]);
  });

  it('exits 1 at once when it happens while already shutting down', async () => {
    const { shutdown, exits } = harness(() => new Promise<void>(() => undefined));

    void shutdown.stop();
    await tick();
    void shutdown.fail('second problem');
    await tick();
    assert.deepEqual(exits, [1]);
  });

  it('exits 1 when the close itself throws', async () => {
    const { shutdown, exits } = harness(async () => {
      throw new Error('no');
    });

    await shutdown.fail('x');
    assert.deepEqual(exits, [1]);
  });
});

describe('main.ts uses it', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');

  it('wires the signals, stdin end and both error handlers to it', () => {
    assert.match(main, /createShutdown/);
    assert.match(main, /process\.on\('uncaughtException'/);
    assert.match(main, /process\.on\('unhandledRejection'/);
    assert.match(main, /shutdown\.fail/);
    assert.match(main, /shutdown\.stop/);
  });
});
