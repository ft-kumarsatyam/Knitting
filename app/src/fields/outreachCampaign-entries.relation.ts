import {
  defineField,
  FieldType,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.outreachCampaign.entries,
  objectUniversalIdentifier: OBJECT_IDS.outreachCampaign,
  type: FieldType.RELATION,
  name: 'entries',
  label: 'Pipeline',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.campaignContact,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.campaign,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
