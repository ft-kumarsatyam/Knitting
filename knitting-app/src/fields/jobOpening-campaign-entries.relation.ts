import {
  defineField,
  FieldType,
  RelationType,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.jobOpening.campaignEntries,
  objectUniversalIdentifier: OBJECT_IDS.jobOpening,
  type: FieldType.RELATION,
  name: 'campaignEntries',
  label: 'Pipeline',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.campaignContact,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.jobOpening,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
