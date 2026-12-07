import { defineField, FieldType, OnDeleteAction, RelationType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.outreachMessage.pipelineEntry,
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  type: FieldType.RELATION,
  name: 'pipelineEntry',
  label: 'Pipeline entry',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.campaignContact,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.outreachMessages,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'pipelineEntryId',
  },
});
