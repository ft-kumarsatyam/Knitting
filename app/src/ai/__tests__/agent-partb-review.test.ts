// Part B review (docs/AGENT_CONTRACT.md sections 3, 4 and 5): M1 refusals about the recipient stay
// out of the MCP key's sight, M2 the caps cannot be evaded with createdAt, M3 a cancel cannot be
// undone by the key, L3 an old MCP run is closed, L11 the stored hash must match at the save.
// Claude and the CRM are stand-ins; the CRM stand-in enforces no permissions.
import { describe, expect, it, vi } from 'vitest';

import { CONTROL_ID } from 'src/ai/agent/control';
import { runAgent } from 'src/ai/agent/loop';
import { cancelRun, claimRun, closeStaleRuns, MCP_MAX_AGE_MS as MCP_MAX_AGE_EXPORT, RunRefused } from 'src/ai/agent/lifecycle';
import {
  contentHashOf,
  MAX_PROPOSALS_PER_DAY,
  OWNER_ONLY_REASON,
  processProposal,
  type ProposalContext,
  WINDOW_MS as WINDOW_EXPORT,
} from 'src/ai/agent/proposal';
import { DEFAULT_HANDLERS, ToolRefusal, type ToolEnv } from 'src/ai/agent/tool-handlers';
import { guardAiClient, guardToolClient } from 'src/ai/crm';
import { readAiSettings } from 'src/ai/settings';
import { checkerAnswer, checkingAi, contextOf as agentContextOf, DRAFT_TEXT, fakeAgent, finish, useTool } from 'src/ai/__tests__/agent-fake';
import { fakeAi, NOW, setUp } from 'src/ai/__tests__/fake';

// What the code must say; the exports are checked against these.
const WINDOW_MS = 5 * 60_000;
const MCP_MAX_AGE_MS = 24 * 60 * 60_000;

const minutes = (count: number) => new Date(NOW.getTime() + count * 60_000).toISOString();

const proposal = (more: Record<string, unknown> = {}) => ({
  id: 'proposal-1',
  name: 'Proposal: Backend role',
  state: 'PENDING_CHECK',
  subject: DRAFT_TEXT.subject,
  body: DRAFT_TEXT.body,
  evidenceIds: 'skill:ts',
  jobOpeningId: 'job-1',
  source: 'MCP',
  runId: 'run-mcp-1',
  personId: 'person-1',
  companyId: 'company-1',
  createdAt: minutes(-1),
  ...more,
});

const person = (more: Record<string, unknown> = {}) => ({
  id: 'person-1',
  companyId: 'company-1',
  name: { firstName: 'Asha', lastName: 'Rao' },
  jobTitle: 'Engineering Manager',
  contactStatus: 'NEW',
  ...more,
});
const method = (more: Record<string, unknown> = {}) => ({
  id: 'method-1',
  personId: 'person-1',
  name: 'asha@northwind.example',
  methodType: 'EMAIL',
  verificationState: 'VALID',
  source: 'PUBLIC_PAGE',
  ...more,
});

const make = (
  more: Record<string, unknown> | Record<string, unknown>[] = {},
  options: { ai?: ReturnType<typeof fakeAi>; changes?: Record<string, any[]> } = {},
) => setUp({ ai: options.ai ?? checkingAi(), changes: { agentProposals: Array.isArray(more) ? more : [proposal(more)], ...options.changes } });

const contextOf = (set: ReturnType<typeof setUp>, more: Partial<ProposalContext> = {}): ProposalContext => ({
  client: set.client,
  settings: readAiSettings(set.dependencies.settings),
  ai: set.claude.ai,
  now: () => NOW,
  log: (line) => set.logs.push(line),
  ...more,
});
const run = (set: ReturnType<typeof setUp>, id = 'proposal-1', more: Partial<ProposalContext> = {}) => processProposal(contextOf(set, more), id);
const stored = (set: ReturnType<typeof setUp>, id = 'proposal-1') => set.tables.agentProposals.find((entry) => entry.id === id)!;

const envOf = (set: ReturnType<typeof setUp>): ToolEnv => ({
  context: { client: guardToolClient(guardAiClient(set.client)), settings: readAiSettings(set.dependencies.settings), ai: set.claude.ai, now: () => NOW },
  runId: 'run-mcp-1',
  limits: { maxSteps: 8, maxUsd: 2 },
  progress: () => ({ steps: 0, spentUsd: 0 }),
  model: () => 'm',
  seen: new Map(),
  drafts: { saved: 0 },
});

// Words that say something about the person's contact or pipeline state.
const GIVES_AWAY = /do not contact|opted out|suppressed|bounce|valid|published|more than one|usable address|pattern guess|unsent draft|mailbox|address/i;

describe('M1: refusals about the recipient or the address do not reach the MCP key', () => {
  const cases: [string, Record<string, any[]>, RegExp][] = [
    ['marked Do not contact', { people: [person({ contactStatus: 'DO_NOT_CONTACT' })] }, /Do not contact/],
    ['opted out in the pipeline', { campaignContacts: [{ id: 'e1', personId: 'person-1', stage: 'CLOSED', outcome: 'OPT_OUT' }] }, /opted out/],
    ['suppressed in the pipeline', { campaignContacts: [{ id: 'e1', personId: 'person-1', stage: 'SUPPRESSED', outcome: 'NONE' }] }, /suppressed/],
    ['bounced', { campaignContacts: [{ id: 'e1', personId: 'person-1', stage: 'CLOSED', outcome: 'BOUNCED' }] }, /bounced/],
    ['only a pattern guess', { contactMethods: [method({ source: 'PATTERN_GUESS' })] }, /Valid and published/],
    ['not Valid', { contactMethods: [method({ verificationState: 'UNVERIFIED' })] }, /Valid and published/],
    ['two usable addresses', { contactMethods: [method(), method({ id: 'method-2', name: 'a.rao@northwind.example' })] }, /more than one usable address/],
    ['no address at all', { contactMethods: [] }, /no address that is Valid/],
    [
      'a mailbox shared with someone marked Do not contact',
      {
        people: [person(), person({ id: 'person-9', contactStatus: 'DO_NOT_CONTACT', name: { firstName: 'Other', lastName: 'Person' } })],
        contactMethods: [method(), method({ id: 'method-9', personId: 'person-9' })],
      },
      /Do not contact|another spelling/,
    ],
    ['an unsent draft to the address already', { outreachMessages: [{ id: 'old', contactMethodId: 'method-1', subject: 'Earlier', body: 'x', senderStatus: 'DRAFT' }] }, /unsent draft/],
  ];

  it.each(cases)('%s: reasons is the generic text, ownerReasons holds the detail', async (_name, changes, detail) => {
    const set = make({}, { changes });

    expect(await run(set)).toMatchObject({ result: 'rejected' });
    expect(stored(set).reasons).toBe(OWNER_ONLY_REASON);
    expect(String(stored(set).reasons)).not.toMatch(GIVES_AWAY);
    expect(stored(set).ownerReasons).toMatch(detail);
    expect(set.claude.requests).toHaveLength(0);

    const shown: any = await DEFAULT_HANDLERS.get_proposal({ proposalId: 'proposal-1' }, envOf(set));

    expect(shown.reasons).toBe(OWNER_ONLY_REASON);
    expect(JSON.stringify(shown)).not.toContain(String(stored(set).ownerReasons));
    expect(Object.keys(shown)).not.toContain('ownerReasons');
  });

  it('the generic text is the one the lead chose, word for word', () => {
    expect(OWNER_ONLY_REASON).toBe('Knitting cannot write to this person right now. The owner can see why in Knitting.');
  });

  it('a person who may be written to and a person who may not get answers that differ only in the state they reach', async () => {
    const fine = make();
    const blocked = make({}, { changes: { people: [person({ contactStatus: 'DO_NOT_CONTACT' })] } });

    await run(fine);
    await run(blocked);
    expect(stored(fine).state).toBe('PROMOTED');
    expect(stored(blocked).reasons).toBe(OWNER_ONLY_REASON);
  });

  it('reasons that do not reveal contact or pipeline state stay readable, and are also in ownerReasons', async () => {
    const cases2: [string, ReturnType<typeof make>, RegExp][] = [
      ['a fact that is not approved', make({ evidenceIds: 'skill:k8s' }), /not approved facts/],
      ['an address in the text', make({ body: `${DRAFT_TEXT.body}\nWrite to someone@evil.example` }), /email address/],
      ['a person of another company', make({ personId: 'person-x' }, { changes: { people: [person({ id: 'person-x', companyId: 'company-2' })], contactMethods: [method({ personId: 'person-x' })] } }), /does not belong to the company/],
      ['a proposal that is incomplete', make({ runId: '' }), /incomplete/],
    ];

    for (const [name, set, words] of cases2) {
      await run(set);
      expect(stored(set).state, name).toBe('REJECTED');
      expect(stored(set).reasons, name).toMatch(words);
      expect(stored(set).reasons, name).not.toBe(OWNER_ONLY_REASON);
      expect(stored(set).ownerReasons, name).toMatch(words);
    }
  });

  it('findings about the draft\'s own text stay readable', async () => {
    const set = make({ body: `${DRAFT_TEXT.body}\nI built a rocket.` }, { ai: checkingAi(['rocket']) });

    await run(set);
    expect(stored(set).state).toBe('REJECTED');
    expect(stored(set).reasons).not.toBe(OWNER_ONLY_REASON);
    expect(stored(set).reasons).toMatch(/not backed|Not saved/i);
  });

  it('"Stop all agents", a missing key, the cap and the budget stop stay readable', async () => {
    const stop = make({}, { changes: { agentControls: [{ id: CONTROL_ID, stopAll: true, changedAt: NOW.toISOString() }] } });

    await run(stop);
    expect(stored(stop).reasons).toContain('Stop all agents');

    const noKey = setUp({ ai: checkingAi(), settings: {}, changes: { agentProposals: [proposal()] } });

    await run(noKey);
    expect(stored(noKey).reasons).toContain('Claude is not set up');
    expect(stored(noKey).reasons).not.toBe(OWNER_ONLY_REASON);
  });

  it('classifies by type: a refusal whose kind is not on the readable list never reaches reasons, whatever its words say', async () => {
    const secret = 'This person is marked "Do not contact" and a@b.example bounced';

    for (const thrown of [new ToolRefusal(secret), new ToolRefusal(secret, 'recipient'), new Error(secret)]) {
      const spy = vi.spyOn(DEFAULT_HANDLERS, 'create_draft').mockRejectedValue(thrown);
      const set = make();

      await run(set);
      spy.mockRestore();
      expect(stored(set).state).toBe('REJECTED');
      expect(String(stored(set).reasons)).not.toContain('Do not contact');
      expect(String(stored(set).reasons)).not.toContain('bounced');
      expect(String(stored(set).reasons)).not.toContain('a@b.example');
      expect(stored(set).ownerReasons).toContain('Do not contact');
    }
  });

  it('the readable kinds are written as a list in the code, not found by matching words', async () => {
    const spy = vi.spyOn(DEFAULT_HANDLERS, 'create_draft').mockRejectedValue(new ToolRefusal('Not saved. The summary reads like a Do not contact note.', 'content'));
    const set = make();

    await run(set);
    spy.mockRestore();
    // A text problem is readable even when it happens to contain the words of a recipient problem.
    expect(stored(set).reasons).toContain('Do not contact');
  });

  it('the owner sees the detail: the field is on the proposal record and the app may write it', async () => {
    const { AI_WRITES } = await import('src/ai/crm');
    const object: any = (await import('src/objects/agent-proposal.object')).default;

    expect(AI_WRITES.updateAgentProposal).toContain('ownerReasons');
    expect(object.config?.fields ?? object.fields).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'ownerReasons' })]));
  });
});

describe('M2: createdAt cannot be used to evade the caps', () => {
  it.each([
    ['two hours old', minutes(-120)],
    ['an hour ahead', minutes(60)],
    ['a day old', minutes(-24 * 60)],
    ['just over the window', new Date(NOW.getTime() - WINDOW_MS - 1000).toISOString()],
    ['not a date', 'whenever'],
    ['missing', undefined],
  ])('createdAt %s is rejected before any check is paid for', async (_name, createdAt) => {
    const set = make({ createdAt });

    expect(await run(set)).toMatchObject({ result: 'rejected' });
    expect(set.claude.requests).toHaveLength(0);
    expect(set.tables.outreachMessages).toHaveLength(0);
    expect(stored(set).reasons).toMatch(/created|time/i);
    // Whether the date was in the past or the future is the owner's to see; the words say nothing about the person.
    expect(String(stored(set).reasons)).not.toMatch(GIVES_AWAY);
  });

  it('the window is five minutes', () => {
    expect(WINDOW_EXPORT).toBe(WINDOW_MS);
  });

  it('createdAt inside the window is taken', async () => {
    const set = make({ createdAt: new Date(NOW.getTime() - WINDOW_MS + 5000).toISOString() });

    expect(await run(set)).toMatchObject({ result: 'promoted' });
  });

  it('the day cap counts what was claimed, by a time the key cannot write, not by createdAt', async () => {
    // Ten checks already taken today, whose createdAt the key moved to last week.
    const taken = Array.from({ length: MAX_PROPOSALS_PER_DAY }, (_, at) =>
      proposal({
        id: `taken-${at}`,
        runId: `run-old-${at}`,
        state: 'PROMOTED',
        createdAt: '2026-11-30T05:00:00.000Z',
        checkingAt: minutes(-30),
      }),
    );
    const set = make([...taken, proposal({ id: 'eleventh', runId: 'run-new' })]);

    expect(await run(set, 'eleventh')).toMatchObject({ result: 'rejected' });
    expect(stored(set, 'eleventh').reasons).toContain(`At most ${MAX_PROPOSALS_PER_DAY} proposals are taken a day`);
    expect(set.claude.requests).toHaveLength(0);
  });

  it('proposals with the same createdAt are ranked by their id, so two at once cannot both take the last place', async () => {
    const same = minutes(-1);
    const count = MAX_PROPOSALS_PER_DAY + 1;
    const all = Array.from({ length: count }, (_, at) =>
      proposal({ id: `d${String(at).padStart(2, '0')}`, runId: `run-${at}`, personId: `person-${at + 10}`, createdAt: same }),
    );
    const set = make(all, {
      changes: {
        people: Array.from({ length: count }, (_, at) => person({ id: `person-${at + 10}` })),
        contactMethods: Array.from({ length: count }, (_, at) => method({ id: `method-${at + 10}`, personId: `person-${at + 10}`, name: `p${at}@northwind.example` })),
      },
    });
    const outcomes = await Promise.all(all.map((entry) => run(set, entry.id)));

    expect(outcomes.filter((outcome) => outcome.result === 'promoted')).toHaveLength(MAX_PROPOSALS_PER_DAY);
    expect(stored(set, `d${MAX_PROPOSALS_PER_DAY}`).state).toBe('REJECTED');
  });
});

describe('M3: the key cannot undo the owner\'s Cancel', () => {
  it('a key that flips a cancelled run back to RUNNING does not get it to go on', async () => {
    const set = setUp();
    let ran = false;
    const agent = fakeAgent(useTool('get_budget_status'), useTool('get_budget_status'), finish());
    const result = await runAgent(agentContextOf(set, agent), {
      goal: 'Look around.',
      handlers: {
        get_budget_status: async () => {
          ran = true;
          // The owner presses Cancel while the tool runs, then the key puts the state back.
          await cancelRun(set.client, set.tables.agentRuns[0].id, NOW);
          set.tables.agentRuns[0].state = 'RUNNING';

          return { month: 'ok' };
        },
      },
    });

    expect(ran).toBe(true);
    expect(result.state).toBe('CANCELLED');
    expect(agent.requests).toHaveLength(1);
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'CANCELLED' });
    expect(set.tables.agentRuns[0].cancelRequestedAt).toBeTruthy();
    expect(set.tables.agentSteps).toHaveLength(1);
  });

  it('a run that was closed (FAILED, DONE, STOPPED) and put back to RUNNING is treated as cancelled', async () => {
    for (const was of ['FAILED', 'DONE', 'STOPPED', 'CANCELLED']) {
      const set = setUp();
      let ran = 0;
      const agent = fakeAgent(useTool('get_budget_status'), useTool('get_budget_status'), finish());
      const result = await runAgent(agentContextOf(set, agent), {
        goal: 'Look around.',
        handlers: {
          get_budget_status: async () => {
            ran += 1;
            // Something closed the run (the clean-up, say) and the key set it RUNNING again: finishedAt stays.
            Object.assign(set.tables.agentRuns[0], { state: 'RUNNING', finishedAt: NOW.toISOString(), note: `was ${was}` });

            return {};
          },
        },
      });

      expect(ran, was).toBe(1);
      expect(result.state, was).toBe('CANCELLED');
      expect(set.tables.agentRuns[0].state, was).toBe('CANCELLED');
    }
  });

  it('a flip back during a model turn stops the tool the model asked for', async () => {
    const set = setUp();
    let ran = false;
    const agent = fakeAgent(() => {
      Object.assign(set.tables.agentRuns[0], { state: 'RUNNING', cancelRequestedAt: NOW.toISOString() });

      return useTool('get_budget_status');
    });
    const result = await runAgent(agentContextOf(set, agent), {
      goal: 'Look around.',
      handlers: { get_budget_status: async () => ((ran = true), {}) },
    });

    expect(ran).toBe(false);
    expect(result.state).toBe('CANCELLED');
  });

  it('a cancelled run that is put back to QUEUED does not take a place', async () => {
    const set = setUp({
      changes: { agentRuns: [{ id: 'q', state: 'QUEUED', source: 'APP', cancelRequestedAt: NOW.toISOString(), finishedAt: NOW.toISOString(), leaseUntil: minutes(4) }] },
    });

    await expect(claimRun(set.client, 'q', { maxConcurrent: 2, now: () => NOW })).rejects.toBeInstanceOf(RunRefused);
    expect(set.tables.agentRuns[0].state).toBe('QUEUED');
  });
});

describe('L3: an MCP run past its maximum age is closed', () => {
  const mcpRun = (more: Record<string, unknown>) => ({ id: 'mcp-1', state: 'RUNNING', source: 'MCP', ...more });

  it('closes a session that started more than 24 hours ago even though updatedAt is recent', async () => {
    const set = setUp({
      changes: { agentRuns: [mcpRun({ startedAt: new Date(NOW.getTime() - MCP_MAX_AGE_MS - 60_000).toISOString(), updatedAt: NOW.toISOString() })] },
    });

    expect(await closeStaleRuns(set.client, NOW)).toEqual(['mcp-1']);
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'FAILED' });
    expect(set.tables.agentRuns[0].note).toContain('24 hours');
  });

  it('leaves a session that is young and recent alone', async () => {
    const set = setUp({ changes: { agentRuns: [mcpRun({ startedAt: minutes(-60), updatedAt: minutes(-1) })] } });

    expect(await closeStaleRuns(set.client, NOW)).toEqual([]);
    expect(set.tables.agentRuns[0].state).toBe('RUNNING');
  });

  it('the maximum age is 24 hours', () => {
    expect(MCP_MAX_AGE_EXPORT).toBe(MCP_MAX_AGE_MS);
  });
});

describe('L11: the stored hash must equal the hash the paid check used', () => {
  it('a contentHash changed while Claude was answering means nothing is saved', async () => {
    const set = make(
      {},
      {
        ai: fakeAi((request) => {
          // While the paid check runs, the stored hash is overwritten.
          set.tables.agentProposals[0].contentHash = 'f'.repeat(64);

          return checkerAnswer()(request);
        }),
      },
    );

    const outcome = await run(set);

    expect(outcome).toMatchObject({ result: 'rejected' });
    expect(set.tables.outreachMessages).toHaveLength(0);
    expect(stored(set).state).toBe('REJECTED');
    expect(stored(set).ownerReasons).toMatch(/hash|changed/i);
  });

  it('an unchanged hash is saved as before', async () => {
    const set = make();

    expect(await run(set)).toMatchObject({ result: 'promoted' });
    expect(stored(set).contentHash).toBe(
      contentHashOf({ personId: 'person-1', companyId: 'company-1', jobOpeningId: 'job-1', subject: DRAFT_TEXT.subject, body: DRAFT_TEXT.body, factIds: ['skill:ts'] }),
    );
  });
});
