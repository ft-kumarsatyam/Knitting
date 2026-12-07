import { defineView, ViewType } from 'twenty-sdk/define';

import { OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';
import { draftsColumns } from 'src/views/drafts-columns';

export default defineView({
  universalIdentifier: VIEW_IDS['outreach-messages'],
  name: 'All drafts',
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  type: ViewType.TABLE,
  icon: 'IconMail',
  position: 1,
  fields: draftsColumns([
    'eeef3a66-c829-4164-89da-d62e75a8647f',
    '3e56611e-6b4e-4084-9b46-d7d286ed8be9',
    'eac1acd4-d6e9-4b8b-9e27-57a2e7c1f0f7',
    '184e14eb-8280-4c71-949d-619999dbdf22',
    '5507f926-c571-4d49-96ec-19769df5e4ba',
    '79992eac-a9be-4e0c-b31b-7cc52a1d8647',
  ]),
});
