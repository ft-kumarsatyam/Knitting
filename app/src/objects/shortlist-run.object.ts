import { defineObject, FieldType, NumberDataType } from 'twenty-sdk/define';

// One run of the morning shortlist: what it chose, what it did and what it cost.
const text = (universalIdentifier: string, name: string, label: string, rows = 4) => ({
  universalIdentifier,
  name,
  type: FieldType.TEXT as const,
  label,
  isUIEditable: false,
  universalSettings: { displayedMaxRows: rows },
});

const when = (universalIdentifier: string, name: string, label: string) => ({
  universalIdentifier,
  name,
  type: FieldType.DATE_TIME as const,
  label,
  isUIEditable: false,
});

export default defineObject({
  universalIdentifier: 'b1f369d6-7181-44e4-a66d-39f69ff5b1ea',
  nameSingular: 'shortlistRun',
  namePlural: 'shortlistRuns',
  labelSingular: 'Shortlist run',
  labelPlural: 'Shortlist runs',
  description: 'What each morning shortlist did and its estimated cost',
  icon: 'IconSunrise',
  labelIdentifierFieldMetadataUniversalIdentifier: 'f9647383-77d8-49c6-b09b-2cee7ca1e3d7',
  fields: [
    { universalIdentifier: 'f9647383-77d8-49c6-b09b-2cee7ca1e3d7', name: 'name', type: FieldType.TEXT, label: 'Name' },
    {
      universalIdentifier: '5f72c5a7-f02e-4e20-9c05-badbdea7145e',
      name: 'state',
      type: FieldType.SELECT,
      label: 'State',
      isUIEditable: false,
      options: [
        { id: 'a7a875d2-1874-44a6-842b-61b9f2a3e0e3', value: 'RUNNING', label: 'Running', position: 0, color: 'gray' },
        { id: '3fdc0c1e-1f3d-4cd0-a8a8-ea5eb51bb6f7', value: 'DONE', label: 'Done', position: 1, color: 'green' },
        { id: 'b7c5944f-0365-49b9-a647-21fa3c53fc58', value: 'STOPPED', label: 'Stopped', position: 2, color: 'yellow' },
      ],
    },
    {
      universalIdentifier: '1511ba09-87e0-4976-8d2b-968b03b2a65f',
      name: 'startedBy',
      type: FieldType.SELECT,
      label: 'Started by',
      isUIEditable: false,
      options: [
        { id: '4895e7cb-325f-4968-b3bc-677183bc110f', value: 'YOU', label: 'You', position: 0, color: 'gray' },
        { id: '9fafc604-5c02-4474-bdcf-2932a2b9f80c', value: 'SCHEDULE', label: 'Schedule', position: 1, color: 'blue' },
      ],
    },
    { universalIdentifier: '37d94a10-ff4b-464f-a082-f6dc0f6185fa', name: 'requestedCount', type: FieldType.NUMBER, label: 'Most drafts allowed', isUIEditable: false },
    { universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c01', name: 'draftCount', type: FieldType.NUMBER, label: 'Drafts made', isUIEditable: false },
    {
      universalIdentifier: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c02',
      name: 'costUsd',
      type: FieldType.NUMBER,
      label: 'Estimated cost (USD)',
      isUIEditable: false,
      universalSettings: { dataType: NumberDataType.FLOAT, decimals: 6 },
    },
    text('0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c03', 'report', 'What it did', 12),
    text('0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c04', 'note', 'Note', 2),
    text('0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c05', 'items', 'Working data', 1),
    when('0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c06', 'startedAt', 'Started'),
    when('0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c07', 'finishedAt', 'Finished'),
    when('0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c08', 'stepStartedAt', 'Current step started'),
  ],
});
