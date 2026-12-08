import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';
import { draftsColumns } from 'src/views/drafts-columns';

export default defineView({
  universalIdentifier: VIEW_IDS['drafts-needs-check'],
  name: 'Needs a check',
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  type: ViewType.TABLE,
  icon: 'IconAlertTriangle',
  position: 5,
  fields: draftsColumns([
    '041b8729-270d-4209-9621-7d4eeb420c62',
    '17ca7b62-52ed-4b26-8671-abab35f55181',
    '8202a0d5-70c5-408a-a5d1-fe6392769a14',
    '6fd46b90-f23b-49d6-ae7d-fe04ceaa596b',
    'a861b2ab-43d1-49a1-98f6-88ec75f660c2',
    '5f6b7b1c-dbd8-47e7-96f0-3123686955a0',
  ]),
  filters: [
    {
      universalIdentifier: '1eb5a308-cf8c-44d1-8bb2-ac36f4a64f49',
      fieldMetadataUniversalIdentifier: FIELD_IDS.outreachMessage.senderStatus,
      operand: ViewFilterOperand.IS,
      value: ['UNKNOWN', 'FAILED'],
    },
  ],
});
