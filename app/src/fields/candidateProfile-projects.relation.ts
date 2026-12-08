import {
  defineField,
  FieldType,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.candidateProfile.projects,
  objectUniversalIdentifier: OBJECT_IDS.candidateProfile,
  type: FieldType.RELATION,
  name: 'projects',
  label: 'Projects',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.candidateProject,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.candidateProject.profile,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
