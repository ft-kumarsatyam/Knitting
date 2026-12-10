// AGENT_CONTRACT 7: each tool validates its arguments before anything runs.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { COMPANY_ID, DRAFT_ID, makeServer, PERSON_ID, SKILL_ID, textOf } from './support/fake-crm.ts';

// For each tool: one call that must be refused before the tool runs.
const BAD_CALLS: Record<string, unknown[]> = {
  search_companies: [{ query: 42 }, { limit: 0 }, { limit: 26 }, { query: 'x'.repeat(101) }, { apiKey: 'x' }],
  get_company: [{}, { companyId: 7 }, { companyId: 'bad id with spaces' }, { companyId: COMPANY_ID, url: 'http://127.0.0.1:3100' }],
  list_jobs: [{}, { companyId: COMPANY_ID, includeClosed: 'yes' }],
  get_research: [{}, { companyId: '' }],
  get_profile_facts: [{ all: true }, 'not an object', [1, 2]],
  get_budget_status: [{ raise: 1000 }],
  get_proposal: [{}, { proposalId: 7 }, { proposalId: 'bad id' }, { proposalId: 'p1', state: 'PROMOTED' }],
  save_research_note: [
    { companyId: COMPANY_ID, summary: 'x' },
    { companyId: COMPANY_ID, summary: 'x', sources: [] },
    { companyId: COMPANY_ID, summary: 'x'.repeat(1501), sources: [COMPANY_ID] },
    { companyId: COMPANY_ID, summary: 'x', sources: [COMPANY_ID], score: 100 },
  ],
  create_draft: [
    { personId: PERSON_ID, subject: 'Hi', body: 'Hello' },
    { personId: PERSON_ID, subject: 'Hi', body: 'Hello', factIds: [] },
    { personId: PERSON_ID, subject: 'Hi', body: 'Hello', factIds: [`skill:${SKILL_ID}`], to: 'someone@example.com' },
    { personId: PERSON_ID, subject: 'x'.repeat(301), body: 'Hello', factIds: [`skill:${SKILL_ID}`] },
  ],
  run_fact_check: [{}, { draftId: DRAFT_ID, approve: true }],
};

describe('argument validation', () => {
  it('covers every tool', () => {
    const { server } = makeServer();

    assert.deepEqual(Object.keys(BAD_CALLS).sort(), server.listTools().map((tool) => tool.name).sort());
  });

  for (const [tool, calls] of Object.entries(BAD_CALLS)) {
    it(`${tool} refuses bad arguments before reading or writing anything`, async () => {
      for (const args of calls) {
        const { server, requests, writes } = makeServer();
        const result = await server.callTool(tool, args);

        assert.equal(result.isError, true, JSON.stringify(args));
        assert.match(textOf(result), /^Refused: /);

        // Only the key check and the audit trail touched the CRM.
        const reads = requests.filter((request) => /^\s*query\b/.test(request.query) && !request.query.includes('KeyCheck'));

        assert.deepEqual(reads, [], JSON.stringify(args));
        assert.deepEqual(
          writes.map((write) => write.name),
          ['createAgentRun', 'createAgentStep', 'updateAgentRun'],
        );
        assert.equal(writes[1]!.data.outcome, 'REFUSED');
      }
    });
  }

  it('accepts good arguments', async () => {
    const { server } = makeServer();
    const result = await server.callTool('search_companies', { query: 'Acme', limit: 5 });

    assert.equal(result.isError, undefined);
  });
});
