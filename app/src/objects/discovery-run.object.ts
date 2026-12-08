import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.discoveryRun;

export default defineObject({
  universalIdentifier: OBJECT_IDS.discoveryRun,
  nameSingular: 'discoveryRun',
  namePlural: 'discoveryRuns',
  labelSingular: 'Discovery run',
  labelPlural: 'Discovery runs',
  icon: 'IconHistory',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Run',
    },
    {
      universalIdentifier: ID.startedAt,
      name: 'startedAt',
      type: FieldType.DATE_TIME,
      label: 'Started',
    },
    {
      universalIdentifier: ID.finishedAt,
      name: 'finishedAt',
      type: FieldType.DATE_TIME,
      label: 'Finished',
    },
    {
      universalIdentifier: ID.state,
      name: 'state',
      type: FieldType.SELECT,
      label: 'State',
      options: [
        { id: '852ab6b9-e9f4-4689-bbfb-ff317f1305c8', value: 'RUNNING', label: 'Running', position: 0, color: 'gray' },
        { id: 'fd5d50c9-a362-4185-94b9-e9406d330d6b', value: 'DONE', label: 'Done', position: 1, color: 'green' },
        { id: 'ff1cc148-93f7-4e1f-9044-32c18b0a1b4a', value: 'PARTLY_DONE', label: 'Partly done', position: 2, color: 'orange' },
        { id: '2382c26c-1b76-4d22-b6f3-f33e1cec9bee', value: 'FAILED', label: 'Failed', position: 3, color: 'red' },
      ],
      defaultValue: "'RUNNING'",
    },
    {
      universalIdentifier: ID.criteria,
      name: 'criteria',
      type: FieldType.TEXT,
      label: 'Criteria',
    },
    {
      universalIdentifier: ID.foundCount,
      name: 'foundCount',
      type: FieldType.NUMBER,
      label: 'Found',
    },
    {
      universalIdentifier: ID.newCount,
      name: 'newCount',
      type: FieldType.NUMBER,
      label: 'New',
    },
    {
      universalIdentifier: ID.duplicateCount,
      name: 'duplicateCount',
      type: FieldType.NUMBER,
      label: 'Duplicates',
    },
    {
      universalIdentifier: ID.errorCount,
      name: 'errorCount',
      type: FieldType.NUMBER,
      label: 'Errors',
    },
    {
      universalIdentifier: ID.message,
      name: 'message',
      type: FieldType.TEXT,
      label: 'Details',
    },
  ],
});
