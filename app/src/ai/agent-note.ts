// Which research records were written by an agent, and the newest one that was not.
//
// An agent note has no score, no recommendation and nothing the owner pasted. It must never stand
// in for the owner's research, whatever date it carries: the draft's evidence (the owner's pasted
// note), the research screen, the interview briefing and the shortlist all read "the latest
// research", and each takes it from here. The marker is the prompt version, which the in-app agent
// sets to agent-v1 and the MCP server to its tool set version (tools-v1). No other writer uses
// these prefixes. A note that wears another prompt version is not marked, but it also has no date
// (the agent role cannot write one) and so is last in the order.
//
// Pure and import free, so the screens can use it too.
const AGENT_VERSION = /^(agent|tools)-/i;

export const isAgentNote = (record: { promptVersion?: unknown } | null | undefined): boolean =>
  AGENT_VERSION.test(String(record?.promptVersion ?? ''));

// The newest of the owner's own research (not agent notes), by the date it was written.
export const newestResearch = <T extends { promptVersion?: unknown; researchedAt?: unknown }>(records: readonly T[]): T | undefined =>
  records
    .filter((record) => !isAgentNote(record))
    .sort((a, b) => String(b.researchedAt ?? '').localeCompare(String(a.researchedAt ?? '')))[0];
