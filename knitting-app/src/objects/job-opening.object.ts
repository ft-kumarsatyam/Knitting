import { defineObject, FieldType } from 'twenty-sdk/define';

import { OBJECT_IDS, FIELD_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.jobOpening;

export default defineObject({
  universalIdentifier: OBJECT_IDS.jobOpening,
  nameSingular: 'jobOpening',
  namePlural: 'jobOpenings',
  labelSingular: 'Job',
  labelPlural: 'Jobs',
  icon: 'IconTargetArrow',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    {
      universalIdentifier: ID.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'Job title',
    },
    {
      universalIdentifier: ID.jobLink,
      name: 'jobLink',
      type: FieldType.LINKS,
      label: 'Job link',
    },
    {
      universalIdentifier: ID.location,
      name: 'location',
      type: FieldType.TEXT,
      label: 'Location',
    },
    {
      universalIdentifier: ID.remotePolicy,
      name: 'remotePolicy',
      type: FieldType.SELECT,
      label: 'Remote policy',
      options: [
        { id: 'b025699c-24b0-4398-91b2-a352d674bd38', value: 'UNKNOWN', label: 'Unknown', position: 0, color: 'gray' },
        { id: 'a4fc6bc4-aa13-4466-a6da-05c5374cf1e9', value: 'REMOTE', label: 'Remote', position: 1, color: 'blue' },
        { id: '11042e78-dd0e-4428-969e-7022ca07770c', value: 'HYBRID', label: 'Hybrid', position: 2, color: 'turquoise' },
        { id: 'bbcdd234-e863-4c07-8ae6-9cac2a1a4523', value: 'ONSITE', label: 'Onsite', position: 3, color: 'green' },
      ],
      defaultValue: "'UNKNOWN'",
    },
    {
      universalIdentifier: ID.employmentType,
      name: 'employmentType',
      type: FieldType.SELECT,
      label: 'Employment type',
      options: [
        { id: '82f42423-6802-402a-b2a1-71e8f7874a3b', value: 'UNKNOWN', label: 'Unknown', position: 0, color: 'gray' },
        { id: 'ace603a3-4157-4227-90b2-4594c6a57728', value: 'FULL_TIME', label: 'Full time', position: 1, color: 'blue' },
        { id: '4024e54e-d215-4f80-83e4-38046e0a7017', value: 'PART_TIME', label: 'Part time', position: 2, color: 'turquoise' },
        { id: 'a33a72e0-c7bb-4403-9b41-b37b8e6ceb01', value: 'CONTRACT', label: 'Contract', position: 3, color: 'green' },
        { id: '7af8ece9-f546-4180-a543-deb25b514a56', value: 'INTERNSHIP', label: 'Internship', position: 4, color: 'yellow' },
      ],
      defaultValue: "'UNKNOWN'",
    },
    {
      universalIdentifier: ID.seniority,
      name: 'seniority',
      type: FieldType.TEXT,
      label: 'Seniority',
    },
    {
      universalIdentifier: ID.description,
      name: 'description',
      type: FieldType.TEXT,
      label: 'Description',
    },
    {
      universalIdentifier: ID.skills,
      name: 'skills',
      type: FieldType.ARRAY,
      label: 'Skills',
    },
    {
      universalIdentifier: ID.salaryRange,
      name: 'salaryRange',
      type: FieldType.TEXT,
      label: 'Published salary range',
      description: 'Leave empty unless the posting states it',
    },
    {
      universalIdentifier: ID.atsProvider,
      name: 'atsProvider',
      type: FieldType.TEXT,
      label: 'ATS or job board',
    },
    {
      universalIdentifier: ID.listingState,
      name: 'listingState',
      type: FieldType.SELECT,
      label: 'Listing state',
      options: [
        { id: '90c95ac7-6fd1-44aa-b6eb-39d18047731a', value: 'UNKNOWN', label: 'Unknown', position: 0, color: 'gray' },
        { id: '7cc5f206-8248-4217-99a5-7036722caf83', value: 'ACTIVE', label: 'Active', position: 1, color: 'blue' },
        { id: 'c0e7f022-01df-4a43-9178-18d5be4d1154', value: 'CLOSED', label: 'Closed', position: 2, color: 'turquoise' },
      ],
      defaultValue: "'UNKNOWN'",
    },
    {
      universalIdentifier: ID.applicationStatus,
      name: 'applicationStatus',
      type: FieldType.SELECT,
      label: 'Application status',
      options: [
        { id: '2e7dd374-9168-4fba-abdd-680c484eb2df', value: 'NOT_APPLIED', label: 'Not applied', position: 0, color: 'gray' },
        { id: 'cfea21fe-d4cd-4ef2-b064-fbfe065b1661', value: 'APPLIED', label: 'Applied', position: 1, color: 'blue' },
        { id: 'd4db3f89-dfd9-49bd-9399-2df1ef300fc9', value: 'INTERVIEWING', label: 'Interviewing', position: 2, color: 'turquoise' },
        { id: '0e8c8d82-d33a-4def-9896-a8e105231bb0', value: 'OFFER', label: 'Offer', position: 3, color: 'green' },
        { id: '9b404715-01be-4f1e-9c7d-047381400be6', value: 'REJECTED', label: 'Rejected', position: 4, color: 'yellow' },
        { id: 'b6cfb945-f843-4929-a0de-41bd08ee1ff2', value: 'WITHDRAWN', label: 'Withdrawn', position: 5, color: 'orange' },
      ],
      defaultValue: "'NOT_APPLIED'",
    },
    {
      universalIdentifier: ID.firstSeenAt,
      name: 'firstSeenAt',
      type: FieldType.DATE_TIME,
      label: 'First seen',
    },
    {
      universalIdentifier: ID.lastCheckedAt,
      name: 'lastCheckedAt',
      type: FieldType.DATE_TIME,
      label: 'Last checked',
    },
    {
      universalIdentifier: ID.sourceLink,
      name: 'sourceLink',
      type: FieldType.LINKS,
      label: 'Source',
    },
    {
      universalIdentifier: ID.evidenceSnippet,
      name: 'evidenceSnippet',
      type: FieldType.TEXT,
      label: 'Evidence snippet',
    },
    {
      universalIdentifier: ID.postedAt,
      name: 'postedAt',
      type: FieldType.DATE_TIME,
      label: 'Date posted',
      description: 'Empty unless the source states it',
    },
    {
      universalIdentifier: ID.externalKey,
      name: 'externalKey',
      type: FieldType.TEXT,
      label: 'Source key',
      description: 'The job board identifier, used to avoid saving a job twice',
      isUnique: true,
    },
  ],
});
