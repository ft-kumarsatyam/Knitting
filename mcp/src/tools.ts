// What each tool does over MCP. Names, descriptions and argument schemas come from
// tool-definitions.ts, an exact copy of app/src/ai/agent/tool-definitions.ts (tools-v2).
//
// Where this server can do less than the in-app agent, MCP_NOTES says so in the description the
// model reads. Two limits follow from docs/AGENT_CONTRACT.md:
// - Its key cannot read contact method verification, so it cannot tell whether a person has a
//   Valid, published address: get_company says "unknown", and create_draft cannot pick one.
// - It has no Claude key and spends no money, so it decides nothing about a draft. create_draft
//   writes an agentProposal; the Knitting app checks that, once, with its own key and budget, by
//   the same code as its own agent, and either makes an ordinary draft for the owner or says why
//   not. get_proposal shows the answer. There is no second copy of the fact gate here, and no
//   word check is run in front of it: the app's answer is the only one.
import { MCP_MODEL } from './audit.ts';
import { budgetStatus } from './budget.ts';
import { type Config } from './config.ts';
import { type Crm, readSome } from './crm.ts';
import { type Fact, loadCandidateFacts } from './facts.ts';
import { redactSecrets } from './redact.ts';
import { cleanBlock, cleanLine } from './text.ts';
import { type AgentToolName, TOOL_SET_VERSION } from './tool-definitions.ts';
import { checkDraft } from './word-checks.ts';

// The tool was not carried out, for a reason the model can act on. Nothing was written.
export class RefusedError extends Error {}

export type ToolContext = {
  crm: Crm;
  config: Config;
  now: () => Date;
  // Ids that read tools returned in this run. A research note may cite only these.
  seenIds: ReadonlySet<string>;
  runId: string;
  stepsTaken: number;
};

export type ToolOutput = { data: unknown; summary: string };

type Handler = (args: Record<string, any>, context: ToolContext) => Promise<ToolOutput>;

export const MCP_NOTES: Partial<Record<AgentToolName, string>> = {
  get_company:
    'Over MCP: hasUsableEmail is always null (unknown), because this server\'s key cannot see whether an address is verified.',
  get_budget_status:
    'Over MCP: tool calls spend no Knitting AI money. The limits shown are the ones set for this MCP server.',
  save_research_note:
    'Over MCP: "sources" must be ids that the read tools returned since this MCP server started its current run.',
  create_draft:
    'Over MCP: this sends a proposal, not a draft. You get a proposalId and the state PENDING_CHECK. The Knitting app then checks the text itself, sentence by sentence, with its own Claude key and budget (this server has none), picks the one verified address (you never see it) and either makes an ordinary draft for the owner to review or rejects it with reasons. Call get_proposal with the proposalId to see which. At most 3 proposals per MCP session and a daily limit apply, and the app refuses text with an address or a key in it. If Knitting cannot write to the person for any reason about them or their address, you are told only that, in outline: the owner sees why in Knitting.',
  get_proposal:
    'Over MCP: shows only proposals made in this MCP session, or for a company you have read in it. When Knitting refused because of something about the person or their address, the reason is only an outline ("Knitting cannot write to this person right now. The owner can see why in Knitting."): the detail is kept for the owner and this server cannot read it. Reasons about the text itself, a limit, "Stop all agents" or the budget are shown in full.',
  run_fact_check:
    'Over MCP: runs only the word checks and changes nothing; every sentence is reported as not checked. The sentence-by-sentence check is run by the Knitting app on a proposal: use create_draft, then get_proposal.',
};

const one = async (crm: Crm, list: string, type: string, id: string, fields: string) =>
  (await readSome(crm, list, `${type}FilterInput`, { id: { eq: id } }, fields, 1))[0];

const personName = (person: any) =>
  [person?.name?.firstName, person?.name?.lastName].map((part) => cleanLine(part, 80)).filter(Boolean).join(' ') ||
  'Name not recorded';

// A choice value as words, as the app shows it to the model; "UNKNOWN" means nothing is recorded.
const known = (value: unknown) => (typeof value === 'string' && value !== 'UNKNOWN' ? value.toLowerCase().replace(/_/g, ' ') : '');
const kinds = (value: unknown) => (Array.isArray(value) ? value.map(known).filter(Boolean) : known(value) ? [known(value)] : []);

const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;

const guardBudget = async (context: ToolContext) => {
  const status = await budgetStatus(context.crm, context.config, context.now());

  if (status.stopped) {
    throw new RefusedError(
      status.problem ??
        `The AI budget stop is reached ($${status.spentUsd.toFixed(2)} of $${status.hardStopUsd} this month). Nothing was saved.`,
    );
  }
};

const unapprovedSkillNames = (facts: Fact[], skillNames: { factId: string; name: string }[]) =>
  skillNames.filter((skill) => !facts.some((fact) => fact.id === skill.factId)).map((skill) => skill.name);

const listOf = (values: unknown, max: number) =>
  (Array.isArray(values) ? values : []).map((value) => cleanLine(value, 300)).filter(Boolean).slice(0, max).join('\n');

// The sentences the app's fact check would judge one by one (app/src/ai/fact-check.ts).
export const splitSentences = (subject: string, body: string): string[] =>
  [
    cleanLine(subject, 8000) && `Subject: ${cleanLine(subject, 8000)}`,
    ...body
      .split(/\r\n?|\n/)
      .flatMap((part) => part.split(/(?<=[.!?])\s+/))
      .map((sentence) => cleanLine(sentence, 8000)),
  ].filter(Boolean);

const NOT_CHECKED_HERE = 'The sentence-by-sentence fact check needs Claude in the Knitting app and did not run.';

export const HANDLERS: Record<AgentToolName, Handler> = {
  search_companies: async (args, { crm }) => {
    const query = cleanLine(args.query ?? '', 100);
    const companies = await readSome(
      crm,
      'companies',
      'CompanyFilterInput',
      query ? { name: { ilike: likePattern(query) } } : {},
      'name domainName { primaryLinkUrl } companyType sizeBand',
      args.limit ?? 10,
      '[{ name: AscNullsLast }]',
    );

    return {
      data: {
        companies: companies.map((company) => ({
          id: company.id,
          name: cleanLine(company.name, 150),
          website: cleanLine(company.domainName?.primaryLinkUrl, 200) || null,
          type: kinds(company.companyType),
          size: known(company.sizeBand) || null,
        })),
      },
      summary: `${companies.length} companies`,
    };
  },

  get_company: async (args, { crm }) => {
    const company = await one(
      crm,
      'companies',
      'Company',
      args.companyId,
      'name domainName { primaryLinkUrl } companyType sizeBand careersLink { primaryLinkUrl } hiringSignals evidenceSnippet sourceLink { primaryLinkUrl } retrievedAt',
    );

    if (!company) throw new RefusedError('That company was not found.');

    // Names and job titles only. Contact methods are not read at all.
    const people = await readSome(crm, 'people', 'PersonFilterInput', { companyId: { eq: company.id } }, 'name { firstName lastName } jobTitle', 30);
    const jobs = (
      await readSome(crm, 'jobOpenings', 'JobOpeningFilterInput', { companyId: { eq: company.id } }, 'name listingState', 100)
    ).filter((job) => job.listingState !== 'CLOSED');

    return {
      data: {
        company: {
          id: company.id,
          name: cleanLine(company.name, 150),
          website: cleanLine(company.domainName?.primaryLinkUrl, 200) || null,
          careersPage: cleanLine(company.careersLink?.primaryLinkUrl, 200) || null,
          type: kinds(company.companyType),
          size: known(company.sizeBand) || null,
          recordedHiringSignals: cleanBlock(company.hiringSignals, 800) || null,
          evidence: cleanBlock(company.evidenceSnippet, 800) || null,
          evidenceSource: cleanLine(company.sourceLink?.primaryLinkUrl, 300) || null,
          retrievedAt: company.retrievedAt ?? null,
        },
        people: people.map((person) => ({
          id: person.id,
          name: personName(person),
          jobTitle: cleanLine(person.jobTitle, 200) || null,
          hasUsableEmail: null,
        })),
        jobs: jobs.slice(0, 50).map((job) => ({ id: job.id, title: cleanLine(job.name, 200) })),
      },
      summary: `company with ${people.length} people and ${jobs.length} open jobs`,
    };
  },

  list_jobs: async (args, { crm }) => {
    const all = await readSome(
      crm,
      'jobOpenings',
      'JobOpeningFilterInput',
      { companyId: { eq: args.companyId } },
      'name location remotePolicy employmentType seniority listingState postedAt expiresAt jobLink { primaryLinkUrl } skills salaryRange description',
      100,
      '[{ postedAt: DescNullsLast }]',
    );
    const jobs = all.filter((job) => args.includeClosed === true || job.listingState !== 'CLOSED').slice(0, 25);

    return {
      data: {
        jobs: jobs.map((job) => ({
          id: job.id,
          title: cleanLine(job.name, 200),
          location: cleanLine(job.location, 150) || null,
          remotePolicy: known(job.remotePolicy) || null,
          employmentType: known(job.employmentType) || null,
          seniority: cleanLine(job.seniority, 80) || null,
          listingState: known(job.listingState) || null,
          postedAt: job.postedAt ?? null,
          expiresAt: job.expiresAt ?? null,
          link: cleanLine(job.jobLink?.primaryLinkUrl, 300) || null,
          skills: Array.isArray(job.skills) ? job.skills.map((skill: unknown) => cleanLine(skill, 60)).filter(Boolean).slice(0, 30) : [],
          publishedPay: cleanLine(job.salaryRange, 100) || null,
          description: cleanBlock(job.description, 1200) || null,
        })),
        leftOut: all.length - jobs.length,
      },
      summary: `${jobs.length} jobs`,
    };
  },

  get_research: async (args, { crm }) => {
    const records = await readSome(
      crm,
      'companyResearches',
      'CompanyResearchFilterInput',
      { companyId: { eq: args.companyId } },
      'name summary recommendation score overrideScore overrideReason explanation hiringSignals technologySignals unknowns evidence model researchedAt',
      3,
      '[{ researchedAt: DescNullsLast }]',
    );

    return {
      data: {
        research: records.map((record) => ({
          id: record.id,
          name: cleanLine(record.name, 200),
          researchedAt: record.researchedAt ?? null,
          summary: cleanBlock(record.summary, 1500) || null,
          recommendation: known(record.recommendation) || null,
          score: record.score ?? null,
          ownerScore: record.overrideScore ?? null,
          ownerReason: cleanLine(record.overrideReason, 300) || null,
          explanation: cleanBlock(record.explanation, 1200) || null,
          hiringSignals: cleanBlock(record.hiringSignals, 800) || null,
          technologySignals: cleanBlock(record.technologySignals, 800) || null,
          unknowns: cleanBlock(record.unknowns, 800) || null,
          evidence: cleanBlock(record.evidence, 1500) || null,
          writtenBy: cleanLine(record.model, 80) || null,
        })),
      },
      summary: `${records.length} research records`,
    };
  },

  get_profile_facts: async (_args, { crm }) => {
    const { facts } = await loadCandidateFacts(crm);

    return {
      data: {
        facts,
        rule: 'Only these facts may be stated about the job seeker. Anything not listed is unknown.',
      },
      summary: `${facts.length} approved facts`,
    };
  },

  get_budget_status: async (_args, { crm, config, now, stepsTaken }) => {
    const status = await budgetStatus(crm, config, now());

    return {
      data: {
        ...status,
        limitsFrom: 'the MCP server settings (KNITTING_AI_SOFT_ALERT_USD, KNITTING_AI_HARD_STOP_USD)',
        run: {
          stepsTaken,
          maxSteps: config.maxSteps,
          stepsLeft: Math.max(0, config.maxSteps - stepsTaken),
          costUsd: 0,
          dollarsLeft: null,
          note: 'Tool calls over MCP spend no Knitting AI money. Writing tools stop when the monthly stop is reached.',
        },
      },
      summary: `spent ${status.spentUsd} of ${status.hardStopUsd}${status.stopped ? ', stopped' : ''}`,
    };
  },

  save_research_note: async (args, context) => {
    const { crm, now, seenIds, runId } = context;

    await guardBudget(context);

    const company = await one(crm, 'companies', 'Company', args.companyId, 'name');

    if (!company) throw new RefusedError('Not saved. That company was not found.');

    const sources: string[] = [...new Set<string>(args.sources)];
    const unseen = sources.filter((id) => !seenIds.has(id));

    if (unseen.length > 0) {
      throw new RefusedError(
        `Not saved. These sources were not returned by a read tool in this run: ${unseen.slice(0, 5).join(', ')}. Cite only ids you read.`,
      );
    }

    const at = now().toISOString();
    const researchId = await crm.create('createCompanyResearch', {
      name: cleanLine(`${cleanLine(company.name, 120)} · agent note · ${at.slice(0, 10)}`, 200),
      companyId: company.id,
      summary: cleanBlock(args.summary, 1500),
      hiringSignals: listOf(args.hiringSignals, 12),
      technologySignals: listOf(args.technologySignals, 12),
      unknowns: listOf(args.unknowns, 12),
      evidence: [
        `Written by an AI agent through the Knitting MCP server (run ${runId}, ${TOOL_SET_VERSION}). It has no score and no recommendation. It cited only these records:`,
        ...sources.map((id) => `- ${id}`),
      ].join('\n'),
      model: MCP_MODEL,
      promptVersion: TOOL_SET_VERSION,
    });

    return { data: { researchId, saved: true, note: 'Saved for the owner to read. It has no score.' }, summary: `research note ${researchId}` };
  },

  // Writes a proposal and nothing else (see the top of this file). It never reads a contact method
  // and never runs a check of its own: the Knitting app decides, with its own key and budget.
  create_draft: async (args, { crm, config, runId }) => {
    const candidate = await loadCandidateFacts(crm);
    const unknownFacts = (args.factIds as string[]).filter((id) => !candidate.facts.some((fact) => fact.id === id));

    if (unknownFacts.length > 0) {
      throw new RefusedError(`Not sent. These are not approved facts (see get_profile_facts): ${unknownFacts.slice(0, 5).join(', ')}.`);
    }

    const person = await one(crm, 'people', 'Person', args.personId, 'companyId');

    if (!person) throw new RefusedError('Not sent. That person was not found.');
    if (!person.companyId) throw new RefusedError('Not sent. That person is not recorded at a company.');

    if (args.jobOpeningId) {
      const job = await one(crm, 'jobOpenings', 'JobOpening', args.jobOpeningId, 'companyId');

      if (!job || job.companyId !== person.companyId) throw new RefusedError('Not sent. That job is not recorded at this person\'s company.');
    }

    // A key is never written into a record, not even one the app will reject.
    const subject = cleanLine(args.subject, 300);
    const body = cleanBlock(args.body, 6000);

    if ([subject, body, String(args.subject), String(args.body)].some((text) => redactSecrets(text, [config.apiKey]) !== text)) {
      throw new RefusedError('Not sent. The text contains something that looks like an API key. A key is never written into a proposal.');
    }

    const proposalId = await crm.create('createAgentProposal', {
      name: cleanLine(`Proposal: ${subject}`, 200),
      subject,
      body,
      evidenceIds: [...new Set<string>(args.factIds)].join(','),
      ...(args.jobOpeningId ? { jobOpeningId: args.jobOpeningId } : {}),
      source: 'MCP',
      runId,
      personId: args.personId,
      companyId: person.companyId,
    });

    return {
      data: {
        proposalId,
        state: 'PENDING_CHECK',
        note: 'Over MCP: this is a proposal, not a draft. Knitting checks it with its own key and either makes an ordinary draft for the owner or rejects it with reasons. Nothing is sent without the owner. Call get_proposal with this proposalId to see the result.',
      },
      summary: `proposal ${proposalId}`,
    };
  },

  get_proposal: async (args, { crm, runId, seenIds }) => {
    const proposal = await one(crm, 'agentProposals', 'AgentProposal', args.proposalId, 'state reasons draftId runId companyId');
    const sameRun = typeof proposal?.runId === 'string' && proposal.runId === runId;
    const sameCompany = typeof proposal?.companyId === 'string' && seenIds.has(proposal.companyId);

    // One answer for "not there" and "not yours", so a guessed id shows nothing.
    if (!proposal || (!sameRun && !sameCompany)) throw new RefusedError('That proposal was not found for this run or company.');

    const state = typeof proposal.state === 'string' ? proposal.state : 'PENDING_CHECK';

    return {
      data: {
        proposalId: proposal.id,
        state,
        reasons: cleanBlock(proposal.reasons, 1500) || null,
        draftId: typeof proposal.draftId === 'string' && proposal.draftId ? proposal.draftId : null,
        note: 'A promoted draft is an ordinary draft. It waits for the owner, who alone can approve and send it.',
      },
      summary: `proposal ${state}`,
    };
  },

  run_fact_check: async (args, { crm, config }) => {
    const draft = await one(crm, 'outreachMessages', 'OutreachMessage', args.draftId, 'subject body');

    if (!draft) throw new RefusedError('That draft was not found.');

    // A key in the text is taken out before the text is cut into sentences: a sentence break inside
    // the key would otherwise leave pieces no later redaction can match.
    const subject = redactSecrets(String(draft.subject ?? ''), [config.apiKey]);
    const body = redactSecrets(String(draft.body ?? ''), [config.apiKey]);
    const candidate = await loadCandidateFacts(crm);
    const checks = checkDraft({
      subject,
      body,
      facts: candidate.facts,
      evidence: [],
      unapprovedSkills: unapprovedSkillNames(candidate.facts, candidate.skillNames),
    });

    return {
      data: {
        draftId: draft.id,
        problems: checks.blockers.length > 0,
        notBacked: [],
        notChecked: splitSentences(subject, body).map((sentence) => `${cleanLine(sentence, 300)} · ${NOT_CHECKED_HERE}`).slice(0, 60),
        warnings: [...checks.blockers, ...checks.warnings],
        note: 'Nothing in the draft was changed. Only the word checks ran; an empty list does not mean the text is backed.',
      },
      summary: `word checks: ${checks.blockers.length} blockers, ${checks.warnings.length} warnings`,
    };
  },
};
