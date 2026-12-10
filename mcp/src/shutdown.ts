// Leaving the process (Part B review L6). The process must always end: a close that hangs (the CRM
// does not answer, the transport does not close) is cut off by a hard timer, and an unexpected error
// first tries, once, to close the session's run, then exits non-zero.

// How long closing may take, from the first signal to the exit.
export const HARD_EXIT_MS = 15_000;

export type ShutdownDeps = {
  // Closes the session's run and the connection. May fail or hang.
  close: () => Promise<void>;
  exit: (code: number) => void;
  say: (message: string) => void;
  // Injected so a test can fire the timer itself. The real one is unref'd so it never keeps the process alive.
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
  timeoutMs?: number;
};

export type Shutdown = {
  // The client closed stdin, or a signal came: close, exit 0.
  stop: () => Promise<void>;
  // An unexpected error: say it, try to close the run, exit 1.
  fail: (message: string) => Promise<void>;
};

export const createShutdown = ({
  close,
  exit,
  say,
  setTimer = (fn, ms) => {
    const timer = setTimeout(fn, ms);

    timer.unref?.();

    return timer;
  },
  clearTimer = (timer) => clearTimeout(timer as NodeJS.Timeout),
  timeoutMs = HARD_EXIT_MS,
}: ShutdownDeps): Shutdown => {
  let closing: Promise<void> | undefined;
  let exited = false;

  const leave = (code: number) => {
    if (exited) return;

    exited = true;
    exit(code);
  };

  // Starts closing once. The timer is started with the first signal and is the end of it: whatever the
  // close is doing, the process exits non-zero when it fires.
  const begin = (): Promise<void> => {
    if (closing) return closing;

    const timer = setTimer(() => {
      say(`[knitting-mcp] closing did not finish within ${timeoutMs / 1000} seconds, so the process is leaving now. The run may stay open until Knitting closes it.`);
      leave(1);
    }, timeoutMs);

    closing = close()
      .catch((error: unknown) => {
        say(`[knitting-mcp] could not close the run: ${error instanceof Error ? error.message : String(error)}`);

        return 'failed' as const;
      })
      .then((outcome) => {
        clearTimer(timer);

        return outcome;
      })
      .then(() => undefined);

    return closing;
  };

  return {
    stop: async () => {
      const failedAlready = Boolean(closing);

      await begin();

      // A second signal while closing waits for the same close; the first one exits.
      if (!failedAlready) leave(0);
    },
    fail: async (message) => {
      say(`[knitting-mcp] ${message}`);

      // Already on the way out (a second error, or an error while closing): leave now.
      if (closing) {
        leave(1);

        return;
      }

      await begin();
      leave(1);
    },
  };
};
