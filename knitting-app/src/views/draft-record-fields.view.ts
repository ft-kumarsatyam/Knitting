import { defineView, ViewType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS, VIEW_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.outreachMessage;

// Fields on the draft record page. The subject is the record title, so it is not repeated here.
// The body is shown although the Draft widget above edits it: a native field is still readable
// when that widget fails to load.
export default defineView({
  universalIdentifier: VIEW_IDS['draft-record-fields'],
  name: 'Draft record page fields',
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  type: ViewType.FIELDS_WIDGET,
  fields: [
    { universalIdentifier: '0bdf55b5-077b-4c7a-bebe-3292315501c7', fieldMetadataUniversalIdentifier: ID.body, position: 0, isVisible: true },
    { universalIdentifier: '8fb0dbd1-7d73-4d20-9c7b-51c349f0c13f', fieldMetadataUniversalIdentifier: ID.contactMethod, position: 1, isVisible: true },
    { universalIdentifier: 'c0f7734b-6d63-4f9f-bbe7-30da3cadf431', fieldMetadataUniversalIdentifier: ID.pipelineEntry, position: 2, isVisible: true },
    { universalIdentifier: '98692b19-468f-468a-8392-4ab4fdf41c5d', fieldMetadataUniversalIdentifier: ID.senderStatus, position: 3, isVisible: true },
    { universalIdentifier: 'e67f3f12-4981-41d2-bf12-67129089d885', fieldMetadataUniversalIdentifier: ID.sentAt, position: 4, isVisible: true },
    { universalIdentifier: '5a7b8f03-6150-4690-9d53-301d740e9292', fieldMetadataUniversalIdentifier: ID.draftVersion, position: 5, isVisible: true },
    { universalIdentifier: '4440197a-436e-44af-8a2f-afcec53fd352', fieldMetadataUniversalIdentifier: ID.factsUsed, position: 6, isVisible: true },
    { universalIdentifier: '849f2ba4-df70-4877-8ebf-ff14cde56e51', fieldMetadataUniversalIdentifier: ID.evidence, position: 7, isVisible: true },
    { universalIdentifier: '7a6fc829-2a15-4337-be4c-573b09433c66', fieldMetadataUniversalIdentifier: ID.promptVersion, position: 8, isVisible: true },
    { universalIdentifier: '28cb0173-990e-4206-8265-e31c4ba5628e', fieldMetadataUniversalIdentifier: ID.model, position: 9, isVisible: true },
    { universalIdentifier: 'c538039d-e829-4593-9dfb-f38ac3e8b95a', fieldMetadataUniversalIdentifier: ID.gmailMessageId, position: 10, isVisible: true },
    { universalIdentifier: '0feaa4a8-1fc4-49f1-af0e-bf308b8cb5f4', fieldMetadataUniversalIdentifier: ID.gmailThreadId, position: 11, isVisible: true },
    // Record ids for the redraft code. The owner reads the removed facts under "Facts used".
    { universalIdentifier: '6d0a8f2e-51c4-4b7d-a3e9-8c1f4b2d9e75', fieldMetadataUniversalIdentifier: ID.removedFactIds, position: 12, isVisible: false },
  ],
});
