import { defineField, FieldType, OnDeleteAction, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS, AGENT_PROPOSAL_FIELD_IDS } from 'src/constants/agent-identifiers';

export default defineField({
  universalIdentifier: AGENT_PROPOSAL_FIELD_IDS.person,
  objectUniversalIdentifier: AGENT_OBJECT_IDS.agentProposal,
  type: FieldType.RELATION,
  name: 'person',
  label: 'Person',
  relationTargetObjectMetadataUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
  relationTargetFieldMetadataUniversalIdentifier: AGENT_PROPOSAL_FIELD_IDS.personProposals,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'personId',
  },
});
