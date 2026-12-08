import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.sourceRule;

// The owner's decision about one provider. What is known about the provider is in discovery/registry.ts.
export default defineObject({
  universalIdentifier: OBJECT_IDS.sourceRule,
  nameSingular: 'sourceRule',
  namePlural: 'sourceRules',
  labelSingular: 'Source rule',
  labelPlural: 'Source rules',
  icon: 'IconShieldCheck',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Source',
    },
    {
      universalIdentifier: ID.providerKey,
      name: 'providerKey',
      type: FieldType.TEXT,
      label: 'Source key',
      isUnique: true,
    },
    {
      universalIdentifier: ID.reviewStatus,
      name: 'reviewStatus',
      type: FieldType.SELECT,
      label: 'Review',
      options: [
        { id: '2a6f8c13-d50b-4e97-a3c4-8b1f09d7e265', value: 'UNREVIEWED', label: 'Not reviewed', position: 0, color: 'gray' },
        { id: 'e4b90d57-1a2c-4f68-9d3e-76c5a8f041b2', value: 'APPROVED', label: 'Approved', position: 1, color: 'green' },
        { id: '6c1d3f82-b9a4-4075-8e5f-2a7b4c90d1e8', value: 'RESTRICTED', label: 'Restricted', position: 2, color: 'orange' },
        { id: '95e7a0b4-3f6d-4c12-b08a-d4f2619c7a53', value: 'MANUAL_ONLY', label: 'Manual only', position: 3, color: 'yellow' },
        { id: 'b8023c6e-7d91-4a5f-a214-5e9f8d3b60c7', value: 'DISABLED', label: 'Disabled', position: 4, color: 'red' },
      ],
      defaultValue: "'UNREVIEWED'",
    },
    {
      universalIdentifier: ID.reviewedOn,
      name: 'reviewedOn',
      type: FieldType.DATE,
      label: 'Reviewed on',
    },
    {
      universalIdentifier: ID.reviewNote,
      name: 'reviewNote',
      type: FieldType.TEXT,
      label: 'Note',
    },
    {
      universalIdentifier: ID.isOn,
      name: 'isOn',
      type: FieldType.BOOLEAN,
      label: 'On',
      defaultValue: false,
    },
  ],
});
