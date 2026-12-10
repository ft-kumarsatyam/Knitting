import { defineObject, FieldType, NumberDataType } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS, AGENT_OPTION_IDS, AGENT_STEP_FIELD_IDS as ID } from 'src/constants/agent-identifiers';

// One step of an agent run: a tool call, or a model turn that ended without one. Append-only by
// convention: no code in Knitting updates or deletes a step, and AI_WRITES has no update for it.
// The CRM itself cannot enforce that (an app role cannot refuse an update to one object's
// records for its own writer), as the sender's database can for its audit trail. Each step
// carries the hash of the step before it, so an edit, a gap or a cut tail is found by
// verifyRunChain (tamper evidence, not prevention).
const text = (universalIdentifier: string, name: string, label: string, rows = 2) => ({
  universalIdentifier,
  name,
  type: FieldType.TEXT as const,
  label,
  isUIEditable: false,
  universalSettings: { displayedMaxRows: rows },
});

export default defineObject({
  universalIdentifier: AGENT_OBJECT_IDS.agentStep,
  nameSingular: 'agentStep',
  namePlural: 'agentSteps',
  labelSingular: 'Agent step',
  labelPlural: 'Agent steps',
  description: 'One tool call of an agent run, with a short summary of its arguments and result. Never edited after it is written.',
  icon: 'IconListDetails',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    { universalIdentifier: ID.name, name: 'name', type: FieldType.TEXT, label: 'Step' },
    // Named stepNumber because the CRM refuses "index" as a field name.
    { universalIdentifier: ID.stepNumber, name: 'stepNumber', type: FieldType.NUMBER, label: 'Step number', isUIEditable: false },
    { universalIdentifier: ID.toolName, name: 'toolName', type: FieldType.TEXT, label: 'Tool', isUIEditable: false },
    text(ID.argumentsSummary, 'argumentsSummary', 'Arguments (shortened)'),
    text(ID.resultSummary, 'resultSummary', 'Result (shortened)'),
    {
      universalIdentifier: ID.outcome,
      name: 'outcome',
      type: FieldType.SELECT,
      label: 'Outcome',
      isUIEditable: false,
      options: [
        { id: AGENT_OPTION_IDS.outcomeOk, value: 'OK', label: 'Done', position: 0, color: 'green' },
        { id: AGENT_OPTION_IDS.outcomeRefused, value: 'REFUSED', label: 'Refused', position: 1, color: 'yellow' },
        { id: AGENT_OPTION_IDS.outcomeError, value: 'ERROR', label: 'Error', position: 2, color: 'red' },
      ],
    },
    {
      universalIdentifier: ID.costUsd,
      name: 'costUsd',
      type: FieldType.NUMBER,
      label: 'Estimated cost (USD)',
      isUIEditable: false,
      universalSettings: { dataType: NumberDataType.FLOAT, decimals: 6 },
    },
    { universalIdentifier: ID.at, name: 'at', type: FieldType.DATE_TIME, label: 'When', isUIEditable: false },
    // Tamper evidence: hash = SHA-256 of prevHash plus this step's content (src/ai/agent/chain.ts).
    { universalIdentifier: ID.prevHash, name: 'prevHash', type: FieldType.TEXT, label: 'Hash of the step before', isUIEditable: false },
    { universalIdentifier: ID.hash, name: 'hash', type: FieldType.TEXT, label: 'Hash of this step', isUIEditable: false },
  ],
});
