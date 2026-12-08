import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.campaignContact;

export default defineObject({
  universalIdentifier: OBJECT_IDS.campaignContact,
  nameSingular: 'campaignContact',
  namePlural: 'campaignContacts',
  labelSingular: 'Pipeline entry',
  labelPlural: 'Pipeline',
  icon: 'IconRoute',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Name',
    },
    {
      universalIdentifier: ID.stage,
      name: 'stage',
      type: FieldType.SELECT,
      label: 'Stage',
      options: [
        { id: '2b4145fa-7ec9-496c-ad30-f60693186180', value: 'RESEARCHING', label: 'Researching', position: 0, color: 'gray' },
        { id: '46ec7e61-d3f0-44d3-aaf2-194ea3f4dcf5', value: 'READY_TO_DRAFT', label: 'Ready to draft', position: 1, color: 'blue' },
        { id: '882568b0-3d5f-4c8d-a980-918278479ecf', value: 'DRAFTED', label: 'Drafted', position: 2, color: 'turquoise' },
        { id: 'a54afbd1-0acd-4ca5-be27-e8ec94389a4b', value: 'AWAITING_APPROVAL', label: 'Awaiting approval', position: 3, color: 'green' },
        { id: 'abdc61f6-8444-45eb-a623-63e2ec5b350b', value: 'APPROVED', label: 'Approved', position: 4, color: 'yellow' },
        { id: 'f4f5fc35-a402-4274-b6f0-39f7a593bad7', value: 'SENT', label: 'Sent', position: 5, color: 'orange' },
        { id: '295d77e5-7392-4f40-b57b-531fe3672da0', value: 'REPLIED', label: 'Replied', position: 6, color: 'red' },
        { id: '290aebfb-2960-487b-bd16-03e20f829aa7', value: 'MEETING', label: 'Meeting', position: 7, color: 'pink' },
        { id: 'ed6995a3-b58d-48e5-8358-51116db88411', value: 'CLOSED', label: 'Closed', position: 8, color: 'purple' },
        { id: '50918f69-04a7-49f7-b1ec-6d162c173953', value: 'SUPPRESSED', label: 'Suppressed', position: 9, color: 'sky' },
      ],
      defaultValue: "'RESEARCHING'",
    },
    {
      universalIdentifier: ID.leadScore,
      name: 'leadScore',
      type: FieldType.NUMBER,
      label: 'Lead score',
    },
    {
      universalIdentifier: ID.rationale,
      name: 'rationale',
      type: FieldType.TEXT,
      label: 'Why this contact',
    },
    {
      universalIdentifier: ID.lastActivityAt,
      name: 'lastActivityAt',
      type: FieldType.DATE_TIME,
      label: 'Last activity',
    },
    {
      universalIdentifier: ID.outcome,
      name: 'outcome',
      type: FieldType.SELECT,
      label: 'Outcome',
      options: [
        { id: '3d77aab8-183f-4e12-89ec-009cd9e69fb0', value: 'NONE', label: 'Not recorded', position: 0, color: 'gray' },
        { id: '91ea9b34-5483-47a2-a224-ab4da1398427', value: 'POSITIVE_REPLY', label: 'Positive reply', position: 1, color: 'green' },
        { id: '975859df-288f-4bc8-be05-f94716bd1366', value: 'NEUTRAL_REPLY', label: 'Neutral reply', position: 2, color: 'gray' },
        { id: 'af6acef8-8780-4120-84ef-71c3d39c8666', value: 'REJECTION', label: 'Rejection', position: 3, color: 'gray' },
        { id: 'b097ceb8-6cf6-46ff-8a07-24d872118b25', value: 'REFERRAL', label: 'Referral', position: 4, color: 'turquoise' },
        { id: 'eb425ff9-011d-4c8c-9685-ac849c50d6c4', value: 'INTERVIEW', label: 'Interview', position: 5, color: 'green' },
        { id: '71c92a44-d501-4c5b-9a8d-2df15d9e3905', value: 'NO_RESPONSE', label: 'No response', position: 6, color: 'gray' },
        { id: '1c9719f2-ba88-41ce-97da-f5f2cdb4d113', value: 'BOUNCED', label: 'Bounced', position: 7, color: 'red' },
        { id: '5671b752-5042-4457-90bf-d8f71f1eeac1', value: 'OPT_OUT', label: 'Opt out', position: 8, color: 'red' },
      ],
      defaultValue: "'NONE'",
    },
  ],
});
