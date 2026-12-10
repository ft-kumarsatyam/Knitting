// What AI code may read and write in the CRM.
//
// The app role has to allow whole objects (an app role cannot limit single fields), so the
// narrower rule is here: AI code writes drafts, research and usage records, never a contact
// method, a person, a pipeline entry or any of the sender's copy fields. It cannot approve or
// send anything; only the Knitting sender can, with its own sign-in.
import { type CrmClient, listRecords } from 'src/discovery/crm';

const DRAFT_TEXT = ['subject', 'body', 'draftVersion', 'factsUsed', 'removedFactIds', 'evidence', 'promptVersion', 'model'];
const RESEARCH = [
  'name', 'summary', 'recommendation', 'score', 'roleScore', 'skillsScore', 'companyScore', 'hiringScore',
  'contactScore', 'explanation', 'hiringSignals', 'technologySignals', 'unknowns', 'evidence', 'factsUsed',
  'contactName', 'pastedNote', 'pastedLink', 'inputHash', 'model', 'promptVersion', 'researchedAt',
];
const USAGE = [
  'name', 'taskType', 'state', 'model', 'promptVersion', 'inputTokens', 'outputTokens', 'cacheReadTokens',
  'cacheWriteTokens', 'estimatedCostUsd', 'startedAt', 'note',
];

const SHORTLIST = [
  'name', 'state', 'startedBy', 'requestedCount', 'draftCount', 'costUsd', 'items', 'report', 'note', 'startedAt',
  'finishedAt', 'stepStartedAt',
];

// An agent run and its steps (src/ai/agent). A step is only ever created: there is no update.
const AGENT_RUN = [
  'name', 'source', 'goal', 'state', 'stepCount', 'maxSteps', 'maxUsd', 'costUsd', 'note', 'model', 'promptVersion',
  'startedAt', 'finishedAt', 'companyKey', 'heartbeatAt', 'leaseUntil', 'chainHead',
  'cancelRequestedAt',
];
const AGENT_STEP = [
  'name', 'runId', 'stepNumber', 'toolName', 'argumentsSummary', 'resultSummary', 'outcome', 'costUsd', 'at', 'prevHash', 'hash',
];
// A proposal from MCP (src/ai/agent/proposal.ts). The app only ever updates one: the claim, the
// result and the reasons. It is created by the MCP key, never by AI code. contentHash is written
// once, when the proposal is claimed.
const AGENT_PROPOSAL = ['state', 'reasons', 'ownerReasons', 'draftId', 'contentHash', 'checkingAt'];
// The "Stop all agents" switch. Written only by the owner's own request (handle-request.ts).
const AGENT_CONTROL = ['name', 'stopAll', 'changedAt', 'note'];

export const AI_WRITES: Record<string, readonly string[]> = {
  createOutreachMessage: ['id', ...DRAFT_TEXT, 'contactMethodId', 'pipelineEntryId'],
  // The shortlist's own account of what it did.
  createShortlistRun: ['id', ...SHORTLIST],
  updateShortlistRun: SHORTLIST,
  updateOutreachMessage: DRAFT_TEXT,
  createCompanyResearch: [...RESEARCH, 'companyId'],
  // The only changes to a saved research record are the owner's own score and the interview briefing.
  updateCompanyResearch: ['overrideScore', 'overrideReason', 'overriddenAt', 'overrideHistory', 'interviewBriefing', 'briefedAt'],
  createAgentRun: ['id', ...AGENT_RUN],
  updateAgentRun: AGENT_RUN,
  createAgentStep: ['id', ...AGENT_STEP],
  updateAgentProposal: AGENT_PROPOSAL,
  createAgentControl: ['id', ...AGENT_CONTROL],
  updateAgentControl: AGENT_CONTROL,
  // An id only for a paid check of a proposal: the CRM refuses a second record with the same id.
  createAiUsage: ['id', ...USAGE],
  updateAiUsage: USAGE,
};

const guardWith = (client: CrmClient, permitted: (name: string) => readonly string[] | undefined): CrmClient => ({
  query: (selection) => client.query(selection),
  mutation: async (selection) => {
    const names = Object.keys(selection ?? {});
    const name = names[0];
    const allowed = permitted(name);
    const { data, id, ...otherArguments } = selection?.[name]?.__args ?? {};
    const isSingleRecord =
      data && typeof data === 'object' && !Array.isArray(data) && Object.keys(otherArguments).length === 0;
    const returnsOnlyId = Object.keys(selection?.[name] ?? {}).every((key) => key === '__args' || key === 'id');

    if (
      names.length !== 1 ||
      !allowed ||
      !isSingleRecord ||
      !returnsOnlyId ||
      (name.startsWith('update') && typeof id !== 'string') ||
      !Object.keys(data).every((field) => allowed.includes(field))
    ) {
      throw new Error(`AI features may not make this change (${names.join(', ') || 'nothing'}).`);
    }

    return client.mutation(selection);
  },
});

export const guardAiClient = (client: CrmClient): CrmClient =>
  guardWith(client, (name) => (Object.prototype.hasOwnProperty.call(AI_WRITES, name) ? AI_WRITES[name] : undefined));

// What an agent TOOL may write: a new draft, a new research note, and the usage records of its
// own AI calls. Not the run, its steps or the stop switch (those are the loop's, through
// guardAiClient), not the owner's score on a note, and not an existing draft.
export const AGENT_TOOL_WRITES = ['createOutreachMessage', 'createCompanyResearch', 'createAiUsage', 'updateAiUsage'] as const;

export const guardToolClient = (client: CrmClient): CrmClient =>
  guardWith(client, (name) => ((AGENT_TOOL_WRITES as readonly string[]).includes(name) ? AI_WRITES[name] : undefined));

// A filter that does not mention deletedAt leaves deleted records out.
export const readAll = (client: CrmClient, plural: string, fields: object, filter: object = {}) =>
  listRecords(client, plural, fields, filter);

export const readOne = async (client: CrmClient, singular: string, id: string, fields: object): Promise<any> => {
  if (!id || typeof id !== 'string') return undefined;

  const [record] = await readAll(client, PLURALS[singular], fields, { id: { eq: id } });

  return record;
};

const PLURALS: Record<string, string> = {
  company: 'companies',
  person: 'people',
  contactMethod: 'contactMethods',
  jobOpening: 'jobOpenings',
  outreachMessage: 'outreachMessages',
  companyResearch: 'companyResearches',
  agentProposal: 'agentProposals',
};
