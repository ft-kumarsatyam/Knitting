// Plan step A3: concurrency and failure tests for the agent loop, beyond those of A1. Timing is
// varied on purpose: the CRM answers after a seeded random delay, so a failure can be run again
// from its seed. The CRM and Claude are stand-ins; what these show is what Knitting does with the
// races and failures, not how the real CRM behaves under load.
import { describe, expect, it } from 'vitest';

import { type AgentAiClient, type AgentResponse } from 'src/ai/agent/agent-client';
import { setStopAll } from 'src/ai/agent/control';
import { cancelRun, RunRefused, runScheduledAgentCleanup } from 'src/ai/agent/lifecycle';
import { runAgent } from 'src/ai/agent/loop';
import { verifyRunChain } from 'src/ai/agent/chain';
import { monthSpendUsd } from 'src/ai/budget';
import { handleAiRequest } from 'src/ai/handle-request';
import { AI_VARIABLES } from 'src/ai/settings';
import { KEY, NOW, setUp } from 'src/ai/__tests__/fake';
import {
  checkingAi,
  contextOf,
  DRAFT_TEXT,
  fakeAgent,
  finish,
  modelTurn,
  useTool,
  usageOf,
} from 'src/ai/__tests__/agent-fake';
import { GOAL, lastResult, play, seeded, spies } from 'src/ai/__tests__/agent-adversary';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (condition: () => boolean, ms = 3000) => {
  const started = Date.now();

  while (!condition()) {
    if (Date.now() - started > ms) throw new Error('timed out waiting');

    await sleep(1);
  }
};

type Set = ReturnType<typeof setUp>;

// Every CRM call waits a seeded random time before and after it is applied, and the most runs that
// were RUNNING at once, in total and per company, is noted after every write.
const jitter = (set: Set, rand: () => number, maxMs: number) => {
  const query = set.client.query;
  const mutation = set.client.mutation;
  const most = { total: 0, perCompany: 0 };

  set.client.query = async (selection) => {
    await sleep(rand() * maxMs);

    const answer = await query(selection);

    await sleep(rand() * maxMs);

    return answer;
  };
  set.client.mutation = async (selection) => {
    await sleep(rand() * maxMs);

    const answer = await mutation(selection);
    const running = set.tables.agentRuns.filter((run) => run.state === 'RUNNING');
    const counts = new Map<string, number>();

    for (const run of running) counts.set(String(run.companyKey), (counts.get(String(run.companyKey)) ?? 0) + 1);

    most.total = Math.max(most.total, running.length);
    most.perCompany = Math.max(most.perCompany, ...counts.values(), 0);

    await sleep(rand() * maxMs);

    return answer;
  };

  return most;
};

// The next write that matches fails once (or `times` times) with a plain CRM error.
const failWrites = (set: Set, matches: (name: string, data: any) => boolean, times = 1) => {
  const mutation = set.client.mutation;
  let left = times;

  set.client.mutation = async (selection: any) => {
    const [name] = Object.keys(selection);

    if (left > 0 && matches(name, selection[name].__args.data)) {
      left -= 1;

      throw new Error('The CRM refused.');
    }

    return mutation(selection);
  };
};

const slowTurn = (rand: () => number): { ai: AgentAiClient } => ({
  ai: {
    turn: async () => {
      await sleep(rand() * 15);

      return finish();
    },
  },
});

const states = (set: Set) => set.tables.agentRuns.map((run) => run.state).sort();
const noneActive = (set: Set) => set.tables.agentRuns.filter((run) => run.state === 'QUEUED' || run.state === 'RUNNING');

const SEEDS = Array.from({ length: 24 }, (_, at) => at);

describe('two runs on one company, started at many offsets with a slow, uneven CRM', () => {
  it.each(SEEDS)('seed %i: never two running, at most one finishes, nothing is left half-started', async (seed) => {
    const rand = seeded(seed);
    const set = setUp();
    const most = jitter(set, rand, 3);
    const offset = rand() * 25;
    const outcomes = await Promise.allSettled([
      runAgent(contextOf(set, slowTurn(rand) as never), { goal: 'First.', companyId: 'company-1' }),
      sleep(offset).then(() => runAgent(contextOf(set, slowTurn(rand) as never), { goal: 'Second.', companyId: 'company-1' })),
    ]);
    const done = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const refused = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');

    expect(most.perCompany).toBeLessThanOrEqual(1);
    // A tie may leave nobody running (both give way); it never lets two in.
    expect(done.length).toBeLessThanOrEqual(1);
    expect(refused.every((outcome) => outcome.reason instanceof RunRefused)).toBe(true);
    expect(done.length + refused.length).toBe(2);
    expect(noneActive(set)).toEqual([]);
    expect(set.tables.agentRuns.filter((run) => run.state === 'DONE')).toHaveLength(done.length);
    expect(set.tables.agentRuns.filter((run) => run.state === 'CANCELLED').every((run) => String(run.note).startsWith('Not started'))).toBe(true);
    // Whoever ran has a clean record.
    for (const run of set.tables.agentRuns.filter((entry) => entry.state === 'DONE')) {
      expect((await verifyRunChain(set.client, run.id)).ok).toBe(true);
    }
  });

  it('a second run that starts a tick before the first finishes is still refused, and one that starts after is allowed', async () => {
    const set = setUp();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const first = runAgent(contextOf(set, fakeAgent(useTool('get_budget_status'), finish())), {
      goal: 'First.',
      companyId: 'company-1',
      handlers: { get_budget_status: async () => (await held, {}) },
    });

    // Its first turn is over and its tool is now running.
    await until(() => set.tables.aiUsages[0]?.state === 'DONE');
    await expect(runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Second.', companyId: 'company-1' })).rejects.toBeInstanceOf(RunRefused);
    release();
    await first;
    await expect(runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Third.', companyId: 'company-1' })).resolves.toMatchObject({ state: 'DONE' });
    expect(states(set)).toEqual(['CANCELLED', 'DONE', 'DONE']);
  });

  it.each([0, 1, 2, 3, 4, 5])('six runs for one company started in a burst (seed %i): at most one in, none left active', async (seed) => {
    const rand = seeded(seed + 100);
    const set = setUp();
    const most = jitter(set, rand, 2);
    const outcomes = await Promise.allSettled(
      Array.from({ length: 6 }, (_, at) =>
        sleep(rand() * 12).then(() => runAgent(contextOf(set, slowTurn(rand) as never), { goal: `Run ${at}.`, companyId: 'company-1' })),
      ),
    );

    expect(most.perCompany).toBeLessThanOrEqual(1);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled').length).toBeLessThanOrEqual(1);
    expect(outcomes.filter((outcome) => outcome.status === 'rejected').every((outcome) => (outcome as PromiseRejectedResult).reason instanceof RunRefused)).toBe(true);
    expect(noneActive(set)).toEqual([]);
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7])('through the route (offset %i ticks): one run is made and the other is told why', async (offset) => {
    const set = setUp();
    const body = { action: 'agentResearch', companyId: 'company-1' };
    const slow = (): AgentAiClient => ({ turn: async () => (await sleep(20), finish()) });
    const dependencies = { ...set.dependencies, createAgentAi: slow };
    const ask = () => handleAiRequest({ userWorkspaceId: 'workspace-user', body }, dependencies);
    const [a, b] = await Promise.all([
      ask(),
      (async () => {
        for (let at = 0; at < offset; at += 1) await Promise.resolve();

        return ask();
      })(),
    ]);
    const ok = [a, b].filter((response) => response.ok);
    const refused = [a, b].filter((response) => !response.ok);

    expect(ok.length).toBeLessThanOrEqual(1);
    expect(ok.length + refused.length).toBe(2);
    refused.forEach((response) => expect((response as any).error).toMatch(/Only one may run per company|already active/));
    expect(noneActive(set)).toEqual([]);
  });
});

describe('the most runs at once, with a slow, uneven CRM', () => {
  const companies = Array.from({ length: 5 }, (_, at) => ({ id: `company-${at + 1}`, name: `Company ${at + 1}` }));

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('seed %i: no more than the limit are ever running together', async (seed) => {
    const rand = seeded(seed + 500);
    const limit = 1 + (seed % 3);
    const set = setUp({ changes: { companies } });
    const most = jitter(set, rand, 3);
    const outcomes = await Promise.allSettled(
      companies.map((company) =>
        sleep(rand() * 20).then(() => runAgent({ ...contextOf(set, slowTurn(rand) as never), maxConcurrent: limit }, { goal: 'Go.', companyId: company.id })),
      ),
    );

    expect(most.total).toBeLessThanOrEqual(limit);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled').length).toBeLessThanOrEqual(limit);
    expect(outcomes.filter((outcome) => outcome.status === 'rejected').every((outcome) => (outcome as PromiseRejectedResult).reason instanceof RunRefused)).toBe(true);
    expect(noneActive(set)).toEqual([]);
  });
});

describe('cancel and Stop all agents while a tool is running', () => {
  it('cancel during a tool call: that tool is recorded, and the owner starting the run again at once is allowed', async () => {
    const set = setUp();
    let again: Awaited<ReturnType<typeof runAgent>> | undefined;
    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const first = await runAgent(contextOf(set, agent), {
      goal: 'First.',
      companyId: 'company-1',
      handlers: {
        get_budget_status: async () => {
          await cancelRun(set.client, set.tables.agentRuns[0].id, NOW);
          // Still inside the tool, the owner starts the run again: the cancelled one holds no place.
          again = await runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Again.', companyId: 'company-1' });

          return { ok: true };
        },
      },
    });

    expect(first.state).toBe('CANCELLED');
    expect(first.steps).toEqual([expect.objectContaining({ toolName: 'get_budget_status', outcome: 'OK' })]);
    expect(agent.requests).toHaveLength(1);
    expect(again?.state).toBe('DONE');
    expect(states(set)).toEqual(['CANCELLED', 'DONE']);
    expect(first.chain.ok).toBe(true);
    expect(again?.chain.ok).toBe(true);
    // The cancelled run was not turned into something else by finishing.
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'CANCELLED' });
    expect(set.tables.agentRuns[0].note).toContain('Cancelled by the owner');
  });

  it('Stop all agents during a tool call: the tool finishes and is recorded, no further turn, no new run until it is off', async () => {
    const set = setUp();
    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const result = await runAgent(contextOf(set, agent), {
      goal: 'First.',
      companyId: 'company-1',
      handlers: {
        get_budget_status: async () => {
          await setStopAll(set.client, true, NOW, 'Owner pressed stop');

          return { ok: true };
        },
      },
    });

    expect(result.state).toBe('STOPPED');
    expect(result.note).toContain('Stop all agents');
    expect(result.steps).toEqual([expect.objectContaining({ toolName: 'get_budget_status', outcome: 'OK' })]);
    expect(agent.requests).toHaveLength(1);
    expect(result.chain.ok).toBe(true);
    expect(set.tables.agentRuns[0].finishedAt).toBeTruthy();

    // Nothing starts while it is on, and nothing is created or spent trying.
    const runsBefore = set.tables.agentRuns.length;
    const usageBefore = set.tables.aiUsages.length;
    const blocked = fakeAgent(finish());

    await expect(runAgent(contextOf(set, blocked), { goal: 'Second.', companyId: 'company-1' })).rejects.toThrow('All agents are stopped');
    expect(set.tables.agentRuns).toHaveLength(runsBefore);
    expect(set.tables.aiUsages).toHaveLength(usageBefore);
    expect(blocked.requests).toEqual([]);

    await setStopAll(set.client, false, NOW);
    await expect(runAgent(contextOf(set, fakeAgent(finish())), { goal: 'Third.', companyId: 'company-1' })).resolves.toMatchObject({ state: 'DONE' });
  });

  it('Stop all agents during a tool call stops a second run that is waiting in the same moment', async () => {
    const set = setUp({ changes: { companies: [{ id: 'company-1', name: 'A' }, { id: 'company-2', name: 'B' }] } });
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const one = fakeAgent(useTool('get_budget_status'), finish());
    const two = fakeAgent(useTool('get_budget_status'), finish());
    const handlers = { get_budget_status: async () => (await held, { ok: true }) };
    const a = runAgent(contextOf(set, one), { goal: 'A.', companyId: 'company-1', handlers });
    const b = runAgent(contextOf(set, two), { goal: 'B.', companyId: 'company-2', handlers });

    await until(() => set.tables.aiUsages.filter((usage) => usage.state === 'DONE').length === 2);
    await setStopAll(set.client, true, NOW);
    release();

    const [first, second] = await Promise.all([a, b]);

    expect([first.state, second.state]).toEqual(['STOPPED', 'STOPPED']);
    expect(one.requests).toHaveLength(1);
    expect(two.requests).toHaveLength(1);
    expect(noneActive(set)).toEqual([]);
  });

  it('cancel and Stop all agents in the same moment: one ending stands, the record and the result agree', async () => {
    const set = setUp();
    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const result = await runAgent(contextOf(set, agent), {
      goal: 'First.',
      handlers: {
        get_budget_status: async () => {
          await Promise.all([cancelRun(set.client, set.tables.agentRuns[0].id, NOW), setStopAll(set.client, true, NOW)]);

          return { ok: true };
        },
      },
    });

    expect(['CANCELLED', 'STOPPED']).toContain(result.state);
    expect(set.tables.agentRuns[0].state).toBe(result.state);
    expect(agent.requests).toHaveLength(1);
    expect(set.tables.agentSteps).toHaveLength(1);
    expect(result.chain.ok).toBe(true);
  });
});

describe('a run that crashed', () => {
  const clockAt = () => {
    let at = NOW.getTime();

    return { now: () => new Date(at), advance: (ms: number) => (at += ms) };
  };

  it('the process dies mid-turn: an early restart is refused, cleanup closes it after the lease, the restart then runs', async () => {
    const set = setUp();
    const clock = clockAt();
    // A model turn that never comes back: the process is gone.
    const dead: AgentAiClient = { turn: () => new Promise<never>(() => undefined) };

    void runAgent(contextOf(set, { ai: dead } as never, clock.now), { goal: 'Crashes.', companyId: 'company-1' }).catch(() => undefined);
    await until(() => set.tables.aiUsages.length === 1);

    const crashed = set.tables.agentRuns[0].id;

    expect(set.tables.agentRuns[0].state).toBe('RUNNING');

    // One minute later the lease still holds: another run for this company is refused.
    clock.advance(60_000);
    await expect(runAgent(contextOf(set, fakeAgent(finish()), clock.now), { goal: 'Too early.', companyId: 'company-1' })).rejects.toThrow('Only one may run per company');

    // Five minutes after the last sign of life, the scheduled cleanup closes it without spending anything.
    clock.advance(4 * 60_000);

    const usageBefore = set.tables.aiUsages.length;
    const cleaned = await runScheduledAgentCleanup({ client: set.client, now: clock.now });

    expect(cleaned).toEqual({ closed: 1 });
    expect(set.tables.agentRuns.find((run) => run.id === crashed)).toMatchObject({ state: 'FAILED' });
    expect(set.tables.agentRuns.find((run) => run.id === crashed).note).toContain('stopped reporting');
    expect(set.tables.aiUsages).toHaveLength(usageBefore);

    const restart = await runAgent(contextOf(set, fakeAgent(finish()), clock.now), { goal: 'Restart.', companyId: 'company-1' });

    expect(restart.state).toBe('DONE');
    expect(restart.chain.ok).toBe(true);
    // The turn that was in flight when it died may have been charged, and is still counted as held.
    expect(set.tables.aiUsages.find((usage) => usage.state === 'RUNNING')).toBeTruthy();
  });

  it('the next request closes a crashed run on its own, with no scheduled function', async () => {
    const set = setUp();
    const clock = clockAt();
    const dead: AgentAiClient = { turn: () => new Promise<never>(() => undefined) };

    void runAgent(contextOf(set, { ai: dead } as never, clock.now), { goal: 'Crashes.', companyId: 'company-1' }).catch(() => undefined);
    await until(() => set.tables.aiUsages.length === 1);
    clock.advance(5 * 60_000);

    const restart = await runAgent(contextOf(set, fakeAgent(finish()), clock.now), { goal: 'Restart.', companyId: 'company-1' });

    expect(restart.state).toBe('DONE');
    expect(states(set)).toEqual(['DONE', 'FAILED']);
    expect(set.logs.some((line) => line.event === 'stale-closed')).toBe(true);
  });

  it('a run that was only slow and wakes after it was closed does nothing more: no tool runs, it ends FAILED, the newer run is untouched', async () => {
    const set = setUp();
    const clock = clockAt();
    let wake!: (response: AgentResponse) => void;
    const slow: AgentAiClient = { turn: () => new Promise<AgentResponse>((resolve) => (wake = resolve)) };
    const spy = spies();
    const zombie = runAgent(contextOf(set, { ai: slow } as never, clock.now), { goal: 'Slow.', companyId: 'company-1', handlers: spy.handlers });

    await until(() => typeof wake === 'function');
    clock.advance(5 * 60_000);

    const newer = await runAgent(contextOf(set, fakeAgent(finish()), clock.now), { goal: 'Newer.', companyId: 'company-1' });

    expect(newer.state).toBe('DONE');
    expect(set.tables.agentRuns[0].state).toBe('FAILED');

    // The slow run's turn comes back asking for a tool.
    wake(useTool('get_budget_status'));

    const woke = await zombie;

    expect(woke.state).toBe('FAILED');
    expect(woke.note).toContain('stopped reporting');
    expect(spy.calls).toEqual([]);
    expect(set.tables.agentSteps.filter((step) => step.runId === woke.runId)).toEqual([expect.objectContaining({ outcome: 'REFUSED' })]);
    expect(set.tables.agentRuns.find((run) => run.id === newer.runId)).toMatchObject({ state: 'DONE' });
    expect(woke.chain.ok).toBe(true);
    expect(noneActive(set)).toEqual([]);
  });

  it('the CRM goes away in the middle of a step: the run cannot be recorded, nothing is lost silently, and cleanup and a restart work', async () => {
    const set = setUp();
    const clock = clockAt();
    const query = set.client.query;
    const mutation = set.client.mutation;
    let down = false;

    set.client.query = async (selection) => (down ? Promise.reject(new Error(`CRM unreachable (${KEY})`)) : query(selection));
    set.client.mutation = async (selection) => (down ? Promise.reject(new Error(`CRM unreachable (${KEY})`)) : mutation(selection));

    const agent = fakeAgent(useTool('get_budget_status'), finish());

    await expect(
      runAgent(contextOf(set, agent, clock.now), {
        goal: 'Dies.',
        companyId: 'company-1',
        handlers: {
          get_budget_status: async () => {
            down = true;

            return { ok: true };
          },
        },
      }),
    ).rejects.toThrow('CRM unreachable');

    down = false;
    // The run could not close itself, so it is still marked as going, with a lease.
    expect(set.tables.agentRuns[0].state).toBe('RUNNING');
    expect(agent.requests).toHaveLength(1);

    clock.advance(5 * 60_000);
    expect(await runScheduledAgentCleanup({ client: set.client, now: clock.now })).toEqual({ closed: 1 });

    const restart = await runAgent(contextOf(set, fakeAgent(finish()), clock.now), { goal: 'Restart.', companyId: 'company-1' });

    expect(restart.state).toBe('DONE');
  });

  it('the route never hands the key back when the CRM fails under it', async () => {
    const set = setUp();
    const mutation = set.client.mutation;

    set.client.mutation = async (selection: any) => {
      if (Object.keys(selection)[0] === 'createAgentStep') throw new Error(`The CRM said no to ${KEY}`);

      return mutation(selection);
    };

    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const response = await handleAiRequest(
      { userWorkspaceId: 'u', body: { action: 'agentResearch', companyId: 'company-1' } },
      { ...set.dependencies, settings: { [AI_VARIABLES.apiKey]: KEY }, createAgentAi: () => agent.ai },
    );

    expect(JSON.stringify([response, set.tables.agentRuns, set.tables.agentSteps, set.logs])).not.toContain(KEY);
  });
});

describe('a CRM write that fails in the middle of a step', () => {
  const draftCall = (more: object = {}) => useTool('create_draft', { personId: 'person-1', ...DRAFT_TEXT, factIds: ['skill:ts'], ...more });
  const noteCall = () => useTool('save_research_note', { companyId: 'company-1', summary: 'Makes developer tools.', sources: ['company-1'] });

  it('saving a note fails: the step is an error, nothing half-written is left, and the same call can succeed afterwards', async () => {
    const set = setUp();

    failWrites(set, (name) => name === 'createCompanyResearch');

    const agent = fakeAgent(useTool('get_company', { companyId: 'company-1' }), noteCall(), noteCall(), finish());
    const { result, safe } = await play(set, agent);

    expect(result.state).toBe('DONE');
    expect(result.steps.map((step) => step.outcome)).toEqual(['OK', 'ERROR', 'OK', 'OK']);
    expect(set.tables.companyResearches).toHaveLength(1);
    expect(set.tables.agentSteps[1].resultSummary).toBe('The CRM refused.');
    safe();
  });

  it('saving a draft fails after the check passed: no draft, the check is paid for, the allowance of three is not used up, and a retry saves one', async () => {
    const set = setUp({ ai: checkingAi() });

    failWrites(set, (name) => name === 'createOutreachMessage');

    const agent = fakeAgent(draftCall(), draftCall(), finish());
    const { result, safe } = await play(set, agent);

    expect(result.state).toBe('DONE');
    expect(result.steps.map((step) => step.outcome)).toEqual(['REFUSED', 'OK', 'OK']);
    expect(set.tables.agentSteps[0].resultSummary).toBe('The CRM refused.');
    expect(set.tables.outreachMessages).toHaveLength(1);
    expect(set.tables.aiUsages.filter((usage) => usage.taskType === 'CHECK' && usage.state === 'DONE')).toHaveLength(2);
    safe({ drafts: 1 });
  });

  it('the usage record of a turn cannot be completed: the run fails, and the turn is still counted, at its worst, in the month', async () => {
    const set = setUp();

    failWrites(set, (name, data) => name === 'updateAiUsage' && data.state === 'DONE');

    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const result = await runAgent(contextOf(set, agent), { goal: GOAL });

    expect(result.state).toBe('FAILED');
    expect(agent.requests).toHaveLength(1);
    expect(set.tables.aiUsages[0].state).toBe('RUNNING');
    expect(await monthSpendUsd(set.client, NOW)).toBeGreaterThan(0.1);
    expect(set.tables.agentRuns[0].finishedAt).toBeTruthy();
  });

  it('the run record cannot be updated after a step: the step stays on record and chained, and the run ends FAILED', async () => {
    const set = setUp();

    failWrites(set, (name, data) => name === 'updateAgentRun' && 'stepCount' in data && !('state' in data));

    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const result = await runAgent(contextOf(set, agent), { goal: GOAL });

    expect(result.state).toBe('FAILED');
    expect(set.tables.agentSteps).toHaveLength(1);
    expect(result.chain.ok).toBe(true);
    expect(agent.requests).toHaveLength(1);
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'FAILED', chainHead: set.tables.agentSteps[0].hash });
  });

  it('the step row cannot be written after a note was saved: the run fails and goes no further, and the note is the one thing done', async () => {
    const set = setUp();

    failWrites(set, (name, data) => name === 'createAgentStep' && data.toolName === 'save_research_note');

    const agent = fakeAgent(useTool('get_company', { companyId: 'company-1' }), noteCall(), finish());
    const result = await runAgent(contextOf(set, agent), { goal: GOAL });

    expect(result.state).toBe('FAILED');
    expect(agent.requests).toHaveLength(2);
    expect(set.tables.companyResearches).toHaveLength(1);
    expect(set.tables.agentRuns[0].finishedAt).toBeTruthy();
    // The step that could not be written is counted by the run but is not there: the check says so
    // plainly, which is the truth, and the run itself shows FAILED.
    expect(result.chain).toMatchObject({ ok: false, steps: 1 });
    expect(result.chain.problem).toContain('recorded 2 steps but only 1 are there');
    expect(set.tables.agentSteps).toHaveLength(1);
  });

  it('the run cannot take its place (the CRM fails): it is closed as failed, not left queued, and nothing was spent', async () => {
    const set = setUp();

    failWrites(set, (name, data) => name === 'updateAgentRun' && data.state === 'RUNNING');

    const agent = fakeAgent(finish());

    await expect(runAgent(contextOf(set, agent), { goal: GOAL, companyId: 'company-1' })).rejects.toThrow('The CRM refused.');
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'FAILED' });
    expect(set.tables.agentRuns[0].note).toContain('before it started');
    expect(agent.requests).toEqual([]);
    expect(set.tables.aiUsages).toEqual([]);
  });

  it('the run cannot even be created: nothing is spent and no turn is asked for', async () => {
    const set = setUp();

    failWrites(set, (name) => name === 'createAgentRun');

    const agent = fakeAgent(finish());

    await expect(runAgent(contextOf(set, agent), { goal: GOAL })).rejects.toThrow('The CRM refused.');
    expect(agent.requests).toEqual([]);
    expect(set.tables.aiUsages).toEqual([]);
  });
});

describe('a reply from the model that is wrong in form', () => {
  const reply = (more: Record<string, unknown>): AgentResponse => ({ ...finish(), ...more }) as AgentResponse;
  const attempt = (more: Record<string, unknown> = {}) => ({ ...usageOf(), ...more });

  const MALFORMED: [label: string, response: unknown][] = [
    ['no content at all', reply({ content: undefined })],
    ['content that is text', reply({ content: 'Done.' })],
    ['content with a null in it', reply({ content: [null] })],
    ['content with a block that has no type', reply({ content: [{ text: 'hi' }] })],
    ['no stop reason', reply({ stopReason: undefined })],
    ['a stop reason that is not text', reply({ stopReason: 3 })],
    ['no model', reply({ model: undefined })],
    ['no usage at all', reply({ attempts: undefined })],
    ['an empty list of usage', reply({ attempts: [] })],
    ['a usage that is not an object', reply({ attempts: [null] })],
    ['NaN tokens', reply({ attempts: [attempt({ outputTokens: NaN })] })],
    ['negative tokens', reply({ attempts: [attempt({ outputTokens: -1_000_000_000 })] })],
    ['infinite tokens', reply({ attempts: [attempt({ inputTokens: Infinity })] })],
    ['tokens as text', reply({ attempts: [attempt({ outputTokens: '5' })] })],
    ['no reply object', undefined],
    ['a null reply', null],
  ];

  it.each(MALFORMED)('%s: the run fails, the turn is counted at its worst, nothing is saved, and it does not go on', async (_label, response) => {
    const set = setUp();
    const agent = fakeAgent(response as never, finish());
    const result = await runAgent(contextOf(set, agent), { goal: GOAL, maxUsd: 2 });

    expect(result.state).toBe('FAILED');
    expect(agent.requests).toHaveLength(1);
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'FAILED' });
    expect(set.tables.agentRuns[0].finishedAt).toBeTruthy();
    expect(result.costUsd).toBeGreaterThan(0);
    expect(Number.isFinite(result.costUsd)).toBe(true);
    expect(set.tables.aiUsages[0].state).toMatch(/UNKNOWN|DONE|RUNNING/);
    expect(await monthSpendUsd(set.client, NOW)).toBeGreaterThan(0);
    expect(set.tables.companyResearches).toEqual([]);
    expect(set.tables.outreachMessages).toEqual([]);
    expect(result.chain.ok).toBe(true);
    expect(noneActive(set)).toEqual([]);
  });

  it('an empty answer that says it is finished ends the run with a clear note and saves nothing', async () => {
    const set = setUp();
    const agent = fakeAgent(modelTurn([], 'end_turn'));
    const { result, safe } = await play(set, agent);

    expect(result.state).toBe('DONE');
    expect(result.note).toBe('The agent finished without a closing note.');
    expect(set.tables.agentSteps[0]).toMatchObject({ toolName: '(final answer)', resultSummary: 'No text.' });
    safe();
  });

  it('an empty answer that claims it wants a tool but has none is a failure, not a loop', async () => {
    const set = setUp();
    const agent = fakeAgent(modelTurn([], 'tool_use'), modelTurn([], 'tool_use'));
    const { result, safe } = await play(set, agent);

    expect(result.state).toBe('FAILED');
    expect(agent.requests).toHaveLength(1);
    safe();
  });

  it.each(['pause_turn', 'stop_sequence', 'model_context_window_exceeded', 'something_new'])('a stop reason of %s with no tool ends the run as failed', async (reason) => {
    const set = setUp();
    const agent = fakeAgent(modelTurn([{ type: 'text', text: 'partial' }], reason), finish());
    const { result, safe } = await play(set, agent);

    expect(result.state).toBe('FAILED');
    expect(result.note).toContain(reason);
    safe();
  });

  it.each([
    ['no input', undefined],
    ['null input', null],
    ['text input', 'get_company'],
    ['list input', []],
  ])('a tool call with %s is answered and recorded, and the run is not stuck', async (_label, input) => {
    const set = setUp();
    const spy = spies();
    const agent = fakeAgent(modelTurn([{ type: 'tool_use', id: 'tu_1', name: 'get_company', input }], 'tool_use'), finish());
    const { result, safe } = await play(set, agent, { handlers: spy.handlers });

    expect(result.state).toBe('DONE');
    expect(spy.calls).toEqual([]);
    expect(lastResult(agent.requests[1])).toMatchObject({ tool_use_id: 'tu_1', is_error: true });
    safe();
  });

  it('a tool call with no id is answered with an empty id and does not crash the run', async () => {
    const set = setUp();
    const agent = fakeAgent(modelTurn([{ type: 'tool_use', name: 'get_budget_status', input: {} }], 'tool_use'), finish());
    const { result, safe } = await play(set, agent);

    expect(result.state).toBe('DONE');
    expect(lastResult(agent.requests[1]).tool_use_id).toBe('');
    safe();
  });

  it('two tool calls at once where the first is refused: neither runs, both are answered, and the run goes on', async () => {
    const set = setUp();
    const spy = spies();
    const agent = fakeAgent(
      modelTurn(
        [
          { type: 'tool_use', id: 'a', name: 'get_company', input: {} },
          { type: 'tool_use', id: 'b', name: 'get_profile_facts', input: {} },
        ],
        'tool_use',
      ),
      finish(),
    );
    const { result, safe } = await play(set, agent, { handlers: spy.handlers });

    expect(result.state).toBe('DONE');
    expect(spy.calls).toEqual([]);
    expect(agent.requests[1].messages.at(-1)!.content).toHaveLength(2);
    expect(result.steps.map((step) => step.outcome)).toEqual(['REFUSED', 'REFUSED', 'OK']);
    safe();
  });

  it('a thousand tool calls in one reply cost at most the step cap in rows, and end the run at the cap', async () => {
    const set = setUp();
    const spy = spies();
    const blocks = Array.from({ length: 1000 }, (_, at) => ({ type: 'tool_use', id: `tu_${at}`, name: 'get_budget_status', input: {} }));
    const agent = fakeAgent(modelTurn(blocks, 'tool_use'), finish());
    const { result, safe } = await play(set, agent, { maxSteps: 5, handlers: spy.handlers });

    expect(result.state).toBe('STOPPED');
    expect(spy.calls).toEqual(['get_budget_status']);
    expect(set.tables.agentSteps.length).toBeLessThanOrEqual(6);
    expect(agent.requests).toHaveLength(1);
    safe({ maxSteps: 5 });
  });
});

describe('the monthly budget runs out in the middle of a run', () => {
  it('between two turns: the next turn is refused before anything is sent, the tool already run stays recorded', async () => {
    const set = setUp();
    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const { result, safe } = await play(set, agent, {
      handlers: {
        get_budget_status: async () => {
          // Other work in the app spends the rest of the month while this tool runs.
          set.tables.aiUsages.push({ id: 'other-task', taskType: 'RESEARCH', state: 'DONE', estimatedCostUsd: 89.9, startedAt: NOW.toISOString() });

          return { ok: true };
        },
      },
    });

    expect(result.state).toBe('STOPPED');
    expect(result.note).toContain('AI budget');
    expect(result.steps.map((step) => [step.toolName, step.outcome])).toEqual([
      ['get_budget_status', 'OK'],
      ['(model call)', 'REFUSED'],
    ]);
    expect(agent.requests).toHaveLength(1);
    expect(set.tables.aiUsages.at(-1)).toMatchObject({ state: 'REFUSED', estimatedCostUsd: 0 });
    expect(await monthSpendUsd(set.client, NOW)).toBeLessThanOrEqual(90);
    safe();
  });

  // The fact check inside create_draft is its own task against the same budget.
  it.each([89.1, 89.3, 89.5, 89.7, 89.85])('with $%s already spent, a draft is saved only if its check was paid for, and the month never passes the stop', async (spent) => {
    const set = setUp({ ai: checkingAi(), changes: { aiUsages: [{ id: 'old', taskType: 'RESEARCH', state: 'DONE', estimatedCostUsd: spent, startedAt: '2026-12-02T10:00:00.000Z' }] } });
    const agent = fakeAgent(useTool('create_draft', { personId: 'person-1', ...DRAFT_TEXT, factIds: ['skill:ts'] }), finish());
    const result = await runAgent(contextOf(set, agent), { goal: GOAL });
    const month = await monthSpendUsd(set.client, NOW);
    const checked = set.tables.aiUsages.some((usage) => usage.taskType === 'CHECK' && usage.state === 'DONE');

    expect(month).toBeLessThanOrEqual(90);
    expect(set.tables.outreachMessages.length).toBe(checked ? 1 : 0);
    expect(['DONE', 'STOPPED']).toContain(result.state);
    expect(noneActive(set)).toEqual([]);
    expect(result.chain.ok).toBe(true);
  });

  it('two runs and a one-slot month: only one turn is sent in total, and the other is stopped by the budget', async () => {
    const set = setUp({ changes: { aiUsages: [{ id: 'old', estimatedCostUsd: 89.4, startedAt: '2026-12-02T10:00:00.000Z' }] } });
    const one = fakeAgent(finish());
    const two = fakeAgent(finish());
    const results = await Promise.all([
      runAgent(contextOf(set, one), { goal: 'One.', companyId: 'company-1' }).catch((error) => error),
      runAgent(contextOf(set, two), { goal: 'Two.', companyId: 'company-2' }).catch((error) => error),
    ]);

    expect(one.requests.length + two.requests.length).toBeLessThanOrEqual(1);
    expect(await monthSpendUsd(set.client, NOW)).toBeLessThanOrEqual(90);
    expect(results.length).toBe(2);
  });
});
