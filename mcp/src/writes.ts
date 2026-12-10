// Every change this server can make in the CRM. Each entry is a subset of the same entry in the
// app's write allow-list (app/src/ai/crm.ts AI_WRITES); test/writes.test.ts fails if it is not.
// The one exception is createAgentProposal, which the app's AI code never makes: it is a subset of
// what the "Knitting agent" role may write on a proposal (app/src/roles/agent-role.ts), and the test
// says so. There is no delete, no draft write (create_draft in tools.ts writes a proposal, which the
// app checks and may turn into a draft), no update of a contact method, a person or a pipeline
// entry, no update of a step or a proposal, and no write to any sender copy field.
export const MCP_WRITES = {
  // save_research_note: a note with no score and no recommendation.
  createCompanyResearch: [
    'name', 'companyId', 'summary', 'hiringSignals', 'technologySignals', 'unknowns', 'evidence', 'model',
    'promptVersion',
  ],
  // create_draft: a proposal that the Knitting app checks with its own key (app/src/ai/agent/proposal.ts).
  // Never a state, a reason, a draft id or a hash: those are the app's, and locked against this key.
  createAgentProposal: ['name', 'subject', 'body', 'evidenceIds', 'jobOpeningId', 'source', 'runId', 'personId', 'companyId'],
  // The audit trail: one run per server session, one step per tool call.
  createAgentRun: ['name', 'source', 'goal', 'state', 'stepCount', 'maxSteps', 'maxUsd', 'costUsd', 'model', 'promptVersion', 'startedAt'],
  updateAgentRun: ['state', 'stepCount', 'costUsd', 'note', 'finishedAt'],
  createAgentStep: ['name', 'runId', 'stepNumber', 'toolName', 'argumentsSummary', 'resultSummary', 'outcome', 'costUsd', 'at'],
} as const satisfies Record<string, readonly string[]>;

export type WriteName = keyof typeof MCP_WRITES;

export const isWriteName = (name: string): name is WriteName => Object.prototype.hasOwnProperty.call(MCP_WRITES, name);

// The GraphQL input type of each write, as the CRM names it.
export const inputTypeOf = (name: WriteName): string => {
  const [, verb, object] = /^(create|update)(\w+)$/.exec(name) ?? [];

  return `${object}${verb === 'create' ? 'Create' : 'Update'}Input`;
};
