import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.contactMethod;

export default defineObject({
  universalIdentifier: OBJECT_IDS.contactMethod,
  nameSingular: 'contactMethod',
  namePlural: 'contactMethods',
  labelSingular: 'Contact method',
  labelPlural: 'Contact methods',
  icon: 'IconAt',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Address or link',
      isUnique: true,
    },
    {
      universalIdentifier: ID.methodType,
      name: 'methodType',
      type: FieldType.SELECT,
      label: 'Method',
      options: [
        { id: '3a31560f-77e0-4daf-8561-63ce2571eae6', value: 'EMAIL', label: 'Email', position: 0, color: 'gray' },
        { id: '988e3a1d-1c05-4b15-98d2-f247602a0f5f', value: 'PROFILE_LINK', label: 'Profile link', position: 1, color: 'blue' },
      ],
      defaultValue: "'EMAIL'",
    },
    {
      universalIdentifier: ID.source,
      name: 'source',
      type: FieldType.SELECT,
      label: 'Discovery source',
      options: [
        { id: 'b3d2129b-a658-47ce-807a-ba008e644b93', value: 'PUBLIC_PAGE', label: 'Public page', position: 0, color: 'gray' },
        { id: 'd40a7ac0-b124-4750-9935-3186964072ef', value: 'USER_IMPORT', label: 'User import', position: 1, color: 'blue' },
        { id: '2c7898b9-4ee9-4a70-9df1-1351f23f1329', value: 'HUNTER', label: 'Hunter', position: 2, color: 'turquoise' },
        { id: 'b767a269-a1c1-4fc9-95ea-9715b9e98bd0', value: 'PROSPEO', label: 'Prospeo', position: 3, color: 'green' },
        { id: 'a6959d04-a6e0-4e88-a123-99742e25d7dc', value: 'PATTERN_GUESS', label: 'Pattern guess', position: 4, color: 'yellow' },
        { id: 'c773857b-d978-433f-8afe-1423c5c44033', value: 'OTHER', label: 'Other', position: 5, color: 'orange' },
      ],
      defaultValue: "'OTHER'",
    },
    {
      universalIdentifier: ID.sourceLink,
      name: 'sourceLink',
      type: FieldType.LINKS,
      label: 'Source link',
    },
    {
      universalIdentifier: ID.discoveredAt,
      name: 'discoveredAt',
      type: FieldType.DATE_TIME,
      label: 'Discovered',
    },
    {
      universalIdentifier: ID.verificationState,
      name: 'verificationState',
      type: FieldType.SELECT,
      label: 'Verification',
      options: [
        { id: 'f5a32a93-ec9c-4e78-a141-dfe5fc3f0c4e', value: 'UNVERIFIED', label: 'Unverified', position: 0, color: 'gray' },
        { id: '5dfc593c-f6d7-4faa-b95f-d3dfbed35c03', value: 'VALID', label: 'Valid', position: 1, color: 'green' },
        { id: '1ac1aa99-e821-4df0-94c9-d2e5c74fd8c9', value: 'INVALID', label: 'Invalid', position: 2, color: 'red' },
        { id: '2372eb2e-063f-476c-85c9-47893567db11', value: 'RISKY', label: 'Risky', position: 3, color: 'orange' },
        { id: '61bde10e-97f5-4078-ab38-c370a13be97c', value: 'CATCH_ALL', label: 'Catch all', position: 4, color: 'orange' },
        { id: '3a56a13a-89e7-4228-aeff-f97222b487ff', value: 'UNKNOWN', label: 'Unknown', position: 5, color: 'gray' },
        { id: '0ae78a50-acb7-42f1-92cd-b4bfc91e474e', value: 'ROLE_BASED', label: 'Role based', position: 6, color: 'yellow' },
        { id: '75d64ab4-59d9-4daa-b589-230283afc9a3', value: 'DISPOSABLE', label: 'Disposable', position: 7, color: 'red' },
      ],
      defaultValue: "'UNVERIFIED'",
    },
    {
      universalIdentifier: ID.verificationProvider,
      name: 'verificationProvider',
      type: FieldType.TEXT,
      label: 'Verified by',
    },
    {
      universalIdentifier: ID.verifiedAt,
      name: 'verifiedAt',
      type: FieldType.DATE_TIME,
      label: 'Verified at',
    },
    // The address the check was about. Valid counts only while it matches (CONTRACT 3a).
    {
      universalIdentifier: ID.verifiedAddress,
      name: 'verifiedAddress',
      type: FieldType.TEXT,
      label: 'Verified address',
    },
    {
      universalIdentifier: ID.verificationReason,
      name: 'verificationReason',
      type: FieldType.TEXT,
      label: 'Verification reason',
    },
    {
      universalIdentifier: ID.confidence,
      name: 'confidence',
      type: FieldType.NUMBER,
      label: 'Confidence',
    },
    {
      universalIdentifier: ID.lastCheckedAt,
      name: 'lastCheckedAt',
      type: FieldType.DATE_TIME,
      label: 'Last checked',
    },
    {
      universalIdentifier: ID.evidenceSnippet,
      name: 'evidenceSnippet',
      type: FieldType.TEXT,
      label: 'Evidence snippet',
    },
  ],
});
