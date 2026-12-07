import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { M2_VIEW_IDS } from 'src/components/screen-ids';
import { FIELD_IDS } from 'src/constants/universal-identifiers';

const PERSON = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person;
const ID = FIELD_IDS.person;

// People with Knitting's fields: why each one is relevant and where that came from.
export default defineView({
  universalIdentifier: M2_VIEW_IDS['people-discovered'],
  name: 'With sources',
  objectUniversalIdentifier: PERSON.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconRadar',
  position: 1,
  fields: [
    { universalIdentifier: 'dadc0fa2-2130-4c8f-a352-60ad17dbf305', fieldMetadataUniversalIdentifier: PERSON.fields.name.universalIdentifier, position: 0, isVisible: true, size: 200 },
    { universalIdentifier: 'b9efe43b-adce-4bf5-a39e-576020f92981', fieldMetadataUniversalIdentifier: PERSON.fields.company.universalIdentifier, position: 1, isVisible: true, size: 180 },
    { universalIdentifier: '9377409e-c2f6-494d-8367-6ed8a1bd696d', fieldMetadataUniversalIdentifier: PERSON.fields.jobTitle.universalIdentifier, position: 2, isVisible: true, size: 180 },
    { universalIdentifier: '2ad5c0ec-63db-40d3-b6bd-0e35c60c4148', fieldMetadataUniversalIdentifier: ID.contactMethods, position: 3, isVisible: true, size: 200 },
    { universalIdentifier: 'd40b6308-9b9d-4310-a17b-713be749a79f', fieldMetadataUniversalIdentifier: ID.contactStatus, position: 4, isVisible: true, size: 140 },
    { universalIdentifier: '9133d26f-94ef-42cc-a578-f822e322af56', fieldMetadataUniversalIdentifier: ID.relevanceRationale, position: 5, isVisible: true, size: 260 },
    { universalIdentifier: '0ff042ea-e36d-408a-89de-4893876cf35e', fieldMetadataUniversalIdentifier: ID.publicSourceLink, position: 6, isVisible: true, size: 200 },
    { universalIdentifier: '7b1210e0-73f6-46d6-9e0f-9d63bf89c405', fieldMetadataUniversalIdentifier: ID.sourceRetrievedAt, position: 7, isVisible: true, size: 150 },
    { universalIdentifier: '99edf25d-fad9-4965-9a9d-0b2b0a44e93c', fieldMetadataUniversalIdentifier: ID.sourceConfidence, position: 8, isVisible: true, size: 140 },
    { universalIdentifier: '12d94bcd-5f46-43ad-83d5-a3ef8b5c3631', fieldMetadataUniversalIdentifier: ID.evidenceSnippet, position: 9, isVisible: true, size: 280 },
  ],
  sorts: [
    { universalIdentifier: 'c7055484-0cbe-49cf-8956-0bfafa0d7a59', fieldMetadataUniversalIdentifier: ID.sourceRetrievedAt, direction: ViewSortDirection.DESC },
  ],
});
