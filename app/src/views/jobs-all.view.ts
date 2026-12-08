import { defineView, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { M2_VIEW_IDS } from 'src/components/screen-ids';
import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.jobOpening;

// DESIGN_SPEC 4.5 "All jobs" table; named apart from the engine's own "All Jobs" view.
export default defineView({
  universalIdentifier: M2_VIEW_IDS['jobs-all'],
  name: 'Newest first',
  objectUniversalIdentifier: OBJECT_IDS.jobOpening,
  type: ViewType.TABLE,
  icon: 'IconTable',
  position: 0,
  fields: [
    { universalIdentifier: 'c4e26e3c-1528-467d-8c79-19e671aad269', fieldMetadataUniversalIdentifier: ID.name, position: 0, isVisible: true, size: 240 },
    { universalIdentifier: 'd71c82c5-d862-4379-88a5-70757d7371a5', fieldMetadataUniversalIdentifier: ID.company, position: 1, isVisible: true, size: 180 },
    { universalIdentifier: 'a3f858b6-e4f3-4024-85b1-99a7885f9fd6', fieldMetadataUniversalIdentifier: ID.location, position: 2, isVisible: true, size: 160 },
    { universalIdentifier: '3e877f30-7dff-4e46-a2e3-bb2024b6f0e3', fieldMetadataUniversalIdentifier: ID.remotePolicy, position: 3, isVisible: true, size: 130 },
    { universalIdentifier: 'c07420e0-37aa-4e27-8d44-33d4c66f3051', fieldMetadataUniversalIdentifier: ID.firstSeenAt, position: 4, isVisible: true, size: 140 },
    { universalIdentifier: 'e2c55e6a-e6bc-4932-a4b9-334da352deeb', fieldMetadataUniversalIdentifier: ID.postedAt, position: 5, isVisible: true, size: 140 },
    { universalIdentifier: 'd7fa0d4c-e428-4fcc-8e38-e1021d759ba8', fieldMetadataUniversalIdentifier: ID.listingState, position: 6, isVisible: true, size: 120 },
    { universalIdentifier: 'c5d1ec55-3f03-4a98-87b5-56bfa6dade5f', fieldMetadataUniversalIdentifier: ID.applicationStatus, position: 7, isVisible: true, size: 150 },
    { universalIdentifier: 'e174f204-3b93-48ec-beae-966fb7f3d0b8', fieldMetadataUniversalIdentifier: ID.sourceLink, position: 8, isVisible: true, size: 200 },
    { universalIdentifier: '955b6d16-b342-4ae3-b48d-8784b551be04', fieldMetadataUniversalIdentifier: ID.salaryRange, position: 9, isVisible: true, size: 180 },
    { universalIdentifier: 'e9701ecb-752e-44ad-b1f0-0929ecb28e87', fieldMetadataUniversalIdentifier: ID.lastCheckedAt, position: 10, isVisible: true, size: 140 },
  ],
  sorts: [
    { universalIdentifier: '41f4580d-69bc-4d0f-aa5e-979446928285', fieldMetadataUniversalIdentifier: ID.firstSeenAt, direction: ViewSortDirection.DESC },
  ],
});
