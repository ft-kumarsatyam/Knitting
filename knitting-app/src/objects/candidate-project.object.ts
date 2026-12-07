import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.candidateProject;

export default defineObject({
  universalIdentifier: OBJECT_IDS.candidateProject,
  nameSingular: 'candidateProject',
  namePlural: 'candidateProjects',
  labelSingular: 'Project',
  labelPlural: 'Projects',
  icon: 'IconRocket',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Name',
    },
    {
      universalIdentifier: ID.description,
      name: 'description',
      type: FieldType.TEXT,
      label: 'Description',
    },
    {
      universalIdentifier: ID.projectLink,
      name: 'projectLink',
      type: FieldType.LINKS,
      label: 'Link',
    },
    {
      universalIdentifier: ID.outcomes,
      name: 'outcomes',
      type: FieldType.TEXT,
      label: 'Verified outcomes',
      description: 'Only results you can back up',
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
