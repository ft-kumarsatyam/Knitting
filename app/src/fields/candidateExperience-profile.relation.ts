import {
  defineField,
  FieldType,
  OnDeleteAction,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.candidateExperience.profile,
  objectUniversalIdentifier: OBJECT_IDS.candidateExperience,
  type: FieldType.RELATION,
  name: 'profile',
  label: 'Profile',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.candidateProfile,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.candidateProfile.experiences,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'profileId',
  },
});
