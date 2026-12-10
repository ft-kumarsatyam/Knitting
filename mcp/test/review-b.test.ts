// Part B review, MCP side: L4 the key check probes everything the key must not read, L5 no redirect
// is followed with the key, M1 the owner's reasons are never asked for or shown.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MCP_NOTES } from '../src/tools.ts';
import { COMPANY_ID, fakeCrm, makeServer, sampleTables, textOf } from './support/fake-crm.ts';

// The id the first run created by the stand-in gets.
const RUN_ID = '00000000-0000-4000-8000-000000000001';

const ALL_FORBIDDEN = ['campaignContacts', 'contactMethods', 'agentControls'];

describe('L4: the key check refuses a key that can read what the agent key must not', () => {
  for (const readable of ALL_FORBIDDEN) {
    it(`refuses every tool, and writes nothing, when the key can read ${readable}`, async () => {
      const { server, writes } = makeServer(sampleTables(), { forbidden: ALL_FORBIDDEN.filter((name) => name !== readable) });
      const result = await server.callTool('search_companies', {});

      assert.equal(result.isError, true);
      assert.match(textOf(result), /not the limited "Knitting agent" key/);
      assert.deepEqual(writes, []);
    });
  }

  for (const field of ['senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId']) {
    it(`refuses every tool when the key can read the sender's copy field ${field}`, async () => {
      const others = ['senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId', 'ownerReasons'].filter((name) => name !== field);
      const { server, writes } = makeServer(sampleTables(), { forbiddenFields: others });
      const result = await server.callTool('search_companies', {});

      assert.equal(result.isError, true);
      assert.match(textOf(result), /not the limited "Knitting agent" key/);
      assert.deepEqual(writes, []);
    });
  }

  it('refuses a key that can read the owner\'s reasons on a proposal', async () => {
    const { server, writes } = makeServer(sampleTables(), { forbiddenFields: ['senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId'] });
    const result = await server.callTool('search_companies', {});

    assert.equal(result.isError, true);
    assert.deepEqual(writes, []);
  });

  it('works with a key that is refused all of them', async () => {
    const { server } = makeServer(sampleTables());
    const result = await server.callTool('search_companies', {});

    assert.equal(result.isError, undefined);
  });

  it('asks for the probes once per session, by queries that name no value to read', async () => {
    const { server, requests } = makeServer(sampleTables());

    await server.callTool('search_companies', {});
    await server.callTool('search_companies', {});

    const probes = requests.filter((request) => request.query.includes('KeyCheck'));
    const text = probes.map((probe) => probe.query).join('\n');

    for (const needle of ['campaignContacts', 'contactMethods', 'agentControls', 'senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId', 'ownerReasons']) {
      assert.ok(text.includes(needle), `${needle} is not probed`);
    }

    // Once: the second call does not probe again.
    assert.equal(probes.length, new Set(probes.map((probe) => probe.query)).size);
  });

  it('a CRM that cannot be reached during the check is not taken for a pass', async () => {
    const { server } = makeServer(sampleTables(), { down: true });
    const result = await server.callTool('search_companies', {});

    assert.equal(result.isError, true);
  });
});

describe('L5: a redirect is never followed with the key', () => {
  it('every request to the CRM is made with redirect: "error"', async () => {
    const { crm, inits } = fakeCrm(sampleTables());

    await crm.query('query Q { companies(first: 1) { edges { node { id } } } }');
    await crm.create('createAgentRun', { name: 'x' });
    await crm.update('updateAgentRun', 'id-1', { note: 'x' });

    assert.equal(inits.length, 3);

    for (const init of inits) assert.equal(init.redirect, 'error');
  });

  it('a redirect (which fetch then refuses) is reported as an unreachable CRM, without the key', async () => {
    const { createCrm } = await import('../src/crm.ts');
    const key = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJyZWRpcmVjdCJ9.c2lnbmF0dXJl';
    const redirecting = (async () => {
      throw new TypeError(`fetch failed: redirect mode is set to error (Authorization: Bearer ${key})`);
    }) as unknown as typeof fetch;
    const crm = createCrm({ baseUrl: 'http://localhost:2020', apiKey: key, fetch: redirecting });

    await assert.rejects(
      () => crm.query('query Q { companies(first: 1) { edges { node { id } } } }'),
      (error: Error) => /Could not reach/.test(error.message) && !error.message.includes(key),
    );
  });
});

describe('M1: the owner\'s reasons are not asked for and not shown', () => {
  const tables = () => ({
    ...sampleTables(),
    agentProposals: [
      {
        id: 'proposal-1',
        state: 'REJECTED',
        reasons: 'Knitting cannot write to this person right now. The owner can see why in Knitting.',
        ownerReasons: 'This person is marked "Do not contact".',
        draftId: null,
        runId: RUN_ID,
        companyId: COMPANY_ID,
      },
    ],
  });

  it('get_proposal never requests ownerReasons, and shows only the generic text', async () => {
    const { server, requests } = makeServer(tables());
    const result = await server.callTool('get_proposal', { proposalId: 'proposal-1' });
    const text = textOf(result);

    assert.equal(result.isError, undefined);
    assert.match(text, /Knitting cannot write to this person right now/);
    assert.doesNotMatch(text, /Do not contact|ownerReasons/);

    for (const request of requests.filter((entry) => !entry.query.includes('KeyCheck'))) {
      assert.doesNotMatch(request.query, /ownerReasons/);
    }
  });

  it('the note on get_proposal tells the model that a reason about the person is only an outline', () => {
    assert.match(MCP_NOTES.get_proposal ?? '', /person|address/i);
    assert.match(MCP_NOTES.get_proposal ?? '', /owner/i);
  });

  it('the note on create_draft says the same: a refusal about the person comes back as an outline', () => {
    assert.match(MCP_NOTES.create_draft ?? '', /in outline/i);
  });
});

describe('L10: which tool stops at the monthly AI hard stop', () => {
  const spent = () => ({
    ...sampleTables(),
    aiUsages: [{ id: 'usage-1', estimatedCostUsd: 95, state: 'DONE', startedAt: '2026-12-02T00:00:00.000Z' }],
  });

  it('save_research_note stops at the hard stop and create_draft does not read the budget at all (the app checks it)', async () => {
    const note = makeServer(spent());
    const refused = await note.server.callTool('save_research_note', {
      companyId: COMPANY_ID,
      summary: 'Acme builds robots.',
      sources: [COMPANY_ID],
    });

    await note.server.callTool('get_company', { companyId: COMPANY_ID });

    const second = await note.server.callTool('save_research_note', { companyId: COMPANY_ID, summary: 'Acme builds robots.', sources: [COMPANY_ID] });

    assert.equal(refused.isError, true);
    assert.equal(second.isError, true);
    assert.match(textOf(second), /budget stop is reached/i);

    const draft = makeServer(spent());
    const result = await draft.server.callTool('create_draft', {
      personId: '22222222-2222-4222-8222-222222222222',
      subject: 'Backend role at Acme',
      body: 'Hello Asha. I have used TypeScript for 4 years. Could we talk?',
      factIds: ['skill:55555555-5555-4555-8555-555555555555'],
    });

    assert.equal(result.isError, undefined);
    assert.equal(draft.requests.some((request) => !request.query.includes('KeyCheck') && request.query.includes('aiUsages')), false);
    assert.deepEqual(draft.writes.filter((write) => write.name === 'createAgentProposal').length, 1);
  });
});
