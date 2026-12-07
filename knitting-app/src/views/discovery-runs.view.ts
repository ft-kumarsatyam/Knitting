import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { M2_VIEW_IDS } from 'src/components/screen-ids';
import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.discoveryRun;

export default defineView({
  universalIdentifier: M2_VIEW_IDS['discovery-runs'],
  name: 'Newest first',
  objectUniversalIdentifier: OBJECT_IDS.discoveryRun,
  type: ViewType.TABLE,
  icon: 'IconHistory',
  position: 0,
  fields: [
    { universalIdentifier: 'd255daae-9cb4-479c-a9d5-c35e97c44578', fieldMetadataUniversalIdentifier: ID.name, position: 0, isVisible: true, size: 220 },
    { universalIdentifier: 'bdee95a3-e6fe-4156-8708-e1c8b5f4ed3a', fieldMetadataUniversalIdentifier: ID.startedAt, position: 1, isVisible: true, size: 160 },
    { universalIdentifier: 'afb926c2-c53f-4079-a742-4bd3cf092681', fieldMetadataUniversalIdentifier: ID.state, position: 2, isVisible: true, size: 130 },
    { universalIdentifier: '862cb8d3-ee1a-4669-8083-971d2446f8e6', fieldMetadataUniversalIdentifier: ID.foundCount, position: 3, isVisible: true, size: 90 },
    { universalIdentifier: '135c8c2f-e0c3-40d0-9757-118edb2f0d48', fieldMetadataUniversalIdentifier: ID.newCount, position: 4, isVisible: true, size: 90 },
    { universalIdentifier: '7aba2edc-ea06-4d19-ae61-e2f87438fa7f', fieldMetadataUniversalIdentifier: ID.duplicateCount, position: 5, isVisible: true, size: 110 },
    { universalIdentifier: '337bc9c2-a1ee-4206-aec2-64217d7934ba', fieldMetadataUniversalIdentifier: ID.errorCount, position: 6, isVisible: true, size: 90 },
    { universalIdentifier: '47954616-001d-499c-b845-14613f2dda7f', fieldMetadataUniversalIdentifier: ID.criteria, position: 7, isVisible: true, size: 240 },
    { universalIdentifier: '20495f76-cf05-43aa-951f-e89a3bdd2ad4', fieldMetadataUniversalIdentifier: ID.message, position: 8, isVisible: true, size: 320 },
    { universalIdentifier: '8ab54f8b-a43c-4743-94cb-07a170406e34', fieldMetadataUniversalIdentifier: ID.finishedAt, position: 9, isVisible: true, size: 160 },
  ],
  sorts: [
    { universalIdentifier: '7e315f48-ac24-4a71-a171-997ccd1bf345', fieldMetadataUniversalIdentifier: ID.startedAt, direction: ViewSortDirection.DESC },
  ],
});
