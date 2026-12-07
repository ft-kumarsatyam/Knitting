import { defineView, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';
import { draftsColumns } from 'src/views/drafts-columns';

export default defineView({
  universalIdentifier: VIEW_IDS['drafts-replied'],
  name: 'Replied',
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  type: ViewType.TABLE,
  icon: 'IconMessageReply',
  position: 4,
  fields: draftsColumns([
    'aa07fd70-11d7-41f8-afcc-a4f412f7410d',
    '576d2a57-4444-47cd-88db-5510fd551c33',
    '8a7d54c5-0b33-48da-a181-fda2158077aa',
    '34810e7c-c828-4b3e-a09a-fcc773a5a864',
    '26ca1fa8-6b2b-4420-9f03-14f9b7070436',
    'e0d07d09-3e75-4762-b615-a5e9900ca573',
  ]),
  filters: [
    {
      universalIdentifier: '99d9a6d1-39ca-49cf-b5df-7bbc3274e558',
      fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.senderStatus,
      operand: ViewFilterOperand.IS,
      value: ['REPLIED'],
    },
  ],
  sorts: [
    { universalIdentifier: 'ea78c5b2-85fc-4dc8-afe2-b19c5d01a71f', fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.sentAt, direction: ViewSortDirection.DESC },
  ],
});
