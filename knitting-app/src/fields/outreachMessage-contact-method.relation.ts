import { defineField, FieldType, OnDeleteAction, RelationType } from 'twenty-sdk/define';

import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

export default defineField({
  universalIdentifier: FIELD_IDS.outreachMessage.contactMethod,
  objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
  type: FieldType.RELATION,
  name: 'contactMethod',
  label: 'Contact method',
  relationTargetObjectMetadataUniversalIdentifier: OBJECT_IDS.contactMethod,
  relationTargetFieldMetadataUniversalIdentifier: FIELD_IDS.contactMethod.outreachMessages,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'contactMethodId',
  },
});
