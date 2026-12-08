import { defineView, ViewType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';

export default defineView({
  universalIdentifier: VIEW_IDS['jobs-by-status'],
  name: 'Jobs',
  objectUniversalIdentifier: OBJECT_IDS.jobOpening,
  type: ViewType.KANBAN,
  icon: 'IconLayoutKanban',
  position: 1,
  mainGroupByFieldMetadataUniversalIdentifier: FIELD_IDS.jobOpening.applicationStatus,
  fields: [
    { universalIdentifier: '39e36de0-9773-452f-b710-abe007e8371c', fieldMetadataUniversalIdentifier: FIELD_IDS.jobOpening.name, position: 0, isVisible: true, size: 180 },
    { universalIdentifier: 'eb0d7a2e-55aa-440d-8e91-47a2e512a8bc', fieldMetadataUniversalIdentifier: FIELD_IDS.jobOpening.company, position: 1, isVisible: true, size: 180 },
    { universalIdentifier: 'f7638ddc-49c5-4bee-9152-1972be14b1b1', fieldMetadataUniversalIdentifier: FIELD_IDS.jobOpening.location, position: 2, isVisible: true, size: 180 },
    { universalIdentifier: '68823afd-0a59-41b6-90c9-e6b7cfc7b4e5', fieldMetadataUniversalIdentifier: FIELD_IDS.jobOpening.listingState, position: 3, isVisible: true, size: 180 },
  ],
  groups: [
    { universalIdentifier: '498c54ee-c438-4aff-a9e9-933b793ede43', fieldValue: 'NOT_APPLIED', position: 0, isVisible: true },
    { universalIdentifier: '00798c4d-5a43-41d3-8715-2a603d0bbc37', fieldValue: 'APPLIED', position: 1, isVisible: true },
    { universalIdentifier: '867d3684-ad52-4279-80d1-9a5c4c518442', fieldValue: 'INTERVIEWING', position: 2, isVisible: true },
    { universalIdentifier: 'cd86e443-232c-4a8c-9c2b-9706edf470f2', fieldValue: 'OFFER', position: 3, isVisible: true },
    { universalIdentifier: '1316d776-11b8-4077-aeab-81cbf1f0658f', fieldValue: 'REJECTED', position: 4, isVisible: true },
    { universalIdentifier: '766b7213-a020-49aa-bf54-06fa69a2f5fc', fieldValue: 'WITHDRAWN', position: 5, isVisible: true },
  ],
});
