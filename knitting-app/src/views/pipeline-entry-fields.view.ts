import { defineView, ViewType } from 'twenty-sdk/define';

import { PIPELINE_ENTRY_FIELDS_VIEW_ID } from 'src/components/screen-ids';
import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.campaignContact;

// Outcome comes first: it is recorded here by hand (master plan 6.10).
export default defineView({
  universalIdentifier: PIPELINE_ENTRY_FIELDS_VIEW_ID,
  name: 'Pipeline entry record page fields',
  objectUniversalIdentifier: OBJECT_IDS.campaignContact,
  type: ViewType.FIELDS_WIDGET,
  fields: [
    { universalIdentifier: '99c73054-9c77-40b3-b296-b7c40db4158e', fieldMetadataUniversalIdentifier: ID.outcome, position: 0, isVisible: true },
    { universalIdentifier: 'ec948e0c-8eef-40d1-ba73-2688327151f5', fieldMetadataUniversalIdentifier: ID.stage, position: 1, isVisible: true },
    { universalIdentifier: '7334b523-5fa1-414c-a970-dfb90a319c4c', fieldMetadataUniversalIdentifier: ID.person, position: 2, isVisible: true },
    { universalIdentifier: 'f71f0cc2-e4d8-466b-95c1-4d9aeb96e9dd', fieldMetadataUniversalIdentifier: ID.company, position: 3, isVisible: true },
    { universalIdentifier: 'e8b3a14f-26bf-400f-8d22-ae0fa30971c8', fieldMetadataUniversalIdentifier: ID.jobOpening, position: 4, isVisible: true },
    { universalIdentifier: '83e1893c-8606-40d3-8042-6d2fe9b76eb1', fieldMetadataUniversalIdentifier: ID.campaign, position: 5, isVisible: true },
    { universalIdentifier: '5ad92602-59ca-496f-95b1-2b4a58eb598b', fieldMetadataUniversalIdentifier: ID.outreachMessages, position: 6, isVisible: true },
    { universalIdentifier: 'd3a5c856-0475-4127-8cc0-16bc9cff2b7f', fieldMetadataUniversalIdentifier: ID.leadScore, position: 7, isVisible: true },
    { universalIdentifier: '26f4c66b-e38f-43d2-bbe1-ebaf28b355a1', fieldMetadataUniversalIdentifier: ID.rationale, position: 8, isVisible: true },
    { universalIdentifier: '6141cc86-d2bc-4074-b7cf-aead99eb54b8', fieldMetadataUniversalIdentifier: ID.lastActivityAt, position: 9, isVisible: true },
  ],
});
