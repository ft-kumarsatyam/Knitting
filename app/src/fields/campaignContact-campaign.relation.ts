import {
  defineField,
  FieldType,
  OnDeleteAction,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.campaignContact.campaign,
  objectUniversalIdentifier: OBJECT_IDS.campaignContact,
  type: FieldType.RELATION,
  name: 'campaign',
  label: 'Campaign',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.outreachCampaign,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.outreachCampaign.entries,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'campaignId',
  },
});
