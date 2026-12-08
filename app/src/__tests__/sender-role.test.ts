import { describe, expect, it } from 'vitest';

import entryCompany from 'src/fields/campaignContact-company.relation';
import entryPerson from 'src/fields/campaignContact-person.relation';
import entryMessages from 'src/fields/campaignContact-outreach-messages.relation';
import messageContactMethod from 'src/fields/outreachMessage-contact-method.relation';
import messagePipelineEntry from 'src/fields/outreachMessage-pipeline-entry.relation';
import campaignContact from 'src/objects/campaign-contact.object';
import outreachMessage from 'src/objects/outreach-message.object';
import {
  applySenderRole,
  SENDER_COPY_FIELDS,
  SENDER_PIPELINE_HIDDEN_FIELDS,
  SENDER_PIPELINE_READ_FIELDS,
  SENDER_LOCKED_FIELDS,
  SENDER_LOCKED_SYSTEM_FIELDS,
  SENDER_ROLE_LABEL,
} from 'src/roles/sender-role';

const declared = [...outreachMessage.config.fields, messageContactMethod.config, messagePipelineEntry.config];

const fieldNode = (name: string, type = 'TEXT', isSystem = false, objectName = 'outreachMessage') => ({
  node: { id: objectName === 'outreachMessage' ? `field-${name}` : `field-${objectName}-${name}`, name, type, isSystem },
});

const entryField = (name: string, type = 'TEXT', isSystem = false) => fieldNode(name, type, isSystem, 'campaignContact');

// Pipeline entry ("campaignContact") fields as the metadata API lists them.
const entryFields = [
  ...campaignContact.config.fields.map(({ name, type }) => entryField(name, type)),
  ...[entryPerson.config, entryCompany.config, entryMessages.config].map(({ name }) => entryField(name, 'RELATION')),
  entryField('jobOpening', 'RELATION'),
  entryField('campaign', 'RELATION'),
  entryField('privateNote'),
  entryField('id', 'UUID', true),
  entryField('createdAt', 'DATE_TIME', true),
  entryField('createdBy', 'ACTOR', true),
  entryField('position', 'POSITION', true),
];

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
const fakeServer = (
  options: {
    existingRole?: object;
    ignoreFieldLimits?: boolean;
    ignoreReadLimits?: boolean;
    fields?: object[];
    entryFields?: object[];
  } = {},
) => {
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
            objectNode('campaignContact', options.entryFields ?? entryFields),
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
      // Like the server: upserts by object and field, keeps rows it was not given.
      const kept = (role.fieldPermissions ?? []).filter(
        (old: any) => !input.fieldPermissions.some((entry: any) => entry.fieldMetadataId === old.fieldMetadataId),
      );
      const given = input.fieldPermissions
        .map((entry: any) => ({
          ...entry,
          ...(options.ignoreFieldLimits ? { canUpdateFieldValue: undefined } : {}),
          ...(options.ignoreReadLimits ? { canReadFieldValue: undefined } : {}),
        }))
        .filter((entry: any) => entry.canUpdateFieldValue !== undefined || entry.canReadFieldValue !== undefined);

      role.fieldPermissions = [...kept, ...given];
    }

    return { [name]: { id: 'role-1' } };
  };

  return { gql, calls };
};

const inputOf = (calls: { name: string; input: any }[], name: string) =>
  calls.find((call) => call.name === name)?.input;

const fieldLimitsOn = (calls: { name: string; input: any }[], objectName: string) =>
  inputOf(calls, 'upsertFieldPermissions').fieldPermissions.filter(
    (entry: any) => entry.objectMetadataId === `object-${objectName}`,
  );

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

  it('reads four objects, updates only outreach messages and deletes nothing', async () => {
    const { gql, calls } = fakeServer();

    await applySenderRole(gql);

    const permissions = inputOf(calls, 'upsertObjectPermissions').objectPermissions;

    expect(
      permissions.map((entry: any) => [entry.objectMetadataId, entry.canReadObjectRecords, entry.canUpdateObjectRecords]),
    ).toEqual([
      ['object-outreachMessage', true, true],
      ['object-contactMethod', true, false],
      ['object-person', true, false],
      ['object-campaignContact', true, false],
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
      fieldLimitsOn(calls, 'outreachMessage').every(
        (entry: any) => entry.canUpdateFieldValue === false && !('canReadFieldValue' in entry),
      ),
    ).toBe(true);
  });

  it('stops the key from hiding, restoring, reordering or re-authoring a draft', async () => {
    const { gql, calls } = fakeServer();

    await applySenderRole(gql);

    expect(SENDER_LOCKED_SYSTEM_FIELDS).toEqual(['deletedAt', 'position', 'createdAt', 'createdBy']);

    for (const name of SENDER_LOCKED_SYSTEM_FIELDS) {
      expect(fieldLimitsOn(calls, 'outreachMessage')).toContainEqual({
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

  it('the sender reads only the outcome and person of pipeline entries (review finding M3)', async () => {
    const { gql, calls } = fakeServer();
    const { hiddenPipelineFields } = await applySenderRole(gql);

    expect(SENDER_PIPELINE_READ_FIELDS).toEqual(['outcome', 'person']);
    // Every pipeline entry field the app declares is either read by the sender or hidden from it.
    expect([...SENDER_PIPELINE_READ_FIELDS, ...SENDER_PIPELINE_HIDDEN_FIELDS].filter((name) => name !== 'person').sort()).toEqual(
      campaignContact.config.fields.map(({ name }) => name).sort(),
    );
    expect(hiddenPipelineFields.sort()).toEqual([...SENDER_PIPELINE_HIDDEN_FIELDS, 'privateNote'].sort());

    const limits = fieldLimitsOn(calls, 'campaignContact');

    expect(limits.map((entry: any) => entry.fieldMetadataId).sort()).toEqual(
      hiddenPipelineFields.map((name) => `field-campaignContact-${name}`).sort(),
    );
    expect(limits.every((entry: any) => entry.canReadFieldValue === false && entry.canUpdateFieldValue === false)).toBe(true);
  });

  it('leaves relation fields of pipeline entries alone, so no limit is copied onto drafts or other objects', async () => {
    const { gql, calls } = fakeServer();

    await applySenderRole(gql);

    const limited = fieldLimitsOn(calls, 'campaignContact').map((entry: any) => entry.fieldMetadataId);

    for (const name of ['person', 'company', 'jobOpening', 'campaign', 'outreachMessages', 'outcome', 'id']) {
      expect(limited).not.toContain(`field-campaignContact-${name}`);
    }
    // The server copies a relation field limit onto the other side: outreachMessage.pipelineEntry must stay readable.
    expect(
      inputOf(calls, 'upsertFieldPermissions').fieldPermissions.some(
        (entry: any) => entry.fieldMetadataId === 'field-pipelineEntry' && entry.canReadFieldValue === false,
      ),
    ).toBe(false);
  });

  it('refuses to report success when the pipeline entry read limits did not stick', async () => {
    const { gql } = fakeServer({ ignoreReadLimits: true });

    await expect(applySenderRole(gql)).rejects.toThrow('stage of pipeline entries is still readable');
  });

  it('refuses a role where the outcome of pipeline entries cannot be read', async () => {
    const { gql } = fakeServer({
      existingRole: {
        id: 'role-1',
        label: SENDER_ROLE_LABEL,
        isEditable: true,
        permissionFlags: [],
        fieldPermissions: [
          {
            objectMetadataId: 'object-campaignContact',
            fieldMetadataId: 'field-campaignContact-outcome',
            canReadFieldValue: false,
          },
        ],
      },
    });

    await expect(applySenderRole(gql)).rejects.toThrow('outcome of pipeline entries cannot be read');
  });

  it('changes nothing when pipeline entries have no outcome field yet', async () => {
    const { gql, calls } = fakeServer({ entryFields: [entryField('name'), entryField('person', 'RELATION')] });

    await expect(applySenderRole(gql)).rejects.toThrow('campaignContact is missing');
    expect(calls).toEqual([]);
  });
});
