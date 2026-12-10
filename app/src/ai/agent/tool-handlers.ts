// What each agent tool does in this app. The names and argument schemas are in
// tool-definitions.ts (the file the MCP server mirrors); this file is only the app's side.
//
// Every read and write goes through a write guard (src/ai/crm.ts, guardToolClient): the client here is the
// narrow one, so a tool cannot write anything but a draft, a note or a usage record whatever it is told.
import { AlreadyReservedError, budgetStatus, BudgetStopError } from 'src/ai/budget';
import { AI_MODEL } from 'src/ai/cost';
import { readAll, readOne } from 'src/ai/crm';
import { createDraft, DraftRefusal, readDraft } from 'src/ai/draft';
import { isEditable, NOT_EDITABLE } from 'src/ai/editable';
import { block, line, readsAsInstructions } from 'src/ai/evidence';
import { loadCandidateFacts } from 'src/ai/facts';
import { AGENT_PROMPT_VERSION } from 'src/ai/agent/prompts';
import { assessText, FACT_CHECK_TIMEOUT_MS, refusalText, TextRefused } from 'src/ai/agent/fact-gate';
import { type AgentToolName } from 'src/ai/agent/tool-definitions';
import { redactKeys } from 'src/ai/redact';
import { type AiContext, RunCapError } from 'src/ai/run-task';
import { createRecord, type CrmClient } from 'src/discovery/crm';
import { cleanBlock, cleanLine } from 'src/discovery/text';

// Why a tool did not do what was asked. The kind is how a refusal is classified: never by its words
// (Part B review M1). 'recipient' and 'unclassified' are about the person, the address or something
// nobody has looked at yet, and are never shown to an MCP key; the others do not reveal contact or
// pipeline state and may be.
export type RefusalKind =
  | 'recipient' // opted out, bounced, Do not contact, not Valid, none or several usable addresses, a shared mailbox, a draft already there
  | 'content' // the draft's own text: fact-check findings, a key or an address in it, too long
  | 'cap' // a limit of the run: drafts per run, the run's dollars
  | 'facts' // an id that is not an approved fact
  | 'elsewhere' // a person or job of another company
  | 'notfound' // a record that is not there
  | 'state' // "Stop all agents", no key, the proposal closed or out of date meanwhile
  | 'budget' // the monthly stop
  | 'unclassified';

// The kinds a refusal may have and still be read by the MCP key. Everything else is for the owner.
export const MCP_READABLE_KINDS: readonly RefusalKind[] = ['content', 'cap', 'facts', 'elsewhere', 'notfound', 'state', 'budget'];

// The tool did not do what was asked, for a reason the agent should read and may work around.
// A refusal made without a kind is 'unclassified': owner-only for the MCP key, the safe default.
export class ToolRefusal extends Error {
  readonly kind: RefusalKind;

  constructor(message: string, kind: RefusalKind = 'unclassified') {
    super(message);
    this.kind = kind;
  }
}

// The run cannot go on: the tool tried something no agent may do.
export class FatalToolError extends Error {}

export type ToolEnv = {
  // The guarded client, the settings, the JSON-task Claude client and the cost counter.
  context: AiContext;
  runId: string;
  // Set when the run is about one company (lower case, as the CRM holds it): every tool then
  // refuses to read or write anything about another company.
  companyKey?: string;
  limits: { maxSteps: number; maxUsd: number };
  // Steps started and dollars spent so far in this run.
  progress: () => { steps: number; spentUsd: number };
  model: () => string;
  // Every record id a tool has returned in this run, with what to call it. A note may cite only these.
  seen: Map<string, string>;
  drafts: { saved: number };
  // Only for a draft that came from an MCP proposal (proposal.ts); the in-app loop sets none.
  // The id of the one paid check this draft may have (budget.ts): a second one is refused.
  reservationId?: string;
  // What the draft says wrote it, in place of the in-app agent's own model and prompt version.
  origin?: { model: string; promptVersion: string };
  // Called after the check, just before the draft is saved. Throws to stop the save.
  beforeSave?: () => Promise<void>;
};

export type ToolHandler = (args: any, env: ToolEnv) => Promise<unknown>;

export const MAX_DRAFTS_PER_RUN = 3;

const link = { primaryLinkUrl: true };
const known = (value: unknown) => (typeof value === 'string' && value !== 'UNKNOWN' ? value.toLowerCase().replace(/_/g, ' ') : '');
const remember = (env: ToolEnv, id: unknown, label: string) => {
  if (typeof id === 'string' && id) env.seen.set(id, cleanLine(label, 150) || id);
};

// What this run may still spend. The inner fact check is reserved against it at its worst case,
// before anything is sent, so the run's own cap cannot be passed by it.
const remainingUsd = (env: ToolEnv) => Math.max(env.limits.maxUsd - env.progress().spentUsd, 0);

const readPage = async (client: CrmClient, plural: string, fields: object, filter: object, first: number): Promise<any[]> => {
  const result = await client.query({
    [plural]: { __args: { first, filter }, edges: { node: { id: true, ...fields } } },
  });

  return (result?.[plural]?.edges ?? []).map((edge: any) => edge.node);
};

const isUsable = (method: any) =>
  method.methodType !== 'PROFILE_LINK' && method.verificationState === 'VALID' && method.source !== 'PATTERN_GUESS';

const personName = (person: any) =>
  line([person.name?.firstName, person.name?.lastName].filter(Boolean).join(' '), 150) || 'Name not recorded';

export const ELSEWHERE = 'Not done. This run is about one company, and that is not it. Start another run for that company.';
const isOtherCompany = (env: ToolEnv, companyId: unknown) =>
  env.companyKey !== undefined && String(companyId ?? '').trim().toLowerCase() !== env.companyKey;

const requireCompany = async (client: CrmClient, companyId: string, fields: object = { name: true }) => {
  const company = await readOne(client, 'company', companyId, fields);

  if (!company) throw new ToolRefusal('That company was not found.', 'notfound');

  return company;
};

const NO_PROPOSAL = 'That proposal was not found for this run or company.';

// A proposal that came over MCP and was checked by the app (src/ai/agent/proposal.ts). Only its
// state, its reasons and the id of the draft it became: never the text and never an address.
const get_proposal: ToolHandler = async ({ proposalId }, env) => {
  const [proposal] = await readAll(
    env.context.client,
    'agentProposals',
    { state: true, reasons: true, draftId: true, runId: true, companyId: true },
    { id: { eq: proposalId } },
  );
  const sameRun = proposal && typeof proposal.runId === 'string' && proposal.runId === env.runId;
  const sameCompany =
    proposal && env.companyKey !== undefined && String(proposal.companyId ?? '').trim().toLowerCase() === env.companyKey;

  // One answer for "not there" and "not yours", so a guessed id shows nothing.
  if (!sameRun && !sameCompany) throw new ToolRefusal(NO_PROPOSAL, 'notfound');

  return {
    proposalId,
    state: typeof proposal.state === 'string' ? proposal.state : 'PENDING_CHECK',
    reasons: block(proposal.reasons, 1500) || undefined,
    draftId: typeof proposal.draftId === 'string' && proposal.draftId ? proposal.draftId : undefined,
    note: 'A promoted draft is an ordinary draft. It waits for the owner, who alone can approve and send it.',
  };
};

const search_companies: ToolHandler = async ({ query, limit }, env) => {
  const pattern = typeof query === 'string' ? `%${query.replace(/[%_\\]/g, '\\$&')}%` : undefined;
  const companies = await readPage(
    env.context.client,
    'companies',
    { name: true, domainName: link, companyType: true, sizeBand: true },
    pattern ? { name: { ilike: pattern } } : {},
    limit ?? 10,
  );

  companies.forEach((company) => remember(env, company.id, company.name));

  return {
    companies: companies.map((company) => ({
      id: company.id,
      name: line(company.name, 150),
      website: line(company.domainName?.primaryLinkUrl, 200) || undefined,
      type: Array.isArray(company.companyType) ? company.companyType.map(known).filter(Boolean) : [],
      size: known(company.sizeBand) || undefined,
    })),
  };
};

const get_company: ToolHandler = async ({ companyId }, env) => {
  const { client } = env.context;

  if (isOtherCompany(env, companyId)) throw new ToolRefusal(ELSEWHERE, 'elsewhere');

  const company = await requireCompany(client, companyId, {
    name: true,
    domainName: link,
    careersLink: link,
    companyType: true,
    sizeBand: true,
    hiringSignals: true,
    evidenceSnippet: true,
    sourceLink: link,
    retrievedAt: true,
  });
  const people = await readAll(client, 'people', { name: { firstName: true, lastName: true }, jobTitle: true }, {
    companyId: { eq: companyId },
  });
  const methods = people.length
    ? await readAll(client, 'contactMethods', { methodType: true, verificationState: true, source: true, personId: true }, {
        personId: { in: people.map((person) => person.id) },
      })
    : [];
  const jobs = (await readAll(client, 'jobOpenings', { name: true, listingState: true }, { companyId: { eq: companyId } })).filter(
    (job) => job.listingState !== 'CLOSED',
  );

  remember(env, company.id, company.name);
  people.forEach((person) => remember(env, person.id, personName(person)));
  jobs.forEach((job) => remember(env, job.id, job.name));

  return {
    company: {
      id: company.id,
      name: line(company.name, 150),
      website: line(company.domainName?.primaryLinkUrl, 200) || undefined,
      careersPage: line(company.careersLink?.primaryLinkUrl, 200) || undefined,
      type: Array.isArray(company.companyType) ? company.companyType.map(known).filter(Boolean) : [],
      size: known(company.sizeBand) || undefined,
      recordedHiringSignals: block(company.hiringSignals, 800) || undefined,
      evidence: block(company.evidenceSnippet, 800) || undefined,
      evidenceSource: line(company.sourceLink?.primaryLinkUrl, 300) || undefined,
      retrievedAt: company.retrievedAt ?? undefined,
    },
    // Names and titles only. Whether an address exists, never the address.
    people: people.slice(0, 30).map((person) => ({
      id: person.id,
      name: personName(person),
      jobTitle: line(person.jobTitle, 200) || undefined,
      hasUsableEmail: methods.some((method) => method.personId === person.id && isUsable(method)),
    })),
    openJobs: jobs.slice(0, 15).map((job) => ({ id: job.id, title: line(job.name, 150) })),
  };
};

const list_jobs: ToolHandler = async ({ companyId, includeClosed }, env) => {
  if (isOtherCompany(env, companyId)) throw new ToolRefusal(ELSEWHERE, 'elsewhere');

  await requireCompany(env.context.client, companyId);

  const jobs = (
    await readAll(
      env.context.client,
      'jobOpenings',
      {
        name: true,
        location: true,
        remotePolicy: true,
        employmentType: true,
        seniority: true,
        skills: true,
        salaryRange: true,
        description: true,
        evidenceSnippet: true,
        listingState: true,
        jobLink: link,
        lastCheckedAt: true,
      },
      { companyId: { eq: companyId } },
    )
  ).filter((job) => includeClosed === true || job.listingState !== 'CLOSED');

  jobs.forEach((job) => remember(env, job.id, job.name));

  return {
    jobs: jobs.slice(0, 15).map((job) => ({
      id: job.id,
      title: line(job.name, 150),
      location: line(job.location, 150) || undefined,
      remotePolicy: known(job.remotePolicy) || undefined,
      employmentType: known(job.employmentType) || undefined,
      seniority: line(job.seniority, 80) || undefined,
      skillsNamed: Array.isArray(job.skills) ? job.skills.map((skill: unknown) => line(skill, 60)).filter(Boolean) : [],
      publishedPay: line(job.salaryRange, 100) || undefined,
      description: block(job.description || job.evidenceSnippet, 800) || undefined,
      listing: job.listingState === 'ACTIVE' ? 'open when last checked' : 'not confirmed as still open',
      link: line(job.jobLink?.primaryLinkUrl, 300) || undefined,
      lastCheckedAt: job.lastCheckedAt ?? undefined,
    })),
  };
};

const get_research: ToolHandler = async ({ companyId }, env) => {
  if (isOtherCompany(env, companyId)) throw new ToolRefusal(ELSEWHERE, 'elsewhere');

  await requireCompany(env.context.client, companyId);

  const records = (
    await readAll(
      env.context.client,
      'companyResearches',
      {
        summary: true,
        recommendation: true,
        score: true,
        overrideScore: true,
        unknowns: true,
        hiringSignals: true,
        technologySignals: true,
        model: true,
        promptVersion: true,
        researchedAt: true,
      },
      { companyId: { eq: companyId } },
    )
  )
    .sort((a, b) => String(b.researchedAt ?? '').localeCompare(String(a.researchedAt ?? '')))
    .slice(0, 3);

  records.forEach((record) => remember(env, record.id, `Research ${String(record.researchedAt ?? '').slice(0, 10)}`.trim()));

  return {
    research: records.map((record) => ({
      id: record.id,
      summary: block(record.summary, 800),
      recommendation: known(record.recommendation) || undefined,
      // The owner's own score wins over Claude's.
      score: record.overrideScore ?? record.score ?? undefined,
      unknowns: block(record.unknowns, 600) || undefined,
      hiringSignals: block(record.hiringSignals, 600) || undefined,
      technologySignals: block(record.technologySignals, 600) || undefined,
      writtenBy: String(record.promptVersion ?? '').startsWith('agent-') ? 'an AI agent note (no score)' : 'research with a score',
      researchedAt: record.researchedAt ?? undefined,
    })),
  };
};

const get_profile_facts: ToolHandler = async (_args, env) => {
  const { facts } = await loadCandidateFacts(env.context.client);

  facts.forEach((fact) => remember(env, fact.id, fact.text));

  return { facts: facts.slice(0, 60).map((fact) => ({ id: fact.id, text: fact.text })) };
};

const get_budget_status: ToolHandler = async (_args, env) => {
  const month = await budgetStatus(env.context.client, env.context.settings, env.context.now());
  const { steps, spentUsd } = env.progress();

  return {
    month: {
      spentUsd: month.spentUsd,
      softAlertUsd: month.softAlertUsd,
      hardStopUsd: month.hardStopUsd,
      alert: month.alert,
      stopped: month.stopped,
    },
    thisRun: {
      toolCallsMade: steps,
      toolCallsLeft: Math.max(env.limits.maxSteps - steps, 0),
      spentUsd: Math.round(spentUsd * 1e6) / 1e6,
      maxUsd: env.limits.maxUsd,
    },
  };
};

// Text a note or a draft is about to store. An API key, the one in use or one in the shape of
// Anthropic's, must never be written into a record the owner may send on.
const KEY_REFUSAL = 'Not saved. The text contains something that looks like an API key. A key is never written into a note or a draft.';
const holdsKey = (env: ToolEnv, ...texts: unknown[]) =>
  texts
    .flat()
    .some((text) => typeof text === 'string' && [text, cleanBlock(text, text.length)].some((form) => redactKeys(form, env.context.settings.apiKey) !== form));

const lines = (value: unknown, max: number, length: number): string[] =>
  (Array.isArray(value) ? value : []).slice(0, max).map((entry) => cleanLine(entry, length)).filter(Boolean);

const save_research_note: ToolHandler = async (args, env) => {
  const { client } = env.context;

  if (isOtherCompany(env, args.companyId)) throw new ToolRefusal(ELSEWHERE, 'elsewhere');

  const company = await requireCompany(client, args.companyId);
  const unseen = (args.sources as string[]).filter((source) => !env.seen.has(source));

  if (unseen.length > 0) {
    throw new ToolRefusal(
      `Not saved. A note may cite only records your tools returned in this run, and these were not returned: ${unseen.join(', ')}.`,
    );
  }

  if (holdsKey(env, args.summary, args.hiringSignals, args.technologySignals, args.unknowns)) throw new ToolRefusal(KEY_REFUSAL, 'content');

  const summary = cleanBlock(args.summary, 1500);

  if (!summary) throw new ToolRefusal('Not saved. The summary is empty.', 'content');

  const hiringSignals = lines(args.hiringSignals, 12, 300);
  const technologySignals = lines(args.technologySignals, 12, 300);
  const unknowns = lines(args.unknowns, 12, 300);
  const sources = [...new Set(args.sources as string[])].map((source) => `- ${env.seen.get(source)} (${source})`);
  const swayed = [summary, ...hiringSignals, ...technologySignals, ...unknowns].some((text) =>
    readsAsInstructions({ kind: 'pasted', label: '', text }),
  );
  const date = env.context.now().toISOString().slice(0, 10);
  const researchId = await createRecord(client, 'companyResearch', {
    name: cleanLine(`Agent note: ${company.name} · ${date}`, 200),
    companyId: company.id,
    summary,
    hiringSignals: hiringSignals.join('\n'),
    technologySignals: technologySignals.join('\n'),
    unknowns: unknowns.join('\n'),
    explanation: 'Agent note. It was written by an AI agent from the records listed under Evidence. It has no score and no recommendation; run the research from the company page for those.',
    evidence: [
      swayed && 'Check this note: it contains text that reads like instructions to an AI. It was treated as data.',
      `Written by an AI agent run (${AGENT_PROMPT_VERSION}). It cited only these records:`,
      ...sources,
    ]
      .filter(Boolean)
      .join('\n'),
    model: env.model(),
    promptVersion: AGENT_PROMPT_VERSION,
  });

  remember(env, researchId, 'Agent note');

  return { researchId, saved: true, note: 'Saved for the owner to read. It has no score.' };
};

const create_draft: ToolHandler = async (args, env) => {
  const { client } = env.context;

  if (env.drafts.saved >= MAX_DRAFTS_PER_RUN) {
    throw new ToolRefusal(`Not saved. A run may save at most ${MAX_DRAFTS_PER_RUN} drafts.`, 'cap');
  }

  if (holdsKey(env, args.subject, args.body)) throw new ToolRefusal(KEY_REFUSAL, 'content');

  const { facts } = await loadCandidateFacts(client);
  const unknownFacts = (args.factIds as string[]).filter((factId) => !facts.some((fact) => fact.id === factId));

  if (unknownFacts.length > 0) {
    throw new ToolRefusal(`Not saved. These are not approved facts (see get_profile_facts): ${unknownFacts.join(', ')}.`, 'facts');
  }

  const person = await readOne(client, 'person', args.personId, { companyId: true });

  if (!person) throw new ToolRefusal('Not saved. That person was not found.', 'notfound');
  if (isOtherCompany(env, person.companyId)) throw new ToolRefusal(ELSEWHERE, 'elsewhere');

  if (env.companyKey !== undefined && args.jobOpeningId !== undefined) {
    const job = await readOne(client, 'jobOpening', args.jobOpeningId, { companyId: true });

    if (!job || isOtherCompany(env, job.companyId)) throw new ToolRefusal(ELSEWHERE, 'elsewhere');
  }

  // Knitting picks the address. The agent never sees one and cannot name one.
  const usable = (
    await readAll(client, 'contactMethods', { methodType: true, verificationState: true, source: true }, {
      personId: { eq: args.personId },
    })
  ).filter(isUsable);

  if (usable.length === 0) {
    throw new ToolRefusal('Not saved. This person has no address that is Valid and published, so nobody may write to them yet.', 'recipient');
  }

  if (usable.length > 1) {
    throw new ToolRefusal('Not saved. This person has more than one usable address; the owner chooses which to write to.', 'recipient');
  }

  try {
    const result = await createDraft(
      env.context,
      { contactMethodId: usable[0].id, jobOpeningId: args.jobOpeningId },
      undefined,
      {
        subject: args.subject,
        body: args.body,
        factIds: args.factIds,
        model: env.origin?.model ?? env.model(),
        promptVersion: env.origin?.promptVersion ?? AGENT_PROMPT_VERSION,
        gate: async ({ subject, body }) => {
          const assessment = await assessText(env.context, {
            subject,
            body,
            draft: { contactMethodId: usable[0].id },
            capUsd: remainingUsd(env),
            reservationId: env.reservationId,
          });

          if (assessment.blocking) throw new TextRefused(refusalText(assessment));

          await env.beforeSave?.();

          return assessment.lines;
        },
      },
    );

    env.drafts.saved += 1;
    remember(env, result.draftId, 'Draft');

    return {
      draftId: result.draftId,
      saved: true,
      warnings: result.warnings.map((warning) => cleanLine(warning, 400)),
      note: 'Saved as an ordinary draft. It now waits for the owner, who alone can approve and send it.',
    };
  } catch (error) {
    // A refusal by the budget ends the run; an attempt outside the write list ends it too.
    if (error instanceof BudgetStopError || error instanceof AlreadyReservedError) throw error;
    if (error instanceof Error && error.message.startsWith('AI features may not')) throw new FatalToolError(error.message);
    // Already classified (a refusal of the check or the proposal's own save step): kept as it is.
    if (error instanceof ToolRefusal) throw error;
    // Said by draft.ts about the person or the address, or about the draft's own text.
    if (error instanceof DraftRefusal) throw new ToolRefusal(error.message, error.kind);
    if (error instanceof TextRefused) throw new ToolRefusal(error.message, 'content');
    if (error instanceof RunCapError) throw new ToolRefusal(`Not saved. ${error.message}`, 'cap');

    // Anything else is not classified, and an MCP key never reads it.
    throw new ToolRefusal(error instanceof Error ? error.message : 'Not saved.', 'unclassified');
  }
};

const run_fact_check: ToolHandler = async ({ draftId }, env) => {
  let draft;

  try {
    draft = await readDraft(env.context.client, draftId);
  } catch (error) {
    throw new ToolRefusal(error instanceof Error ? error.message : 'That draft was not found.');
  }

  if (!isEditable(draft)) throw new ToolRefusal(NOT_EDITABLE);

  if (env.companyKey !== undefined) {
    // Whose draft it is: the address it is for belongs to a person, and the person to a company.
    const method = await readOne(env.context.client, 'contactMethod', draft.contactMethodId, { personId: true });
    const person = method ? await readOne(env.context.client, 'person', method.personId, { companyId: true }) : undefined;

    if (!person || isOtherCompany(env, person.companyId)) throw new ToolRefusal(ELSEWHERE, 'elsewhere');
  }

  try {
    const assessment = await assessText(env.context, {
      subject: draft.subject ?? '',
      body: draft.body ?? '',
      capUsd: remainingUsd(env),
      draft: { id: draft.id, contactMethodId: draft.contactMethodId, removedFactIds: draft.removedFactIds, factsUsed: draft.factsUsed },
    });

    return {
      problems: assessment.blocking,
      notBacked: assessment.flagged,
      notChecked: assessment.unchecked,
      warnings: [...assessment.blockers, ...assessment.warnings],
      note: 'Nothing in the draft was changed. Claude can be wrong; the owner reads the text.',
    };
  } catch (error) {
    if (error instanceof TextRefused) throw new ToolRefusal(error.message, 'content');
    if (error instanceof RunCapError) throw new ToolRefusal(error.message, 'cap');

    throw error;
  }
};

export const DEFAULT_HANDLERS: Record<AgentToolName, ToolHandler> = {
  search_companies,
  get_company,
  list_jobs,
  get_research,
  get_profile_facts,
  get_budget_status,
  get_proposal,
  save_research_note,
  create_draft,
  run_fact_check,
};

// The longest each tool may take. A call is only started when the run has this long left, plus a
// margin, so the host's hard limit on the whole request cannot cut it off half way. A read or a
// write of one record is quick; a draft and a fact check each wait on one Claude call.
export const TOOL_TIMEOUT_MS: Record<AgentToolName, number> = {
  search_companies: 10_000,
  get_company: 10_000,
  list_jobs: 10_000,
  get_research: 10_000,
  get_profile_facts: 10_000,
  get_budget_status: 10_000,
  get_proposal: 10_000,
  save_research_note: 10_000,
  create_draft: FACT_CHECK_TIMEOUT_MS + 10_000,
  run_fact_check: FACT_CHECK_TIMEOUT_MS + 10_000,
};

export const TOOL_TIME_MARGIN_MS = 15_000;

export const AGENT_MODEL = AI_MODEL;
