import { defineView, ViewFilterOperand, ViewType } from 'twenty-sdk/define';

import { M2_VIEW_IDS } from 'src/components/screen-ids';
import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';
import { discoverySourcesColumns } from 'src/views/discovery-sources-columns';

export default defineView({
  universalIdentifier: M2_VIEW_IDS['discovery-sources-failed'],
  name: 'Last run failed',
  objectUniversalIdentifier: OBJECT_IDS.discoverySource,
  type: ViewType.TABLE,
  icon: 'IconAlertTriangle',
  position: 1,
  fields: discoverySourcesColumns([
    '1d55fdfe-66a5-4c1d-a53b-c209fd4ed61f',
    'c6142d14-d506-4b20-8850-140a1b10be59',
    '6f813096-4150-413e-88e5-17cbaeefa61f',
    '1974ae76-9932-474c-bfca-84f7b0e6a445',
    'fd2e31d8-790f-4f9b-a601-d344b3bfdc81',
    '8615c24b-d5c9-4cda-9523-1c7fa7bed7d6',
    '6e61e2d7-ceee-4386-9e98-c810955f0433',
    'e4fc5c05-f4e7-406b-afc8-c9d05cff729c',
    '1be03a4d-eef0-4013-a115-816e3de885b4',
    '87912df7-a6ed-4bdc-ab4f-5233a31b9dfb',
  ]),
  filters: [
    {
      universalIdentifier: '5edb7f85-90d9-4237-b07e-066f1987083d',
      fieldMetadataUniversalIdentifier: FIELD_IDS.discoverySource.lastState,
      operand: ViewFilterOperand.IS,
      value: ['FAILED'],
    },
  ],
});
