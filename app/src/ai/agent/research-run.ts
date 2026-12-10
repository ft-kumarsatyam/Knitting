// The owner starts a research run for one company. The goal is written here from fixed text and
// the company's id: the company's name is data from the web, so it is never put in the goal.
import { readOne } from 'src/ai/crm';
import { type AgentRunResult, type AgentContext, runAgent } from 'src/ai/agent/loop';
import { type AgentToolName } from 'src/ai/agent/tool-definitions';
import { cleanLine } from 'src/discovery/text';

export type AgentResearchInput = { companyId: string; allowDraft?: boolean };

const READ_TOOLS: AgentToolName[] = ['get_company', 'list_jobs', 'get_research', 'get_profile_facts', 'get_budget_status'];

export const startResearchRun = async (context: AgentContext, input: AgentResearchInput): Promise<AgentRunResult> => {
  const companyId = typeof input?.companyId === 'string' ? input.companyId.trim() : '';

  if (!/^[A-Za-z0-9_:.-]{1,64}$/.test(companyId)) throw new Error('No company.');

  // Nothing is spent on a company that is not there.
  const company = await readOne(context.client, 'company', companyId, { name: true });

  if (!company) throw new Error('That company was not found.');

  const allowDraft = input.allowDraft === true;
  const goal = allowDraft
    ? `Research the company with id ${companyId} using your tools and save one research note about it. Then, only if the records show a credible reason to write and a person there has a usable email address, write one short draft to that person and let it be checked. If not, write no draft and say why.`
    : `Research the company with id ${companyId} using your tools and save one research note about it. Do not write any email.`;

  return runAgent(context, {
    goal,
    name: cleanLine(`Research: ${company.name}`, 150),
    companyId,
    tools: allowDraft ? [...READ_TOOLS, 'save_research_note', 'create_draft', 'run_fact_check'] : [...READ_TOOLS, 'save_research_note'],
    maxSteps: 8,
    maxUsd: 2,
  });
};
