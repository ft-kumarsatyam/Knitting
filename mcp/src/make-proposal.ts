// Makes one agent proposal as the "Knitting agent" key, by hand, for the owner's first end-to-end check
// (docs/OWNER_TASKS.md section 2f). It goes through the same write allow-list as the MCP server, so it
// can create a proposal and nothing else. The Knitting app then checks the proposal with its own Claude
// key and budget (one paid check, up to $2.00) and either makes an ordinary unapproved draft or rejects it.
import { type Crm } from './crm.ts';
import { cleanLine } from './text.ts';

export type ManualProposal = { personId: string; companyId: string; factId: string; jobId?: string; subject: string; body: string };

// Ids as the CRM and the app write them: letters, digits, dashes and colons.
const ID = /^[A-Za-z0-9_:.-]{1,80}$/;

export const makeProposal = async (crm: Crm, input: ManualProposal, now: () => Date = () => new Date()): Promise<{ proposalId: string; runId: string }> => {
  for (const [name, value] of [['person', input.personId], ['company', input.companyId], ['fact', input.factId], ['job', input.jobId ?? 'none']] as const) {
    if (!ID.test(value)) throw new Error(`The ${name} id does not look like an id.`);
  }

  const subject = cleanLine(input.subject, 300);
  const body = input.body.trim();

  if (!subject || !body) throw new Error('A proposal needs a subject and a body.');
  if (body.length > 6000) throw new Error('The body is too long (6000 characters at most).');

  // One run id per hand-made proposal, so the cap of three per run never blocks the next one.
  const runId = `manual-${now().toISOString()}`;
  const proposalId = await crm.create('createAgentProposal', {
    name: cleanLine(`Proposal (by hand): ${subject}`, 200),
    subject,
    body,
    evidenceIds: input.factId,
    ...(input.jobId ? { jobOpeningId: input.jobId } : {}),
    source: 'MCP',
    runId,
    personId: input.personId,
    companyId: input.companyId,
  });

  return { proposalId, runId };
};
