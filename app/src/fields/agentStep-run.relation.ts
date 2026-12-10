import { defineField, FieldType, OnDeleteAction, RelationType } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS, AGENT_RUN_FIELD_IDS, AGENT_STEP_FIELD_IDS } from 'src/constants/agent-identifiers';

export default defineField({
  universalIdentifier: AGENT_STEP_FIELD_IDS.run,
  objectUniversalIdentifier: AGENT_OBJECT_IDS.agentStep,
  type: FieldType.RELATION,
  name: 'run',
  label: 'Run',
  relationTargetObjectMetadataUniversalIdentifier: AGENT_OBJECT_IDS.agentRun,
  relationTargetFieldMetadataUniversalIdentifier: AGENT_RUN_FIELD_IDS.steps,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'runId',
  },
});
