import {
  defineField,
  FieldType,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.candidateProfile.skills,
  objectUniversalIdentifier: OBJECT_IDS.candidateProfile,
  type: FieldType.RELATION,
  name: 'skills',
  label: 'Skills',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.candidateSkill,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.candidateSkill.profile,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
