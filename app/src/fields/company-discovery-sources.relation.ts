import {
  defineField,
  FieldType,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.company.discoverySources,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.RELATION,
  name: 'discoverySources',
  label: 'Discovery sources',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.discoverySource,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.discoverySource.company,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
