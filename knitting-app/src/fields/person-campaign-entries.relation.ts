import {
  defineField,
  FieldType,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.person.campaignEntries,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'campaignEntries',
  label: 'Pipeline',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.campaignContact,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.campaignContact.person,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
