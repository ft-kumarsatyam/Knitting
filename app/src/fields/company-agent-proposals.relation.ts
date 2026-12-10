import { defineField, FieldType, RelationType, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS, AGENT_PROPOSAL_FIELD_IDS } from 'src/constants/agent-identifiers';

export default defineField({
  universalIdentifier: AGENT_PROPOSAL_FIELD_IDS.companyProposals,
  objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
  type: FieldType.RELATION,
  name: 'agentProposals',
  label: 'Agent proposals',
  relationTargetObjectMetadataUniversalIdentifier: AGENT_OBJECT_IDS.agentProposal,
  relationTargetFieldMetadataUniversalIdentifier: AGENT_PROPOSAL_FIELD_IDS.company,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
