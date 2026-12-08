import {
  defineField,
  FieldType,
  OnDeleteAction,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.campaignContact.jobOpening,
  objectUniversalIdentifier: OBJECT_IDS.campaignContact,
  type: FieldType.RELATION,
  name: 'jobOpening',
  label: 'Job',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.jobOpening,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.jobOpening.campaignEntries,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'jobOpeningId',
  },
});
