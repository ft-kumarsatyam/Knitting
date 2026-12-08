// The limited role for the sender service's API key.
//
// It cannot ship inside the app: the CLI refuses to publish an app role that an
// API key can hold or that limits single fields. So this file creates it as a
// workspace role through the metadata API. Run once after installing the app,
// and again after any change to outreach message fields:
//
//   TWENTY_API_KEY=<an Admin key> node knitting-app/src/roles/sender-role.ts
//
// No imports from the app on purpose: plain Node must be able to run this file.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SENDER_ROLE_LABEL = 'Knitting sender';

export const SENDER_OBJECTS = [
  { nameSingular: 'outreachMessage', canUpdate: true },
  { nameSingular: 'contactMethod', canUpdate: false },
  { nameSingular: 'person', canUpdate: false },
];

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
  description: 'Reads drafts, contact methods and people. Writes only the sender copy fields.',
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

// Reads the role back and lists every way it differs from what was asked for.
const findProblems = (role: any, objects: ObjectMetadata[], locked: Field[]): string[] => {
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

  return problems;
};

export const applySenderRole = async (gql: Gql): Promise<{ roleId: string; lockedFields: string[] }> => {
  const objects = await readObjects(gql);
  const targets = SENDER_OBJECTS.map((target) => {
    const object = objects.find(({ nameSingular }) => nameSingular === target.nameSingular);

    if (!object) throw new Error(`Object ${target.nameSingular} not found. Install the current app first.`);

    return { ...target, object };
  });
  const message = targets[0].object;
  const locked = lockedFieldsOf(message);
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
        fieldPermissions: locked.map((field) => ({
          objectMetadataId: message.id,
          fieldMetadataId: field.id,
          canUpdateFieldValue: false,
        })),
      },
    },
  );

  const saved = await findRole(gql);
  const problems = saved ? findProblems(saved, objects, locked) : ['the role was not saved'];

  if (problems.length > 0) {
    throw new Error(`Do not use this role yet: ${problems.join('; ')}`);
  }

  return { roleId, lockedFields: locked.map(({ name }) => name) };
};

const main = async () => {
  const key = process.env.TWENTY_API_KEY;
  const url = process.env.TWENTY_API_URL ?? 'http://localhost:2020';

  if (!key) throw new Error('Set TWENTY_API_KEY to an Admin API key first.');

  const { lockedFields } = await applySenderRole(async (query, variables) => {
    const response = await fetch(`${url}/metadata`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, variables }),
    });
    const { data, errors } = (await response.json()) as { data: any; errors?: { message: string }[] };

    if (errors) throw new Error(errors[0].message);

    return data;
  });

  console.log(`Role "${SENDER_ROLE_LABEL}" is ready. Locked fields: ${lockedFields.join(', ')}.`);
  console.log('Now create a new API key in Settings and give it this role.');
};

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
