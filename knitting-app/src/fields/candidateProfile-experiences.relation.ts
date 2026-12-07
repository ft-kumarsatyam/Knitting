import {
  defineField,
  FieldType,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.candidateProfile.experiences,
  objectUniversalIdentifier: OBJECT_IDS.candidateProfile,
  type: FieldType.RELATION,
  name: 'experiences',
  label: 'Experience',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.candidateExperience,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.candidateExperience.profile,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
