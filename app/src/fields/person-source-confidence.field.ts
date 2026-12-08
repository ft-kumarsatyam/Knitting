import {
  defineField,
  FieldType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { FIELD_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  universalIdentifier: FIELD_IDS.person.sourceConfidence,
  name: 'sourceConfidence',
  type: FieldType.NUMBER,
  label: 'Source confidence',
  description: 'Empty unless you or a provider state it',
});
