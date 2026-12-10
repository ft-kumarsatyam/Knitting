import { defineField, FieldType, RelationType } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS, AGENT_RUN_FIELD_IDS, AGENT_STEP_FIELD_IDS } from 'src/constants/agent-identifiers';

export default defineField({
  universalIdentifier: AGENT_RUN_FIELD_IDS.steps,
  objectUniversalIdentifier: AGENT_OBJECT_IDS.agentRun,
  type: FieldType.RELATION,
  name: 'steps',
  label: 'Steps',
  relationTargetObjectMetadataUniversalIdentifier: AGENT_OBJECT_IDS.agentStep,
  relationTargetFieldMetadataUniversalIdentifier: AGENT_STEP_FIELD_IDS.run,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
