import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.candidateSkill;

export default defineObject({
  universalIdentifier: OBJECT_IDS.candidateSkill,
  nameSingular: 'candidateSkill',
  namePlural: 'candidateSkills',
  labelSingular: 'Skill',
  labelPlural: 'Skills',
  icon: 'IconTools',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Skill',
      isUnique: true,
    },
    {
      universalIdentifier: ID.category,
      name: 'category',
      type: FieldType.SELECT,
      label: 'Category',
      options: [
        { id: 'f6b5c0a1-19bf-4a80-bf32-b313fda2b441', value: 'LANGUAGES', label: 'Languages', position: 0, color: 'gray' },
        { id: 'c3383939-a5d1-4bb2-8c9f-cdd0669411b8', value: 'BACKEND', label: 'Backend', position: 1, color: 'blue' },
        { id: '1e925272-5f1c-4483-a1f5-251e0862f6f0', value: 'FRONTEND', label: 'Frontend', position: 2, color: 'turquoise' },
        { id: 'be96277a-1ac6-40e8-acd6-75efda17b4c4', value: 'DATABASES', label: 'Databases', position: 3, color: 'green' },
        { id: '2e4891d0-a8d5-4f41-a1d9-c1afcb5ee305', value: 'CLOUD_DEVOPS', label: 'Cloud devops', position: 4, color: 'yellow' },
        { id: '5e7dfd21-90f5-4775-a6f4-196e167f525d', value: 'REALTIME_MEDIA', label: 'Realtime and media', position: 5, color: 'orange' },
        { id: '3b48f673-a543-464e-8277-3362c9425676', value: 'AI_GENAI', label: 'AI and GenAI', position: 6, color: 'red' },
        { id: 'eed73f61-b3e6-4462-8273-f5147fdc8dff', value: 'ENGINEERING_PRACTICES', label: 'Engineering practices', position: 7, color: 'pink' },
        { id: 'af5eb11c-a4aa-424e-b563-01bbabf07a3f', value: 'AI_TOOLS', label: 'AI developer tools', position: 8, color: 'purple' },
      ],
    },
    {
      universalIdentifier: ID.level,
      name: 'level',
      type: FieldType.SELECT,
      label: 'Self-assessed level',
      options: [
        { id: 'da3fe61d-35db-4132-8146-ed05d437904e', value: 'NEEDS_CONFIRMATION', label: 'Needs confirmation', position: 0, color: 'gray' },
        { id: 'e7b90959-35d7-49c0-b983-e5e2f7a3c1eb', value: 'LEARNING', label: 'Learning', position: 1, color: 'blue' },
        { id: 'b02a66c0-61f4-4ccd-88d4-434011a8bdbf', value: 'FAMILIAR', label: 'Familiar', position: 2, color: 'turquoise' },
        { id: 'd9f7a781-4f15-44ed-81ec-e2a0ef6738c0', value: 'WORKING_KNOWLEDGE', label: 'Working knowledge', position: 3, color: 'green' },
        { id: '1f58cc52-93d2-46d2-9cf5-8c9c8b21334f', value: 'PROFICIENT', label: 'Proficient', position: 4, color: 'yellow' },
        { id: 'ee57ccd1-a30e-44e7-981f-13f00a145fe6', value: 'ADVANCED', label: 'Advanced', position: 5, color: 'orange' },
      ],
      defaultValue: "'NEEDS_CONFIRMATION'",
    },
    {
      universalIdentifier: ID.isLearning,
      name: 'isLearning',
      type: FieldType.BOOLEAN,
      label: 'Learning now',
      defaultValue: false,
    },
    {
      universalIdentifier: ID.yearsUsed,
      name: 'yearsUsed',
      type: FieldType.NUMBER,
      label: 'Years used',
    },
    {
      universalIdentifier: ID.lastUsedAt,
      name: 'lastUsedAt',
      type: FieldType.DATE,
      label: 'Last used',
    },
    {
      universalIdentifier: ID.evidenceLink,
      name: 'evidenceLink',
      type: FieldType.LINKS,
      label: 'Evidence link',
    },
    {
      universalIdentifier: ID.evidenceNote,
      name: 'evidenceNote',
      type: FieldType.TEXT,
      label: 'Evidence note',
    },
    {
      universalIdentifier: ID.roleSets,
      name: 'roleSets',
      type: FieldType.MULTI_SELECT,
      label: 'Relevant roles',
      options: [
        { id: '6099c832-be8a-4ca0-a2d7-8ecc86564acd', value: 'BACKEND', label: 'Backend Engineer', position: 0, color: 'gray' },
        { id: 'dda3ee86-ec79-45c5-8d12-ae9bd14cc228', value: 'SOFTWARE', label: 'Software Engineer', position: 1, color: 'blue' },
        { id: 'aa617ab7-1785-47c8-bb1e-57e61e9adbc9', value: 'FULL_STACK', label: 'Full Stack Engineer', position: 2, color: 'turquoise' },
        { id: '1760164e-4fbc-4ca6-897a-576980b7f672', value: 'AI', label: 'GenAI / AI Engineer', position: 3, color: 'green' },
      ],
    },
    {
      universalIdentifier: ID.showOnProfile,
      name: 'showOnProfile',
      type: FieldType.BOOLEAN,
      label: 'Show on profile',
      description: 'Hide from outbound material without deleting',
      defaultValue: true,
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
