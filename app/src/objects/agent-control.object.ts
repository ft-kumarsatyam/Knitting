import { defineObject, FieldType } from 'twenty-sdk/define';

import { AGENT_CONTROL_FIELD_IDS as ID, AGENT_OBJECT_IDS } from 'src/constants/agent-identifiers';

// The "Stop all agents" switch (docs/AGENT_CONTRACT.md section 4). One record. Every agent run reads
// it before each model turn and each tool call, and stops if it is on or cannot be read. Only the
// owner's signed-in request can change it; no agent tool or agent role can.
export default defineObject({
  universalIdentifier: AGENT_OBJECT_IDS.agentControl,
  nameSingular: 'agentControl',
  namePlural: 'agentControls',
  labelSingular: 'Agent control',
  labelPlural: 'Agent controls',
  description: 'The one switch that stops every agent run. Change it from the Knitting screens, not by hand.',
  icon: 'IconPlayerStop',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    { universalIdentifier: ID.name, name: 'name', type: FieldType.TEXT, label: 'Name' },
    { universalIdentifier: ID.stopAll, name: 'stopAll', type: FieldType.BOOLEAN, label: 'Stop all agents', isUIEditable: false },
    { universalIdentifier: ID.changedAt, name: 'changedAt', type: FieldType.DATE_TIME, label: 'Changed', isUIEditable: false },
    { universalIdentifier: ID.note, name: 'note', type: FieldType.TEXT, label: 'Note', isUIEditable: false },
  ],
});
