import { defineView, ViewType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';

export default defineView({
  universalIdentifier: VIEW_IDS['outreach-messages'],
  name: 'Drafts and sent',
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  type: ViewType.TABLE,
  icon: 'IconMail',
  position: 1,
  fields: [
    { universalIdentifier: 'eeef3a66-c829-4164-89da-d62e75a8647f', fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.subject, position: 0, isVisible: true, size: 280 },
    { universalIdentifier: '3e56611e-6b4e-4084-9b46-d7d286ed8be9', fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.contactMethod, position: 1, isVisible: true, size: 220 },
    { universalIdentifier: '184e14eb-8280-4c71-949d-619999dbdf22', fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.senderStatus, position: 2, isVisible: true, size: 160 },
    { universalIdentifier: 'eac1acd4-d6e9-4b8b-9e27-57a2e7c1f0f7', fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.pipelineEntry, position: 3, isVisible: true, size: 180 },
    { universalIdentifier: '5507f926-c571-4d49-96ec-19769df5e4ba', fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.draftVersion, position: 4, isVisible: true, size: 100 },
    { universalIdentifier: '79992eac-a9be-4e0c-b31b-7cc52a1d8647', fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.sentAt, position: 5, isVisible: true, size: 160 },
  ],
});
