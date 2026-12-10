// Run lifecycle (docs/AGENT_CONTRACT.md section 4): who may run, cancel, and cleaning up a run
// that died. A run is written as QUEUED, takes its place only on a reading taken after its own
// record was written (as budget.ts does for money), and renews a lease as it works.
//
// Why that cannot let two runs both in: a run becomes RUNNING only if, on a reading taken after
// its own record exists, no other active run stands in its way. Of any two runs, the later
// writer's reading includes the earlier one's record, so at most one of them sees an empty way.
// When two see each other, the lowest id waits and looks again; the others give way and are
// cancelled. Giving way is always safe: the owner starts the run again.
import { DEFAULT_MAX_CONCURRENT, HARD_MAX_CONCURRENT, MAX_CONCURRENT_VARIABLE, readMaxConcurrent } from 'src/ai/agent/settings';
import { LEASE_MS, readRun, type RunState } from 'src/ai/agent/record';
import { guardAiClient, readAll } from 'src/ai/crm';
import { updateRecord, type CrmClient } from 'src/discovery/crm';
import { cleanLine } from 'src/discovery/text';

export { DEFAULT_MAX_CONCURRENT, HARD_MAX_CONCURRENT, MAX_CONCURRENT_VARIABLE, readMaxConcurrent };

// Told to the caller, not to the model: nothing was run.
export class RunRefused extends Error {}

const NO_LONGER_WAITING = 'This run was ended before it started (cancelled, or closed as stale), so it was not started.';
const CLAIM_CHECKS = 5;
const CLAIM_WAIT_MS = 300;

type Active = { id: string; state: RunState; source?: string; companyKey?: string; leaseUntil?: string; startedAt?: string; updatedAt?: string };

const readActive = async (client: CrmClient): Promise<Active[]> =>
  readAll(
    client,
    'agentRuns',
    { state: true, source: true, companyKey: true, leaseUntil: true, startedAt: true, updatedAt: true },
    { state: { in: ['QUEUED', 'RUNNING'] } },
  );

// A lease with no end counts as run out: a run written before leases existed cannot be alive.
const isLive = (run: Active, now: Date) => typeof run.leaseUntil === 'string' && run.leaseUntil > now.toISOString();

// An MCP session run (Part B) is long lived and holds no lease: the key that makes it cannot write
// one. It has run out when the CRM last changed it, by the server's own clock (updatedAt, which no
// API key can set), is longer ago than this. A session that goes on after that finishes it again.
export const MCP_IDLE_MS = 2 * 60 * 60_000;

// The longest an MCP session may stay open, counted from startedAt (L3). updatedAt is not enough on its
// own: a key can write it, and a session that keeps touching its own record would never be old.
export const MCP_MAX_AGE_MS = 24 * 60 * 60_000;

const lastSign = (run: Active) => String(run.updatedAt || run.startedAt || '');
// A time that cannot be read counts as old, as it does for a proposal: such a run cannot stay open for ever.
const hasRunOut = (run: Active, now: Date) =>
  run.source === 'MCP'
    ? !(Date.parse(lastSign(run)) >= now.getTime() - MCP_IDLE_MS) || !(Date.parse(String(run.startedAt ?? '')) >= now.getTime() - MCP_MAX_AGE_MS)
    : !isLive(run, now);

export const closeStaleRuns = async (client: CrmClient, now: Date): Promise<string[]> => {
  const stale = (await readActive(client)).filter((run) => hasRunOut(run, now));

  const closed: string[] = [];

  for (const run of stale) {
    // Read again just before writing: the run may have ended, been cancelled or renewed its lease
    // since the list was taken. The CRM has no compare and set; what is left is one request wide.
    const current = await readRun(client, run.id);

    if (!current || (current.state !== 'QUEUED' && current.state !== 'RUNNING') || !hasRunOut(current, now)) continue;

    await updateRecord(client, 'agentRun', run.id, {
      state: 'FAILED',
      note:
        run.source === 'MCP'
          ? `Failed: this session stopped reporting (nothing was recorded for ${MCP_IDLE_MS / 3_600_000} hours) or has been open longer than ${MCP_MAX_AGE_MS / 3_600_000} hours, so Knitting closed it. Start a new session if you still want it.`
          : `Failed: this run stopped reporting (its lease ran out after ${LEASE_MS / 60_000} minutes without a sign of life), so Knitting closed it. Nothing resumes by itself; start it again if you still want it.`,
      finishedAt: now.toISOString(),
    });
    closed.push(run.id);
  }

  return closed;
};

export const claimRun = async (
  client: CrmClient,
  runId: string,
  rule: { companyKey?: string; maxConcurrent: number; now: () => Date },
): Promise<void> => {
  for (let check = 1; ; check += 1) {
    const active = await readActive(client);

    // The owner may have cancelled this run while it waited, or it was closed as stale. Whatever
    // ended it stands: it is never turned back into RUNNING.
    if (!active.some((run) => run.id === runId)) throw new RunRefused(NO_LONGER_WAITING);

    // An MCP session never holds a place, whatever its record says: its key cannot write a lease, and one
    // that somehow carried one must not be able to keep the runs of the app waiting.
    const others = active.filter((run) => run.id !== runId && run.source !== 'MCP' && isLive(run, rule.now()));
    const sameCompany = rule.companyKey ? others.filter((run) => run.companyKey === rule.companyKey) : [];
    const companyBusy = sameCompany.length > 0;
    const full = others.length >= rule.maxConcurrent;

    if (!companyBusy && !full) {
      // Read the run's own record again just before writing. The CRM has no compare and set, so a
      // cancel landing between this read and the write is still possible; it is one request wide.
      const own = await readRun(client, runId);

      // A run the owner cancelled, or one that was closed, is never started, whatever its state now says (M3).
      if (own?.state !== 'QUEUED' || own.cancelRequestedAt || own.finishedAt) throw new RunRefused(NO_LONGER_WAITING);

      await updateRecord(client, 'agentRun', runId, { state: 'RUNNING' });

      return;
    }

    const blocking = companyBusy ? sameCompany : others;
    // Only a run that is QUEUED and has a higher id gives way to me; a RUNNING one never does.
    const mayWait =
      check < CLAIM_CHECKS && !blocking.some((run) => run.state === 'RUNNING') && !blocking.some((run) => run.state === 'QUEUED' && run.id < runId);

    if (mayWait) {
      await new Promise((resolve) => setTimeout(resolve, CLAIM_WAIT_MS));
      continue;
    }

    const reason = companyBusy
      ? 'Another agent run for this company is already active. Only one may run per company at a time.'
      : `${rule.maxConcurrent} agent runs are already active, which is the most allowed at once. Try again when one has finished.`;

    await updateRecord(client, 'agentRun', runId, {
      state: 'CANCELLED',
      note: `Not started. ${reason}`,
      finishedAt: rule.now().toISOString(),
    });

    throw new RunRefused(reason);
  }
};

export const cancelRun = async (
  client: CrmClient,
  runId: string,
  now: Date,
): Promise<{ runId: string; cancelled: boolean; state: string }> => {
  const id = typeof runId === 'string' ? runId.trim() : '';

  if (!/^[A-Za-z0-9_:.-]{1,64}$/.test(id)) throw new Error('No run.');

  const run = await readRun(client, id);

  if (!run) throw new Error('That run was not found.');

  if (run.state !== 'QUEUED' && run.state !== 'RUNNING') return { runId: id, cancelled: false, state: String(run.state) };

  await updateRecord(client, 'agentRun', id, {
    state: 'CANCELLED',
    // Kept apart from the state: finishRun can still overwrite the state in a race, and never this.
    cancelRequestedAt: now.toISOString(),
    note: cleanLine('Cancelled by the owner. The step in progress, if any, was allowed to finish; nothing more was started.', 300),
    finishedAt: now.toISOString(),
  });

  return { runId: id, cancelled: true, state: 'CANCELLED' };
};

// The small scheduled function: closes runs that stopped reporting. It starts nothing and spends nothing.
export const runScheduledAgentCleanup = async (dependencies: {
  client: CrmClient;
  now: () => Date;
  log?: (line: Record<string, unknown>) => void;
}): Promise<{ closed: number }> => {
  const closed = await closeStaleRuns(guardAiClient(dependencies.client), dependencies.now());

  if (closed.length > 0) dependencies.log?.({ event: 'stale-closed', source: 'schedule', closed: closed.length, runIds: closed });

  return { closed: closed.length };
};
