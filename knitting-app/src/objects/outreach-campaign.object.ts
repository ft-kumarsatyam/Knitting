import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.outreachCampaign;

export default defineObject({
  universalIdentifier: OBJECT_IDS.outreachCampaign,
  nameSingular: 'outreachCampaign',
  namePlural: 'outreachCampaigns',
  labelSingular: 'Outreach campaign',
  labelPlural: 'Outreach campaigns',
  icon: 'IconSpeakerphone',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Name',
    },
    {
      universalIdentifier: ID.targetRoles,
      name: 'targetRoles',
      type: FieldType.MULTI_SELECT,
      label: 'Target roles',
      options: [
        { id: 'b86a3f44-b89c-4ded-8b8f-a3a08a4cd0df', value: 'BACKEND', label: 'Backend Engineer', position: 0, color: 'gray' },
        { id: '53145a2f-fcd1-4328-8824-44fb7a3c0e52', value: 'SOFTWARE', label: 'Software Engineer', position: 1, color: 'blue' },
        { id: 'ce252b43-ae5f-4192-b0a4-090eb199145e', value: 'FULL_STACK', label: 'Full Stack Engineer', position: 2, color: 'turquoise' },
        { id: '5b37115e-efa9-486f-b33f-fe0934aa0044', value: 'AI', label: 'GenAI / AI Engineer', position: 3, color: 'green' },
      ],
    },
    {
      universalIdentifier: ID.geographies,
      name: 'geographies',
      type: FieldType.TEXT,
      label: 'Geographies',
    },
    {
      universalIdentifier: ID.criteria,
      name: 'criteria',
      type: FieldType.TEXT,
      label: 'Criteria',
    },
    {
      universalIdentifier: ID.status,
      name: 'status',
      type: FieldType.SELECT,
      label: 'Status',
      options: [
        { id: '7bd8b066-c429-45d5-899c-7578a6079d63', value: 'DRAFT', label: 'Draft', position: 0, color: 'gray' },
        { id: '4200281b-5647-429d-9b7c-92e17f5bd50d', value: 'ACTIVE', label: 'Active', position: 1, color: 'blue' },
        { id: 'f5ad5c4a-1ff5-4280-a8e0-639206e36414', value: 'PAUSED', label: 'Paused', position: 2, color: 'turquoise' },
        { id: 'f6935320-d837-47db-9020-35586ad7074a', value: 'CLOSED', label: 'Closed', position: 3, color: 'green' },
      ],
      defaultValue: "'DRAFT'",
    },
  ],
});
