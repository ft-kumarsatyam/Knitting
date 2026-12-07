import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.candidateEducation;

export default defineObject({
  universalIdentifier: OBJECT_IDS.candidateEducation,
  nameSingular: 'candidateEducation',
  namePlural: 'candidateEducations',
  labelSingular: 'Education',
  labelPlural: 'Education',
  icon: 'IconSchool',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Qualification',
    },
    {
      universalIdentifier: ID.institution,
      name: 'institution',
      type: FieldType.TEXT,
      label: 'Institution',
    },
    {
      universalIdentifier: ID.startDate,
      name: 'startDate',
      type: FieldType.DATE,
      label: 'Start date',
    },
    {
      universalIdentifier: ID.endDate,
      name: 'endDate',
      type: FieldType.DATE,
      label: 'End date',
    },
    {
      universalIdentifier: ID.description,
      name: 'description',
      type: FieldType.TEXT,
      label: 'Description',
    },
    {
      universalIdentifier: ID.approvedForOutreach,
      name: 'approvedForOutreach',
      type: FieldType.BOOLEAN,
      label: 'Approved for outreach',
      description: 'Drafts may only use facts with this switched on',
      defaultValue: false,
    },
  ],
});
