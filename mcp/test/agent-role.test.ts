// AGENT_CONTRACT 5 and 7: the "Knitting agent" role cannot read the forbidden fields.
// This runs app/src/roles/agent-role.ts against a stand-in for the metadata API. The stand-in stores
// what is written and reads it back; it does not prove the CRM enforces anything. The live check
// (npm run check:role, with the real key) does that against the running CRM.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  AGENT_NO_ACCESS,
  AGENT_OBJECTS,
  AGENT_PROPOSAL_WRITABLE,
  AGENT_RESEARCH_WRITABLE,
  AGENT_ROLE_LABEL,
  AGENT_SENDER_COPY_HIDDEN,
  applyAgentRole,
} from '../../app/src/roles/agent-role.ts';

type FieldNode = { node: { id: string; name: string; type: string; isSystem: boolean } };

const field = (object: string, name: string, type = 'TEXT', isSystem = false): FieldNode => ({
  node: { id: `field-${object}-${name}`, name, type, isSystem },
});

const SYSTEM = ['id', 'createdAt', 'updatedAt', 'deletedAt', 'createdBy', 'updatedBy', 'position'];

const fieldsOf: Record<string, string[]> = {
  company: ['name', 'domainName', 'companyType', 'sizeBand', 'hiringSignals'],
  person: ['name', 'jobTitle', 'emails', 'phones', 'linkedinLink', 'city', 'avatarUrl', 'publicSourceLink'],
  contactMethod: ['name', 'methodType', 'verificationState', 'verifiedAddress', 'source'],
  campaignContact: ['name', 'stage', 'outcome', 'leadScore'],
  jobOpening: ['name', 'description', 'listingState'],
  companyResearch: [
    ...AGENT_RESEARCH_WRITABLE, 'recommendation', 'score', 'roleScore', 'overrideScore', 'overrideReason', 'overriddenAt',
    'overrideHistory', 'interviewBriefing', 'factsUsed', 'contactName', 'pastedNote', 'inputHash',
  ],
  outreachMessage: [
    'subject', 'body', 'draftVersion', 'factsUsed', 'removedFactIds', 'evidence', 'promptVersion', 'model', ...AGENT_SENDER_COPY_HIDDEN,
  ],
  candidateProfile: ['name', 'summary', 'approvedForOutreach'],
  candidateSkill: ['name', 'approvedForOutreach'],
  candidateProject: ['name', 'approvedForOutreach'],
  candidateExperience: ['name', 'approvedForOutreach'],
  candidateEducation: ['name', 'approvedForOutreach'],
  aiUsage: ['name', 'estimatedCostUsd', 'state'],
  agentRun: ['name', 'source', 'goal', 'state', 'stepCount', 'maxSteps', 'maxUsd', 'costUsd', 'note', 'model', 'promptVersion', 'startedAt', 'finishedAt'],
  agentStep: ['name', 'stepNumber', 'toolName', 'argumentsSummary', 'resultSummary', 'outcome', 'costUsd', 'at'],
  agentProposal: ['name', 'subject', 'body', 'evidenceIds', 'jobOpeningId', 'source', 'runId', 'state', 'reasons', 'ownerReasons', 'draftId', 'contentHash', 'checkingAt'],
  workspaceMember: ['name'],
};

const RELATIONS: Record<string, string[]> = {
  person: ['company', 'contactMethods'],
  outreachMessage: ['contactMethod', 'pipelineEntry'],
  companyResearch: ['company'],
  agentStep: ['run'],
  agentRun: ['steps'],
  agentProposal: ['person', 'company'],
};

const objectNodes = (omit: string[] = []) =>
  Object.entries(fieldsOf)
    .filter(([name]) => !omit.includes(name))
    .map(([name, fields]) => ({
      node: {
        id: `object-${name}`,
        nameSingular: name,
        fields: {
          edges: [
            ...fields.map((fieldName) => field(name, fieldName)),
            ...(RELATIONS[name] ?? []).map((relation) => field(name, relation, 'RELATION')),
            ...SYSTEM.map((system) => field(name, system, 'TEXT', true)),
          ],
        },
      },
    }));

const fakeMetadata = (options: { ignoreReadLimits?: boolean; existingRole?: any; omit?: string[] } = {}) => {
  const calls: { name: string; input: any }[] = [];
  let role: any = options.existingRole;

  const gql = async (query: string, variables?: any): Promise<any> => {
    const input = variables?.input;

    if (query.includes('objects(paging')) return { objects: { edges: objectNodes(options.omit) } };
    if (query.includes('getRoles')) return { getRoles: role ? [role] : [] };

    const name = /\{ (\w+)\(/.exec(query)![1]!;

    calls.push({ name, input });

    if (name === 'createOneRole') role = { ...input, id: 'role-1', isEditable: true, permissionFlags: [] };
    if (name === 'updateOneRole') role = { ...role, ...input.update };
    if (name === 'upsertObjectPermissions') role.objectPermissions = input.objectPermissions;
    if (name === 'upsertFieldPermissions') {
      const kept = (role.fieldPermissions ?? []).filter(
        (old: any) => !input.fieldPermissions.some((entry: any) => entry.fieldMetadataId === old.fieldMetadataId),
      );
      const given = input.fieldPermissions.map((entry: any) =>
        options.ignoreReadLimits ? { ...entry, canReadFieldValue: undefined } : entry,
      );

      role.fieldPermissions = [...kept, ...given];
    }

    return { [name]: { id: 'role-1' } };
  };

  return { gql, calls };
};

const inputOf = (calls: { name: string; input: any }[], name: string) => calls.find((call) => call.name === name)?.input;

const limitsOn = (calls: { name: string; input: any }[], object: string) =>
  inputOf(calls, 'upsertFieldPermissions').fieldPermissions.filter((entry: any) => entry.objectMetadataId === `object-${object}`);

const hiddenOn = (calls: { name: string; input: any }[], object: string) =>
  limitsOn(calls, object)
    .filter((entry: any) => entry.canReadFieldValue === false)
    .map((entry: any) => entry.fieldMetadataId.replace(`field-${object}-`, ''))
    .sort();

describe('agent role', () => {
  it('creates a role only an API key can hold, with no role-wide access', async () => {
    const { gql, calls } = fakeMetadata();

    await applyAgentRole(gql);

    assert.deepEqual(
      Object.fromEntries(Object.entries(inputOf(calls, 'createOneRole')).filter(([key]) => key === 'label' || key.startsWith('can'))),
      {
        label: AGENT_ROLE_LABEL,
        canUpdateAllSettings: false,
        canAccessAllTools: false,
        canAccessAllAgentChatChannels: false,
        canReadAllObjectRecords: false,
        canUpdateAllObjectRecords: false,
        canSoftDeleteAllObjectRecords: false,
        canDestroyAllObjectRecords: false,
        canBeAssignedToUsers: false,
        canBeAssignedToAgents: false,
        canBeAssignedToApiKeys: true,
      },
    );
  });

  it('has no access to pipeline entries or contact methods, and deletes nothing', async () => {
    const { gql, calls } = fakeMetadata();

    await applyAgentRole(gql);

    const permissions = inputOf(calls, 'upsertObjectPermissions').objectPermissions;
    const ids = permissions.map((entry: any) => entry.objectMetadataId);

    assert.deepEqual(AGENT_NO_ACCESS, ['campaignContact', 'contactMethod']);
    assert.equal(ids.includes('object-campaignContact'), false);
    assert.equal(ids.includes('object-contactMethod'), false);
    assert.equal(ids.includes('object-workspaceMember'), false);
    assert.equal(permissions.some((entry: any) => entry.canSoftDeleteObjectRecords || entry.canDestroyObjectRecords), false);
  });

  it('writes only research notes, its own run and step records, and proposals', async () => {
    const { gql, calls } = fakeMetadata();

    await applyAgentRole(gql);

    const updatable = inputOf(calls, 'upsertObjectPermissions')
      .objectPermissions.filter((entry: any) => entry.canUpdateObjectRecords)
      .map((entry: any) => entry.objectMetadataId)
      .sort();

    assert.deepEqual(updatable, ['object-agentProposal', 'object-agentRun', 'object-agentStep', 'object-companyResearch']);
    assert.equal(AGENT_OBJECTS.find((object) => object.nameSingular === 'aiUsage')!.canUpdate, false);
    assert.equal(AGENT_OBJECTS.find((object) => object.nameSingular === 'outreachMessage')!.canUpdate, false);
  });

  it('cannot read or write the sender copy fields of a draft', async () => {
    const { gql, calls } = fakeMetadata();

    await applyAgentRole(gql);

    assert.deepEqual(hiddenOn(calls, 'outreachMessage'), [...AGENT_SENDER_COPY_HIDDEN].sort());

    for (const entry of limitsOn(calls, 'outreachMessage')) assert.equal(entry.canUpdateFieldValue, false);
  });

  it('reads only the name and job title of people', async () => {
    const { gql, calls } = fakeMetadata();

    await applyAgentRole(gql);

    assert.deepEqual(hiddenOn(calls, 'person'), ['avatarUrl', 'city', 'emails', 'linkedinLink', 'phones', 'publicSourceLink']);
  });

  it('leaves relation and system fields alone, so no limit is copied to another object', async () => {
    const { gql, calls } = fakeMetadata();

    await applyAgentRole(gql);

    const limited = inputOf(calls, 'upsertFieldPermissions').fieldPermissions.map((entry: any) => entry.fieldMetadataId);

    for (const relation of ['field-person-company', 'field-outreachMessage-pipelineEntry', 'field-agentStep-run', 'field-companyResearch-company']) {
      assert.equal(limited.includes(relation), false, relation);
    }
    for (const system of ['createdAt', 'createdBy', 'position', 'updatedBy']) {
      assert.equal(limited.includes(`field-agentRun-${system}`), false, system);
    }
  });

  it('cannot give a research note a score, a recommendation or the owner\'s override, nor hide a record', async () => {
    const { gql, calls } = fakeMetadata();
    const { locked } = await applyAgentRole(gql);

    assert.deepEqual(
      locked.companyResearch!.sort(),
      [
        'contactName', 'deletedAt', 'factsUsed', 'inputHash', 'interviewBriefing', 'overrideHistory', 'overrideReason', 'overrideScore',
        'overriddenAt', 'pastedNote', 'recommendation', 'roleScore', 'score',
      ].sort(),
    );
    assert.deepEqual(locked.agentRun, ['deletedAt']);
    assert.deepEqual(locked.agentStep, ['deletedAt']);
    assert.equal(limitsOn(calls, 'companyResearch').some((entry: any) => entry.fieldMetadataId === 'field-companyResearch-summary'), false);
  });

  it('refuses to report success when the read limits did not stick', async () => {
    const { gql } = fakeMetadata({ ignoreReadLimits: true });

    await assert.rejects(applyAgentRole(gql), /senderStatus of outreachMessage is still readable/);
  });

  it('refuses a role that was given extra access by hand', async () => {
    const { gql } = fakeMetadata({
      existingRole: { id: 'role-1', label: AGENT_ROLE_LABEL, isEditable: true, permissionFlags: [{ flag: 'SEND_EMAIL_TOOL' }] },
    });

    await assert.rejects(applyAgentRole(gql), /SEND_EMAIL_TOOL/);
  });

  it('updates an existing role instead of making a second one', async () => {
    const { gql, calls } = fakeMetadata({ existingRole: { id: 'role-1', label: AGENT_ROLE_LABEL, isEditable: true, permissionFlags: [] } });

    await applyAgentRole(gql);

    assert.deepEqual(
      calls.map(({ name }) => name),
      ['updateOneRole', 'upsertObjectPermissions', 'upsertFieldPermissions'],
    );
  });

  it('changes nothing when the agent objects are not installed yet', async () => {
    const { gql, calls } = fakeMetadata({ omit: ['agentStep'] });

    await assert.rejects(applyAgentRole(gql), /agentStep not found\. Install the current app first/);
    assert.deepEqual(calls, []);
  });
});

describe('agent role and a proposal (B1)', () => {
  it('writes only the fields that describe the proposal; the answer is locked against it', async () => {
    const { gql } = fakeMetadata();
    const { locked } = await applyAgentRole(gql);

    assert.deepEqual([...AGENT_PROPOSAL_WRITABLE].sort(), ['body', 'evidenceIds', 'jobOpeningId', 'name', 'runId', 'source', 'subject']);
    assert.deepEqual(locked.agentProposal!.sort(), ['checkingAt', 'contentHash', 'deletedAt', 'draftId', 'reasons', 'state']);
  });

  it('can read the state, the reasons and the draft id, which are not hidden; the owner\'s reasons are hidden (M1)', async () => {
    const { gql, calls } = fakeMetadata();

    await applyAgentRole(gql);
    assert.deepEqual(hiddenOn(calls, 'agentProposal'), ['ownerReasons']);

    for (const field of ['state', 'reasons', 'draftId']) {
      const entry = limitsOn(calls, 'agentProposal').find((limit: any) => limit.fieldMetadataId === `field-agentProposal-${field}`);

      assert.equal(entry?.canReadFieldValue, undefined, `${field} is not made unreadable`);
      assert.equal(entry?.canUpdateFieldValue, false, `${field} is not writable`);
    }
  });

  it('can neither delete a proposal nor reach anything new: no contact method, pipeline entry or draft write', async () => {
    const { gql, calls } = fakeMetadata();

    await applyAgentRole(gql);

    const proposal = inputOf(calls, 'upsertObjectPermissions').objectPermissions.find((entry: any) => entry.objectMetadataId === 'object-agentProposal');

    assert.deepEqual(proposal, {
      objectMetadataId: 'object-agentProposal',
      canReadObjectRecords: true,
      canUpdateObjectRecords: true,
      canSoftDeleteObjectRecords: false,
      canDestroyObjectRecords: false,
    });
    assert.equal(AGENT_OBJECTS.find((object) => object.nameSingular === 'outreachMessage')!.canUpdate, false);
    assert.deepEqual(AGENT_NO_ACCESS, ['campaignContact', 'contactMethod']);
  });
});
