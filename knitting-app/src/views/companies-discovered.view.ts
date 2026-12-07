import { defineView, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS, ViewSortDirection, ViewType } from 'twenty-sdk/define';

import { M2_VIEW_IDS } from 'src/components/screen-ids';
import { FIELD_IDS } from 'src/constants/universal-identifiers';

const COMPANY = STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company;
const ID = FIELD_IDS.company;

// Companies with Knitting's discovery fields: where each one came from and when.
export default defineView({
  universalIdentifier: M2_VIEW_IDS['companies-discovered'],
  name: 'With sources',
  objectUniversalIdentifier: COMPANY.universalIdentifier,
  type: ViewType.TABLE,
  icon: 'IconRadar',
  position: 1,
  fields: [
    { universalIdentifier: '491c93d1-cec2-494b-8eda-16d245430c85', fieldMetadataUniversalIdentifier: COMPANY.fields.name.universalIdentifier, position: 0, isVisible: true, size: 200 },
    { universalIdentifier: '3851939a-2c92-4182-81af-aae8c62dc1ad', fieldMetadataUniversalIdentifier: COMPANY.fields.domainName.universalIdentifier, position: 1, isVisible: true, size: 180 },
    { universalIdentifier: 'edc28030-f4b1-4c5e-b615-b3d75412cfb9', fieldMetadataUniversalIdentifier: ID.careersLink, position: 2, isVisible: true, size: 200 },
    { universalIdentifier: '0bafe037-8317-4d76-accd-c0a9842398af', fieldMetadataUniversalIdentifier: ID.companyType, position: 3, isVisible: true, size: 150 },
    { universalIdentifier: '65d39c6b-6a51-4bfe-bdd4-65e8843e4b14', fieldMetadataUniversalIdentifier: ID.sizeBand, position: 4, isVisible: true, size: 120 },
    { universalIdentifier: '18dbad71-ab0f-4cea-9ac8-0201b09dad9c', fieldMetadataUniversalIdentifier: ID.hiringSignals, position: 5, isVisible: true, size: 260 },
    { universalIdentifier: '8195f6ca-b229-492c-8c5c-61bb5523d935', fieldMetadataUniversalIdentifier: ID.sourceLink, position: 6, isVisible: true, size: 200 },
    { universalIdentifier: '63a10e81-e344-4d97-a09f-0a4690c44aae', fieldMetadataUniversalIdentifier: ID.retrievedAt, position: 7, isVisible: true, size: 150 },
    { universalIdentifier: 'ce655c80-566e-403d-9144-5385fbe16061', fieldMetadataUniversalIdentifier: ID.evidenceSnippet, position: 8, isVisible: true, size: 280 },
    { universalIdentifier: '1bd613fb-f7e5-4432-8af9-e10daf954871', fieldMetadataUniversalIdentifier: ID.jobOpenings, position: 9, isVisible: true, size: 180 },
  ],
  sorts: [
    { universalIdentifier: 'bd59e9f5-3160-49ee-a3d4-b7924261dee5', fieldMetadataUniversalIdentifier: ID.retrievedAt, direction: ViewSortDirection.DESC },
  ],
});
