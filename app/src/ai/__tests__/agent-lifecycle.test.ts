// Part A, step A1 (docs/AGENT_PLAN.md): the life of a run. Claude and the CRM are stand-ins, so
// these show what Knitting does about leases, places, cancelling, the stop switch, the dollar cap
// and the hash chain, not how a real CRM or model behaves.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { GENESIS_HASH, verifyRunChain } from 'src/ai/agent/chain';
import { CONTROL_ID, readStopAll, setStopAll } from 'src/ai/agent/control';
import {
  cancelRun,
  claimRun,
  closeStaleRuns,
  DEFAULT_MAX_CONCURRENT,
  readMaxConcurrent,
  RunRefused,
  runScheduledAgentCleanup,
} from 'src/ai/agent/lifecycle';
import { type AgentAiClient } from 'src/ai/agent/agent-client';
import { runAgent } from 'src/ai/agent/loop';
import { startResearchRun } from 'src/ai/agent/research-run';
import { AI_WRITES, guardAiClient } from 'src/ai/crm';
import { handleAiRequest } from 'src/ai/handle-request';
import { createAiApi } from 'src/ai/api';
import { describeResearch } from 'src/components/ai-screens';
import { answer, KEY, NOW, setUp } from 'src/ai/__tests__/fake';
import { checkerAnswer, contextOf, DRAFT_TEXT, fakeAgent, finish, modelTurn, useTool, usageOf } from 'src/ai/__tests__/agent-fake';
import { fakeAi } from 'src/ai/__tests__/fake';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ticks = async (count: number) => {
  for (let at = 0; at < count; at += 1) await Promise.resolve();
};
const later = (isoSeconds: number) => new Date(NOW.getTime() + isoSeconds * 1000);
const signedIn = { userWorkspaceId: 'workspace-member-1' };

describe('states, lease and heartbeat', () => {
  it('writes the run as QUEUED with a lease, takes its place as RUNNING, and ends in a final state', async () => {
    const set = setUp();
    const seen: string[] = [];
    const agent = fakeAgent(() => {
      seen.push(set.tables.agentRuns[0].state);

      return useTool('get_budget_status');
    }, finish());
    const result = await runAgent(contextOf(set, agent), { goal: 'Look around.' });

    expect(seen).toEqual(['RUNNING']);
    expect(set.writes.find((write) => write.name === 'createAgentRun')!.data.state).toBe('QUEUED');
    expect(result.state).toBe('DONE');
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'DONE' });
    // The lease is four minutes from the last sign of life.
    expect(Date.parse(set.tables.agentRuns[0].leaseUntil) - Date.parse(set.tables.agentRuns[0].heartbeatAt)).toBe(4 * 60_000);
  });

  it('renews the lease as the clock moves', async () => {
    const set = setUp();
    let clock = NOW.getTime();
    const agent = fakeAgent(() => {
      clock += 60_000;

      return useTool('get_budget_status');
    }, finish());

    await runAgent(contextOf(set, agent, () => new Date(clock)), { goal: 'Look around.' });

    const run = set.tables.agentRuns[0];

    expect(Date.parse(run.heartbeatAt)).toBeGreaterThan(NOW.getTime());
    expect(Date.parse(run.leaseUntil)).toBeGreaterThan(Date.parse(run.heartbeatAt));
  });

  it('reads the number of runs allowed at once from a setting, never above 5', () => {
    expect(readMaxConcurrent({})).toBe(DEFAULT_MAX_CONCURRENT);
    expect(readMaxConcurrent({ KNITTING_AGENT_MAX_CONCURRENT: '1' })).toBe(1);
    expect(readMaxConcurrent({ KNITTING_AGENT_MAX_CONCURRENT: '99' })).toBe(5);
    expect(readMaxConcurrent({ KNITTING_AGENT_MAX_CONCURRENT: 'many' })).toBe(DEFAULT_MAX_CONCURRENT);
    expect(readMaxConcurrent({ KNITTING_AGENT_MAX_CONCURRENT: '0' })).toBe(DEFAULT_MAX_CONCURRENT);
  });
});

describe('one active run per company', () => {
  // Two runs for one company, the second starting `offset` ticks after the first, whatever the
  // order the CRM answers in. Exactly one may run.
  it.each(Array.from({ length: 11 }, (_, offset) => offset))('two runs started together (offset %i): only one wins', async (offset) => {
    const set = setUp();
    let overlapping = 0;
    const slow = (): AgentAiClient => ({
      turn: async () => {
        overlapping = Math.max(overlapping, set.tables.agentRuns.filter((run) => run.state === 'RUNNING').length);
        await sleep(20);

        return finish();
      },
    });
    const first = { ai: slow(), requests: [] };
    const second = { ai: slow(), requests: [] };
    const [a, b] = await Promise.allSettled([
      runAgent(contextOf(set, first as never), { goal: 'First.', companyId: 'company-1' }),
      ticks(offset).then(() => runAgent(contextOf(set, second as never), { goal: 'Second.', companyId: 'company-1' })),
    ]);
    const results = [a, b];

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((results.find((result) => result.status === 'rejected') as PromiseRejectedResult).reason).toBeInstanceOf(RunRefused);
    expect(overlapping).toBe(1);
    expect(set.tables.agentRuns.map((run) => run.state).sort()).toEqual(['CANCELLED', 'DONE']);
    expect(set.tables.agentRuns.find((run) => run.state === 'CANCELLED').note).toContain('Only one may run per company');
  });

  it('lets a run for another company go ahead alongside', async () => {
    const set = setUp({ changes: { companies: [{ id: 'company-1', name: 'Northwind Labs' }, { id: 'company-2', name: 'Other Co' }] } });
    const results = await Promise.all([
      runAgent(contextOf(set, fakeAgent(finish())), { goal: 'One.', companyId: 'company-1' }),
      runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Two.', companyId: 'company-2' }),
    ]);

    expect(results.map((result) => result.state)).toEqual(['DONE', 'DONE']);
  });

  it('refuses a second run while the first still holds a live lease', async () => {
    const set = setUp({
      changes: { agentRuns: [{ id: 'busy-1', state: 'RUNNING', companyKey: 'company-1', leaseUntil: later(60).toISOString() }] },
    });
    const agent = fakeAgent(finish());

    await expect(runAgent(contextOf(set, agent), { goal: 'Again.', companyId: 'company-1' })).rejects.toThrow('Only one may run per company');
    expect(agent.requests).toEqual([]);
    expect(set.tables.aiUsages).toEqual([]);
  });

  it('starting a research run goes through the same rule', async () => {
    const set = setUp({
      changes: { agentRuns: [{ id: 'busy-1', state: 'RUNNING', companyKey: 'company-1', leaseUntil: later(60).toISOString() }] },
    });

    await expect(startResearchRun(contextOf(set, fakeAgent(finish())), { companyId: 'company-1' })).rejects.toThrow(RunRefused);
  });
});

describe('the global limit on runs at once', () => {
  const companies = Array.from({ length: 4 }, (_, at) => ({ id: `company-${at + 1}`, name: `Company ${at + 1}` }));

  it.each([1, 2, 3])('never lets more than %i run at once, and at least one finishes', async (limit) => {
    const set = setUp({ changes: { companies } });
    let most = 0;
    const slow = (): AgentAiClient => ({
      turn: async () => {
        most = Math.max(most, set.tables.agentRuns.filter((run) => run.state === 'RUNNING').length);
        await sleep(25);

        return finish();
      },
    });
    const settled = await Promise.allSettled(
      companies.map((company) => runAgent({ ...contextOf(set, { ai: slow() } as never), maxConcurrent: limit }, { goal: 'Go.', companyId: company.id })),
    );
    const done = settled.filter((result) => result.status === 'fulfilled');
    const refused = settled.filter((result): result is PromiseRejectedResult => result.status === 'rejected');

    expect(most).toBeLessThanOrEqual(limit);
    expect(done.length).toBeGreaterThanOrEqual(1);
    expect(done.length).toBeLessThanOrEqual(limit);
    expect(refused.every((result) => result.reason instanceof RunRefused)).toBe(true);
    expect(set.tables.agentRuns.filter((run) => run.state === 'RUNNING' || run.state === 'QUEUED')).toEqual([]);
  });

  it('says so when it is the limit that stopped a run', async () => {
    const set = setUp({
      changes: {
        agentRuns: [
          { id: 'a', state: 'RUNNING', companyKey: 'company-8', leaseUntil: later(60).toISOString() },
          { id: 'b', state: 'RUNNING', companyKey: 'company-9', leaseUntil: later(60).toISOString() },
        ],
      },
    });

    await expect(runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Go.', companyId: 'company-1' })).rejects.toThrow('2 agent runs are already active');
  });

  it('claimRun gives way to a run that is already RUNNING and does not wait for it', async () => {
    const set = setUp({
      changes: {
        agentRuns: [
          { id: 'z-running', state: 'RUNNING', companyKey: 'company-1', leaseUntil: later(60).toISOString() },
          { id: 'a-new', state: 'QUEUED', companyKey: 'company-1', leaseUntil: later(60).toISOString() },
        ],
      },
    });
    const started = Date.now();

    await expect(claimRun(set.client, 'a-new', { companyKey: 'company-1', maxConcurrent: 2, now: () => NOW })).rejects.toThrow(RunRefused);
    expect(Date.now() - started).toBeLessThan(250);
    expect(set.tables.agentRuns.find((run) => run.id === 'a-new').state).toBe('CANCELLED');
  });
});

describe('a run that died', () => {
  const stale = [
    { id: 'old-running', state: 'RUNNING', companyKey: 'company-1', leaseUntil: later(-600).toISOString(), startedAt: later(-900).toISOString() },
    { id: 'old-queued', state: 'QUEUED', leaseUntil: later(-60).toISOString() },
    { id: 'no-lease', state: 'RUNNING' },
    { id: 'alive', state: 'RUNNING', companyKey: 'company-5', leaseUntil: later(30).toISOString() },
    { id: 'finished', state: 'DONE', leaseUntil: later(-6000).toISOString() },
  ];

  it('is closed as FAILED by the next request, which then takes its place', async () => {
    const set = setUp({ changes: { agentRuns: structuredClone(stale) } });
    const result = await runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Again.', companyId: 'company-1' });
    const byId = (id: string) => set.tables.agentRuns.find((run) => run.id === id);

    expect(result.state).toBe('DONE');
    expect(byId('old-running')).toMatchObject({ state: 'FAILED', finishedAt: NOW.toISOString() });
    expect(byId('old-running').note).toContain('stopped reporting');
    expect(byId('old-queued').state).toBe('FAILED');
    expect(byId('no-lease').state).toBe('FAILED');
    // A run with a live lease, and a finished one, are left alone.
    expect(byId('alive').state).toBe('RUNNING');
    expect(byId('finished').state).toBe('DONE');
    expect(set.logs.some((line) => line.event === 'stale-closed')).toBe(true);
  });

  it('is closed by the small scheduled function, which starts and spends nothing', async () => {
    const set = setUp({ changes: { agentRuns: structuredClone(stale) } });
    const lines: Record<string, unknown>[] = [];
    const outcome = await runScheduledAgentCleanup({ client: set.client, now: () => NOW, log: (line) => lines.push(line) });

    expect(outcome).toEqual({ closed: 3 });
    expect(set.tables.agentRuns.filter((run) => run.state === 'FAILED').map((run) => run.id).sort()).toEqual(['no-lease', 'old-queued', 'old-running']);
    expect(set.tables.aiUsages).toEqual([]);
    expect(set.writes.every((write) => write.name === 'updateAgentRun')).toBe(true);
    expect(lines).toEqual([expect.objectContaining({ event: 'stale-closed', source: 'schedule', closed: 3 })]);
    expect(await runScheduledAgentCleanup({ client: set.client, now: () => NOW })).toEqual({ closed: 0 });
  });

  it('leaves a recent MCP session run alone: it is long lived and holds no lease', async () => {
    const set = setUp({ changes: { agentRuns: [{ id: 'mcp', source: 'MCP', state: 'RUNNING', startedAt: later(-600 * 60).toISOString(), updatedAt: later(-600).toISOString() }] } });

    // Ten hours old and touched ten minutes ago: inside both limits (two hours idle, 24 hours old, L3).
    expect(await closeStaleRuns(set.client, NOW)).toEqual([]);
    expect(set.tables.agentRuns[0].state).toBe('RUNNING');
  });

  it('is the one that cleanup closes: a run that is slow but renews keeps its place', async () => {
    const set = setUp({ changes: { agentRuns: [{ id: 'slow', state: 'RUNNING', leaseUntil: later(1).toISOString() }] } });

    expect(await closeStaleRuns(set.client, later(0))).toEqual([]);
    expect(await closeStaleRuns(set.client, later(2))).toEqual(['slow']);
  });

  it('a run closed while it was slow ends as FAILED and does not turn itself back into DONE', async () => {
    const set = setUp();
    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const result = await runAgent(contextOf(set, agent), {
      goal: 'Look around.',
      handlers: {
        // The scheduled function closes this run in the middle of the tool.
        get_budget_status: async () => {
          await closeStaleRuns(set.client, later(3600));

          return { fine: true };
        },
      },
    });

    expect(result.state).toBe('FAILED');
    expect(result.note).toContain('stopped reporting');
    expect(set.tables.agentRuns[0].state).toBe('FAILED');
    expect(agent.requests).toHaveLength(1);
  });
});

describe('cancel', () => {
  it('during a tool call: the tool finishes and is recorded, nothing more is started', async () => {
    const set = setUp();
    const agent = fakeAgent(useTool('get_budget_status'), finish());
    let toolFinished = false;
    const result = await runAgent(contextOf(set, agent), {
      goal: 'Look around.',
      handlers: {
        get_budget_status: async () => {
          await cancelRun(set.client, set.tables.agentRuns[0].id, NOW);
          toolFinished = true;

          return { month: 'ok' };
        },
      },
    });

    expect(toolFinished).toBe(true);
    expect(result.state).toBe('CANCELLED');
    expect(result.note).toContain('Cancelled by the owner');
    expect(agent.requests).toHaveLength(1);
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'CANCELLED', stepCount: 1 });
    expect(set.tables.agentRuns[0].finishedAt).toBeTruthy();
    expect(set.tables.agentSteps).toEqual([expect.objectContaining({ toolName: 'get_budget_status', outcome: 'OK' })]);
    expect(result.chain.ok).toBe(true);
  });

  it('during a model turn: the tool the model asked for is not run', async () => {
    const set = setUp();
    let ran = false;
    const agent = fakeAgent(() => {
      // The owner presses Cancel while Claude is thinking.
      set.tables.agentRuns[0].state = 'CANCELLED';

      return useTool('get_budget_status');
    });
    const result = await runAgent(contextOf(set, agent), {
      goal: 'Look around.',
      handlers: { get_budget_status: async () => ((ran = true), {}) },
    });

    expect(ran).toBe(false);
    expect(result.state).toBe('CANCELLED');
    expect(set.tables.agentSteps).toEqual([expect.objectContaining({ toolName: 'get_budget_status', outcome: 'REFUSED' })]);
    expect(set.tables.agentSteps[0].resultSummary).toContain('Not run');
  });

  it('through the route: a run that is going ends, a finished one is left as it is, and a key cannot', async () => {
    const set = setUp();

    await runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Look around.' });

    const finished = set.tables.agentRuns[0].id;
    const again = await handleAiRequest({ ...signedIn, body: { action: 'agentCancel', runId: finished } }, set.dependencies);

    expect(again).toEqual({ ok: true, data: { runId: finished, cancelled: false, state: 'DONE' } });

    set.tables.agentRuns.push({ id: 'going', state: 'RUNNING', leaseUntil: later(60).toISOString() });

    const response = await handleAiRequest({ ...signedIn, body: { action: 'agentCancel', runId: 'going' } }, set.dependencies);

    expect(response).toEqual({ ok: true, data: { runId: 'going', cancelled: true, state: 'CANCELLED' } });
    expect(set.tables.agentRuns.find((run) => run.id === 'going')).toMatchObject({ state: 'CANCELLED', finishedAt: NOW.toISOString() });
    expect(await handleAiRequest({ ...signedIn, body: { action: 'agentCancel', runId: 'nobody' } }, set.dependencies)).toEqual({
      ok: false,
      error: 'That run was not found.',
    });
    expect(await handleAiRequest({ ...signedIn, body: { action: 'agentCancel', runId: '../x' } }, set.dependencies)).toMatchObject({ ok: false });
    expect(await handleAiRequest({ userWorkspaceId: null, body: { action: 'agentCancel', runId: 'going' } }, set.dependencies)).toMatchObject({
      ok: false,
      error: expect.stringContaining('signed-in person'),
    });
  });

  it('a cancelled run that has not started its place is simply ended', async () => {
    const set = setUp({ changes: { agentRuns: [{ id: 'q', state: 'QUEUED', leaseUntil: later(60).toISOString() }] } });

    expect(await cancelRun(set.client, 'q', NOW)).toEqual({ runId: 'q', cancelled: true, state: 'CANCELLED' });
  });
});

describe('Stop all agents', () => {
  const toggling = (set: ReturnType<typeof setUp>) => async () => {
    await setStopAll(guardAiClient(set.client), true, NOW);

    return { fine: true };
  };

  it('is read before every model turn: switched on mid-run, no further turn is asked for', async () => {
    const set = setUp();
    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const result = await runAgent(contextOf(set, agent), { goal: 'Look around.', handlers: { get_budget_status: toggling(set) } });

    expect(result.state).toBe('STOPPED');
    expect(result.note).toContain('Stop all agents');
    expect(agent.requests).toHaveLength(1);
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'STOPPED' });
    expect(set.logs.some((line) => line.event === 'stopped' && line.reason === 'stop-all')).toBe(true);
  });

  it('is read before every tool call: switched on while Claude thinks, the tool is not run', async () => {
    const set = setUp();
    let ran = false;
    const agent = fakeAgent(() => {
      set.tables.agentControls.push({ id: 'c', stopAll: true });

      return useTool('get_budget_status');
    });
    const result = await runAgent(contextOf(set, agent), {
      goal: 'Look around.',
      handlers: { get_budget_status: async () => ((ran = true), {}) },
    });

    expect(ran).toBe(false);
    expect(result.state).toBe('STOPPED');
    expect(set.tables.agentSteps).toEqual([expect.objectContaining({ outcome: 'REFUSED' })]);
  });

  it('refuses to start while it is on, writes nothing and spends nothing', async () => {
    const set = setUp();

    await setStopAll(guardAiClient(set.client), true, NOW);

    const agent = fakeAgent(finish());

    await expect(runAgent(contextOf(set, agent), { goal: 'Go.' })).rejects.toThrow('All agents are stopped');
    expect(agent.requests).toEqual([]);
    expect(set.tables.agentRuns).toEqual([]);
    expect(set.tables.aiUsages).toEqual([]);

    await setStopAll(guardAiClient(set.client), false, NOW);

    expect((await runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Go.' })).state).toBe('DONE');
  });

  it('fails closed when it cannot be read: not at the start', async () => {
    const set = setUp();
    const broken = { ...set.client, query: async (selection: any) => (selection.agentControls ? Promise.reject(new Error('down')) : set.client.query(selection)) };
    const agent = fakeAgent(finish());

    await expect(runAgent({ ...contextOf(set, agent), client: guardAiClient(broken) }, { goal: 'Go.' })).rejects.toThrow('could not be read');
    expect(agent.requests).toEqual([]);
    expect(set.tables.agentRuns).toEqual([]);
    expect(await readStopAll(broken)).toMatchObject({ stopped: true, unreadable: true });
  });

  it('fails closed when it cannot be read: not in the middle either', async () => {
    const set = setUp();
    let down = false;
    const broken = {
      ...set.client,
      query: async (selection: any) => (down && selection.agentControls ? Promise.reject(new Error('down')) : set.client.query(selection)),
    };
    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const result = await runAgent(
      { ...contextOf(set, agent), client: guardAiClient(broken) },
      { goal: 'Look around.', handlers: { get_budget_status: async () => ((down = true), {}) } },
    );

    expect(result.state).toBe('STOPPED');
    expect(result.note).toContain('could not be read');
    expect(agent.requests).toHaveLength(1);
    expect(set.logs.some((line) => line.reason === 'stop-switch-unreadable')).toBe(true);
  });

  it('treats anything that is not a plain yes or no as on', async () => {
    const set = setUp({ changes: { agentControls: [{ id: 'c', stopAll: null }] } });

    expect(await readStopAll(set.client)).toMatchObject({ stopped: true, unreadable: true });
  });

  it('is off until it has been set, and is set and read through the route by a signed-in person only', async () => {
    const set = setUp();
    const call = (body: unknown, who: { userWorkspaceId: string | null } = signedIn) => handleAiRequest({ ...who, body }, set.dependencies);

    expect(await call({ action: 'agentStopAllStatus' })).toEqual({ ok: true, data: { stopped: false } });
    expect(await call({ action: 'agentStopAllSet', stopped: true })).toMatchObject({ ok: true, data: { stopped: true, changedAt: NOW.toISOString() } });
    expect(set.tables.agentControls).toEqual([expect.objectContaining({ id: CONTROL_ID, stopAll: true })]);
    expect(await call({ action: 'agentStopAllStatus' })).toMatchObject({ data: { stopped: true } });
    expect(await call({ action: 'agentStopAllSet', stopped: false })).toMatchObject({ data: { stopped: false } });
    // One record, however often it is set.
    expect(set.tables.agentControls).toHaveLength(1);
    expect(await call({ action: 'agentStopAllSet', stopped: 'yes' })).toMatchObject({ ok: false });
    expect(await call({ action: 'agentStopAllSet', stopped: true }, { userWorkspaceId: null })).toMatchObject({ ok: false });
    expect(set.tables.agentControls[0].stopAll).toBe(false);
  });

  it('turns every copy off, so a copy made by a race cannot keep it on', async () => {
    const set = setUp({ changes: { agentControls: [{ id: 'a', stopAll: true }, { id: 'b', stopAll: true }] } });

    expect(await setStopAll(guardAiClient(set.client), false, NOW)).toMatchObject({ stopped: false });
    expect(set.tables.agentControls.map((record) => record.stopAll)).toEqual([false, false]);
  });

  it('can be written only through the allow-list entry made for it, and no agent tool names it', () => {
    expect(AI_WRITES.createAgentControl).toEqual(expect.arrayContaining(['stopAll']));
    expect(Object.keys(AI_WRITES).filter((name) => /Control/.test(name))).toEqual(['createAgentControl', 'updateAgentControl']);
  });
});

describe('the dollar cap holds against the fact check inside create_draft', () => {
  const draftCall = () => useTool('create_draft', { personId: 'person-1', ...DRAFT_TEXT, factIds: ['skill:ts'] });

  it('does not start a check whose worst case does not fit in what the run has left: nothing is reserved or sent', async () => {
    const set = setUp({ ai: fakeAi(answer({ sentences: [] })) });
    const agent = fakeAgent(draftCall(), finish());
    const result = await runAgent(contextOf(set, agent), { goal: 'Write to Asha.', maxUsd: 0.6 });

    // The model turns themselves fit (the loop checks that first); only the check does not.
    expect(agent.requests.length).toBeGreaterThanOrEqual(1);
    expect(set.claude.requests).toEqual([]);
    expect(set.tables.aiUsages.filter((usage) => usage.taskType === 'CHECK')).toEqual([]);
    expect(set.tables.outreachMessages).toEqual([]);
    expect(set.tables.agentSteps[0]).toMatchObject({ toolName: 'create_draft', outcome: 'REFUSED' });
    expect(set.tables.agentSteps[0].resultSummary).toContain('dollar cap');
    expect(result.costUsd).toBeLessThanOrEqual(0.6);
  });

  it('does the same for run_fact_check on a saved draft', async () => {
    const set = setUp({
      ai: fakeAi(answer({ sentences: [] })),
      changes: {
        outreachMessages: [{ id: 'draft-1', senderStatus: 'DRAFT', subject: DRAFT_TEXT.subject, body: DRAFT_TEXT.body, contactMethodId: 'method-1' }],
      },
    });
    const agent = fakeAgent(useTool('run_fact_check', { draftId: 'draft-1' }), finish());

    await runAgent(contextOf(set, agent), { goal: 'Check it.', maxUsd: 0.6 });

    expect(set.claude.requests).toEqual([]);
    expect(set.tables.agentSteps[0]).toMatchObject({ toolName: 'run_fact_check', outcome: 'REFUSED' });
  });

  it('lets the check run when its worst case fits, and the run ends at or under its cap even if the check costs its most', async () => {
    const dear = (request: { user: string }) =>
      answer(JSON.parse(checkerAnswer()(request).text), {
        // The most one attempt can use: the full 16,000 tokens out.
        attempts: [usageOf(16_000)],
      });
    const set = setUp({ ai: fakeAi(dear) });
    const agent = fakeAgent(draftCall(), finish());
    const result = await runAgent(contextOf(set, agent), { goal: 'Write to Asha.', maxUsd: 1.5 });

    expect(result.state).toBe('DONE');
    expect(set.tables.outreachMessages).toHaveLength(1);
    expect(result.costUsd).toBeGreaterThan(0.3);
    expect(result.costUsd).toBeLessThanOrEqual(1.5);
  });

  it('counts a check that may have been charged at its worst case, still inside the cap', async () => {
    const { AiCallError } = await import('src/ai/client');
    const set = setUp({ ai: fakeAi(new AiCallError('Claude did not answer in time.', 'maybe')) });
    const agent = fakeAgent(draftCall(), finish());
    const result = await runAgent(contextOf(set, agent), { goal: 'Write to Asha.', maxUsd: 1.5 });

    expect(result.costUsd).toBeLessThanOrEqual(1.5);
    expect(set.tables.aiUsages.some((usage) => usage.taskType === 'CHECK' && usage.state === 'UNKNOWN')).toBe(true);
  });
});

describe('the hash chain', () => {
  const run = async () => {
    const set = setUp();
    const agent = fakeAgent(useTool('get_budget_status'), useTool('get_profile_facts'), useTool('get_budget_status'), finish());
    const result = await runAgent(contextOf(set, agent), { goal: 'Look around.' });

    return { set, result };
  };
  const sha = (text: string) => createHash('sha256').update(text).digest('hex');

  it('chains each step to the one before it, as SHA-256 of the previous hash and the step content', async () => {
    const { set, result } = await run();
    const steps = set.tables.agentSteps;

    expect(steps).toHaveLength(4);
    expect(steps[0].prevHash).toBe(GENESIS_HASH);
    expect(steps[1].prevHash).toBe(steps[0].hash);
    expect(steps[3].hash).toBe(set.tables.agentRuns[0].chainHead);

    // Recomputed here, not with the function under test.
    const step = steps[1];
    const content = JSON.stringify([
      'knitting-agent-step-v1',
      step.runId,
      step.stepNumber,
      step.toolName,
      step.argumentsSummary,
      step.resultSummary,
      step.outcome,
      step.costUsd,
      step.at,
    ]);

    expect(step.hash).toBe(sha(`${step.prevHash}\n${content}`));
    expect(result.chain).toEqual({ ok: true, steps: 4, head: steps[3].hash });
  });

  it('is returned by the route with the run and its steps in order', async () => {
    const { set, result } = await run();
    const response = (await handleAiRequest({ ...signedIn, body: { action: 'agentRunGet', runId: result.runId } }, set.dependencies)) as any;

    expect(response.ok).toBe(true);
    expect(response.data.run).toMatchObject({ state: 'DONE', stepCount: 4 });
    expect(response.data.steps.map((step: any) => step.stepNumber)).toEqual([1, 2, 3, 4]);
    expect(response.data.chain).toMatchObject({ ok: true, steps: 4 });

    set.tables.agentSteps[1].resultSummary = 'looks fine to me';

    const edited = (await handleAiRequest({ ...signedIn, body: { action: 'agentRunGet', runId: result.runId } }, set.dependencies)) as any;

    expect(edited.data.chain).toMatchObject({ ok: false, brokenAtStep: 2 });
    expect(await handleAiRequest({ ...signedIn, body: { action: 'agentRunGet', runId: 'nobody' } }, set.dependencies)).toMatchObject({ ok: false });
  });

  it.each([
    ['a step is edited', (steps: any[]) => (steps[1].resultSummary = 'something else'), 2],
    ['a cost is edited', (steps: any[]) => (steps[2].costUsd = 0), 3],
    ['an outcome is edited', (steps: any[]) => (steps[0].outcome = 'ERROR'), 1],
    ['a time is edited', (steps: any[]) => (steps[3].at = '2026-12-09T00:00:00.000Z'), 4],
    ['a tool name is edited', (steps: any[]) => (steps[2].toolName = 'create_draft'), 3],
    ['a step is moved to another run', (steps: any[]) => (steps[1].runId = 'another-run'), 2],
    ['a link is edited', (steps: any[]) => (steps[2].prevHash = 'f'.repeat(64)), 3],
  ])('fails when %s', async (_name, change, at) => {
    const { set, result } = await run();

    change(set.tables.agentSteps);

    const check = await verifyRunChain(set.client, result.runId);

    expect(check.ok).toBe(false);
    // A step moved away from the run leaves a gap in this one.
    expect(check.brokenAtStep ?? at).toBe(at);
    expect(check.problem).toBeTruthy();
  });

  it('fails when an edited step is given a matching hash but the chain after it no longer follows', async () => {
    const { set, result } = await run();
    const steps = set.tables.agentSteps;

    steps[1].resultSummary = 'rewritten';
    steps[1].hash = sha(`${steps[1].prevHash}\nnot the content`);

    const check = await verifyRunChain(set.client, result.runId);

    expect(check.ok).toBe(false);
    expect(check.brokenAtStep).toBe(2);
  });

  it('fails when a step in the middle is deleted, or the last steps are cut off', async () => {
    const middle = await run();

    middle.set.tables.agentSteps.splice(1, 1);
    expect(await verifyRunChain(middle.set.client, middle.result.runId)).toMatchObject({ ok: false, brokenAtStep: 2 });

    const tail = await run();

    tail.set.tables.agentSteps.splice(2, 2);
    expect(await verifyRunChain(tail.set.client, tail.result.runId)).toMatchObject({ ok: false });
    expect((await verifyRunChain(tail.set.client, tail.result.runId)).problem).toContain('missing');

    const soft = await run();

    soft.set.tables.agentSteps[2].deletedAt = '2026-12-08T07:00:00.000Z';
    expect(await verifyRunChain(soft.set.client, soft.result.runId)).toMatchObject({ ok: false });
  });

  it('does not accept values that only look the same: numbers and times are compared as the CRM may hand them back', async () => {
    const { set, result } = await run();

    set.tables.agentSteps.forEach((step) => {
      step.stepNumber = String(step.stepNumber);
      step.costUsd = String(step.costUsd);
      step.at = new Date(step.at).toISOString().replace('.000Z', '.000000Z');
    });

    expect((await verifyRunChain(set.client, result.runId)).ok).toBe(true);
  });

  it('says plainly that a run from before the chain cannot be checked', async () => {
    const set = setUp({
      changes: {
        agentRuns: [{ id: 'old', state: 'DONE', stepCount: 1 }],
        agentSteps: [{ id: 's', runId: 'old', stepNumber: 1, toolName: 'get_company', outcome: 'OK', costUsd: 0, at: NOW.toISOString() }],
      },
    });
    const check = await verifyRunChain(set.client, 'old');

    expect(check).toMatchObject({ ok: false });
    expect(check.problem).toContain('before steps were chained');
  });

  it('a run that is still going is checked as far as it has got', async () => {
    const set = setUp();
    let midway: unknown;
    const agent = fakeAgent(useTool('get_budget_status'), finish());

    await runAgent(contextOf(set, agent), {
      goal: 'Look around.',
      handlers: { get_budget_status: async () => ((midway = await verifyRunChain(set.client, set.tables.agentRuns[0].id)), {}) },
    });

    expect(midway).toMatchObject({ ok: true, steps: 0, inProgress: true });
  });

  it('keys never reach a hashed step', async () => {
    const set = setUp();
    const agent = fakeAgent(useTool('get_company', { companyId: KEY }), finish());

    await runAgent(contextOf(set, agent), { goal: 'Look around.' });

    expect(JSON.stringify(set.tables.agentSteps)).not.toContain(KEY);
  });
});

describe('structured log lines', () => {
  it('carry the run id and the step number, are one JSON object each, and hold no goal, argument or result text', async () => {
    const set = setUp();
    const agent = fakeAgent(useTool('get_company', { companyId: 'company-1' }), useTool('get_budget_status'), finish());
    const result = await runAgent(contextOf(set, agent), { goal: 'A secret goal about Acme.', companyId: 'company-1' });
    const steps = set.logs.filter((line) => line.event === 'step');

    expect(set.logs.map((line) => line.event)).toEqual(['queued', 'started', 'step', 'step', 'step', 'ended']);
    expect(steps.map((line) => [line.runId, line.step])).toEqual([[result.runId, 1], [result.runId, 2], [result.runId, 3]]);
    expect(steps.map((line) => line.tool)).toEqual(['get_company', 'get_budget_status', '(final answer)']);
    expect(set.logs.at(-1)).toMatchObject({ event: 'ended', runId: result.runId, state: 'DONE', steps: 3, chainOk: true });
    expect(() => JSON.parse(JSON.stringify(set.logs))).not.toThrow();
    expect(JSON.stringify(set.logs)).not.toMatch(/secret goal|Northwind|asha@/i);
  });

  it('are printed as one JSON line each when nothing else is given', async () => {
    const set = setUp();
    const printed: string[] = [];
    const original = console.log;

    console.log = (line: string) => printed.push(line);

    try {
      const { log: _ignored, ...context } = contextOf(set, fakeAgent(finish()));

      await runAgent(context, { goal: 'Look around.' });
    } finally {
      console.log = original;
    }

    expect(printed.length).toBeGreaterThanOrEqual(3);
    expect(printed.map((line) => JSON.parse(line)).every((line) => line.component === 'knitting-agent' && line.event)).toBe(true);
  });

  it('record a refusal to start and a cancel', async () => {
    const set = setUp({ changes: { agentRuns: [{ id: 'busy', state: 'RUNNING', companyKey: 'company-1', leaseUntil: later(60).toISOString() }] } });

    await runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Go.', companyId: 'company-1' }).catch(() => undefined);

    expect(set.logs.map((line) => line.event)).toEqual(['queued', 'refused']);
  });
});

describe('the route and the screens', () => {
  it('has api methods for every lifecycle action', async () => {
    const posted: unknown[] = [];
    const api = createAiApi({ post: async (_path, body) => (posted.push(body), { ok: true, data: {} }) as never });

    await api.agentRunList();
    await api.agentRun('r1');
    await api.agentCancel('r1');
    await api.agentStopAllStatus();
    await api.agentStopAllSet(true);

    expect(posted).toEqual([
      { action: 'agentRunList' },
      { action: 'agentRunGet', runId: 'r1' },
      { action: 'agentCancel', runId: 'r1' },
      { action: 'agentStopAllStatus' },
      { action: 'agentStopAllSet', stopped: true },
    ]);
  });

  it('shows an agent note, which has no score, as "Not scored" and never "0 of 30"', () => {
    const note = describeResearch({ summary: 'A note.', explanation: 'Agent note.', promptVersion: 'agent-v1', model: 'm' });

    expect(note.scored).toBe(false);
    expect(note.score).toBeUndefined();
    expect(note.breakdown.map((row) => row.points)).toEqual(Array(5).fill('Not scored'));
    expect(JSON.stringify(note)).not.toMatch(/0 of \d+/);
  });

  it('still shows a real score of zero as 0 of 30', () => {
    const scored = describeResearch({
      score: 8,
      roleScore: 0,
      skillsScore: 8,
      companyScore: 0,
      hiringScore: 0,
      contactScore: 0,
      overrideScore: null,
      recommendation: 'SKIP',
    });

    expect(scored.scored).toBe(true);
    expect(scored.breakdown[0].points).toBe('0 of 30');
    expect(scored.breakdown[1].points).toBe('8 of 25');
  });
});
