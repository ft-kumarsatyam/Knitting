import { defineObject, FieldType } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS, AGENT_OPTION_IDS, AGENT_PROPOSAL_FIELD_IDS as ID } from 'src/constants/agent-identifiers';

// A draft that Claude Desktop or Claude Code proposed over MCP (docs/AGENT_CONTRACT.md sections 5
// and 6). The MCP server holds no Claude key, cannot see an address and spends no money, so it
// cannot save a draft itself. It writes this record instead. When the record is created, the app
// (src/ai/agent/proposal.ts) runs its own checks with its own key and budget, once, and either
// creates the ordinary draft (state PROMOTED) or says why not (state REJECTED).
//
// The key that creates a proposal can write only the fields listed in AGENT_PROPOSAL_WRITABLE
// (src/roles/agent-role.ts). state, reasons, ownerReasons (also hidden), draftId, contentHash and checkingAt are locked
// against it. The CRM has one permission for creating and editing, so the key can still edit
// subject and body after it created them: the app hashes what it reads and saves only that.
const text = (universalIdentifier: string, name: string, label: string, rows = 3) => ({
  universalIdentifier,
  name,
  type: FieldType.TEXT as const,
  label,
  isUIEditable: false,
  universalSettings: { displayedMaxRows: rows },
});

export default defineObject({
  universalIdentifier: AGENT_OBJECT_IDS.agentProposal,
  nameSingular: 'agentProposal',
  namePlural: 'agentProposals',
  labelSingular: 'Agent proposal',
  labelPlural: 'Agent proposals',
  description:
    'A draft proposed by Claude Desktop or Claude Code over MCP. Knitting checks it with its own key and either makes an ordinary draft for you to review or says why not. Nothing here can be sent.',
  icon: 'IconFileCheck',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    { universalIdentifier: ID.name, name: 'name', type: FieldType.TEXT, label: 'Proposal' },
    text(ID.subject, 'subject', 'Subject', 2),
    text(ID.body, 'body', 'Body', 8),
    // The ids of the approved facts the text relies on (from get_profile_facts), separated by commas.
    text(ID.evidenceIds, 'evidenceIds', 'Approved fact ids', 2),
    { universalIdentifier: ID.jobOpeningId, name: 'jobOpeningId', type: FieldType.TEXT, label: 'Job id', isUIEditable: false },
    {
      universalIdentifier: ID.source,
      name: 'source',
      type: FieldType.SELECT,
      label: 'Came from',
      isUIEditable: false,
      options: [{ id: AGENT_OPTION_IDS.proposalSourceMcp, value: 'MCP', label: 'Claude Desktop / Claude Code (MCP)', position: 0, color: 'blue' }],
    },
    // The agentRun of the MCP session that made it, as text: at most 3 proposals per run.
    { universalIdentifier: ID.runId, name: 'runId', type: FieldType.TEXT, label: 'Run id', isUIEditable: false },
    {
      universalIdentifier: ID.state,
      name: 'state',
      type: FieldType.SELECT,
      label: 'State',
      isUIEditable: false,
      defaultValue: "'PENDING_CHECK'",
      options: [
        { id: AGENT_OPTION_IDS.proposalPending, value: 'PENDING_CHECK', label: 'Waiting for the check', position: 0, color: 'gray' },
        { id: AGENT_OPTION_IDS.proposalChecking, value: 'CHECKING', label: 'Being checked', position: 1, color: 'blue' },
        { id: AGENT_OPTION_IDS.proposalPromoted, value: 'PROMOTED', label: 'Saved as a draft', position: 2, color: 'green' },
        { id: AGENT_OPTION_IDS.proposalRejected, value: 'REJECTED', label: 'Rejected', position: 3, color: 'red' },
      ],
    },
    // What Claude Desktop or Claude Code is told. For a refusal about the person or the address this is
    // only a generic sentence: the real reason is in "Why (only you see this)".
    text(ID.reasons, 'reasons', 'Why (what the agent was told)', 4),
    // The detailed reason, for you only. The role of the MCP key cannot read it (src/roles/agent-role.ts).
    text(ID.ownerReasons, 'ownerReasons', 'Why (only you see this)', 6),
    // The id of the ordinary draft (outreachMessage) this became. It waits for you in the sender.
    { universalIdentifier: ID.draftId, name: 'draftId', type: FieldType.TEXT, label: 'Draft id', isUIEditable: false },
    // SHA-256 of the text the app read once and checked. The draft holds exactly that text.
    { universalIdentifier: ID.contentHash, name: 'contentHash', type: FieldType.TEXT, label: 'Hash of what was checked', isUIEditable: false },
    { universalIdentifier: ID.checkingAt, name: 'checkingAt', type: FieldType.DATE_TIME, label: 'Check started', isUIEditable: false },
  ],
});
