import { defineView, ViewFilterOperand, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';
import { draftsColumns } from 'src/views/drafts-columns';

export default defineView({
  universalIdentifier: VIEW_IDS['drafts-sent'],
  name: 'Sent',
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  type: ViewType.TABLE,
  icon: 'IconSend',
  position: 3,
  fields: draftsColumns([
    '8afe40bd-84fd-40b6-b946-df34a2cbde83',
    '331850a9-b3bf-42e3-902e-3d4477652eac',
    '089c9a36-2433-43f0-983f-c5a4dc52acd4',
    'e919483f-f074-4157-ae18-df481e5ee772',
    'aa0d17c0-4a8f-4784-a9a8-2349a2156704',
    '22ad9103-e5e2-489f-a39c-0aead7cdd22c',
  ]),
  filters: [
    {
      universalIdentifier: '1bafde58-6118-45de-abcc-0878660aa4da',
      fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.senderStatus,
      operand: ViewFilterOperand.IS,
      value: ['SENT', 'REPLIED', 'BOUNCED'],
    },
  ],
  sorts: [
    { universalIdentifier: '5932bc29-3e68-4dcd-ae94-c3f7f279898a', fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.sentAt, direction: ViewSortDirection.DESC },
  ],
});
