// The limited role for the sender service's API key.
//
// It cannot ship inside the app: the CLI refuses to publish an app role that an
// API key can hold or that limits single fields. So this file creates it as a
// workspace role through the metadata API. Run once after installing the app,
// and again after any change to outreach message or pipeline entry fields:
//
//   read -rs TWENTY_API_KEY && export TWENTY_API_KEY    (paste the Admin key; nothing is shown)
//   node app/src/roles/sender-role.ts; unset TWENTY_API_KEY
//
// The key is read from the environment only: never put it on the command line, where the shell
// history and the process list keep it.
//
// No imports from the app on purpose: plain Node must be able to run this file.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SENDER_ROLE_LABEL = 'Knitting sender';

export const SENDER_OBJECTS = [
  { nameSingular: 'outreachMessage', canUpdate: true },
  { nameSingular: 'contactMethod', canUpdate: false },
  { nameSingular: 'person', canUpdate: false },
  // Review finding M3: the sender stops at an opt-out or bounce recorded on a pipeline entry.
  { nameSingular: 'campaignContact', canUpdate: false },
];

// The only pipeline entry ("campaignContact") fields the sender reads, besides the record id:
// the outcome, and the person relation that finds a person's entries.
export const SENDER_PIPELINE_READ_FIELDS = ['outcome', 'person'];

// Pipeline entry fields hidden from the sender key. Fields the owner adds later are hidden too.
// `name` is saved as hidden but the server still returns it: a record's title is always readable.
// Relation fields (company, job opening, campaign, outreach messages) are left alone: the server
// copies a relation field limit onto the field on the other side, which would hide the draft's
// pipeline entry from the sender or put limits on objects this role cannot read at all. Through them
// the key can see only the related record ids; it has no access to companies, jobs or campaigns.
export const SENDER_PIPELINE_HIDDEN_FIELDS = ['name', 'stage', 'leadScore', 'rationale', 'lastActivityAt'];

// The only outreach message fields the sender may write.
export const SENDER_COPY_FIELDS = ['senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId'];

export const SENDER_LOCKED_FIELDS = [
  'subject',
  'body',
  'draftVersion',
  'contactMethod',
  'pipelineEntry',
  'factsUsed',
  'removedFactIds',
  'evidence',
  'promptVersion',
  'model',
];

// System fields that would let the key hide, restore or reorder a draft, or make
// it look written by someone else. The server does not write them on an ordinary
// update, unlike updatedBy.
export const SENDER_LOCKED_SYSTEM_FIELDS = ['deletedAt', 'position', 'createdAt', 'createdBy'];

const ROLE_SETTINGS = {
  description:
    'Reads drafts, contact methods and people, and only the outcome and person of pipeline entries. Writes only the sender copy fields.',
  icon: 'IconLock',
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
export const redactSenderAdminKey = (text: string, key: string): string => {
  let clean = String(text);

  if (key) clean = clean.split(key).join('[key removed]');

  return clean.replace(/Bearer\s+\S+/gi, 'Bearer [key removed]').slice(0, 300);
};

export const createSenderGql = ({ url, key, fetch: send = fetch }: { url: string; key: string; fetch?: typeof fetch }): Gql =>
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
      throw new Error(`The CRM could not be reached: ${redactSenderAdminKey(error instanceof Error ? error.message : 'unknown error', key)}`);
    }

    let payload: { data?: any; errors?: { message?: string }[] } | undefined;

    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      throw new Error(`The CRM answered HTTP ${response.status} with something that is not JSON.`);
    }

    if (payload?.errors?.length) throw new Error(redactSenderAdminKey(payload.errors[0]?.message ?? 'The CRM refused the request.', key));
    if (!payload?.data) throw new Error(`The CRM answered HTTP ${response.status} and sent no data.`);

    return payload.data;
  };

type Field = { id: string; name: string; type: string; isSystem: boolean };
type ObjectMetadata = { id: string; nameSingular: string; fields: Field[] };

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

  return getRoles.find((role: any) => role.label === SENDER_ROLE_LABEL);
};

// Everything the owner added later is locked too. Other system fields stay open:
// the server itself writes updatedBy on every update, so locking it blocks all writes.
const lockedFieldsOf = (message: ObjectMetadata): Field[] => {
  const always = [...SENDER_LOCKED_FIELDS, ...SENDER_LOCKED_SYSTEM_FIELDS];
  const missing = [...SENDER_COPY_FIELDS, ...always].filter(
    (name) => !message.fields.some((field) => field.name === name),
  );

  if (missing.length > 0) {
    throw new Error(`outreachMessage is missing ${missing.join(', ')}. Install the current app first.`);
  }

  return message.fields.filter(
    (field) =>
      !SENDER_COPY_FIELDS.includes(field.name) &&
      (always.includes(field.name) ||
        (!field.isSystem && !field.type.includes('RELATION'))),
  );
};

// Pipeline entry fields the sender key must not read.
const hiddenFieldsOf = (entry: ObjectMetadata): Field[] => {
  const missing = [...SENDER_PIPELINE_READ_FIELDS, ...SENDER_PIPELINE_HIDDEN_FIELDS].filter(
    (name) => !entry.fields.some((field) => field.name === name),
  );

  if (missing.length > 0) {
    throw new Error(`campaignContact is missing ${missing.join(', ')}. Install the current app first.`);
  }

  return entry.fields.filter(
    (field) =>
      !SENDER_PIPELINE_READ_FIELDS.includes(field.name) &&
      (SENDER_PIPELINE_HIDDEN_FIELDS.includes(field.name) || (!field.isSystem && !field.type.includes('RELATION'))),
  );
};

// Reads the role back and lists every way it differs from what was asked for.
const findProblems = (role: any, objects: ObjectMetadata[], locked: Field[], hidden: Field[]): string[] => {
  const problems: string[] = [];

  for (const [key, expected] of Object.entries(ROLE_SETTINGS)) {
    if (key.startsWith('can') && key in role && role[key] !== expected) {
      problems.push(`${key} should be ${expected}`);
    }
  }

  if (role.permissionFlags?.length) {
    problems.push(`remove permission flags: ${role.permissionFlags.map(({ flag }: any) => flag).join(', ')}`);
  }

  const expectedById = new Map(
    SENDER_OBJECTS.map((object) => [
      objects.find(({ nameSingular }) => nameSingular === object.nameSingular)!.id,
      object,
    ]),
  );

  for (const [id, { nameSingular, canUpdate }] of expectedById) {
    const permission = role.objectPermissions?.find((entry: any) => entry.objectMetadataId === id);

    if (!permission?.canReadObjectRecords || Boolean(permission.canUpdateObjectRecords) !== canUpdate) {
      problems.push(`wrong access to ${nameSingular}`);
    }
  }

  for (const permission of role.objectPermissions ?? []) {
    const extraAccess =
      !expectedById.has(permission.objectMetadataId) &&
      (permission.canReadObjectRecords || permission.canUpdateObjectRecords);

    if (extraAccess || permission.canSoftDeleteObjectRecords || permission.canDestroyObjectRecords) {
      problems.push(`unexpected access to object ${permission.objectMetadataId}`);
    }
  }

  const isBlocked = (fieldId: string) =>
    role.fieldPermissions?.some(
      (entry: any) => entry.fieldMetadataId === fieldId && entry.canUpdateFieldValue === false,
    );

  for (const field of locked) {
    if (!isBlocked(field.id)) problems.push(`${field.name} is still writable`);
  }

  const message = objects.find(({ nameSingular }) => nameSingular === 'outreachMessage')!;

  for (const field of message.fields) {
    if (SENDER_COPY_FIELDS.includes(field.name) && isBlocked(field.id)) {
      problems.push(`${field.name} cannot be written`);
    }
  }

  const isHidden = (fieldId: string) =>
    role.fieldPermissions?.some(
      (entry: any) => entry.fieldMetadataId === fieldId && entry.canReadFieldValue === false,
    );

  for (const field of hidden) {
    if (!isHidden(field.id)) problems.push(`${field.name} of pipeline entries is still readable`);
  }

  const entry = objects.find(({ nameSingular }) => nameSingular === 'campaignContact')!;

  for (const field of entry.fields) {
    if (SENDER_PIPELINE_READ_FIELDS.includes(field.name) && isHidden(field.id)) {
      problems.push(`${field.name} of pipeline entries cannot be read`);
    }
  }

  // The sender reads the draft's pipeline entry id; a limit copied from a relation field would hide it.
  for (const field of message.fields) {
    if (field.name === 'pipelineEntry' && isHidden(field.id)) problems.push('the pipeline entry of drafts cannot be read');
  }

  return problems;
};

export const applySenderRole = async (
  gql: Gql,
): Promise<{ roleId: string; lockedFields: string[]; hiddenPipelineFields: string[] }> => {
  const objects = await readObjects(gql);
  const targets = SENDER_OBJECTS.map((target) => {
    const object = objects.find(({ nameSingular }) => nameSingular === target.nameSingular);

    if (!object) throw new Error(`Object ${target.nameSingular} not found. Install the current app first.`);

    return { ...target, object };
  });
  const message = targets[0].object;
  const entry = targets.find(({ nameSingular }) => nameSingular === 'campaignContact')!.object;
  const locked = lockedFieldsOf(message);
  const hidden = hiddenFieldsOf(entry);
  const existing = await findRole(gql);

  if (existing && !existing.isEditable) {
    throw new Error(`The role "${SENDER_ROLE_LABEL}" exists but cannot be edited.`);
  }

  let roleId: string = existing?.id;

  if (existing) {
    await gql('mutation($input: UpdateRoleInput!) { updateOneRole(updateRoleInput: $input) { id } }', {
      input: { id: roleId, update: ROLE_SETTINGS },
    });
  } else {
    const created = await gql(
      'mutation($input: CreateRoleInput!) { createOneRole(createRoleInput: $input) { id } }',
      { input: { label: SENDER_ROLE_LABEL, ...ROLE_SETTINGS } },
    );

    roleId = created.createOneRole.id;
  }

  // Replaces the whole set: access to any other object is removed.
  await gql(
    'mutation($input: UpsertObjectPermissionsInput!) { upsertObjectPermissions(upsertObjectPermissionsInput: $input) { objectMetadataId } }',
    {
      input: {
        roleId,
        objectPermissions: targets.map(({ object, canUpdate }) => ({
          objectMetadataId: object.id,
          canReadObjectRecords: true,
          canUpdateObjectRecords: canUpdate,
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
        fieldPermissions: [
          ...locked.map((field) => ({
            objectMetadataId: message.id,
            fieldMetadataId: field.id,
            canUpdateFieldValue: false,
          })),
          ...hidden.map((field) => ({
            objectMetadataId: entry.id,
            fieldMetadataId: field.id,
            canReadFieldValue: false,
            canUpdateFieldValue: false,
          })),
        ],
      },
    },
  );

  const saved = await findRole(gql);
  const problems = saved ? findProblems(saved, objects, locked, hidden) : ['the role was not saved'];

  if (problems.length > 0) {
    throw new Error(`Do not use this role yet: ${problems.join('; ')}`);
  }

  return { roleId, lockedFields: locked.map(({ name }) => name), hiddenPipelineFields: hidden.map(({ name }) => name) };
};

const main = async () => {
  const key = process.env.TWENTY_API_KEY;
  const url = process.env.TWENTY_API_URL ?? 'http://localhost:2020';

  if (!key) throw new Error('Set TWENTY_API_KEY to an Admin API key first.');

  const { lockedFields, hiddenPipelineFields } = await applySenderRole(createSenderGql({ url, key }));

  console.log(`Role "${SENDER_ROLE_LABEL}" is ready. Locked fields: ${lockedFields.join(', ')}.`);
  console.log(`Pipeline entry fields it cannot read: ${hiddenPipelineFields.filter((name) => name !== 'name').join(', ')}.`);
  console.log('It can still read the name of a pipeline entry: the CRM always shows a record title.');
  console.log('Now create a new API key in Settings and give it this role.');
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: Error) => {
    console.error(redactSenderAdminKey(error.message, process.env.TWENTY_API_KEY ?? ''));
    process.exitCode = 1;
  });
}
