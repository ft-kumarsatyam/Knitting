// The latest agent runs, for the Agent runs page. Each run carries its own tamper check, worked
// out here from one read of all their steps, but no step text leaves this file: the page opens a
// single run (agentRunGet) to see its steps.
import { CHAIN_STEP_FIELDS, type ChainCheck, checkRunChain } from 'src/ai/agent/chain';
import { readAll } from 'src/ai/crm';
import { type CrmClient } from 'src/discovery/crm';

export const RUN_LIST_LIMIT = 50;

export type AgentRunSummary = {
  id: string;
  name: string;
  source: string;
  state: string;
  companyId?: string;
  // Absent when the run is about no company, or the company was deleted.
  companyName?: string;
  stepCount: number;
  maxSteps: number;
  costUsd: number;
  maxUsd: number;
  startedAt?: string;
  finishedAt?: string;
  // When the app's lease on this run runs out; a RUNNING run past it may have stopped.
  leaseUntil?: string;
  // When the owner asked to cancel, if they did.
  cancelRequestedAt?: string;
  // The run's own ending note (why it stopped or failed). Never a step's text.
  note?: string;
  // The tamper check without the last step's hash, which the page has no use for.
  chain: Omit<ChainCheck, 'head'>;
};

export type AgentRunList = { runs: AgentRunSummary[]; limit: number };

const RUN_FIELDS = {
  name: true,
  source: true,
  state: true,
  stepCount: true,
  maxSteps: true,
  costUsd: true,
  maxUsd: true,
  note: true,
  companyKey: true,
  chainHead: true,
  startedAt: true,
  finishedAt: true,
  leaseUntil: true,
  cancelRequestedAt: true,
};

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const number = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

const withoutHead = ({ head: _head, ...check }: ChainCheck): Omit<ChainCheck, 'head'> => check;

export const listAgentRuns = async (client: CrmClient): Promise<AgentRunList> => {
  const result = await client.query({
    agentRuns: {
      __args: { first: RUN_LIST_LIMIT, orderBy: [{ startedAt: 'DescNullsLast' }] },
      edges: { node: { id: true, ...RUN_FIELDS } },
    },
  });
  // Sorted again here, so the order never depends on the server honouring orderBy.
  const runs: Record<string, any>[] = (result?.agentRuns?.edges ?? [])
    .map((edge: { node: Record<string, any> }) => edge.node)
    .sort((a: Record<string, any>, b: Record<string, any>) => String(b.startedAt ?? '').localeCompare(String(a.startedAt ?? '')))
    .slice(0, RUN_LIST_LIMIT);

  if (runs.length === 0) return { runs: [], limit: RUN_LIST_LIMIT };

  const ids = runs.map((run) => run.id as string);
  const steps = await readAll(client, 'agentSteps', { runId: true, ...CHAIN_STEP_FIELDS }, { runId: { in: ids } });
  const companyIds = [...new Set(runs.map((run) => text(run.companyKey)).filter((id): id is string => Boolean(id)))];
  const companies = companyIds.length ? await readAll(client, 'companies', { name: true }, { id: { in: companyIds } }) : [];
  const companyName = new Map(companies.map((company) => [company.id as string, text(company.name)]));

  return {
    limit: RUN_LIST_LIMIT,
    runs: runs.map((run) => {
      const companyId = text(run.companyKey);
      const name = companyId ? companyName.get(companyId) : undefined;

      return {
        id: run.id,
        name: text(run.name) ?? 'Agent run',
        source: text(run.source) ?? 'APP',
        state: text(run.state) ?? 'UNKNOWN',
        ...(companyId ? { companyId } : {}),
        ...(name ? { companyName: name } : {}),
        stepCount: number(run.stepCount),
        maxSteps: number(run.maxSteps),
        costUsd: number(run.costUsd),
        maxUsd: number(run.maxUsd),
        ...(text(run.startedAt) ? { startedAt: run.startedAt } : {}),
        ...(text(run.finishedAt) ? { finishedAt: run.finishedAt } : {}),
        ...(text(run.leaseUntil) ? { leaseUntil: run.leaseUntil } : {}),
        ...(text(run.cancelRequestedAt) ? { cancelRequestedAt: run.cancelRequestedAt } : {}),
        ...(text(run.note) ? { note: run.note } : {}),
        chain: withoutHead(checkRunChain(run.id, run, steps.filter((step) => step.runId === run.id))),
      };
    }),
  };
};
