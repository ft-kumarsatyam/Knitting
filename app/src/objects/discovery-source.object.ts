import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.discoverySource;

export default defineObject({
  universalIdentifier: OBJECT_IDS.discoverySource,
  nameSingular: 'discoverySource',
  namePlural: 'discoverySources',
  labelSingular: 'Discovery source',
  labelPlural: 'Discovery sources',
  icon: 'IconRadar',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Source',
    },
    {
      universalIdentifier: ID.sourceKey,
      name: 'sourceKey',
      type: FieldType.TEXT,
      label: 'Source key',
      isUnique: true,
    },
    {
      universalIdentifier: ID.kind,
      name: 'kind',
      type: FieldType.SELECT,
      label: 'Kind',
      options: [
        { id: '1e1135f9-62e8-47db-97db-4b212cca3612', value: 'GREENHOUSE', label: 'Greenhouse', position: 0, color: 'gray' },
        { id: 'b9933468-626d-4f42-b982-00e7e96afc57', value: 'LEVER', label: 'Lever', position: 1, color: 'gray' },
        { id: '6290c689-289e-4f83-bf66-c009e71c228d', value: 'ASHBY', label: 'Ashby', position: 2, color: 'gray' },
        { id: '9fe62476-56b5-46f7-8d21-93bd794211d5', value: 'ENTRACKR', label: 'Entrackr', position: 3, color: 'gray' },
        { id: 'e43fe5bd-8877-45e7-9dbb-ade86fe93cef', value: 'INC42', label: 'Inc42', position: 4, color: 'gray' },
        { id: 'f752342d-0c41-4f1b-afbe-fa39a1ca3da4', value: 'TECHCRUNCH', label: 'TechCrunch', position: 5, color: 'gray' },
        { id: '712d5c5c-9378-40a3-af3c-f11606330358', value: 'CAREERS_PAGE', label: 'Careers page', position: 6, color: 'gray' },
        { id: '3b0f6c1a-8d52-4e7e-9a41-5c2d7f9b6e18', value: 'HACKER_NEWS', label: 'Hacker News', position: 7, color: 'gray' },
        { id: '6757244b-813e-45e2-840e-b6864f0bbce9', value: 'REMOTE_OK', label: 'Remote OK', position: 8, color: 'gray' },
        { id: 'f83dc805-6d30-4fd7-9ccb-c588b24cd0bd', value: 'REMOTIVE', label: 'Remotive', position: 9, color: 'gray' },
        { id: '718bf29b-2079-48eb-8802-0a3feeacd12f', value: 'HIMALAYAS', label: 'Himalayas', position: 10, color: 'gray' },
        { id: '3132870e-ace4-48c4-a6d3-e2b33dcdaef2', value: 'JOBICY', label: 'Jobicy', position: 11, color: 'gray' },
        { id: '0e1e3514-5bc2-4902-a9fb-76b885acb9b2', value: 'ARBEITNOW', label: 'Arbeitnow', position: 12, color: 'gray' },
        { id: 'fc3f4ea5-c312-4af3-bb1c-638c3ecfa808', value: 'YC_DIRECTORY', label: 'Y Combinator directory', position: 13, color: 'gray' },
      ],
      defaultValue: "'CAREERS_PAGE'",
    },
    {
      universalIdentifier: ID.handle,
      name: 'handle',
      type: FieldType.TEXT,
      label: 'Board name or page link',
    },
    {
      universalIdentifier: ID.isEnabled,
      name: 'isEnabled',
      type: FieldType.BOOLEAN,
      label: 'On',
      defaultValue: true,
    },
    {
      universalIdentifier: ID.lastRunAt,
      name: 'lastRunAt',
      type: FieldType.DATE_TIME,
      label: 'Last run',
    },
    {
      universalIdentifier: ID.lastState,
      name: 'lastState',
      type: FieldType.SELECT,
      label: 'Last result',
      options: [
        { id: 'fc476d9d-421d-4cb2-8f08-b0c04a17e31c', value: 'NEVER_RUN', label: 'Not run yet', position: 0, color: 'gray' },
        { id: 'e241dd0e-aece-42ec-adc6-ff9b84130140', value: 'DONE', label: 'Done', position: 1, color: 'green' },
        { id: 'dcc8391c-1584-4611-8fd0-f3bc1f068b61', value: 'FAILED', label: 'Failed', position: 2, color: 'red' },
      ],
      defaultValue: "'NEVER_RUN'",
    },
    {
      universalIdentifier: ID.lastMessage,
      name: 'lastMessage',
      type: FieldType.TEXT,
      label: 'Last message',
    },
    {
      universalIdentifier: ID.lastFoundCount,
      name: 'lastFoundCount',
      type: FieldType.NUMBER,
      label: 'Found last time',
    },
    {
      universalIdentifier: ID.retryAfterAt,
      name: 'retryAfterAt',
      type: FieldType.DATE_TIME,
      label: 'Try again after',
    },
    {
      universalIdentifier: ID.runOnSchedule,
      name: 'runOnSchedule',
      type: FieldType.BOOLEAN,
      label: 'Check automatically',
      defaultValue: false,
    },
    {
      universalIdentifier: ID.runningSince,
      name: 'runningSince',
      type: FieldType.DATE_TIME,
      label: 'Being checked since',
    },
  ],
});
