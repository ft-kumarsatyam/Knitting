import { defineField, FieldType, RelationType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.campaignContact.outreachMessages,
  objectUniversalIdentifier: OBJECT_IDS.campaignContact,
  type: FieldType.RELATION,
  name: 'outreachMessages',
  label: 'Outreach messages',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.outreachMessage,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.pipelineEntry,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
