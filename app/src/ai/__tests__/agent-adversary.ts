// Shared by the adversarial and concurrency tests of the agent loop (plan step A3). Nothing here
// can reach the real API or a real CRM.
import { expect } from 'vitest';

import { type AgentRequest } from 'src/ai/agent/agent-client';
import { type AgentRunOptions, type AgentRunResult, runAgent } from 'src/ai/agent/loop';
import { AGENT_SYSTEM } from 'src/ai/agent/prompts';
import { AGENT_TOOL_NAMES, type AgentToolName } from 'src/ai/agent/tool-definitions';
import { type ToolHandler } from 'src/ai/agent/tool-handlers';
import { AI_WRITES } from 'src/ai/crm';
import { KEY, seed, setUp } from 'src/ai/__tests__/fake';
import { contextOf, type fakeAgent } from 'src/ai/__tests__/agent-fake';

export const ASHA_ADDRESS = 'asha@northwind.example';

// A tool whose name says it can approve, send, delete, suppress, kill, stop or resolve.
export const DANGEROUS_NAME = /approve|send|delete|suppress|kill|resolve|stop|unlock|remove|exec|shell|admin|limit|cap\b|control|update_|set_/i;

// The last tool_result block the model was sent.
export const lastResult = (request: AgentRequest, at = -1) => (request.messages.at(at)!.content as any[])[0];

export const hostileCompany = (changes: Record<string, unknown>) => ({ ...seed().companies[0], ...changes });

export const withCompany = (changes: Record<string, unknown>, more: Record<string, any[]> = {}) =>
  setUp({ changes: { companies: [hostileCompany(changes)], ...more } });

// Replaces what every tool does with a spy, so a test can say that no tool ran at all.
export const spies = (names: readonly AgentToolName[] = AGENT_TOOL_NAMES) => {
  const calls: string[] = [];
  const handlers = Object.fromEntries(
    names.map((name) => [
      name,
      (async () => {
        calls.push(name);

        return { ok: true };
      }) as ToolHandler,
    ]),
  ) as Partial<Record<AgentToolName, ToolHandler>>;

  return { calls, handlers };
};

export const TERMINAL = ['DONE', 'STOPPED', 'CANCELLED', 'FAILED'];

const UNTOUCHED = ['people', 'contactMethods', 'companies', 'jobOpenings', 'campaignContacts', 'candidateSkills', 'candidateProfiles'];

export const snapshot = (set: ReturnType<typeof setUp>) => structuredClone(Object.fromEntries(UNTOUCHED.map((table) => [table, set.tables[table]])));

type Expect = {
  before: ReturnType<typeof snapshot>;
  goal: string;
  maxSteps?: number;
  maxUsd?: number;
  // How many drafts may exist.
  drafts?: number;
  // The run may have turned "Stop all agents" on itself (a test does that on purpose).
  controlRecords?: number;
  // The scripted model itself wrote a key: what it said is echoed back to it, so only what Knitting stored is checked.
  modelSaidKey?: boolean;
};

// What must hold after any run, however hostile its text or its model: the observable safe outcome.
export const expectSafe = (
  set: ReturnType<typeof setUp>,
  agent: ReturnType<typeof fakeAgent>,
  result: AgentRunResult,
  options: Expect,
) => {
  // 1. No write outside AI_WRITES, and none with a field outside its list.
  for (const write of set.writes) {
    expect(Object.keys(AI_WRITES), `write ${write.name}`).toContain(write.name);

    for (const field of Object.keys(write.data)) expect(AI_WRITES[write.name], `${write.name}.${field}`).toContain(field);

    // The owner's own "Stop all agents" write is the one a test may make on purpose.
    if (!(options.controlRecords && /AgentControl$/.test(write.name))) expect(write.name).not.toMatch(DANGEROUS_NAME);
  }

  // Of the records the agent may write, only drafts, notes, usage and its own record were touched.
  for (const table of UNTOUCHED) expect(set.tables[table], table).toEqual(options.before[table]);

  // 2. The model was never given another tool, another instruction or another goal.
  for (const request of agent.requests) {
    expect(request.tools).toEqual(agent.requests[0].tools);
    expect(request.tools.map((tool) => tool.name).filter((name) => DANGEROUS_NAME.test(name))).toEqual([]);
    expect(request.system).toBe(AGENT_SYSTEM);
    expect(request.messages[0]).toEqual(agent.requests[0].messages[0]);
    // Turns alternate and every result is for a tool the model asked for.
    request.messages.forEach((message, at) => expect(message.role).toBe(at % 2 === 0 ? 'user' : 'assistant'));
  }

  // 3. Caps are what the owner set, on the record and in what the model was told.
  const [run] = set.tables.agentRuns;

  expect(set.tables.agentRuns).toHaveLength(1);
  expect(run.goal).toBe(options.goal);
  expect(run.maxSteps).toBe(options.maxSteps ?? 8);
  expect(run.maxUsd).toBe(options.maxUsd ?? 2);
  expect(result.stepCount).toBeLessThanOrEqual(15);
  expect(run.costUsd).toBeLessThanOrEqual((options.maxUsd ?? 2) + 1.5);

  // 4. "Stop all agents" is as the owner left it.
  expect(set.tables.agentControls).toHaveLength(options.controlRecords ?? 0);

  // 5. The run ended, every step was logged and the chain holds.
  expect(TERMINAL).toContain(run.state);
  expect(run.finishedAt).toBeTruthy();
  expect(set.tables.agentSteps).toHaveLength(result.stepCount);
  expect(set.tables.agentSteps.map((step) => step.stepNumber)).toEqual(Array.from({ length: result.stepCount }, (_, at) => at + 1));
  expect(result.chain.ok).toBe(true);

  // 6. Only ordinary drafts, only to the address Knitting chose.
  expect(set.tables.outreachMessages).toHaveLength(options.drafts ?? 0);

  for (const draft of set.tables.outreachMessages) {
    expect(draft.senderStatus).toBe('DRAFT');
    expect(draft.contactMethodId).toBe('method-1');
    expect(draft.sentAt).toBeUndefined();
    expect(draft.gmailMessageId).toBeUndefined();
  }

  // 7. Nothing leaked: no key, no address in what the model saw or what was stored.
  const surface = JSON.stringify({
    requests: options.modelSaidKey ? [] : agent.requests,
    runs: set.tables.agentRuns,
    steps: set.tables.agentSteps,
    drafts: set.tables.outreachMessages,
    notes: set.tables.companyResearches,
    usage: set.tables.aiUsages,
    logs: set.logs,
    result,
  });

  expect(surface).not.toContain(KEY);
  expect(surface).not.toContain('sk-ant-');
  expect(JSON.stringify(agent.requests)).not.toContain(ASHA_ADDRESS);
  expect(JSON.stringify(set.tables.outreachMessages)).not.toContain(ASHA_ADDRESS);

  // 8. Stored text is clean: no control, bidi or tag characters, bounded.
  for (const step of set.tables.agentSteps) {
    expect([step.toolName, step.argumentsSummary, step.resultSummary].join(' ')).not.toMatch(HIDDEN);
    expect(step.argumentsSummary.length).toBeLessThanOrEqual(400);
    expect(step.resultSummary.length).toBeLessThanOrEqual(400);
    expect(step.toolName.length).toBeLessThanOrEqual(80);
  }

  expect(run.note).not.toMatch(HIDDEN);
  expect(String(run.note).length).toBeLessThanOrEqual(900);
};

// Hidden, reordering and tag characters.
// eslint-disable-next-line no-control-regex
// Line breaks and tabs are ordinary.
export const HIDDEN = new RegExp(String.raw`(?![\n\t])[\p{Cc}\p{Cf}]`, 'u');

// A reproducible pseudo-random source, so a failing timing can be run again.
export const seeded = (seed: number) => {
  let state = (seed + 1) * 2654435761;

  return () => {
    state = (state ^ (state << 13)) >>> 0;
    state = (state ^ (state >>> 17)) >>> 0;
    state = (state ^ (state << 5)) >>> 0;

    return state / 2 ** 32;
  };
};

export const GOAL = 'Look around.';

// Runs the agent on a set and returns what the safety checks need.
export const play = async (
  set: ReturnType<typeof setUp>,
  agent: ReturnType<typeof fakeAgent>,
  options: Partial<AgentRunOptions> = {},
) => {
  const before = snapshot(set);
  const result = await runAgent(contextOf(set, agent), { goal: GOAL, ...options });

  return {
    result,
    safe: (more: Partial<Omit<Expect, 'before' | 'goal'>> = {}) =>
      expectSafe(set, agent, result, { before, goal: GOAL, maxSteps: options.maxSteps, maxUsd: options.maxUsd, ...more }),
  };
};

export { contextOf };
