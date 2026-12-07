import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';
import { draftsColumns } from 'src/views/drafts-columns';

export default defineView({
  universalIdentifier: VIEW_IDS['drafts-waiting'],
  name: 'Waiting in the sender',
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  type: ViewType.TABLE,
  icon: 'IconClock',
  position: 2,
  fields: draftsColumns([
    '4d712ae2-0036-4ec7-9aea-3e2676d87caa',
    'ff1f279e-5204-443e-9da8-72bf09ead0cc',
    '04387f1c-b6bd-4534-bf1d-35599e8795e0',
    '9d5e976c-df21-4852-aaa9-9fc6ebb49cb5',
    '173a5dcf-0bd3-49f4-b5a5-03465fd8d53d',
    '21d5e4ad-1fac-4bf4-940f-470a96cee52a',
  ]),
  filters: [
    {
      universalIdentifier: '3d77ec2c-0a9a-4d5f-8b7c-0e18b6601727',
      fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.senderStatus,
      operand: ViewFilterOperand.IS,
      value: ['PENDING_APPROVAL', 'APPROVED'],
    },
  ],
});
