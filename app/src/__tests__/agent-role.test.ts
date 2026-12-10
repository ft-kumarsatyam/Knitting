// A4 review M4: what the limited role of the MCP API key (src/roles/agent-role.ts) locks.
// This runs the role script against a stand-in for the metadata API. It shows which limits are
// asked for; it does not show that the CRM enforces them (that is `npm run check:role` in mcp/,
// with the real key, run by the owner).
import { describe, expect, it } from 'vitest';

import { AGENT_OBJECTS, AGENT_PROPOSAL_WRITABLE, AGENT_RESEARCH_WRITABLE, applyAgentRole, type Gql } from 'src/roles/agent-role';

const SYSTEM = ['id', 'createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy', 'position'];

// The fields of the objects as the app installs them (plain fields; relations are listed apart).
const FIELDS: Record<string, string[]> = {
  company: ['name', 'domainName'],
  person: ['name', 'jobTitle', 'emails', 'phones', 'linkedinLink'],
  contactMethod: ['name'],
  campaignContact: ['name'],
  jobOpening: ['name'],
  companyResearch: [
    'name', 'summary', 'hiringSignals', 'technologySignals', 'unknowns', 'evidence', 'model', 'promptVersion', 'researchedAt',
    'recommendation', 'score', 'overrideScore', 'overrideReason', 'overriddenAt', 'overrideHistory', 'interviewBriefing', 'briefedAt',
    'factsUsed', 'contactName', 'pastedNote', 'pastedLink', 'inputHash', 'explanation',
  ],
  outreachMessage: ['subject', 'body', 'senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId'],
  candidateProfile: ['name'],
  candidateSkill: ['name'],
  candidateProject: ['name'],
  candidateExperience: ['name'],
  candidateEducation: ['name'],
  aiUsage: ['name'],
  agentRun: [
    'name', 'source', 'goal', 'state', 'stepCount', 'maxSteps', 'maxUsd', 'costUsd', 'note', 'model', 'promptVersion', 'startedAt',
    'finishedAt', 'companyKey', 'heartbeatAt', 'leaseUntil', 'chainHead', 'cancelRequestedAt',
  ],
  agentStep: ['name', 'stepNumber', 'toolName', 'argumentsSummary', 'resultSummary', 'outcome', 'costUsd', 'at', 'prevHash', 'hash'],
  agentProposal: ['name', 'subject', 'body', 'evidenceIds', 'jobOpeningId', 'source', 'runId', 'state', 'reasons', 'ownerReasons', 'draftId', 'contentHash', 'checkingAt'],
};
const RELATIONS: Record<string, string[]> = {
  agentStep: ['run'],
  agentRun: ['steps'],
  companyResearch: ['company'],
  person: ['company'],
  agentProposal: ['person', 'company'],
};

const metadata = (fieldsOf: Record<string, string[]> = FIELDS) => {
  let role: any;
  let fieldPermissions: any[] = [];
  const objects = Object.entries(fieldsOf).map(([name, fields]) => ({
    node: {
      id: `object-${name}`,
      nameSingular: name,
      fields: {
        edges: [
          ...fields.map((field) => ({ node: { id: `field-${name}-${field}`, name: field, type: 'TEXT', isSystem: false } })),
          ...(RELATIONS[name] ?? []).map((field) => ({ node: { id: `field-${name}-${field}`, name: field, type: 'RELATION', isSystem: false } })),
          ...SYSTEM.map((field) => ({ node: { id: `field-${name}-${field}`, name: field, type: 'TEXT', isSystem: true } })),
        ],
      },
    },
  }));
  const gql: Gql = async (query, variables: any) => {
    const input = variables?.input;

    if (query.includes('objects(paging')) return { objects: { edges: objects } };
    if (query.includes('getRoles')) return { getRoles: role ? [role] : [] };
    if (query.includes('createOneRole')) role = { ...input, id: 'role-1', isEditable: true, permissionFlags: [] };
    if (query.includes('updateOneRole')) role = { ...role, ...input.update };
    if (query.includes('upsertObjectPermissions')) role.objectPermissions = input.objectPermissions;
    if (query.includes('upsertFieldPermissions')) {
      fieldPermissions = [...fieldPermissions, ...input.fieldPermissions];
      role.fieldPermissions = fieldPermissions;
    }

    return { [/\{ (\w+)\(/.exec(query)![1]!]: { id: 'role-1' } };
  };

  return gql;
};

const apply = () => applyAgentRole(metadata());

describe('M4a: a note written through the agent key cannot carry a date', () => {
  it('researchedAt is not writable, and is locked on the role', async () => {
    const { locked } = await apply();

    expect(AGENT_RESEARCH_WRITABLE).not.toContain('researchedAt');
    expect(locked.companyResearch).toContain('researchedAt');
  });

  it('everything on a research record outside the note fields is locked, the owner score and pasted note included', async () => {
    const { locked } = await apply();

    for (const field of ['score', 'recommendation', 'overrideScore', 'overrideReason', 'pastedNote', 'pastedLink', 'inputHash', 'interviewBriefing', 'explanation']) {
      expect(locked.companyResearch, field).toContain(field);
    }
  });
});

describe('M4b: the run and the steps have an explicit list of writable fields', () => {
  it('locks the lease, the heartbeat, the chain head, the company key and the cancel time of a run', async () => {
    const { locked } = await apply();

    expect(locked.agentRun).toEqual(expect.arrayContaining(['leaseUntil', 'heartbeatAt', 'chainHead', 'companyKey', 'cancelRequestedAt']));
  });

  it('leaves a run only the fields the MCP server writes', async () => {
    const { locked } = await apply();

    for (const field of ['name', 'source', 'goal', 'state', 'stepCount', 'maxSteps', 'maxUsd', 'costUsd', 'note', 'model', 'promptVersion', 'startedAt', 'finishedAt']) {
      expect(locked.agentRun, field).not.toContain(field);
    }
  });

  it('locks the hash and the previous hash of a step', async () => {
    const { locked } = await apply();

    expect(locked.agentStep).toEqual(expect.arrayContaining(['prevHash', 'hash']));
    expect(locked.agentStep).not.toContain('toolName');
  });

  it('no updatable object is left with nothing locked', async () => {
    const { locked } = await apply();

    for (const target of AGENT_OBJECTS.filter((object) => object.canUpdate)) expect(locked[target.nameSingular]?.length, target.nameSingular).toBeGreaterThan(0);
  });
});

// B1: the MCP key may create a proposal and read how it went, and nothing of the answer is its to write.
describe('B1: the agent key and a proposal', () => {
  it('may write only what describes the proposal, and the answer is locked', async () => {
    const { locked } = await apply();

    expect(locked.agentProposal).toEqual(expect.arrayContaining(['state', 'reasons', 'draftId', 'contentHash', 'checkingAt', 'deletedAt']));

    for (const field of AGENT_PROPOSAL_WRITABLE) expect(locked.agentProposal, field).not.toContain(field);

    expect([...AGENT_PROPOSAL_WRITABLE].sort()).toEqual(['body', 'evidenceIds', 'jobOpeningId', 'name', 'runId', 'source', 'subject']);
  });

  it('can read the state, the reasons and the draft id; the owner\'s detailed reasons are hidden from it (Part B review M1)', async () => {
    const { hidden, locked } = await apply();

    expect(hidden.agentProposal).toEqual(['ownerReasons']);
    // Hidden means neither read nor written: it is not also listed as locked.
    expect(locked.agentProposal).not.toContain('ownerReasons');
    expect(AGENT_PROPOSAL_WRITABLE).not.toContain('ownerReasons');
  });

  it('the app\'s role field list and the object agree: the role cannot be applied to an install without ownerReasons', async () => {
    const fields = { ...FIELDS, agentProposal: FIELDS.agentProposal.filter((name) => name !== 'ownerReasons') };

    await expect(applyAgentRole(metadata(fields))).rejects.toThrow(/ownerReasons/);
  });

  it('is never allowed to delete a proposal', async () => {
    const gql = metadata();
    let granted: any[] = [];
    const spy: Gql = async (query, variables: any) => {
      if (query.includes('upsertObjectPermissions')) granted = variables.input.objectPermissions;

      return gql(query, variables);
    };

    await applyAgentRole(spy);

    const proposal = granted.find((entry) => entry.objectMetadataId === 'object-agentProposal');

    expect(proposal).toMatchObject({ canReadObjectRecords: true, canUpdateObjectRecords: true, canSoftDeleteObjectRecords: false, canDestroyObjectRecords: false });
    expect(granted.every((entry) => entry.canSoftDeleteObjectRecords === false && entry.canDestroyObjectRecords === false)).toBe(true);
  });
});
