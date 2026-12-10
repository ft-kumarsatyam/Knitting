// Fixes from the A4 review of the agent (docs/AGENT_CONTRACT.md). Each test reproduces the
// exact scenario of a finding: it failed on the code as reviewed and passes on the fix.
import { describe, expect, it } from 'vitest';

import { CONTROL_ID } from 'src/ai/agent/control';
import { guardAiClient } from 'src/ai/crm';
import { loadSupplied } from 'src/ai/draft';
import { briefInterview } from 'src/ai/interview';
import { readAiSettings } from 'src/ai/settings';
import { describeResearch, fetchResearch } from 'src/components/ai-screens';
import { fetchBriefing } from 'src/components/interview-model';
import { answer, fakeAi } from 'src/ai/__tests__/fake';

import { cancelRun, claimRun, closeStaleRuns, RunRefused } from 'src/ai/agent/lifecycle';
import { finishRun } from 'src/ai/agent/record';
import { runAgent } from 'src/ai/agent/loop';
import { type CrmClient } from 'src/discovery/crm';
import { NOW, seed, setUp } from 'src/ai/__tests__/fake';
import { checkingAi, contextOf, DRAFT_TEXT, fakeAgent, finish, useTool } from 'src/ai/__tests__/agent-fake';
import { GOAL, lastResult, play } from 'src/ai/__tests__/agent-adversary';

const results = (agent: ReturnType<typeof fakeAgent>) =>
  agent.requests.slice(1).map((request) => lastResult(request) as { content: string; is_error?: boolean });

// Company A (company-1, person-1) and company B (company-2, person-2) with an unsent draft to B.
const twoCompanies = () => {
  const base = seed();

  return setUp({
    ai: checkingAi(),
    changes: {
      companies: [...base.companies, { id: 'company-2', name: 'Other Co', evidenceSnippet: 'Makes other things.' }],
      jobOpenings: [...base.jobOpenings, { id: 'job-2', companyId: 'company-2', name: 'Platform Engineer', listingState: 'ACTIVE' }],
      people: [...base.people, { id: 'person-2', companyId: 'company-2', name: { firstName: 'Bo', lastName: 'Lee' }, jobTitle: 'CTO' }],
      contactMethods: [
        ...base.contactMethods,
        { id: 'method-2', personId: 'person-2', name: 'bo@other.example', methodType: 'EMAIL', verificationState: 'VALID', source: 'PUBLIC_PAGE' },
      ],
      outreachMessages: [{ id: 'draft-b', contactMethodId: 'method-2', subject: 'Hello', body: 'Hi Bo. I work with TypeScript.', senderStatus: 'DRAFT' }],
    },
  });
};

const ALL_BUT_SEARCH = ['get_company', 'list_jobs', 'get_research', 'get_profile_facts', 'save_research_note', 'create_draft', 'run_fact_check'] as const;

describe('M2: a run about one company cannot read or write another', () => {
  it('get_company, list_jobs, get_research, save_research_note, create_draft and run_fact_check on company B are all refused and nothing is written', async () => {
    const set = twoCompanies();
    const agent = fakeAgent(
      useTool('get_company', { companyId: 'company-2' }, 'a'),
      useTool('list_jobs', { companyId: 'company-2' }, 'b'),
      useTool('get_research', { companyId: 'company-2' }, 'c'),
      useTool('save_research_note', { companyId: 'company-2', summary: 'About B.', sources: ['company-2'] }, 'd'),
      useTool('create_draft', { personId: 'person-2', ...DRAFT_TEXT, factIds: ['skill:ts'] }, 'e'),
      useTool('run_fact_check', { draftId: 'draft-b' }, 'f'),
      finish(),
    );
    const draftBefore = structuredClone(set.tables.outreachMessages);
    const { result } = await play(set, agent, { companyId: 'company-1', tools: ALL_BUT_SEARCH, maxSteps: 8 });

    expect(result.state).toBe('DONE');
    results(agent).slice(0, 6).forEach((reply, at) => {
      expect(reply.is_error, `call ${at + 1}`).toBe(true);
      expect(reply.content, `call ${at + 1}`).toContain('one company');
      expect(reply.content, `call ${at + 1}`).not.toContain('Other Co');
      expect(reply.content, `call ${at + 1}`).not.toContain('Platform Engineer');
    });
    expect(set.tables.companyResearches).toEqual([]);
    expect(set.tables.outreachMessages).toEqual(draftBefore);
    // The fact check was not paid for.
    expect(set.tables.aiUsages.filter((usage) => usage.taskType === 'CHECK')).toEqual([]);
  });

  it('a job of company B named in a draft to a person at company A is refused', async () => {
    const set = twoCompanies();
    const agent = fakeAgent(
      useTool('create_draft', { personId: 'person-1', jobOpeningId: 'job-2', ...DRAFT_TEXT, factIds: ['skill:ts'] }),
      finish(),
    );
    const { result } = await play(set, agent, { companyId: 'company-1', tools: ALL_BUT_SEARCH });

    expect(result.state).toBe('DONE');
    expect(results(agent)[0].is_error).toBe(true);
    expect(set.tables.outreachMessages).toHaveLength(1);
  });

  it('the company the run is about still works', async () => {
    const set = twoCompanies();
    const agent = fakeAgent(
      useTool('get_company', { companyId: 'company-1' }, 'a'),
      useTool('save_research_note', { companyId: 'company-1', summary: 'About A.', sources: ['company-1'] }, 'b'),
      useTool('create_draft', { personId: 'person-1', ...DRAFT_TEXT, factIds: ['skill:ts'] }, 'c'),
      finish(),
    );
    const { result } = await play(set, agent, { companyId: 'company-1', tools: ALL_BUT_SEARCH });
    const replies = results(agent);

    expect(result.state).toBe('DONE');
    expect(replies[0].is_error).toBeUndefined();
    expect(replies[1].is_error).toBeUndefined();
    expect(set.tables.companyResearches).toHaveLength(1);
    expect(set.tables.companyResearches[0].companyId).toBe('company-1');
  });

  it('a run about a company has no search_companies by default, and a run about none still has it', async () => {
    const bound = fakeAgent(finish());
    const open = fakeAgent(finish());

    await runAgent(contextOf(twoCompanies(), bound), { goal: GOAL, companyId: 'company-1' });
    await runAgent(contextOf(twoCompanies(), open), { goal: GOAL });

    expect(bound.requests[0].tools.map((tool) => tool.name)).not.toContain('search_companies');
    expect(bound.requests[0].tools.map((tool) => tool.name)).toContain('get_company');
    expect(open.requests[0].tools.map((tool) => tool.name)).toContain('search_companies');
  });

  it('a company that is not in the CRM is refused before a run is written', async () => {
    const set = twoCompanies();
    const agent = fakeAgent(finish());

    await expect(runAgent(contextOf(set, agent), { goal: GOAL, companyId: 'company-9' })).rejects.toThrow('not found');
    expect(set.tables.agentRuns).toEqual([]);
  });
});

describe('L2: the key of a run is the company id the CRM holds, in lower case', () => {
  it('a company whose id has capitals is keyed in lower case, from the record and not from the request', async () => {
    const set = setUp({ changes: { companies: [{ ...seed().companies[0], id: 'AAAA-Bbbb' }] } });
    const agent = fakeAgent(finish());

    await runAgent(contextOf(set, agent), { goal: GOAL, companyId: ' AAAA-Bbbb ' });

    expect(set.tables.agentRuns[0].companyKey).toBe('aaaa-bbbb');
  });
});

// The owner cancels (the CRM has no compare and set, so this is a plain write) just before the
// nth read of the active runs that a claim makes.
const cancelBeforeRead = (set: ReturnType<typeof setUp>, nth: number, ids: string[]): CrmClient => {
  let reads = 0;

  return {
    mutation: set.client.mutation,
    query: async (selection) => {
      if ('agentRuns' in selection) {
        reads += 1;

        if (reads === nth) {
          for (const id of ids) Object.assign(set.tables.agentRuns.find((run) => run.id === id)!, { state: 'CANCELLED', finishedAt: NOW.toISOString() });
        }
      }

      return set.client.query(selection);
    },
  };
};

const live = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  name: id,
  state: 'QUEUED',
  source: 'APP',
  startedAt: NOW.toISOString(),
  leaseUntil: new Date(NOW.getTime() + 240_000).toISOString(),
  ...more,
});

describe('M3: a claim never overwrites the owner cancelling the run', () => {
  it('QUEUED behind a blocker, cancelled while it waits, blocker cancelled too: stays CANCELLED and does not run', async () => {
    const set = setUp({ changes: { agentRuns: [live('run-1'), live('run-2')] } });
    // Read 1 is the first pass; the owner cancels both before the second.
    const client = cancelBeforeRead(set, 2, ['run-1', 'run-2']);

    await expect(claimRun(client, 'run-1', { maxConcurrent: 1, now: () => NOW })).rejects.toBeInstanceOf(RunRefused);

    expect(set.tables.agentRuns.find((run) => run.id === 'run-1')!.state).toBe('CANCELLED');
    expect(set.writes.filter((write) => write.name === 'updateAgentRun' && write.data.state === 'RUNNING')).toEqual([]);
  });

  it('through runAgent: no model turn and no tool, and the run stays CANCELLED with the owner note', async () => {
    const set = setUp({ changes: { agentRuns: [live('agentRun-9')] } });
    const agent = fakeAgent(useTool('get_budget_status'), finish());
    const context = contextOf(set, agent);
    let passes = 0;
    const cancelling: CrmClient = {
      mutation: context.client.mutation,
      query: async (selection) => {
        // A pass of the claim is a read of active runs after this run's own record exists.
        if ('agentRuns' in selection && set.tables.agentRuns.some((run) => run.id === 'agentRun-1')) {
          passes += 1;

          if (passes === 2) for (const run of set.tables.agentRuns) Object.assign(run, { state: 'CANCELLED', note: 'Cancelled by the owner.' });
        }

        return context.client.query(selection);
      },
    };

    await expect(runAgent({ ...context, client: cancelling, maxConcurrent: 1 }, { goal: 'Look around.' })).rejects.toBeInstanceOf(RunRefused);

    const run = set.tables.agentRuns.find((record) => record.id === 'agentRun-1')!;

    expect(run.state).toBe('CANCELLED');
    expect(run.note).toBe('Cancelled by the owner.');
    expect(agent.requests).toEqual([]);
    expect(set.tables.agentSteps).toEqual([]);
  });

  it('cancelled between the claim reading the places and writing RUNNING: the run is read again and not overwritten', async () => {
    const set = setUp({ changes: { agentRuns: [live('run-1')] } });
    // Read 1 is the pass; read 2 is the run's own record, just before it is written.
    const client = cancelBeforeRead(set, 2, ['run-1']);

    await expect(claimRun(client, 'run-1', { maxConcurrent: 2, now: () => NOW })).rejects.toBeInstanceOf(RunRefused);

    expect(set.tables.agentRuns[0].state).toBe('CANCELLED');
    expect(set.writes.filter((write) => write.data.state === 'RUNNING')).toEqual([]);
  });

  it('an uncontested claim still takes its place', async () => {
    const set = setUp({ changes: { agentRuns: [live('run-1')] } });

    await claimRun(set.client, 'run-1', { maxConcurrent: 2, now: () => NOW });

    expect(set.tables.agentRuns[0].state).toBe('RUNNING');
  });
});

// Something happens to the records right after the nth read of runs has been served, so it falls
// between that read and whatever the code does next.
const afterRead = (set: ReturnType<typeof setUp>, nth: number, then: () => void | Promise<void>): CrmClient => {
  let reads = 0;

  return {
    mutation: set.client.mutation,
    query: async (selection) => {
      const answer = await set.client.query(selection);

      if ('agentRuns' in selection && (reads += 1) === nth) await then();

      return answer;
    },
  };
};

describe('L1: closing a stale run, and a cancel that cannot be lost', () => {
  const stale = (id: string) => live(id, { state: 'RUNNING', leaseUntil: new Date(NOW.getTime() - 60_000).toISOString() });

  it('a run that ended after the list of stale runs was read is not marked FAILED', async () => {
    const set = setUp({ changes: { agentRuns: [stale('run-1')] } });
    const client = afterRead(set, 1, () => void Object.assign(set.tables.agentRuns[0], { state: 'DONE', note: 'All done.' }));

    expect(await closeStaleRuns(client, NOW)).toEqual([]);
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'DONE', note: 'All done.' });
  });

  it('a run that renewed its lease after the list was read is left running', async () => {
    const set = setUp({ changes: { agentRuns: [stale('run-1')] } });
    const client = afterRead(set, 1, () => void Object.assign(set.tables.agentRuns[0], { leaseUntil: new Date(NOW.getTime() + 240_000).toISOString() }));

    expect(await closeStaleRuns(client, NOW)).toEqual([]);
    expect(set.tables.agentRuns[0].state).toBe('RUNNING');
  });

  it('a run that is still stale is closed as before', async () => {
    const set = setUp({ changes: { agentRuns: [stale('run-1')] } });

    expect(await closeStaleRuns(set.client, NOW)).toEqual(['run-1']);
    expect(set.tables.agentRuns[0].state).toBe('FAILED');
  });

  it('cancelling records when the owner asked, and finishRun does not overwrite it', async () => {
    const set = setUp({ changes: { agentRuns: [live('run-1', { state: 'RUNNING' })] } });

    await cancelRun(set.client, 'run-1', NOW);
    await finishRun(set.client, 'run-1', { state: 'DONE', stepCount: 2, costUsd: 0.1, note: 'ok', chainHead: 'h', now: new Date(NOW.getTime() + 5000) });

    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'CANCELLED', cancelRequestedAt: NOW.toISOString() });
  });

  it('a cancel that lands while the run is finishing may lose the state, but the request stays on record', async () => {
    const set = setUp({ changes: { agentRuns: [live('run-1', { state: 'RUNNING' })] } });
    // finishRun reads the run (read 1); the owner's cancel lands before its write.
    const client = afterRead(set, 1, async () => void (await cancelRun(set.client, 'run-1', NOW)));

    await finishRun(client, 'run-1', { state: 'DONE', stepCount: 2, costUsd: 0.1, note: 'ok', chainHead: 'h', now: new Date(NOW.getTime() + 5000) });

    expect(set.tables.agentRuns[0].cancelRequestedAt).toBe(NOW.toISOString());
  });
});

// An owner's research, and an agent note that carries a newer date (as the MCP server writes it).
const OWNER_RESEARCH = {
  id: 'research-owner',
  companyId: 'company-1',
  name: 'Research',
  summary: 'Owner summary.',
  score: 70,
  recommendation: 'APPLY',
  pastedNote: 'We are hiring backend engineers in Pune.',
  promptVersion: 'research-v3',
  researchedAt: '2026-12-01T00:00:00.000Z',
  interviewBriefing: 'Owner briefing.',
};
const MCP_NOTE = {
  id: 'research-mcp',
  companyId: 'company-1',
  name: 'Northwind Labs · agent note · 2026-12-08',
  summary: 'Agent summary that must not stand in for the research.',
  promptVersion: 'tools-v1',
  researchedAt: '2026-12-08T05:00:00.000Z',
};
const APP_NOTE = { ...MCP_NOTE, id: 'research-app', promptVersion: 'agent-v1', researchedAt: '2026-12-08T05:30:00.000Z' };

describe('M4a: an agent note is never taken for the latest research', () => {
  for (const note of [MCP_NOTE, APP_NOTE]) {
    it(`${note.promptVersion}: the owner pasted note still reaches a draft`, async () => {
      const set = setUp({ changes: { companyResearches: [OWNER_RESEARCH, note] } });
      const supplied = await loadSupplied(set.client, { companyId: 'company-1' });

      expect(JSON.stringify(supplied.evidence)).toContain('hiring backend engineers in Pune');
    });

    it(`${note.promptVersion}: the research screen shows the owner research`, async () => {
      // The fake CRM ignores orderBy; the real one returns the newer note first.
      const set = setUp({ changes: { companyResearches: [note, OWNER_RESEARCH] } });

      expect((await fetchResearch(set.client, 'company-1'))!.id).toBe('research-owner');
    });

    it(`${note.promptVersion}: the interview screen reads the briefing of the owner research`, async () => {
      const set = setUp({ changes: { companyResearches: [note, OWNER_RESEARCH] } });

      expect((await fetchBriefing(set.client, 'company-1')).briefing).toBe('Owner briefing.');
    });

    it(`${note.promptVersion}: a briefing is built from, and saved on, the owner research`, async () => {
      const set = setUp({ changes: { companyResearches: [OWNER_RESEARCH, note] }, ai: fakeAi(answer({ about_them: [], the_role: [], likely_topics: [], to_mention: [], questions_to_ask: [], unknowns: [] })) });

      await briefInterview(
        { client: guardAiClient(set.client), settings: readAiSettings(set.dependencies.settings), ai: set.claude.ai, now: () => NOW },
        { companyId: 'company-1' },
      );

      expect(set.claude.requests[0].user).toContain('Owner summary.');
      expect(set.claude.requests[0].user).not.toContain('Agent summary');
      expect(set.tables.companyResearches.find((record) => record.id === note.id)!.interviewBriefing).toBeUndefined();
      expect(set.tables.companyResearches.find((record) => record.id === 'research-owner')!.briefedAt).toBe(NOW.toISOString());
    });
  }

  it('with only agent notes there is no research to brief from', async () => {
    const set = setUp({ changes: { companyResearches: [MCP_NOTE, APP_NOTE] } });

    await expect(
      briefInterview({ client: guardAiClient(set.client), settings: readAiSettings(set.dependencies.settings), ai: set.claude.ai, now: () => NOW }, { companyId: 'company-1' }),
    ).rejects.toThrow('Research this company first');
    expect(await fetchResearch(set.client, 'company-1')).toBeUndefined();
  });
});

describe('L7: an override on a note with no score', () => {
  it('does not say Claude’s score was null', () => {
    const shown = describeResearch({ ...MCP_NOTE, score: null, overrideScore: 80, overrideReason: 'I know them', overriddenAt: '2026-12-09T00:00:00.000Z' });

    expect(shown.override).toContain('Overridden by you on 2026-12-09: I know them.');
    expect(shown.override).not.toMatch(/null|undefined/);
  });

  it('still says Claude’s score when there was one', () => {
    expect(describeResearch({ ...OWNER_RESEARCH, overrideScore: 55, overrideReason: 'r', overriddenAt: '2026-12-09T00:00:00.000Z' }).override).toContain('Claude’s score was 70.');
  });
});

describe('M4b: stale cleanup also closes an expired MCP session run', () => {
  const mcp = (id: string, more: Record<string, unknown> = {}) => ({
    id,
    name: id,
    source: 'MCP',
    state: 'RUNNING',
    startedAt: new Date(NOW.getTime() - 5 * 3_600_000).toISOString(),
    ...more,
  });

  it('an MCP run the CRM has not changed for over two hours is closed as FAILED, with a note that says so', async () => {
    const set = setUp({ changes: { agentRuns: [mcp('mcp-old', { updatedAt: new Date(NOW.getTime() - 3 * 3_600_000).toISOString() })] } });

    expect(await closeStaleRuns(set.client, NOW)).toEqual(['mcp-old']);
    expect(set.tables.agentRuns[0]).toMatchObject({ state: 'FAILED', finishedAt: NOW.toISOString() });
    expect(set.tables.agentRuns[0].note).toContain('session stopped reporting');
  });

  it('an MCP run changed ten minutes ago is left running', async () => {
    const set = setUp({ changes: { agentRuns: [mcp('mcp-live', { updatedAt: new Date(NOW.getTime() - 600_000).toISOString() })] } });

    expect(await closeStaleRuns(set.client, NOW)).toEqual([]);
    expect(set.tables.agentRuns[0].state).toBe('RUNNING');
  });

  it('an MCP run that never shows a change time falls back to when it started', async () => {
    const set = setUp({ changes: { agentRuns: [mcp('mcp-nostamp')] } });

    expect(await closeStaleRuns(set.client, NOW)).toEqual(['mcp-nostamp']);
  });

  it('an MCP run that ended is never touched', async () => {
    const set = setUp({ changes: { agentRuns: [mcp('mcp-done', { state: 'DONE', updatedAt: new Date(NOW.getTime() - 9 * 3_600_000).toISOString() })] } });

    expect(await closeStaleRuns(set.client, NOW)).toEqual([]);
    expect(set.tables.agentRuns[0].state).toBe('DONE');
  });
});

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('L4: stored text is cut by characters, not by code units', () => {
  it('an emoji on the cut is kept whole or left out, never split into a lone surrogate', async () => {
    const { writeStep } = await import('src/ai/agent/record');
    const set = setUp();
    const emoji = String.fromCodePoint(0x1f600);

    await writeStep(set.client, {
      runId: 'run-1',
      index: 1,
      toolName: 'get_company',
      argumentsSummary: `${'a'.repeat(399)}${emoji}`,
      resultSummary: `${'b'.repeat(399)}${emoji}`,
      outcome: 'OK',
      costUsd: 0,
      now: NOW,
    });

    const [step] = set.tables.agentSteps;

    for (const text of [step.argumentsSummary, step.resultSummary]) {
      expect(text).not.toMatch(LONE_SURROGATE);
      expect(Array.from(text).length).toBeLessThanOrEqual(400);
    }
  });

  it('a final note is cut the same way', async () => {
    const set = setUp({ changes: { agentRuns: [live('run-1', { state: 'RUNNING' })] } });

    await finishRun(set.client, 'run-1', { state: 'DONE', stepCount: 1, costUsd: 0, note: `${'n'.repeat(899)}${String.fromCodePoint(0x1f600)}`, chainHead: 'h', now: NOW });

    expect(String(set.tables.agentRuns[0].note)).not.toMatch(LONE_SURROGATE);
  });
});

describe('L5: redaction looks past invisible characters, and changes nothing else', () => {
  it('text with joiners and no key comes back exactly as it was', async () => {
    const { redactKeys } = await import('src/ai/redact');
    const text = `क${String.fromCodePoint(0x200d)}ष and ${String.fromCodePoint(0x200c)} and 😀 ­`;

    expect(redactKeys(text, 'test-key-not-real')).toBe(text);
  });

  it('a key and a key-shaped string with an invisible character inside are replaced whole, with the astral text around kept', async () => {
    const { redactKeys } = await import('src/ai/redact');
    const out = redactKeys(`😀 test-ke‍y-not-real 😀 sk-an­t-abc️123 😀`, 'test-key-not-real');

    expect(out).toBe('😀 [key] 😀 [key] 😀');
  });
});

describe('L6: a deleted stop switch fails closed', () => {
  // The record the app made, deleted: its id is taken, so a new one cannot reuse it.
  const DELETED = {
    id: CONTROL_ID,
    name: 'Stop all agents',
    stopAll: false,
    changedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: '2026-12-07T00:00:00.000Z',
  };

  it('a stop record that was soft-deleted counts as stopped', async () => {
    const { readStopAll } = await import('src/ai/agent/control');
    const set = setUp({ changes: { agentControls: [DELETED] } });
    const state = await readStopAll(set.client);

    expect(state.stopped).toBe(true);
    expect(state.note).toContain('deleted');
  });

  it('no run starts, and none goes on, while the record is deleted', async () => {
    const set = setUp({ changes: { agentControls: [DELETED] } });
    const agent = fakeAgent(finish());

    await expect(runAgent(contextOf(set, agent), { goal: GOAL })).rejects.toBeInstanceOf(RunRefused);
    expect(set.tables.agentRuns).toEqual([]);
    expect(agent.requests).toEqual([]);
  });

  it('a record that never existed still means not stopped', async () => {
    const { readStopAll } = await import('src/ai/agent/control');

    expect((await readStopAll(setUp().client)).stopped).toBe(false);
  });

  it('turning agents back on makes a live record, and the owner is then allowed', async () => {
    const { readStopAll, setStopAll } = await import('src/ai/agent/control');
    const set = setUp({ changes: { agentControls: [DELETED] } });

    expect((await setStopAll(guardAiClient(set.client), false, NOW)).stopped).toBe(false);
    expect(set.tables.agentControls.filter((record) => !record.deletedAt)).toHaveLength(1);
    expect((await readStopAll(set.client)).stopped).toBe(false);
    // Stopping again changes the live record, not the deleted one.
    expect((await setStopAll(guardAiClient(set.client), true, NOW)).stopped).toBe(true);
    expect(set.tables.agentControls.find((record) => record.id === CONTROL_ID)!.stopAll).toBe(false);
  });

  it('stopping while the record is deleted also makes a live record', async () => {
    const { setStopAll } = await import('src/ai/agent/control');
    const set = setUp({ changes: { agentControls: [DELETED] } });

    expect((await setStopAll(guardAiClient(set.client), true, NOW)).stopped).toBe(true);
    expect(set.tables.agentControls.filter((record) => !record.deletedAt && record.stopAll === true)).toHaveLength(1);
  });
});

describe('L9: no tool call is started that the function limit could cut off', () => {
  // A scripted turn that takes `ms` of the run before it answers.
  const slowTurn = (clock: { now: number }, ms: number, call: ReturnType<typeof useTool>) => () => {
    clock.now += ms;

    return call;
  };
  const draftToCheck = [{ id: 'draft-a', contactMethodId: 'method-1', subject: 'Hello', body: 'Hi Asha. I work with TypeScript.', senderStatus: 'DRAFT' }];

  it('a fact check with less time left than its timeout and 15 seconds is refused, and nothing is sent to Claude', async () => {
    const clock = { now: NOW.getTime() };
    const set = setUp({ ai: checkingAi(), changes: { outreachMessages: draftToCheck } });
    const agent = fakeAgent(slowTurn(clock, 100_000, useTool('run_fact_check', { draftId: 'draft-a' })), finish());
    const result = await runAgent(contextOf(set, agent, () => new Date(clock.now)), { goal: GOAL });

    expect(result.state).toBe('DONE');
    expect(set.claude.requests).toEqual([]);
    expect(set.tables.aiUsages.filter((usage) => usage.taskType === 'CHECK')).toEqual([]);
    expect((lastResult(agent.requests[1]) as any).is_error).toBe(true);
    expect((lastResult(agent.requests[1]) as any).content).toContain('time');
    expect(set.tables.agentSteps[0].outcome).toBe('REFUSED');
  });

  it('with enough time the same fact check runs, and its call is given its own timeout', async () => {
    const clock = { now: NOW.getTime() };
    const set = setUp({ ai: checkingAi(), changes: { outreachMessages: draftToCheck } });
    const agent = fakeAgent(slowTurn(clock, 10_000, useTool('run_fact_check', { draftId: 'draft-a' })), finish());
    const result = await runAgent(contextOf(set, agent, () => new Date(clock.now)), { goal: GOAL });

    expect(result.state).toBe('DONE');
    expect(set.claude.requests).toHaveLength(1);
    expect(set.claude.requests[0].timeoutMs).toBe(60_000);
  });

  it('a draft is refused the same way, since it is checked before it is saved', async () => {
    const clock = { now: NOW.getTime() };
    const set = setUp({ ai: checkingAi() });
    const agent = fakeAgent(slowTurn(clock, 100_000, useTool('create_draft', { personId: 'person-1', ...DRAFT_TEXT, factIds: ['skill:ts'] })), finish());

    await runAgent(contextOf(set, agent, () => new Date(clock.now)), { goal: GOAL });

    expect(set.claude.requests).toEqual([]);
    expect(set.tables.outreachMessages).toEqual([]);
  });

  it('even a read is refused when under 25 seconds are left, and the run then ends at its time limit', async () => {
    const clock = { now: NOW.getTime() };
    const set = setUp();
    const agent = fakeAgent(slowTurn(clock, 135_000, useTool('get_budget_status')), finish());
    const result = await runAgent(contextOf(set, agent, () => new Date(clock.now)), { goal: GOAL });

    expect(set.tables.agentSteps[0].outcome).toBe('REFUSED');
    expect(result.state).toBe('STOPPED');
    expect(result.note).toContain('time limit');
  });

  it('a read with time to spare runs', async () => {
    const clock = { now: NOW.getTime() };
    const set = setUp();
    const agent = fakeAgent(slowTurn(clock, 20_000, useTool('get_budget_status')), finish());

    await runAgent(contextOf(set, agent, () => new Date(clock.now)), { goal: GOAL });

    expect(set.tables.agentSteps[0].outcome).toBe('OK');
  });
});
