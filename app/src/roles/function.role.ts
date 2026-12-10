import { defineApplicationRole, STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS } from 'src/constants/agent-identifiers';
import { FUNCTION_ROLE_ID, OBJECT_IDS } from 'src/constants/universal-identifiers';

// No permission flags: Knitting must never be able to send email through the CRM.
export default defineApplicationRole({
  universalIdentifier: FUNCTION_ROLE_ID,
  label: 'Knitting functions',
  description: 'What Knitting functions and panels may read and write',
  canUpdateAllSettings: false,
  canBeAssignedToAgents: false,
  canBeAssignedToUsers: false,
  canBeAssignedToApiKeys: false,
  recordsPermissions: {
    canReadAllRecords: false,
    canUpdateAllRecords: false,
    canSoftDeleteAllRecords: false,
    canDestroyAllRecords: false,
    objects: [
      {
        objectUniversalIdentifier: OBJECT_IDS.candidateProfile,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.candidateSkill,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.candidateProject,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      // Read only: drafting uses the entries marked "Approved for outreach".
      {
        objectUniversalIdentifier: OBJECT_IDS.candidateExperience,
        canReadAllRecords: true,
        canUpdateAllRecords: false,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.candidateEducation,
        canReadAllRecords: true,
        canUpdateAllRecords: false,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.companyResearch,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.aiUsage,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      // The morning shortlist's own record of what it did (src/objects/shortlist-run.object.ts).
      {
        objectUniversalIdentifier: 'b1f369d6-7181-44e4-a66d-39f69ff5b1ea',
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      // The agent loop's own record of each run and its steps (src/ai/agent). An app role cannot
      // refuse updates to one object, so "steps are never changed" is kept by src/ai/crm.ts,
      // which has no update for them.
      {
        objectUniversalIdentifier: AGENT_OBJECT_IDS.agentRun,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      // The "Stop all agents" switch.
      {
        objectUniversalIdentifier: AGENT_OBJECT_IDS.agentControl,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      // A draft proposed over MCP: the app reads it and writes its state and reasons. No delete.
      {
        objectUniversalIdentifier: AGENT_OBJECT_IDS.agentProposal,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: AGENT_OBJECT_IDS.agentStep,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.contactMethod,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.jobOpening,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.campaignContact,
        canReadAllRecords: true,
        canUpdateAllRecords: false,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      // Drafting and the draft editor create and change drafts. An app role cannot limit single
      // fields, so src/ai/crm.ts is what keeps the sender copy fields from being written.
      {
        objectUniversalIdentifier: OBJECT_IDS.outreachMessage,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      // Discovery and import create records; nothing here can delete one.
      {
        objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.discoverySource,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      // The owner's review decisions. Only discovery/source-rules.ts and the install seed write them.
      {
        objectUniversalIdentifier: OBJECT_IDS.sourceRule,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
      {
        objectUniversalIdentifier: OBJECT_IDS.discoveryRun,
        canReadAllRecords: true,
        canUpdateAllRecords: true,
        canSoftDeleteAllRecords: false,
        canDestroyAllRecords: false,
      },
    ],
  },
});
