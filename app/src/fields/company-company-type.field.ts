import {
  defineField,
  FieldType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { FIELD_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  universalIdentifier: FIELD_IDS.company.companyType,
  name: 'companyType',
  type: FieldType.MULTI_SELECT,
  label: 'Company type',
  options: [
    { id: '03ec3406-d948-4b27-b2ee-0d73090cf702', value: 'SAAS', label: 'Saas', position: 0, color: 'gray' },
    { id: 'cf8d5e7e-3851-4d88-b6ce-aceaa74d6a7a', value: 'DEVELOPER_TOOLS', label: 'Developer tools', position: 1, color: 'blue' },
    { id: '676e6535-3cf9-4b39-b5c3-d9688861f93f', value: 'AI_GENAI', label: 'AI and GenAI', position: 2, color: 'turquoise' },
    { id: '489d1e4e-99fc-4729-8ade-0f2565e21959', value: 'FINTECH', label: 'Fintech', position: 3, color: 'green' },
    { id: '99878671-33ff-4949-9731-300ebd9a347d', value: 'B2B_SOFTWARE', label: 'B2B software', position: 4, color: 'yellow' },
    { id: 'a88bddb9-c219-4dd0-8fc8-152f3b25ed38', value: 'OTHER', label: 'Other', position: 5, color: 'orange' },
  ],
});
