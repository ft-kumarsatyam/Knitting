import {
  defineField,
  FieldType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { FIELD_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  universalIdentifier: FIELD_IDS.company.sizeBand,
  name: 'sizeBand',
  type: FieldType.SELECT,
  label: 'Size band',
  options: [
    { id: 'bb553b2c-f8b5-43ca-92d5-a4f57dab0aa8', value: 'UNKNOWN', label: 'Unknown', position: 0, color: 'gray' },
    { id: '8a89bca5-12f8-46b4-82e2-ac908b28c465', value: 'S1_50', label: '1-50', position: 1, color: 'blue' },
    { id: '3a48a5d5-536e-4133-bf2c-927dbeb7e4e3', value: 'S51_200', label: '51-200', position: 2, color: 'turquoise' },
    { id: '8623f5e0-3897-4b99-8648-82661f5a860f', value: 'S201_PLUS', label: '201+', position: 3, color: 'green' },
  ],
  defaultValue: "'UNKNOWN'",
});
