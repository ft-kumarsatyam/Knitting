import { describe, expect, it } from 'vitest';

import messageContactMethod from 'src/fields/outreachMessage-contact-method.relation';
import messagePipelineEntry from 'src/fields/outreachMessage-pipeline-entry.relation';
import outreachMessage from 'src/objects/outreach-message.object';
import {
  applySenderRole,
  SENDER_COPY_FIELDS,
  SENDER_LOCKED_FIELDS,
  SENDER_LOCKED_SYSTEM_FIELDS,
  SENDER_ROLE_LABEL,
} from 'src/roles/sender-role';

const declared = [...outreachMessage.config.fields, messageContactMethod.config, messagePipelineEntry.config];

const fieldNode = (name: string, type = 'TEXT', isSystem = false) => ({
  node: { id: `field-${name}`, name, type, isSystem },
});

const objectNode = (nameSingular: string, fields: object[] = []) => ({
  node: { id: `object-${nameSingular}`, nameSingular, fields: { edges: fields } },
});

const messageFields = [
  ...declared.map(({ name, type }) => fieldNode(name, type)),
  fieldNode('addedByOwner'),
  fieldNode('updatedBy', 'ACTOR', true),
  fieldNode('updatedAt', 'DATE_TIME', true),
  fieldNode('deletedAt', 'DATE_TIME', true),
  fieldNode('position', 'POSITION', true),
  fieldNode('createdAt', 'DATE_TIME', true),
  fieldNode('createdBy', 'ACTOR', true),
  fieldNode('attachments', 'RELATION'),
];

// A stand-in for the metadata API: it stores what is written and reads it back.
// It is not the real server, so it does not prove the server enforces anything.
const fakeServer = (options: { existingRole?: object; ignoreFieldLimits?: boolean; fields?: object[] } = {}) => {
  const calls: { name: string; input: any }[] = [];
  let role: any = options.existingRole;

  const gql = async (query: string, variables?: any): Promise<any> => {
    const input = variables?.input;

    if (query.includes('objects(paging')) {
      return {
        objects: {
          edges: [
            objectNode('outreachMessage', options.fields ?? messageFields),
            objectNode('contactMethod'),
            objectNode('person'),
            objectNode('company'),
          ],
        },
      };
    }

    if (query.includes('getRoles')) return { getRoles: role ? [role] : [] };

    const name = /\{ (\w+)\(/.exec(query)![1];

    calls.push({ name, input });

    if (name === 'createOneRole') {
      role = { ...input, id: 'role-1', isEditable: true, permissionFlags: [] };
    }
    if (name === 'updateOneRole') role = { ...role, ...input.update };
    if (name === 'upsertObjectPermissions') role.objectPermissions = input.objectPermissions;
    if (name === 'upsertFieldPermissions') {
      role.fieldPermissions = options.ignoreFieldLimits ? [] : input.fieldPermissions;
    }

    return { [name]: { id: 'role-1' } };
  };

  return { gql, calls };
};

const inputOf = (calls: { name: string; input: any }[], name: string) =>
  calls.find((call) => call.name === name)?.input;

describe('sender role', () => {
  it('decides for every outreach message field whether the sender may write it', () => {
    expect([...SENDER_COPY_FIELDS, ...SENDER_LOCKED_FIELDS].sort()).toEqual(declared.map(({ name }) => name).sort());
  });

  it('creates a role only an API key can hold, with no role-wide access', async () => {
    const { gql, calls } = fakeServer();

    await applySenderRole(gql);

    expect(inputOf(calls, 'createOneRole')).toMatchObject({
      label: SENDER_ROLE_LABEL,
      canUpdateAllSettings: false,
      canAccessAllTools: false,
      canReadAllObjectRecords: false,
      canUpdateAllObjectRecords: false,
      canSoftDeleteAllObjectRecords: false,
      canDestroyAllObjectRecords: false,
      canBeAssignedToUsers: false,
      canBeAssignedToAgents: false,
      canBeAssignedToApiKeys: true,
    });
  });

  it('reads three objects, updates only outreach messages and deletes nothing', async () => {
    const { gql, calls } = fakeServer();

    await applySenderRole(gql);

    const permissions = inputOf(calls, 'upsertObjectPermissions').objectPermissions;

    expect(
      permissions.map((entry: any) => [entry.objectMetadataId, entry.canReadObjectRecords, entry.canUpdateObjectRecords]),
    ).toEqual([
      ['object-outreachMessage', true, true],
      ['object-contactMethod', true, false],
      ['object-person', true, false],
    ]);
    expect(permissions.some((entry: any) => entry.canSoftDeleteObjectRecords || entry.canDestroyObjectRecords)).toBe(
      false,
    );
  });

  it('locks the draft and owner-added fields, not the sender copies or server-written fields', async () => {
    const { gql, calls } = fakeServer();
    const { lockedFields } = await applySenderRole(gql);

    expect(lockedFields.sort()).toEqual(
      [...SENDER_LOCKED_FIELDS, 'deletedAt', 'position', 'createdAt', 'createdBy', 'addedByOwner'].sort(),
    );
    expect(
      inputOf(calls, 'upsertFieldPermissions').fieldPermissions.every(
        (entry: any) => entry.canUpdateFieldValue === false && !('canReadFieldValue' in entry),
      ),
    ).toBe(true);
  });

  it('stops the key from hiding, restoring, reordering or re-authoring a draft', async () => {
    const { gql, calls } = fakeServer();

    await applySenderRole(gql);

    expect(SENDER_LOCKED_SYSTEM_FIELDS).toEqual(['deletedAt', 'position', 'createdAt', 'createdBy']);

    for (const name of SENDER_LOCKED_SYSTEM_FIELDS) {
      expect(inputOf(calls, 'upsertFieldPermissions').fieldPermissions).toContainEqual({
        objectMetadataId: 'object-outreachMessage',
        fieldMetadataId: `field-${name}`,
        canUpdateFieldValue: false,
      });
    }
  });

  it('updates an existing role instead of making a second one', async () => {
    const { gql, calls } = fakeServer({
      existingRole: {
        id: 'role-1',
        label: SENDER_ROLE_LABEL,
        isEditable: true,
        canReadAllObjectRecords: true,
        permissionFlags: [],
      },
    });

    await applySenderRole(gql);

    expect(calls.map(({ name }) => name)).toEqual([
      'updateOneRole',
      'upsertObjectPermissions',
      'upsertFieldPermissions',
    ]);
  });

  it('refuses to report success when the field limits did not stick', async () => {
    const { gql } = fakeServer({ ignoreFieldLimits: true });

    await expect(applySenderRole(gql)).rejects.toThrow('body is still writable');
  });

  it('refuses a role that was given extra permissions by hand', async () => {
    const { gql } = fakeServer({
      existingRole: {
        id: 'role-1',
        label: SENDER_ROLE_LABEL,
        isEditable: true,
        permissionFlags: [{ flag: 'SEND_EMAIL_TOOL' }],
      },
    });

    await expect(applySenderRole(gql)).rejects.toThrow('SEND_EMAIL_TOOL');
  });

  it('changes nothing when the app is not up to date', async () => {
    const { gql, calls } = fakeServer({ fields: [fieldNode('subject')] });

    await expect(applySenderRole(gql)).rejects.toThrow('Install the current app first');
    expect(calls).toEqual([]);
  });
});
