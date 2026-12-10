// The audit trail of an MCP session: one agentRun (source MCP) for the life of this server
// process, and one agentStep for every tool call, refused and failed calls included. Steps are only
// ever created. The run is created before the first tool runs, so no tool runs unrecorded.
import { type Crm } from './crm.ts';
import { redactSecrets } from './redact.ts';
import { cleanLine } from './text.ts';
import { TOOL_SET_VERSION } from './tool-definitions.ts';

export type StepOutcome = 'OK' | 'REFUSED' | 'ERROR';
export type RunState = 'RUNNING' | 'DONE' | 'STOPPED' | 'FAILED';

export const MCP_MODEL = 'Claude through MCP (model not reported)';

// Short on purpose: a summary says what happened without keeping a copy of every page it read.
export const summarise = (value: unknown, length: number, secrets: readonly string[] = []): string => {
  // JSON.stringify throws on a value nested too deep (or circular): the call is still recorded.
  let raw: string;

  try {
    raw = typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
  } catch {
    raw = '(arguments too deeply nested to show)';
  }

  return cleanLine(redactSecrets(raw, secrets), length);
};

export type Audit = {
  readonly runId: () => string | undefined;
  readonly stepsTaken: () => number;
  // Starts the run if needed. Throws when the run cannot be recorded: then no tool may run.
  ensureRun: () => Promise<string>;
  step: (step: { toolName: string; args: unknown; result: string; outcome: StepOutcome }) => Promise<void>;
  finish: (state: Exclude<RunState, 'RUNNING'>, note: string) => Promise<void>;
};

export const createAudit = ({
  crm,
  maxSteps,
  now,
  secrets,
}: {
  crm: Crm;
  maxSteps: number;
  now: () => Date;
  secrets: readonly string[];
}): Audit => {
  let runId: string | undefined;
  let steps = 0;
  let finished = false;

  return {
    runId: () => runId,
    stepsTaken: () => steps,
    ensureRun: async () => {
      if (runId) return runId;

      const startedAt = now().toISOString();

      runId = await crm.create('createAgentRun', {
        name: `MCP session ${startedAt.slice(0, 16).replace('T', ' ')} UTC`,
        source: 'MCP',
        goal: 'Tool calls from Claude Desktop or Claude Code over MCP. Read, research and propose only.',
        state: 'RUNNING',
        stepCount: 0,
        maxSteps,
        // Tool calls over MCP spend no Knitting AI money.
        maxUsd: 0,
        costUsd: 0,
        model: MCP_MODEL,
        promptVersion: TOOL_SET_VERSION,
        startedAt,
      });

      return runId;
    },
    step: async ({ toolName, args, result, outcome }) => {
      const id = runId;

      if (!id) throw new Error('No run to record the step in.');

      steps += 1;

      const stepNumber = steps;
      const tool = cleanLine(redactSecrets(toolName, secrets), 80);

      await crm.create('createAgentStep', {
        name: cleanLine(`${id.slice(0, 8)} · ${stepNumber} · ${tool}`, 120),
        runId: id,
        stepNumber,
        toolName: tool,
        argumentsSummary: summarise(args ?? {}, 400, secrets),
        resultSummary: summarise(result, 400, secrets),
        outcome,
        costUsd: 0,
        at: now().toISOString(),
      });
      await crm.update('updateAgentRun', id, { stepCount: stepNumber, costUsd: 0 });
    },
    finish: async (state, note) => {
      if (!runId || finished) return;

      finished = true;
      await crm.update('updateAgentRun', runId, {
        state,
        stepCount: steps,
        costUsd: 0,
        note: summarise(note, 900, secrets),
        finishedAt: now().toISOString(),
      });
    },
  };
};
