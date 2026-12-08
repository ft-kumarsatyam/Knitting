import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.outreachMessage;

// Draft text lives here. Approval and send state live in the sender service: the
// sender fields below are copies, and nothing in the CRM can cause or permit a send.
export default defineObject({
  universalIdentifier: OBJECT_IDS.outreachMessage,
  nameSingular: 'outreachMessage',
  namePlural: 'outreachMessages',
  labelSingular: 'Draft',
  labelPlural: 'Drafts',
  description: 'An email draft. It is reviewed, approved and sent in the sender service.',
  icon: 'IconMail',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.subject,
  fields: [
    {
      universalIdentifier: ID.subject,
      name: 'subject',
      type: FieldType.TEXT,
      label: 'Subject',
    },
    {
      universalIdentifier: ID.body,
      name: 'body',
      type: FieldType.TEXT,
      label: 'Body (plain text)',
      universalSettings: { displayedMaxRows: 20 },
    },
    {
      universalIdentifier: ID.draftVersion,
      name: 'draftVersion',
      type: FieldType.NUMBER,
      label: 'Draft version',
      defaultValue: 1,
    },
    {
      universalIdentifier: ID.factsUsed,
      name: 'factsUsed',
      type: FieldType.TEXT,
      label: 'Facts used',
      universalSettings: { displayedMaxRows: 10 },
    },
    // Ids of facts the owner removed, kept apart from "Facts used" so that text stays readable.
    {
      universalIdentifier: ID.removedFactIds,
      name: 'removedFactIds',
      type: FieldType.TEXT,
      label: 'Removed fact IDs',
      isUIEditable: false,
    },
    {
      universalIdentifier: ID.evidence,
      name: 'evidence',
      type: FieldType.TEXT,
      label: 'Evidence',
      universalSettings: { displayedMaxRows: 10 },
    },
    {
      universalIdentifier: ID.promptVersion,
      name: 'promptVersion',
      type: FieldType.TEXT,
      label: 'Prompt version',
    },
    {
      universalIdentifier: ID.model,
      name: 'model',
      type: FieldType.TEXT,
      label: 'Model',
    },
    {
      universalIdentifier: ID.senderStatus,
      name: 'senderStatus',
      type: FieldType.SELECT,
      label: 'Sender status (copy)',
      isUIEditable: false,
      options: [
        { id: '4b625137-e5dd-408f-9aca-4829087b7585', value: 'DRAFT', label: 'Draft', position: 0, color: 'gray' },
        { id: '2f4e382a-09b0-4ee8-9133-93bd7b9e77ae', value: 'PENDING_APPROVAL', label: 'Waiting for approval', position: 1, color: 'yellow' },
        { id: '564b2004-dbe4-4c1a-903b-d74ce55cf849', value: 'APPROVED', label: 'Approved', position: 2, color: 'turquoise' },
        { id: '19edfd24-eaa3-4c5b-9b85-3cdeb145a815', value: 'REJECTED', label: 'Rejected', position: 3, color: 'gray' },
        { id: 'da5b055d-e6d4-40f5-8921-2904b03ffd63', value: 'SENDING', label: 'Sending', position: 4, color: 'gray' },
        { id: '441a02b2-a460-4aba-bf3c-0535d95e0a70', value: 'SENT', label: 'Sent', position: 5, color: 'green' },
        { id: 'acf7e523-7893-43e1-b3f8-455eabdaad34', value: 'FAILED', label: 'Not sent', position: 6, color: 'red' },
        { id: '7326a2cc-14fc-4cf8-8c8a-dfccb7b7dadd', value: 'UNKNOWN', label: 'Result unknown', position: 7, color: 'orange' },
        { id: 'e620271c-07d9-409d-984e-291a62f14738', value: 'CANCELLED', label: 'Cancelled', position: 8, color: 'gray' },
        { id: '90bf5961-f8e8-4d0f-991f-562ae73a873b', value: 'BOUNCED', label: 'Bounced', position: 9, color: 'red' },
        { id: 'c4334536-c759-45dc-8b36-17677771eab2', value: 'REPLIED', label: 'Replied', position: 10, color: 'green' },
      ],
      defaultValue: "'DRAFT'",
    },
    {
      universalIdentifier: ID.sentAt,
      name: 'sentAt',
      type: FieldType.DATE_TIME,
      label: 'Sent at (copy)',
      isUIEditable: false,
    },
    {
      universalIdentifier: ID.gmailMessageId,
      name: 'gmailMessageId',
      type: FieldType.TEXT,
      label: 'Gmail message ID (copy)',
      isUIEditable: false,
    },
    {
      universalIdentifier: ID.gmailThreadId,
      name: 'gmailThreadId',
      type: FieldType.TEXT,
      label: 'Gmail thread ID (copy)',
      isUIEditable: false,
    },
  ],
});
