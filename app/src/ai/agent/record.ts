// The agent's audit trail: one agentRun, and one agentStep for everything it did, written as it
// happens. Steps are only ever created. The CRM cannot refuse an update to them, so this file
// has none and the write guard (src/ai/crm.ts) allows none. Each step carries the hash of the
// one before it (chain.ts).
import { type ChainedStep, GENESIS_HASH, stepHash } from 'src/ai/agent/chain';
import { readAll } from 'src/ai/crm';
import { redactKeys } from 'src/ai/redact';
import { createRecord, type CrmClient, updateRecord } from 'src/discovery/crm';
import { cleanLine } from 'src/discovery/text';

// QUEUED: written, waiting for a free place. RUNNING: has the place. DONE, STOPPED (a limit or
// "Stop all agents"), CANCELLED (the owner), FAILED (an error, or the lease ran out).
export type RunState = 'QUEUED' | 'RUNNING' | 'DONE' | 'STOPPED' | 'CANCELLED' | 'FAILED';
export type EndState = Exclude<RunState, 'QUEUED' | 'RUNNING'>;
export type StepOutcome = 'OK' | 'REFUSED' | 'ERROR';
export type RunSource = 'APP' | 'MCP';

// A run that has not shown a sign of life for this long has lost its lease. A single model turn
// is limited to about 150 seconds and the function to 200, so a live run always renews in time.
export const LEASE_MS = 4 * 60_000;

// Cut by characters: a cut through the middle of an emoji would leave half of it, which is not text.
const cut = (text: string, length: number) => Array.from(text).slice(0, length).join('');

const money = (value: number) => Math.round(value * 1_000_000) / 1_000_000;
const leaseFrom = (now: Date) => new Date(now.getTime() + LEASE_MS).toISOString();

export const startRun = (
  client: CrmClient,
  run: {
    name: string;
    source: RunSource;
    goal: string;
    companyKey?: string;
    maxSteps: number;
    maxUsd: number;
    model: string;
    promptVersion: string;
    now: Date;
  },
) =>
  createRecord(client, 'agentRun', {
    name: cleanLine(run.name, 200),
    source: run.source,
    goal: cleanLine(run.goal, 600),
    state: 'QUEUED',
    stepCount: 0,
    maxSteps: run.maxSteps,
    maxUsd: run.maxUsd,
    costUsd: 0,
    model: run.model,
    promptVersion: run.promptVersion,
    ...(run.companyKey ? { companyKey: run.companyKey } : {}),
    startedAt: run.now.toISOString(),
    heartbeatAt: run.now.toISOString(),
    leaseUntil: leaseFrom(run.now),
  });

// A sign of life: pushes the lease on.
export const heartbeat = (client: CrmClient, runId: string, now: Date) =>
  updateRecord(client, 'agentRun', runId, { heartbeatAt: now.toISOString(), leaseUntil: leaseFrom(now) });

export const progressRun = (
  client: CrmClient,
  runId: string,
  progress: { stepCount: number; costUsd: number; chainHead: string; now: Date },
) =>
  updateRecord(client, 'agentRun', runId, {
    stepCount: progress.stepCount,
    costUsd: money(progress.costUsd),
    chainHead: progress.chainHead,
    heartbeatAt: progress.now.toISOString(),
    leaseUntil: leaseFrom(progress.now),
  });

// A run whose own record shows that it was ended (the owner's cancel, a close by the clean-up or by
// itself) although its state may have been set back to RUNNING or QUEUED. The loop never writes
// either of these before it ends, and no key can clear them without leaving the state as proof.
export const endedElsewhere = (run: { cancelRequestedAt?: unknown; finishedAt?: unknown }): boolean =>
  Boolean(run.cancelRequestedAt) || Boolean(run.finishedAt);

export const readRun = async (client: CrmClient, runId: string) =>
  (await readAll(client, 'agentRuns', { state: true, note: true, finishedAt: true, companyKey: true, leaseUntil: true, cancelRequestedAt: true, source: true, startedAt: true, updatedAt: true }, { id: { eq: runId } }))[0];

// Ends the run, unless something else already ended it (the owner cancelled, or the run was
// closed as stale while it was slow). Then that outcome stands and only the counts are added.
// The CRM has no compare-and-set, so a cancel landing between the read and the write here can
// still be overwritten; the window is two requests wide.
export const finishRun = async (
  client: CrmClient,
  runId: string,
  end: { state: EndState; stepCount: number; costUsd: number; note: string; model?: string; chainHead: string; now: Date },
  key?: string,
): Promise<{ state: EndState; note: string }> => {
  const current = await readRun(client, runId);
  // A run that says RUNNING but has a cancel time, or an end time, was ended by someone else and put
  // back by a key (M3). A terminal state is never left: it stays ended, as cancelled.
  const already: EndState | undefined =
    current && current.state !== 'RUNNING' && current.state !== 'QUEUED'
      ? (current.state as EndState)
      : current && endedElsewhere(current)
        ? 'CANCELLED'
        : undefined;
  const state = already ?? end.state;
  const note = already
    ? current.state === 'RUNNING' || current.state === 'QUEUED'
      ? 'Cancelled. This run had been ended, and its state was changed back; it stays ended.'
      : String(current.note ?? end.note)
    : cut(redactKeys(end.note, key), 900);

  await updateRecord(client, 'agentRun', runId, {
    state,
    stepCount: end.stepCount,
    costUsd: money(end.costUsd),
    chainHead: end.chainHead,
    note,
    ...(end.model ? { model: end.model } : {}),
    finishedAt: already && current.finishedAt ? current.finishedAt : end.now.toISOString(),
  });

  return { state, note };
};

export type StepRecord = {
  runId: string;
  index: number;
  toolName: string;
  argumentsSummary: string;
  resultSummary: string;
  outcome: StepOutcome;
  costUsd: number;
  now: Date;
  // Hash of the step before this one; the start value for the first.
  prevHash?: string;
};

// Short on purpose: a summary says what happened without keeping a copy of every page it read.
export const summarise = (value: unknown, length: number, key?: string): string => {
  const raw = typeof value === 'string' ? value : (JSON.stringify(value) ?? '');

  return cleanLine(redactKeys(raw, key), length);
};

// The hash is of exactly what is stored (after redaction and cutting), so it can be checked later.
export const writeStep = async (client: CrmClient, step: StepRecord, key?: string): Promise<{ hash: string }> => {
  const stored = {
    name: cleanLine(`${step.runId.slice(0, 8)} · ${step.index} · ${step.toolName}`, 120),
    runId: step.runId,
    stepNumber: step.index,
    toolName: cleanLine(step.toolName, 80),
    argumentsSummary: cut(redactKeys(step.argumentsSummary, key), 400),
    resultSummary: cut(redactKeys(step.resultSummary, key), 400),
    outcome: step.outcome,
    costUsd: money(step.costUsd),
    at: step.now.toISOString(),
  };
  const prevHash = step.prevHash ?? GENESIS_HASH;
  const hash = stepHash(prevHash, stored as ChainedStep);

  await createRecord(client, 'agentStep', { ...stored, prevHash, hash });

  return { hash };
};
