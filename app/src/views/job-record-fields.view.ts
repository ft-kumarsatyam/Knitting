import { defineView, ViewType } from 'twenty-sdk/define';

import { JOB_RECORD_FIELDS_VIEW_ID } from 'src/components/screen-ids';
import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.jobOpening;

export default defineView({
  universalIdentifier: JOB_RECORD_FIELDS_VIEW_ID,
  name: 'Job record page fields',
  objectUniversalIdentifier: OBJECT_IDS.jobOpening,
  type: ViewType.FIELDS_WIDGET,
  fields: [
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d00', fieldMetadataUniversalIdentifier: ID.company, position: 0, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d01', fieldMetadataUniversalIdentifier: ID.location, position: 1, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d02', fieldMetadataUniversalIdentifier: ID.remotePolicy, position: 2, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d03', fieldMetadataUniversalIdentifier: ID.employmentType, position: 3, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d04', fieldMetadataUniversalIdentifier: ID.seniority, position: 4, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d05', fieldMetadataUniversalIdentifier: ID.listingState, position: 5, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d06', fieldMetadataUniversalIdentifier: ID.applicationStatus, position: 6, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d07', fieldMetadataUniversalIdentifier: ID.jobLink, position: 7, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d08', fieldMetadataUniversalIdentifier: ID.description, position: 8, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d09', fieldMetadataUniversalIdentifier: ID.skills, position: 9, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d10', fieldMetadataUniversalIdentifier: ID.salaryRange, position: 10, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d11', fieldMetadataUniversalIdentifier: ID.postedAt, position: 11, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d12', fieldMetadataUniversalIdentifier: ID.firstSeenAt, position: 12, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d13', fieldMetadataUniversalIdentifier: ID.lastCheckedAt, position: 13, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d14', fieldMetadataUniversalIdentifier: ID.atsProvider, position: 14, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d15', fieldMetadataUniversalIdentifier: ID.sourceLink, position: 15, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d16', fieldMetadataUniversalIdentifier: ID.evidenceSnippet, position: 16, isVisible: true },
    { universalIdentifier: '5d0c7a52-3c1e-4b8a-9f64-2a7d1e9b4d17', fieldMetadataUniversalIdentifier: ID.campaignEntries, position: 17, isVisible: true },
  ],
});
