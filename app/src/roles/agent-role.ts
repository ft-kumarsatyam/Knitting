// The limited role for the Knitting MCP server's API key (docs/AGENT_CONTRACT.md section 5).
//
// Like sender-role.ts, it cannot ship inside the app: the CLI refuses to publish an app role that
// an API key can hold or that limits single fields. So this file creates it as a workspace role
// through the metadata API. Run once after installing the app, and again after any change to the
// fields of the objects below:
//
//   read -rs TWENTY_API_KEY && export TWENTY_API_KEY    (paste the Admin key; nothing is shown)
//   node app/src/roles/agent-role.ts; unset TWENTY_API_KEY
//
// The key is read from the environment only: never put it on the command line, where the shell
// history and the process list keep it.
//
// No imports from the app on purpose: plain Node must be able to run this file.
//
// The role reads companies, people (names and job titles only), jobs, research, draft text (not the
// sender's copy fields), the candidate profile and AI usage. It creates research notes, draft proposals and the
// agent's own run and step records (and only the fields listed in AGENT_RUN_WRITABLE and AGENT_STEP_WRITABLE). It has no access at all to pipeline entries or contact methods
// (so none to verification), cannot read or write any sender copy field, and cannot delete anything.
//
// Narrower than docs/AGENT_CONTRACT.md section 5 allows, on purpose: the MCP server saves no drafts
// itself (it cannot run the full fact check or pick a verified address) and spends no AI budget, so
// this role cannot write drafts or AI usage records. It creates an agentProposal instead, and the
// app checks that with its own key and makes the draft (or says why not).
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const AGENT_ROLE_LABEL = 'Knitting agent';

export type AgentObject = {
  nameSingular: string;
  canUpdate: boolean;
  // Readable plain fields; every other non-system, non-relation field is hidden. Absent: all readable.
  readable?: readonly string[];
  // Fields that must exist and must be hidden (read and write).
  hidden?: readonly string[];
  // For updatable objects: the writable plain fields. Every other non-system, non-relation field is locked.
  writable?: readonly string[];
};

// The sender's copy fields on a draft: neither readable nor writable.
export const AGENT_SENDER_COPY_HIDDEN = ['senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId'];

// A research note: no score, no recommendation, nothing of the owner's. Not researchedAt: the
// owner's screens take the newest dated research as the latest, and a note with the date of today
// would push the owner's research out of sight (A4 review M4). A note has no date.
export const AGENT_RESEARCH_WRITABLE = [
  'name', 'summary', 'hiringSignals', 'technologySignals', 'unknowns', 'evidence', 'model', 'promptVersion',
];

// What the MCP server writes to its own run record (mcp/src/writes.ts). Everything else on a run is
// locked: the lease, the heartbeat, the chain head, the company key and the cancel time belong to
// the app. The server never sets a lease, so a run it made has none and can never claim a place.
export const AGENT_RUN_WRITABLE = [
  'name', 'source', 'goal', 'state', 'stepCount', 'maxSteps', 'maxUsd', 'costUsd', 'note', 'model', 'promptVersion', 'startedAt',
  'finishedAt',
];

// What the MCP server writes when it creates a step. prevHash and hash are the app's hash chain and
// are locked. The role cannot tell "create" from "update" (the CRM has one permission for both), so
// the other step fields stay editable after they are written; only the app's own steps are chained
// and checked, and the key cannot write a hash to make an edit match.
export const AGENT_STEP_WRITABLE = ['name', 'stepNumber', 'toolName', 'argumentsSummary', 'resultSummary', 'outcome', 'costUsd', 'at'];

// What the MCP server writes when it proposes a draft (mcp/src/tools.ts create_draft). state,
// reasons, draftId, contentHash and checkingAt are the app's own and are locked: the key can
// neither start a proposal in another state nor write its own answer. The role cannot tell "create"
// from "update" (the CRM has one permission for both), so it cannot lock a field after the key has
// written it: subject, body and the rest stay editable by this key after they were created. The app
// does not rely on them staying as they were: it reads them once, hashes what it read, and checks
// and saves only that (src/ai/agent/proposal.ts).
export const AGENT_PROPOSAL_WRITABLE = ['name', 'subject', 'body', 'evidenceIds', 'jobOpeningId', 'source', 'runId'];

// The owner's detailed reason for refusing a proposal. Neither readable nor writable by the key: what
// the key is told about a refusal about the person or the address is only the generic text in
// `reasons` (Part B review M1).
export const AGENT_PROPOSAL_HIDDEN = ['ownerReasons'];

export const AGENT_PERSON_READABLE = ['name', 'jobTitle'];
export const AGENT_PERSON_HIDDEN = ['emails', 'phones', 'linkedinLink'];

export const AGENT_OBJECTS: readonly AgentObject[] = [
  { nameSingular: 'company', canUpdate: false },
  { nameSingular: 'person', canUpdate: false, readable: AGENT_PERSON_READABLE, hidden: AGENT_PERSON_HIDDEN },
  { nameSingular: 'jobOpening', canUpdate: false },
  // canUpdate is true only because the CRM has no separate "create" permission: creating a note is
  // an edit permission. The server never updates a research record. Every field outside the note
  // fields is locked, so an edit cannot touch a score or the owner's pasted note; but the CRM has no
  // per-record rule, so the note fields of the owner's own research are editable by this key.
  { nameSingular: 'companyResearch', canUpdate: true, writable: AGENT_RESEARCH_WRITABLE },
  // Read only, for run_fact_check.
  { nameSingular: 'outreachMessage', canUpdate: false, hidden: AGENT_SENDER_COPY_HIDDEN },
  { nameSingular: 'candidateProfile', canUpdate: false },
  { nameSingular: 'candidateSkill', canUpdate: false },
  { nameSingular: 'candidateProject', canUpdate: false },
  { nameSingular: 'candidateExperience', canUpdate: false },
  { nameSingular: 'candidateEducation', canUpdate: false },
  // Read only: the budget is read, never written, so the key cannot lower a recorded cost.
  { nameSingular: 'aiUsage', canUpdate: false },
  // The agent's own audit trail. The CRM cannot refuse an update to a step; the server never makes one.
  { nameSingular: 'agentRun', canUpdate: true, writable: AGENT_RUN_WRITABLE },
  { nameSingular: 'agentStep', canUpdate: true, writable: AGENT_STEP_WRITABLE },
  // Created by the key (a proposed draft); its state, reasons and draft id are the app's, and are
  // readable here so the key can ask how a proposal went; ownerReasons is hidden. Never deleted.
  { nameSingular: 'agentProposal', canUpdate: true, writable: AGENT_PROPOSAL_WRITABLE, hidden: AGENT_PROPOSAL_HIDDEN },
];

// No access at all: pipeline entries hold the outcomes (opt-out, bounce) and the owner's stages;
// contact methods hold the addresses and their verification.
export const AGENT_NO_ACCESS = ['campaignContact', 'contactMethod'];

// Hiding or restoring a record. createdAt, createdBy and position are left alone on objects this
// role creates, because the server fills them in on create.
export const AGENT_LOCKED_SYSTEM_FIELDS = ['deletedAt'];

const ROLE_SETTINGS = {
  description:
    'For the Knitting MCP server. Reads companies, people (names and titles), jobs, research, draft text and profile facts; writes research notes, draft proposals (the app checks each one and makes the draft itself) and its own run log. Cannot approve, send, delete, write drafts or usage, or read contact methods, pipeline entries or sender fields.',
  icon: 'IconRobot',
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
};

export type Gql = (query: string, variables?: object) => Promise<any>;

// Talks to the CRM's metadata API with the Admin key. Whatever goes wrong, the text that is thrown (and
// so printed) never holds the key, even when the CRM or the network echoes it back (Part B review L8).
export const redactAdminKey = (text: string, key: string): string => {
  let clean = String(text);

  if (key) clean = clean.split(key).join('[key removed]');

  return clean.replace(/Bearer\s+\S+/gi, 'Bearer [key removed]').slice(0, 300);
};

export const createAgentGql = ({ url, key, fetch: send = fetch }: { url: string; key: string; fetch?: typeof fetch }): Gql =>
  async (query, variables) => {
    let response: Response;

    try {
      response = await send(`${url.replace(/\/+$/, '')}/metadata`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ query, variables }),
        // The key must not follow a redirect to another address.
        redirect: 'error',
      });
    } catch (error) {
      throw new Error(`The CRM could not be reached: ${redactAdminKey(error instanceof Error ? error.message : 'unknown error', key)}`);
    }

    let payload: { data?: any; errors?: { message?: string }[] } | undefined;

    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      throw new Error(`The CRM answered HTTP ${response.status} with something that is not JSON.`);
    }

    if (payload?.errors?.length) throw new Error(redactAdminKey(payload.errors[0]?.message ?? 'The CRM refused the request.', key));
    if (!payload?.data) throw new Error(`The CRM answered HTTP ${response.status} and sent no data.`);

    return payload.data;
  };

type Field = { id: string; name: string; type: string; isSystem: boolean };
type ObjectMetadata = { id: string; nameSingular: string; fields: Field[] };
type Plan = { object: ObjectMetadata; target: AgentObject; hidden: Field[]; locked: Field[] };

const readObjects = async (gql: Gql): Promise<ObjectMetadata[]> => {
  const { objects } = await gql(
    '{ objects(paging: { first: 200 }) { edges { node { id nameSingular fields(paging: { first: 200 }) { edges { node { id name type isSystem } } } } } } }',
  );

  return objects.edges.map(({ node }: any) => ({
    id: node.id,
    nameSingular: node.nameSingular,
    fields: node.fields.edges.map((edge: any) => edge.node),
  }));
};

const findRole = async (gql: Gql): Promise<any> => {
  const { getRoles } = await gql(`{ getRoles {
    id label isEditable
    canUpdateAllSettings canAccessAllTools canReadAllObjectRecords canUpdateAllObjectRecords
    canSoftDeleteAllObjectRecords canDestroyAllObjectRecords
    canBeAssignedToUsers canBeAssignedToAgents canBeAssignedToApiKeys
    permissionFlags { flag }
    objectPermissions { objectMetadataId canReadObjectRecords canUpdateObjectRecords canSoftDeleteObjectRecords canDestroyObjectRecords }
    fieldPermissions { objectMetadataId fieldMetadataId canReadFieldValue canUpdateFieldValue }
  } }`);

  return getRoles.find((role: any) => role.label === AGENT_ROLE_LABEL);
};

// A plain field: not a system field and not a relation. Relation limits are never set, because the
// server copies them onto the field on the other side (see sender-role.ts).
const isPlain = (field: Field) => !field.isSystem && !field.type.includes('RELATION');

const planFor = (object: ObjectMetadata, target: AgentObject): Plan => {
  const named = [...(target.readable ?? []), ...(target.hidden ?? []), ...(target.writable ?? [])];
  const missing = named.filter((name) => !object.fields.some((field) => field.name === name));

  if (missing.length > 0) {
    throw new Error(`${target.nameSingular} is missing ${missing.join(', ')}. Install the current app first.`);
  }

  const hidden = object.fields.filter(
    (field) =>
      target.hidden?.includes(field.name) ||
      (target.readable !== undefined && isPlain(field) && !target.readable.includes(field.name)),
  );
  const locked = target.canUpdate
    ? object.fields.filter(
        (field) =>
          !hidden.includes(field) &&
          (AGENT_LOCKED_SYSTEM_FIELDS.includes(field.name) ||
            (target.writable !== undefined && isPlain(field) && !target.writable.includes(field.name))),
      )
    : [];

  return { object, target, hidden, locked };
};

// Reads the role back and lists every way it differs from what was asked for.
const findProblems = (role: any, plans: Plan[], objects: ObjectMetadata[]): string[] => {
  const problems: string[] = [];

  for (const [key, expected] of Object.entries(ROLE_SETTINGS)) {
    if (key.startsWith('can') && key in role && role[key] !== expected) problems.push(`${key} should be ${expected}`);
  }

  if (role.permissionFlags?.length) {
    problems.push(`remove permission flags: ${role.permissionFlags.map(({ flag }: any) => flag).join(', ')}`);
  }

  const expectedIds = new Set(plans.map(({ object }) => object.id));

  for (const { object, target } of plans) {
    const permission = role.objectPermissions?.find((entry: any) => entry.objectMetadataId === object.id);

    if (!permission?.canReadObjectRecords || Boolean(permission.canUpdateObjectRecords) !== target.canUpdate) {
      problems.push(`wrong access to ${target.nameSingular}`);
    }
  }

  for (const permission of role.objectPermissions ?? []) {
    const extraAccess =
      !expectedIds.has(permission.objectMetadataId) && (permission.canReadObjectRecords || permission.canUpdateObjectRecords);

    if (extraAccess || permission.canSoftDeleteObjectRecords || permission.canDestroyObjectRecords) {
      const name = objects.find(({ id }) => id === permission.objectMetadataId)?.nameSingular ?? permission.objectMetadataId;

      problems.push(`unexpected access to ${name}`);
    }
  }

  const rowOf = (fieldId: string) => role.fieldPermissions?.find((entry: any) => entry.fieldMetadataId === fieldId);

  for (const { object, target, hidden, locked } of plans) {
    for (const field of hidden) {
      const row = rowOf(field.id);

      if (row?.canReadFieldValue !== false) problems.push(`${field.name} of ${target.nameSingular} is still readable`);
      if (row?.canUpdateFieldValue !== false) problems.push(`${field.name} of ${target.nameSingular} is still writable`);
    }

    for (const field of locked) {
      if (rowOf(field.id)?.canUpdateFieldValue !== false) problems.push(`${field.name} of ${target.nameSingular} is still writable`);
    }

    for (const field of object.fields) {
      if (hidden.includes(field) || locked.includes(field)) continue;

      const row = rowOf(field.id);

      if (row?.canReadFieldValue === false) problems.push(`${field.name} of ${target.nameSingular} cannot be read`);
      if (target.writable?.includes(field.name) && row?.canUpdateFieldValue === false) {
        problems.push(`${field.name} of ${target.nameSingular} cannot be written`);
      }
    }
  }

  return problems;
};

export const applyAgentRole = async (
  gql: Gql,
): Promise<{ roleId: string; hidden: Record<string, string[]>; locked: Record<string, string[]> }> => {
  const objects = await readObjects(gql);
  const plans = AGENT_OBJECTS.map((target) => {
    const object = objects.find(({ nameSingular }) => nameSingular === target.nameSingular);

    if (!object) throw new Error(`Object ${target.nameSingular} not found. Install the current app first.`);

    return planFor(object, target);
  });
  const existing = await findRole(gql);

  if (existing && !existing.isEditable) throw new Error(`The role "${AGENT_ROLE_LABEL}" exists but cannot be edited.`);

  let roleId: string = existing?.id;

  if (existing) {
    await gql('mutation($input: UpdateRoleInput!) { updateOneRole(updateRoleInput: $input) { id } }', {
      input: { id: roleId, update: ROLE_SETTINGS },
    });
  } else {
    const created = await gql('mutation($input: CreateRoleInput!) { createOneRole(createRoleInput: $input) { id } }', {
      input: { label: AGENT_ROLE_LABEL, ...ROLE_SETTINGS },
    });

    roleId = created.createOneRole.id;
  }

  // Replaces the whole set: access to any other object, pipeline entries included, is removed.
  await gql(
    'mutation($input: UpsertObjectPermissionsInput!) { upsertObjectPermissions(upsertObjectPermissionsInput: $input) { objectMetadataId } }',
    {
      input: {
        roleId,
        objectPermissions: plans.map(({ object, target }) => ({
          objectMetadataId: object.id,
          canReadObjectRecords: true,
          canUpdateObjectRecords: target.canUpdate,
          canSoftDeleteObjectRecords: false,
          canDestroyObjectRecords: false,
        })),
      },
    },
  );

  await gql(
    'mutation($input: UpsertFieldPermissionsInput!) { upsertFieldPermissions(upsertFieldPermissionsInput: $input) { fieldMetadataId } }',
    {
      input: {
        roleId,
        fieldPermissions: plans.flatMap(({ object, hidden, locked }) => [
          ...hidden.map((field) => ({
            objectMetadataId: object.id,
            fieldMetadataId: field.id,
            canReadFieldValue: false,
            canUpdateFieldValue: false,
          })),
          ...locked.map((field) => ({ objectMetadataId: object.id, fieldMetadataId: field.id, canUpdateFieldValue: false })),
        ]),
      },
    },
  );

  const saved = await findRole(gql);
  const problems = saved ? findProblems(saved, plans, objects) : ['the role was not saved'];

  if (problems.length > 0) throw new Error(`Do not use this role yet: ${problems.join('; ')}`);

  const byObject = (pick: (plan: Plan) => Field[]) =>
    Object.fromEntries(
      plans.filter((plan) => pick(plan).length > 0).map((plan) => [plan.target.nameSingular, pick(plan).map(({ name }) => name)]),
    );

  return { roleId, hidden: byObject(({ hidden }) => hidden), locked: byObject(({ locked }) => locked) };
};

const main = async () => {
  const key = process.env.TWENTY_API_KEY;
  const url = process.env.TWENTY_API_URL ?? 'http://localhost:2020';

  if (!key) throw new Error('Set TWENTY_API_KEY to an Admin API key first.');

  const { hidden, locked } = await applyAgentRole(createAgentGql({ url, key }));

  console.log(`Role "${AGENT_ROLE_LABEL}" is ready. It has no access to pipeline entries or contact methods.`);

  for (const [object, names] of Object.entries(hidden)) console.log(`Hidden on ${object}: ${names.join(', ')}.`);
  for (const [object, names] of Object.entries(locked)) console.log(`Not writable on ${object}: ${names.join(', ')}.`);

  console.log('Now create a new API key in Settings and give it this role. Then run the live check: cd mcp && npm run check:role');
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: Error) => {
    console.error(redactAdminKey(error.message, process.env.TWENTY_API_KEY ?? ''));
    process.exitCode = 1;
  });
}
