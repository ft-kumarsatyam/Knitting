import { describe, expect, it } from 'vitest';

import { FIELD_IDS, OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';
import campaignContactMessages from 'src/fields/campaignContact-outreach-messages.relation';
import contactMethodMessages from 'src/fields/contactMethod-outreach-messages.relation';
import messageContactMethod from 'src/fields/outreachMessage-contact-method.relation';
import messagePipelineEntry from 'src/fields/outreachMessage-pipeline-entry.relation';
import navigationItem from 'src/navigation-menu-items/outreach-message.navigation-menu-item';
import outreachMessage from 'src/objects/outreach-message.object';
import applicationRole from 'src/roles/function.role';
import view from 'src/views/outreach-messages.view';

const fields = outreachMessage.config.fields;
const field = (name: string) => fields.find((candidate) => candidate.name === name) as any;
const relations = [messageContactMethod, messagePipelineEntry, contactMethodMessages, campaignContactMessages];

describe('outreach message', () => {
  it('passes the SDK validation', () => {
    for (const definition of [outreachMessage, view, navigationItem, ...relations]) {
      expect(definition.errors).toEqual([]);
      expect(definition.success).toBe(true);
    }
  });

  it('has the fields of CONTRACT.md section 3', () => {
    const names = [...fields, messageContactMethod.config, messagePipelineEntry.config].map(({ name }) => name);

    expect(names.sort()).toEqual(
      [
        'subject', 'body', 'draftVersion', 'contactMethod', 'pipelineEntry', 'factsUsed', 'evidence',
        'removedFactIds',
        'promptVersion', 'model', 'senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId',
      ].sort(),
    );
  });

  it('keeps the sender copies read-only on screen and the draft editable', () => {
    const readOnly = fields.filter((candidate: any) => candidate.isUIEditable === false);

    expect(readOnly.map(({ name }) => name)).toEqual([
      'removedFactIds', 'senderStatus', 'sentAt', 'gmailMessageId', 'gmailThreadId',
    ]);
  });

  it('starts as draft version 1 with every sender state of CONTRACT.md section 5', () => {
    expect(field('draftVersion').defaultValue).toBe(1);
    expect(field('senderStatus').defaultValue).toBe("'DRAFT'");
    expect(field('senderStatus').options.map(({ value }: any) => value).sort()).toEqual(
      [
        'draft', 'pending_approval', 'approved', 'rejected', 'sending', 'sent', 'failed', 'unknown',
        'cancelled', 'bounced', 'replied',
      ]
        .map((state) => state.toUpperCase())
        .sort(),
    );
  });

  it('pairs both sides of each relation', () => {
    for (const [from, to] of [
      [messageContactMethod, contactMethodMessages],
      [messagePipelineEntry, campaignContactMessages],
    ]) {
      const source = from.config as any;
      const target = to.config as any;

      expect(source.relationTargetFieldMetadataUniversalIdentifier).toBe(target.universalIdentifier);
      expect(target.relationTargetFieldMetadataUniversalIdentifier).toBe(source.universalIdentifier);
      expect(source.relationTargetObjectMetadataUniversalIdentifier).toBe(target.objectUniversalIdentifier);
      expect(target.relationTargetObjectMetadataUniversalIdentifier).toBe(source.objectUniversalIdentifier);
    }
  });

  it('is reachable from the sidebar and has a table view', () => {
    expect((navigationItem.config as any).targetObjectUniversalIdentifier).toBe(OBJECT_IDS.outreachMessage);
    expect(view.config.universalIdentifier).toBe(VIEW_IDS['outreach-messages']);

    const known = Object.values(FIELD_IDS.outreachMessage);

    for (const column of view.config.fields ?? []) {
      expect(known).toContain(column.fieldMetadataUniversalIdentifier);
    }
  });

  it('can be written by the app role but never deleted by it', () => {
    const objects = (applicationRole.config as any).recordsPermissions.objects;
    const entries = objects.filter((item: any) => item.objectUniversalIdentifier === OBJECT_IDS.outreachMessage);

    expect(entries).toEqual([
      {
        objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
    ]);
  });

  it('reuses no identifier', () => {
    const ids = [
      ...Object.values(OBJECT_IDS),
      ...Object.values(VIEW_IDS),
      ...Object.values(FIELD_IDS).flatMap((group) => Object.values(group)),
    ];

    expect(new Set(ids).size).toBe(ids.length);
  });
});
