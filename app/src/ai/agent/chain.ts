// Tamper evidence for an agent run's steps. Each step stores the hash of the step before it and
// its own hash: SHA-256 of the previous hash plus the step's content. An edited step, a missing
// or inserted one, or a cut-off tail is found by verifyRunChain.
//
// This is evidence, not prevention. The CRM cannot refuse an edit, and someone who can rewrite
// every step and the run's chainHead could rebuild a consistent chain. It does catch a change to
// one record, a deleted record, and an edit made outside Knitting.
import { createHash } from 'node:crypto';

import { readAll } from 'src/ai/crm';
import { type CrmClient } from 'src/discovery/crm';

export const GENESIS_HASH = '0'.repeat(64);
const VERSION = 'knitting-agent-step-v1';

export type ChainedStep = {
  runId: string;
  stepNumber: number;
  toolName: string;
  argumentsSummary: string;
  resultSummary: string;
  outcome: string;
  costUsd: number;
  at: string;
};

const money = (value: number) => Math.round(Number(value) * 1_000_000) / 1_000_000;

// The same bytes however the CRM hands the values back: numbers as numbers, the time as ISO.
const canonical = (step: ChainedStep): string => {
  const at = new Date(step.at);

  return JSON.stringify([
    VERSION,
    String(step.runId),
    Number(step.stepNumber),
    String(step.toolName ?? ''),
    String(step.argumentsSummary ?? ''),
    String(step.resultSummary ?? ''),
    String(step.outcome ?? ''),
    money(step.costUsd ?? 0),
    Number.isNaN(at.getTime()) ? String(step.at) : at.toISOString(),
  ]);
};

export const stepHash = (prevHash: string, step: ChainedStep): string =>
  createHash('sha256').update(`${prevHash}\n${canonical(step)}`).digest('hex');

export type ChainCheck = {
  ok: boolean;
  steps: number;
  // Hash of the last step read, or the start value when there are none.
  head: string;
  // Plain words for the owner when ok is false.
  problem?: string;
  brokenAtStep?: number;
  // The run is still going: the end of the chain cannot be compared with the run yet.
  inProgress?: boolean;
};

const fail = (steps: number, head: string, problem: string, brokenAtStep?: number): ChainCheck => ({
  ok: false,
  steps,
  head,
  problem,
  ...(brokenAtStep !== undefined ? { brokenAtStep } : {}),
});

// The step fields the check needs: everything that is hashed, and the two hashes.
export const CHAIN_STEP_FIELDS = {
  stepNumber: true,
  toolName: true,
  argumentsSummary: true,
  resultSummary: true,
  outcome: true,
  costUsd: true,
  at: true,
  prevHash: true,
  hash: true,
} as const;

export const verifyRunChain = async (client: CrmClient, runId: string): Promise<ChainCheck> => {
  const [run] = await readAll(client, 'agentRuns', { state: true, stepCount: true, chainHead: true }, { id: { eq: runId } });

  if (!run) return fail(0, GENESIS_HASH, 'That run was not found.');

  return checkRunChain(runId, run, await readAll(client, 'agentSteps', CHAIN_STEP_FIELDS, { runId: { eq: runId } }));
};

// The same check on records already read, so a list of runs needs one read of all their steps.
export const checkRunChain = (
  runId: string,
  run: { state?: unknown; stepCount?: unknown; chainHead?: unknown },
  records: Record<string, any>[],
): ChainCheck => {
  const steps = [...records].sort((a, b) => Number(a.stepNumber) - Number(b.stepNumber));

  let previous = GENESIS_HASH;

  for (const [at, step] of steps.entries()) {
    const wanted = at + 1;

    if (Number(step.stepNumber) !== wanted) {
      return fail(steps.length, previous, `Step ${wanted} is missing, doubled or out of order, so the record may have been changed.`, wanted);
    }

    if (typeof step.hash !== 'string' || typeof step.prevHash !== 'string' || !step.hash || !step.prevHash) {
      return fail(
        steps.length,
        previous,
        'This run has no step hashes (it was written before steps were chained), so it cannot be checked.',
        wanted,
      );
    }

    if (step.prevHash !== previous) {
      return fail(steps.length, previous, `Step ${wanted} does not follow the step before it. The record was changed.`, wanted);
    }

    if (stepHash(previous, { ...step, runId } as ChainedStep) !== step.hash) {
      return fail(steps.length, previous, `Step ${wanted} was changed after it was written.`, wanted);
    }

    previous = step.hash;
  }

  if (run.state === 'RUNNING' || run.state === 'QUEUED') return { ok: true, steps: steps.length, head: previous, inProgress: true };

  if (typeof run.chainHead === 'string' && run.chainHead && run.chainHead !== previous) {
    return fail(steps.length, previous, 'Steps at the end of this run are missing: the last step does not match what the run recorded.');
  }

  if (Number(run.stepCount) > steps.length) {
    return fail(steps.length, previous, `The run recorded ${run.stepCount} steps but only ${steps.length} are there.`);
  }

  return { ok: true, steps: steps.length, head: previous };
};
