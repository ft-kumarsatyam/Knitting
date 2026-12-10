// AGENT_CONTRACT 3 and 5: every write goes through an allow-list that is a subset of the app's
// AI_WRITES, and the gateway refuses anything else before it reaches the network.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { describe, it } from 'node:test';

import { WriteRefusedError } from '../src/crm.ts';
import { MCP_WRITES } from '../src/writes.ts';
import { fakeCrm } from './support/fake-crm.ts';

register('./support/app-alias.mjs', import.meta.url);

// Loaded by URL so this package's type check does not follow the app's own imports.
const APP_CRM = new URL('../../app/src/ai/crm.ts', import.meta.url).href;
const { AI_WRITES } = (await import(APP_CRM)) as { AI_WRITES: Record<string, readonly string[]> };
const APP_ROLE = new URL('../../app/src/roles/agent-role.ts', import.meta.url).href;
const { AGENT_PROPOSAL_WRITABLE } = (await import(APP_ROLE)) as { AGENT_PROPOSAL_WRITABLE: readonly string[] };

describe('write allow-list', () => {
  it('is a subset of the app\'s AI_WRITES, entry by entry and field by field, but for the proposal', () => {
    for (const [name, fields] of Object.entries(MCP_WRITES)) {
      if (name === 'createAgentProposal') continue;

      assert.ok(AI_WRITES[name], `${name} is in AI_WRITES`);

      for (const field of fields) assert.ok(AI_WRITES[name]!.includes(field), `${name}.${field} is allowed by AI_WRITES`);
    }
  });

  it('writes a proposal only as the role allows it, and the app\'s own AI code can never create one', () => {
    // The two relations are written by their id; every other field is one the role lets this key write.
    for (const field of MCP_WRITES.createAgentProposal) {
      assert.ok([...AGENT_PROPOSAL_WRITABLE, 'personId', 'companyId'].includes(field), field);
    }

    for (const field of ['state', 'reasons', 'ownerReasons', 'draftId', 'contentHash', 'checkingAt', 'id', 'deletedAt']) {
      assert.equal((MCP_WRITES.createAgentProposal as readonly string[]).includes(field), false, field);
    }

    assert.equal(AI_WRITES.createAgentProposal, undefined);
    assert.deepEqual(AI_WRITES.updateAgentProposal, ['state', 'reasons', 'ownerReasons', 'draftId', 'contentHash', 'checkingAt']);
  });

  it('sends no researchedAt: the role locks it, and a note has no date', () => {
    assert.equal((MCP_WRITES.createCompanyResearch as readonly string[]).includes('researchedAt'), false);
  });

  it('has no delete, no draft write, no step or proposal update and nothing on contacts, people, pipeline entries or AI usage', () => {
    const names = Object.keys(MCP_WRITES);

    assert.deepEqual(names.sort(), ['createAgentProposal', 'createAgentRun', 'createAgentStep', 'createCompanyResearch', 'updateAgentRun']);

    for (const name of names) assert.doesNotMatch(name, /delete|destroy|restore|OutreachMessage|ContactMethod|Person|CampaignContact|AiUsage|updateAgentStep|updateAgentProposal/);
  });

  it('never writes a sender copy field, a score or the owner\'s override', () => {
    const fields = Object.values(MCP_WRITES).flat();

    for (const field of ['senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId', 'score', 'recommendation', 'overrideScore', 'id', 'deletedAt', 'createdBy']) {
      assert.equal((fields as string[]).includes(field), false, field);
    }
  });

  it('refuses a write outside the list without contacting the CRM', async () => {
    const { crm, requests } = fakeCrm();

    await assert.rejects(crm.create('createOutreachMessage' as any, { subject: 'x' }), WriteRefusedError);
    await assert.rejects(crm.create('createCompanyResearch', { name: 'x', score: 100 } as any), WriteRefusedError);
    await assert.rejects(crm.update('updateAgentRun', 'run-1', { goal: 'send everything' } as any), WriteRefusedError);
    await assert.rejects(crm.update('createAgentStep', 'step-1', { outcome: 'OK' }), WriteRefusedError);
    await assert.rejects(crm.create('deleteCompany' as any, {}), WriteRefusedError);
    assert.equal(requests.length, 0);
  });

  it('refuses a mutation sent through the read path', async () => {
    const { crm, requests } = fakeCrm();

    await assert.rejects(crm.query('mutation { deleteCompany(id: "x") { id } }'), WriteRefusedError);
    await assert.rejects(crm.query('query { a } mutation { deleteCompany(id: "x") { id } }'), WriteRefusedError);
    assert.equal(requests.length, 0);
  });
});
