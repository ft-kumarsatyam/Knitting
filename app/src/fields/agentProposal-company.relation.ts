import { defineField, FieldType, OnDeleteAction, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS, AGENT_PROPOSAL_FIELD_IDS } from 'src/constants/agent-identifiers';

export default defineField({
  universalIdentifier: AGENT_PROPOSAL_FIELD_IDS.company,
  objectUniversalIdentifier: AGENT_OBJECT_IDS.agentProposal,
  type: FieldType.RELATION,
  name: 'company',
  label: 'Company',
  relationTargetObjectMetadataUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  relationTargetFieldMetadataUniversalIdentifier: AGENT_PROPOSAL_FIELD_IDS.companyProposals,
  universalSettings: {
    relationType: RelationType.MANY_TO_ONE,
    onDelete: OnDeleteAction.SET_NULL,
    joinColumnName: 'companyId',
  },
});
