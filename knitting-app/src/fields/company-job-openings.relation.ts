import {
  defineField,
  FieldType,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.company.jobOpenings,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.RELATION,
  name: 'jobOpenings',
  label: 'Jobs',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.jobOpening,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.jobOpening.company,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
