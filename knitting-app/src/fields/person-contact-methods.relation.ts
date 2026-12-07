import {
  defineField,
  FieldType,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.person.contactMethods,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  type: FieldType.RELATION,
  name: 'contactMethods',
  label: 'Contact methods',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.contactMethod,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.contactMethod.person,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
