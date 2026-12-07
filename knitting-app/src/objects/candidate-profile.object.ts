import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.candidateProfile;

export default defineObject({
  universalIdentifier: OBJECT_IDS.candidateProfile,
  nameSingular: 'candidateProfile',
  namePlural: 'candidateProfiles',
  labelSingular: 'Candidate profile',
  labelPlural: 'Candidate profiles',
  icon: 'IconUserCircle',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Name',
    },
    {
      universalIdentifier: ID.headline,
      name: 'headline',
      type: FieldType.TEXT,
      label: 'Headline',
    },
    {
      universalIdentifier: ID.summary,
      name: 'summary',
      type: FieldType.TEXT,
      label: 'Summary',
    },
    {
      universalIdentifier: ID.targetRoles,
      name: 'targetRoles',
      type: FieldType.MULTI_SELECT,
      label: 'Target roles',
      options: [
        { id: '31eeb40e-dc50-443c-a296-aa950b30c67e', value: 'BACKEND', label: 'Backend Engineer', position: 0, color: 'gray' },
        { id: 'd10cb7ac-0f5a-4bb6-a314-97d88b314867', value: 'SOFTWARE', label: 'Software Engineer', position: 1, color: 'blue' },
        { id: 'cb25c108-cdc6-4c69-9c46-ec145befdb4b', value: 'FULL_STACK', label: 'Full Stack Engineer', position: 2, color: 'turquoise' },
        { id: 'e0a9e0b7-3b6f-40ea-8299-3ba34a79dbc1', value: 'AI', label: 'GenAI / AI Engineer', position: 3, color: 'green' },
      ],
    },
    {
      universalIdentifier: ID.targetMarkets,
      name: 'targetMarkets',
      type: FieldType.MULTI_SELECT,
      label: 'Target markets',
      options: [
        { id: 'db6c9547-5430-4a35-8c3e-27654e6e6ab3', value: 'INDIA', label: 'India', position: 0, color: 'gray' },
        { id: '6261ae9e-f544-4f6e-b752-e49566d8de2e', value: 'INTERNATIONAL_REMOTE', label: 'International remote', position: 1, color: 'blue' },
      ],
    },
    {
      universalIdentifier: ID.workArrangements,
      name: 'workArrangements',
      type: FieldType.MULTI_SELECT,
      label: 'Work arrangements',
      options: [
        { id: 'e9957391-845f-4079-acae-3df666b68c76', value: 'REMOTE', label: 'Remote', position: 0, color: 'gray' },
        { id: '190f672c-cfb4-4437-b1e4-a6726806de19', value: 'HYBRID', label: 'Hybrid', position: 1, color: 'blue' },
        { id: '35b7f92c-691d-4c20-8ac4-7076384efe09', value: 'ONSITE', label: 'Onsite', position: 2, color: 'turquoise' },
      ],
    },
    {
      universalIdentifier: ID.targetSeniority,
      name: 'targetSeniority',
      type: FieldType.TEXT,
      label: 'Target seniority',
    },
    {
      universalIdentifier: ID.portfolioLinks,
      name: 'portfolioLinks',
      type: FieldType.LINKS,
      label: 'Portfolio links',
    },
    {
      universalIdentifier: ID.resumeLinks,
      name: 'resumeLinks',
      type: FieldType.LINKS,
      label: 'Resume links',
    },
    {
      universalIdentifier: ID.approvedForOutreach,
      name: 'approvedForOutreach',
      type: FieldType.BOOLEAN,
      label: 'Approved for outreach',
      description: 'Drafts may only use facts with this switched on',
      defaultValue: false,
    },
  ],
});
