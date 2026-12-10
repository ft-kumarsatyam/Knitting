// agentRunList: the latest runs for the Agent runs page, each with its tamper check, never a step's text.
import { describe, expect, it } from 'vitest';

import { runAgent } from 'src/ai/agent/loop';
import { RUN_LIST_LIMIT } from 'src/ai/agent/run-list';
import { createAiApi, type RestPoster } from 'src/ai/api';
import { handleAiRequest } from 'src/ai/handle-request';
import { AGENT_OBJECT_IDS } from 'src/constants/agent-identifiers';
import applicationRole from 'src/roles/function.role';
import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';
import { NOW, setUp } from 'src/ai/__tests__/fake';
import { contextOf, fakeAgent, finish, useTool } from 'src/ai/__tests__/agent-fake';

const apiFor = (set: ReturnType<typeof setUp>, userWorkspaceId: string | null = 'workspace-member-1') => {
  const rest: RestPoster = {
    post: async (_path: string, body?: unknown) =>
      handleAiRequest({ userWorkspaceId, body: JSON.parse(JSON.stringify(body)) }, set.dependencies) as any,
  };

  return createAiApi(rest);
};

const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

// Two finished runs a minute apart: the first about company-1, the second about no company.
const twoRuns = async () => {
  const set = setUp();
  const first = await runAgent(contextOf(set, fakeAgent(useTool('get_company', { companyId: 'company-1' }), finish('First answer text.'))), {
    goal: 'Look at the company.',
    name: 'Research: Northwind Labs',
    companyId: 'company-1',
  });
  const second = await runAgent(
    contextOf(set, fakeAgent(useTool('get_budget_status'), finish('Second answer text.')), () => at(1)),
    { goal: 'Look around.', name: 'Budget look' },
  );

  return { set, first, second };
};

describe('agentRunList', () => {
  it('is for a signed-in person only, as every AI route action is', async () => {
    const { set } = await twoRuns();

    await expect(apiFor(set, null).agentRunList()).rejects.toThrow('signed-in person');
  });

  it('lists runs newest first with company, source, state, steps, cost and start, and a passing tamper check', async () => {
    const { set, first, second } = await twoRuns();
    const { runs, limit } = await apiFor(set).agentRunList();

    expect(limit).toBe(RUN_LIST_LIMIT);
    expect(runs.map((run) => run.id)).toEqual([second.runId, first.runId]);
    expect(runs[1]).toMatchObject({
      name: 'Research: Northwind Labs',
      companyId: 'company-1',
      companyName: 'Northwind Labs',
      source: 'APP',
      state: 'DONE',
      stepCount: 2,
      maxSteps: 8,
      maxUsd: 2,
      startedAt: NOW.toISOString(),
      chain: { ok: true, steps: 2 },
    });
    expect(runs[1].costUsd).toBeGreaterThan(0);
    expect(runs[0].companyName).toBeUndefined();
  });

  it('never returns the text of a step: no arguments, results or hashes', async () => {
    const { set } = await twoRuns();
    const json = JSON.stringify(await apiFor(set).agentRunList());

    // The final answer also becomes the run's own ending note, which the list does show.
    const toolSteps = set.tables.agentSteps.filter((step) => step.toolName !== '(final answer)');

    expect(toolSteps.length).toBeGreaterThan(0);
    for (const step of set.tables.agentSteps) expect(json).not.toContain(step.hash);
    for (const step of toolSteps) {
      expect(json).not.toContain(step.resultSummary);
      expect(json).not.toContain(step.argumentsSummary);
    }
    expect(json).not.toMatch(/argumentsSummary|resultSummary|prevHash|"goal"/);
  });

  it('shows a tamper check that did not pass on the run that was edited, and only that one', async () => {
    const { set, first, second } = await twoRuns();

    set.tables.agentSteps.find((step) => step.runId === first.runId)!.resultSummary = 'edited later';

    const { runs } = await apiFor(set).agentRunList();
    const edited = runs.find((run) => run.id === first.runId)!;

    expect(edited.chain).toMatchObject({ ok: false, brokenAtStep: 1 });
    expect(edited.chain.problem).toContain('changed');
    expect(runs.find((run) => run.id === second.runId)!.chain.ok).toBe(true);
  });

  it('asks the CRM for the latest 50 by start time, and returns at most 50 in newest-first order', async () => {
    const set = setUp({
      changes: {
        agentRuns: Array.from({ length: 55 }, (_unused, index) => ({
          id: `run-${String(index).padStart(2, '0')}`,
          name: `Run ${index}`,
          source: index % 2 ? 'MCP' : 'APP',
          state: 'CANCELLED',
          stepCount: 0,
          startedAt: at(index).toISOString(),
        })),
      },
    });
    const queries: any[] = [];
    const query = set.client.query;

    set.dependencies.client = { ...set.client, query: async (selection) => (queries.push(selection), query(selection)) };

    const { runs } = await apiFor(set).agentRunList();

    expect(queries[0].agentRuns.__args).toMatchObject({ first: 50, orderBy: [{ startedAt: 'DescNullsLast' }] });
    expect(runs.length).toBeLessThanOrEqual(50);
    expect(runs.map((run) => run.startedAt)).toEqual([...runs.map((run) => run.startedAt)].sort().reverse());
    expect(runs.some((run) => run.source === 'MCP')).toBe(true);
  });

  it('answers an empty list without reading any steps', async () => {
    const set = setUp();

    expect(await apiFor(set).agentRunList()).toEqual({ runs: [], limit: 50 });
    expect(set.reads).toEqual(['agentRuns']);
  });

  it('names a deleted company as missing rather than guessing, and keeps a run with no state readable', async () => {
    const set = setUp({
      changes: {
        agentRuns: [{ id: 'gone', name: 'Research: Old Co', source: 'APP', companyKey: 'company-gone', startedAt: NOW.toISOString() }],
      },
    });
    const { runs } = await apiFor(set).agentRunList();

    expect(runs[0]).toMatchObject({ companyId: 'company-gone', state: 'UNKNOWN', stepCount: 0, costUsd: 0 });
    expect(runs[0].companyName).toBeUndefined();
  });

  it('passes a CRM error on to the screen instead of swallowing it', async () => {
    const set = setUp();

    set.dependencies.client = {
      ...set.client,
      query: async () => {
        throw new Error('The CRM is not answering.');
      },
    };

    await expect(apiFor(set).agentRunList()).rejects.toThrow('The CRM is not answering.');
  });

  it('reads only objects the app role may read, and writes nothing', async () => {
    const { set } = await twoRuns();
    const before = set.writes.length;

    set.reads.length = 0;
    await apiFor(set).agentRunList();

    const readable = new Set(
      (applicationRole.config as any).recordsPermissions.objects
        .filter((entry: any) => entry.canReadAllRecords)
        .map((entry: any) => entry.objectUniversalIdentifier),
    );
    const ids: Record<string, string> = {
      agentRuns: AGENT_OBJECT_IDS.agentRun,
      agentSteps: AGENT_OBJECT_IDS.agentStep,
      companies: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
    };

    expect([...new Set(set.reads)].sort()).toEqual(['agentRuns', 'agentSteps', 'companies']);
    for (const plural of set.reads) expect(readable.has(ids[plural]), plural).toBe(true);
    expect(set.writes.length).toBe(before);
  });
});
