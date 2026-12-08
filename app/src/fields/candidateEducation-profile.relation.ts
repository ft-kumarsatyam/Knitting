import {
  defineField,
  FieldType,
  OnDeleteAction,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.candidateEducation.profile,
  objectUniversalIdentifier: OBJECT_IDS.candidateEducation,
  type: FieldType.RELATION,
  name: 'profile',
  label: 'Profile',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.candidateProfile,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.candidateProfile.educations,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'profileId',
  },
});
