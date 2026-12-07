import {
  defineField,
  FieldType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { FIELD_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  universalIdentifier: FIELD_IDS.person.contactStatus,
  name: 'contactStatus',
  type: FieldType.SELECT,
  label: 'Contact status',
  options: [
    { id: '4e0d1e1b-3a25-4a1d-bd29-6f9ad43cee29', value: 'NEW', label: 'New', position: 0, color: 'gray' },
    { id: '10e44fdb-8819-480c-b467-531023ae5395', value: 'RESEARCHING', label: 'Researching', position: 1, color: 'blue' },
    { id: '65647532-7da4-4f9b-8464-9dec3ba94fc0', value: 'CONTACTABLE', label: 'Contactable', position: 2, color: 'turquoise' },
    { id: '95269ed8-a412-4066-b8dd-7e1d48b9adf2', value: 'CONTACTED', label: 'Contacted', position: 3, color: 'green' },
    { id: 'c2dfa65a-e8b1-4f24-a0b1-6b26b478cf52', value: 'DO_NOT_CONTACT', label: 'Do not contact', position: 4, color: 'yellow' },
  ],
  defaultValue: "'NEW'",
});
