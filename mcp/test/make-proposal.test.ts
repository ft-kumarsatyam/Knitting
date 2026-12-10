// The owner's hand-made proposal (src/make-proposal.ts): it makes one proposal through the allow-list
// and nothing else, and never prints the key.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';

import { makeProposal } from '../src/make-proposal.ts';
import { COMPANY_ID, fakeCrm, KEY, NOW, PERSON_ID, sampleTables, SKILL_ID } from './support/fake-crm.ts';

const input = { personId: PERSON_ID, companyId: COMPANY_ID, factId: `skill:${SKILL_ID}`, subject: 'Backend role at Acme', body: 'Hello Asha. I have used TypeScript for 4 years.' };

describe('make-proposal', () => {
  it('creates one proposal with only the fields the key may write, and nothing else', async () => {
    const { crm, writes } = fakeCrm(sampleTables());
    const made = await makeProposal(crm, input, () => NOW);

    assert.equal(writes.length, 1);
    assert.equal(writes[0]!.name, 'createAgentProposal');
    assert.deepEqual(writes[0]!.data, {
      name: 'Proposal (by hand): Backend role at Acme',
      subject: input.subject,
      body: input.body,
      evidenceIds: input.factId,
      source: 'MCP',
      runId: `manual-${NOW.toISOString()}`,
      personId: PERSON_ID,
      companyId: COMPANY_ID,
    });
    assert.match(made.proposalId, /^00000000-/);

    for (const field of ['state', 'reasons', 'ownerReasons', 'draftId', 'contentHash', 'checkingAt', 'createdAt']) assert.equal(field in writes[0]!.data, false, field);
  });

  it('refuses an id that is not an id, an empty text and a body that is too long, before any request', async () => {
    const { crm, requests } = fakeCrm(sampleTables());

    await assert.rejects(() => makeProposal(crm, { ...input, personId: 'a b; drop' }), /person id/);
    await assert.rejects(() => makeProposal(crm, { ...input, subject: '  ' }), /subject and a body/);
    await assert.rejects(() => makeProposal(crm, { ...input, body: 'x'.repeat(6001) }), /too long/);
    assert.equal(requests.length, 0);
  });

  it('the script does nothing without --yes, and prints no key', () => {
    const result = spawnSync(process.execPath, ['scripts/make-proposal.ts', '--person', 'p'], {
      cwd: new URL('..', import.meta.url),
      env: { PATH: process.env.PATH ?? '', KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: 'http://127.0.0.1:9' },
      encoding: 'utf8',
    });

    assert.equal(result.status, 2);
    assert.match(result.stdout, /read -rs KNITTING_AGENT_API_KEY/);
    assert.equal((result.stdout + result.stderr).includes(KEY), false);
  });

  it('the script with --yes against a CRM that is not there exits 1 and prints no key', () => {
    const result = spawnSync(
      process.execPath,
      ['scripts/make-proposal.ts', '--yes', '--person', 'p1', '--company', 'c1', '--fact', 'skill:s1', '--subject', 'Hi', '--body', 'Hello'],
      { cwd: new URL('..', import.meta.url), env: { PATH: process.env.PATH ?? '', KNITTING_AGENT_API_KEY: KEY, KNITTING_CRM_URL: 'http://127.0.0.1:9' }, encoding: 'utf8', timeout: 20_000 },
    );

    assert.equal(result.status, 1);
    assert.equal((result.stdout + result.stderr).includes(KEY), false);
  });
});
