import { defineView, ViewType } from 'twenty-sdk/define';

import { M2_VIEW_IDS } from 'src/components/screen-ids';
import { OBJECT_IDS } from 'src/constants/universal-identifiers';
import { discoverySourcesColumns } from 'src/views/discovery-sources-columns';

export default defineView({
  universalIdentifier: M2_VIEW_IDS['discovery-sources'],
  name: 'Run status',
  objectUniversalIdentifier: OBJECT_IDS.discoverySource,
  type: ViewType.TABLE,
  icon: 'IconRadar',
  position: 0,
  fields: discoverySourcesColumns([
    'af624677-7c03-48a4-9f2b-1725d6d35649',
    'b921ca98-7538-456d-86b6-3ef7b1ba97e2',
    '480c015c-2142-4a79-be98-945b7f9ae686',
    '45eb9685-2cb2-4c88-b9d4-2e92a93fb7d7',
    '5d8afe6f-de10-48e3-b19f-ba3d0b12c67a',
    '1e958e73-423d-44e8-aa48-ba7d6438a6fa',
    'd20cfa3c-f1d0-4725-8a30-9af9ddf1be3c',
    '1406a42d-f2d5-47de-9c54-2a1d06c76ec4',
    'e1a29091-f18b-4b6f-bb69-676faad10b48',
    'ee3b269a-a686-410b-b5bb-26a378171f03',
  ]),
});
