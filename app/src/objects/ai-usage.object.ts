import { defineObject, FieldType, NumberDataType } from 'twenty-sdk/define';

import { AGENT_OPTION_IDS } from 'src/constants/agent-identifiers';
import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';

const ID = FIELD_IDS.aiUsage;

// One row per AI task (master plan 8.10). The budget stop adds up estimatedCostUsd, so it is
// written before the call at the most the task could cost, then replaced by what was used.
const count = (universalIdentifier: string, name: string, label: string) => ({
  universalIdentifier,
  name,
  type: FieldType.NUMBER as const,
  label,
  isUIEditable: false,
});

export default defineObject({
  universalIdentifier: OBJECT_IDS.aiUsage,
  nameSingular: 'aiUsage',
  namePlural: 'aiUsages',
  labelSingular: 'AI task',
  labelPlural: 'AI tasks',
  description: 'Model, tokens and estimated cost of each AI task. Check real billing in the Anthropic Console.',
  icon: 'IconReceipt',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    { universalIdentifier: ID.name, name: 'name', type: FieldType.TEXT, label: 'Task' },
    {
      universalIdentifier: ID.taskType,
      name: 'taskType',
      type: FieldType.SELECT,
      label: 'Kind',
      isUIEditable: false,
      options: [
        { id: '8517f7a3-2aea-45be-8c17-44b7c3005e9d', value: 'RESEARCH', label: 'Research', position: 0, color: 'gray' },
        { id: 'f1da35eb-d5fa-427c-a199-62f20210b5f2', value: 'DRAFT', label: 'Draft', position: 1, color: 'turquoise' },
        { id: '3b0c6f3e-9c1a-4d0e-8a57-1f2b7c9d4e10', value: 'CHECK', label: 'Fact check', position: 2, color: 'blue' },
        { id: '3a5145f1-64e5-43ee-95bd-436b77f3ddd6', value: 'TRIAGE', label: 'Shortlist ranking', position: 3, color: 'gray' },
        { id: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c16', value: 'REPLY', label: 'Reply helper', position: 4, color: 'sky' },
        { id: '0c0b2a0e-6a8d-4f57-9a43-5d2f1e7b9c17', value: 'INTERVIEW', label: 'Interview briefing', position: 5, color: 'purple' },
        { id: AGENT_OPTION_IDS.usageAgent, value: 'AGENT', label: 'Agent step', position: 6, color: 'orange' },
      ],
    },
    {
      universalIdentifier: ID.state,
      name: 'state',
      type: FieldType.SELECT,
      label: 'State',
      isUIEditable: false,
      options: [
        { id: '96b3dfca-9090-474a-a915-3c3d0203f05c', value: 'RUNNING', label: 'Running', position: 0, color: 'gray' },
        { id: '111036a7-1f29-4057-848c-cc52320c0180', value: 'DONE', label: 'Done', position: 1, color: 'green' },
        { id: '54760492-187b-4ae9-84ee-c2ec08c70c4c', value: 'FAILED', label: 'Failed (not charged)', position: 2, color: 'red' },
        { id: '0dcd88d0-30b6-40a0-80c7-82a93dfe6573', value: 'UNKNOWN', label: 'Cost unknown', position: 3, color: 'orange' },
        { id: 'fe72e0f8-9830-4886-a4c8-fe5fc45c4f73', value: 'REFUSED', label: 'Stopped by budget', position: 4, color: 'yellow' },
      ],
    },
    { universalIdentifier: ID.model, name: 'model', type: FieldType.TEXT, label: 'Model', isUIEditable: false },
    { universalIdentifier: ID.promptVersion, name: 'promptVersion', type: FieldType.TEXT, label: 'Prompt version', isUIEditable: false },
    count(ID.inputTokens, 'inputTokens', 'Input tokens'),
    count(ID.outputTokens, 'outputTokens', 'Output tokens'),
    count(ID.cacheReadTokens, 'cacheReadTokens', 'Cache read tokens'),
    count(ID.cacheWriteTokens, 'cacheWriteTokens', 'Cache write tokens'),
    {
      universalIdentifier: ID.estimatedCostUsd,
      name: 'estimatedCostUsd',
      type: FieldType.NUMBER,
      label: 'Estimated cost (USD)',
      isUIEditable: false,
      universalSettings: { dataType: NumberDataType.FLOAT, decimals: 6 },
    },
    { universalIdentifier: ID.startedAt, name: 'startedAt', type: FieldType.DATE_TIME, label: 'Started', isUIEditable: false },
    { universalIdentifier: ID.note, name: 'note', type: FieldType.TEXT, label: 'Note', isUIEditable: false },
  ],
});
