import {
  defineField,
  FieldType,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.candidateProfile.educations,
  objectUniversalIdentifier: OBJECT_IDS.candidateProfile,
  type: FieldType.RELATION,
  name: 'educations',
  label: 'Education',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.candidateEducation,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.candidateEducation.profile,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
