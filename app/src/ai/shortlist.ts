// The morning shortlist: pick new jobs, rank them, then research, draft and fact-check the best
// few. It works one step at a time so no request runs too long, and it only ever leaves drafts.
import { newestResearch } from 'src/ai/agent-note';
import { BudgetStopError, budgetStatus } from 'src/ai/budget';
import { TRIAGE_MODEL } from 'src/ai/cost';
import { guardAiClient, readAll, readOne } from 'src/ai/crm';
import { createDraft, isEditable, prepareDraft, recordId } from 'src/ai/draft';
import { line, readsAsInstructions } from 'src/ai/evidence';
import { loadCandidateFacts } from 'src/ai/facts';
import { checkFacts } from 'src/ai/fact-check';
import { buildUserMessage, TRIAGE_PROMPT_VERSION, TRIAGE_SCHEMA, TRIAGE_SYSTEM } from 'src/ai/prompts';
import { runResearch } from 'src/ai/research';
import { type AiContext, requireAi, runTask } from 'src/ai/run-task';
import { readAiSettings } from 'src/ai/settings';
import { type ShortlistSettings, MAX_SHORTLIST_SIZE, readShortlistSettings } from 'src/ai/shortlist-settings';
import { type AiDependencies } from 'src/ai/handle-request';
import { createRecord, updateRecord } from 'src/discovery/crm';
import { cleanLine } from 'src/discovery/text';
import { scoreCompanyPriority } from 'src/ai/scoring/company-priority';
import { scoreJobFit } from 'src/ai/scoring/job-fit';
import { loadScoringCandidate } from 'src/ai/scoring/load';
import { type Candidate as ScoringCandidate, type JobRecord, type Score } from 'src/ai/scoring/types';

const NEW_WITHIN_DAYS = 7;
const MAX_RANKED = 25;
// Looking up recipients costs several reads each, so only this many companies are considered.
const MAX_LOOKED_AT = 40;
// Longer than one step can take.
const STEP_LOCK_MS = 5 * 60 * 1000;
// A scheduled run starts no step it might not have time to finish.
export const finishedNote = (drafts: number) =>
  `Finished: ${drafts} ${drafts === 1 ? 'draft' : 'drafts'} waiting for your review.`;

export const SCHEDULE_WORK_MS = 6 * 60 * 1000;

export type ShortlistItem = {
  companyId: string;
  company: string;
  jobOpeningId?: string;
  job?: string;
  contactMethodId: string;
  personId: string;
  contact: string;
  // The model's 0-100 fit. Only breaks a tie between companies the rules score alike.
  fit?: number;
  // The rules' 0-100 score for this company and why (scoring/company-priority.ts, scoring/job-fit.ts).
  rules?: number;
  why?: string;
  step: 'RESEARCH' | 'DRAFT' | 'CHECK' | 'DONE';
  outcome?: 'DRAFTED' | 'SKIPPED' | 'FAILED';
  note?: string;
  score?: number;
  draftId?: string;
};

export type ShortlistRun = {
  id: string;
  state: 'RUNNING' | 'DONE' | 'STOPPED';
  startedBy: 'YOU' | 'SCHEDULE';
  requestedCount: number;
  items: ShortlistItem[];
  costUsd: number;
  note: string;
  // What was looked at and left out.
  remarks: string[];
  startedAt: string;
  stepStartedAt?: string;
};

const RUN_FIELDS = {
  state: true,
  startedBy: true,
  requestedCount: true,
  items: true,
  costUsd: true,
  note: true,
  startedAt: true,
  stepStartedAt: true,
};

const ANY = { or: [{ deletedAt: { is: 'NULL' } }, { deletedAt: { is: 'NOT_NULL' } }] };

const toRun = (record: any): ShortlistRun => {
  let stored: { items?: ShortlistItem[]; remarks?: string[] } = {};

  try {
    stored = JSON.parse(record.items || '{}');
  } catch {
    // A record edited by hand is shown without its list, and not worked on.
  }

  return {
    id: record.id,
    state: record.state,
    startedBy: record.startedBy,
    requestedCount: record.requestedCount ?? 0,
    items: stored.items ?? [],
    remarks: stored.remarks ?? [],
    costUsd: Number(record.costUsd) || 0,
    note: record.note ?? '',
    startedAt: record.startedAt,
    stepStartedAt: record.stepStartedAt ?? undefined,
  };
};

const runsEver = (context: AiContext) => readAll(context.client, 'shortlistRuns', RUN_FIELDS, ANY);

const readRun = async (context: AiContext, id: string): Promise<ShortlistRun> => {
  const [record] = await readAll(context.client, 'shortlistRuns', RUN_FIELDS, { id: { eq: id } });

  if (!record) throw new Error('That shortlist run was not found.');

  return toRun(record);
};

export const latestRun = async (context: AiContext): Promise<ShortlistRun | undefined> => {
  const records = await readAll(context.client, 'shortlistRuns', RUN_FIELDS);

  return records.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))).map(toRun)[0];
};

const OUTCOME_WORDS = { DRAFTED: 'Draft waiting for review', SKIPPED: 'Skipped', FAILED: 'Failed' };

const report = (run: ShortlistRun) =>
  [
    run.note,
    ...run.items.map(
      (item) =>
        `- ${item.company}${item.job ? ` · ${item.job}` : ''} · ${item.contact}: ${item.outcome ? OUTCOME_WORDS[item.outcome] : 'not finished'}${item.note ? ` (${item.note})` : ''}${item.why ? ` [${item.why}]` : ''}`,
    ),
    ...run.remarks.map((remark) => `- ${remark}`),
    `Estimated cost: $${run.costUsd.toFixed(4)}`,
  ]
    .filter(Boolean)
    .join('\n');

const save = async (context: AiContext, run: ShortlistRun) =>
  updateRecord(context.client, 'shortlistRun', run.id, {
    state: run.state,
    requestedCount: run.requestedCount,
    draftCount: run.items.filter((item) => item.draftId).length,
    costUsd: Math.round(run.costUsd * 1_000_000) / 1_000_000,
    items: JSON.stringify({ items: run.items, remarks: run.remarks }),
    report: report(run),
    note: run.note,
    stepStartedAt: run.stepStartedAt ?? null,
    ...(run.state === 'RUNNING' ? {} : { finishedAt: context.now().toISOString() }),
  });

const RECRUITING = /recruit|talent|hiring|people|engineering manager|head of|cto|founder|engineer/i;

type Candidate = Omit<ShortlistItem, 'step'> & { newest: string; text: string; suspicious: boolean };

// Companies whose rule scores fall in the same band of this many points are put in order by the model.
export const RULE_BAND = 10;

// Scoring time grows with the text and skills it is given, and this runs for every candidate in a
// scheduled function, so each is cut to a size nobody's real job post reaches.
const MAX_SCORED_JOBS = 10;
const MAX_SCORED_SKILLS = 30;
const MAX_SCORED_TEXT = 5000;

const text = (value: unknown, length: number) => (typeof value === 'string' ? value.slice(0, length) : null);

// A job record as the rules read it. Anything of the wrong type is dropped here, one field at a time,
// so one odd record cannot spoil the whole company's score.
const asJob = (job: any): JobRecord => ({
  name: text(job?.name, 300),
  description: text(job?.description, MAX_SCORED_TEXT),
  skills: Array.isArray(job?.skills)
    ? job.skills.filter((skill: unknown): skill is string => typeof skill === 'string').slice(0, MAX_SCORED_SKILLS).map((skill: string) => skill.slice(0, 60))
    : null,
  seniority: text(job?.seniority, 100),
  location: text(job?.location, 300),
  remotePolicy: text(job?.remotePolicy, 30),
  listingState: text(job?.listingState, 30),
});

const attempt = <T>(run: () => T): T | undefined => {
  try {
    return run();
  } catch {
    return undefined;
  }
};

const best = (scores: Score[]) => scores.reduce((top, score) => (score.score > top.score ? score : top), scores[0]);

// What the rules say about one company: its priority score and its best job's fit, each 0 to 100
// with unknown counting as nothing, and the points that made them. Never throws: a score that cannot
// be worked out must not stop a shortlist, so it says so and counts as 0.
export const rulesFor = (
  scoring: ScoringCandidate,
  jobs: any[],
  contacts: Parameters<typeof scoreCompanyPriority>[1]['contacts'],
  now: Date,
): { rules: number; why: string } => {
  try {
    const records = (Array.isArray(jobs) ? jobs : []).slice(0, MAX_SCORED_JOBS).map(asJob);
    const priority = scoreCompanyPriority(scoring, { jobs: records, contacts }, now);
    // A job that cannot be scored is left out of the best, not counted against the company.
    const fits = records.flatMap((job) => attempt(() => scoreJobFit(scoring, job)) ?? []);
    const fit = fits.length ? best(fits) : undefined;
    const rules = Math.round((priority.score + (fit?.score ?? 0)) / 2);
    const earned = [...priority.components, ...(fit?.components ?? [])]
      .filter((part) => part.points > 0)
      .map((part) => `${part.label} ${part.points}/${part.max}`);

    return {
      rules,
      why: cleanLine(
        `Rules ${rules}/100 (company ${priority.score}, best job fit ${fit?.score ?? 0}). ${earned.length ? `Earned: ${earned.join('; ')}.` : 'Nothing known earned a point.'}`,
        400,
      ),
    };
  } catch {
    return { rules: 0, why: 'The rules could not score this company, so it counts as 0.' };
  }
};

// Highest rules band first; the model's fit settles the order inside a band; then the rules score,
// then the order given. A post that gives orders goes last whatever it scored.
export const byRules = <T extends { rules?: number; fit?: number; suspicious: boolean }>(entries: T[]): T[] =>
  entries
    .map((entry, at) => ({ entry, at }))
    .sort(
      (a, b) =>
        Number(a.entry.suspicious) - Number(b.entry.suspicious) ||
        Math.floor((b.entry.rules ?? 0) / RULE_BAND) - Math.floor((a.entry.rules ?? 0) / RULE_BAND) ||
        (b.entry.fit ?? 0) - (a.entry.fit ?? 0) ||
        (b.entry.rules ?? 0) - (a.entry.rules ?? 0) ||
        a.at - b.at,
    )
    .map(({ entry }) => entry);

// New companies and jobs that could be written to. Reads only: nothing here costs anything.
export const findCandidates = async (context: AiContext) => {
  const { client } = context;
  const since = new Date(context.now().getTime() - NEW_WITHIN_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const jobs = (
    await readAll(client, 'jobOpenings', {
      name: true,
      companyId: true,
      listingState: true,
      applicationStatus: true,
      description: true,
      location: true,
      skills: true,
      seniority: true,
      remotePolicy: true,
      firstSeenAt: true,
      createdAt: true,
    })
  ).filter(
    (job) => job.companyId && job.listingState !== 'CLOSED' && (job.applicationStatus ?? 'NOT_APPLIED') === 'NOT_APPLIED',
  );
  const companies = await readAll(client, 'companies', { name: true, createdAt: true });
  const dated = companies
    .map((company) => {
      const open = jobs.filter((job) => job.companyId === company.id);
      const newJobs = open.filter((job) => String(job.firstSeenAt ?? job.createdAt ?? '') >= since);
      const dates = [...newJobs.map((job) => String(job.firstSeenAt ?? job.createdAt)), String(company.createdAt ?? '')];

      return { company, jobs: newJobs.length ? newJobs : open, newest: dates.sort().reverse()[0] };
    })
    .filter((entry) => entry.newest >= since)
    .sort((a, b) => b.newest.localeCompare(a.newest));
  const candidates: Candidate[] = [];
  const noContact: string[] = [];
  // A profile that cannot be read leaves the profile-based points at 0 rather than stopping the shortlist.
  const scoring = await loadScoringCandidate(client).catch((): ScoringCandidate => ({ profiles: [], skills: [], work: [] }));

  for (const { company, jobs: open, newest } of dated) {
    if (candidates.length >= MAX_LOOKED_AT) break;

    const entries = await readAll(client, 'campaignContacts', { stage: true }, { companyId: { eq: company.id } });

    // Anything already further than research is the owner's to continue.
    if (entries.some((entry) => !['RESEARCHING', 'READY_TO_DRAFT'].includes(entry.stage ?? 'RESEARCHING'))) continue;

    const people = await readAll(client, 'people', { name: { firstName: true, lastName: true }, jobTitle: true, contactStatus: true }, {
      companyId: { eq: company.id },
    });
    const methods = people.length
      ? await readAll(client, 'contactMethods', { personId: true, name: true, methodType: true, verificationState: true, source: true }, {
          personId: { in: people.map((person) => person.id) },
        })
      : [];
    // One draft or email to anyone there, even a deleted one, means the company has been handled.
    const written = methods.length
      ? await readAll(client, 'outreachMessages', { subject: true }, {
          and: [{ contactMethodId: { in: methods.map((method) => method.id) } }, ANY],
        })
      : [];

    if (written.length > 0) continue;

    const research = newestResearch(
      await readAll(client, 'companyResearches', { recommendation: true, researchedAt: true, promptVersion: true }, { companyId: { eq: company.id } }),
    );

    if (research?.recommendation === 'SKIP' && String(research.researchedAt ?? '') >= newest) continue;

    const title = (method: any) => String(people.find((person) => person.id === method.personId)?.jobTitle ?? '');
    const reachable = methods
      .filter((method) => method.methodType !== 'PROFILE_LINK' && method.verificationState === 'VALID' && method.source !== 'PATTERN_GUESS')
      .sort((a, b) => Number(RECRUITING.test(title(b))) - Number(RECRUITING.test(title(a))));
    let chosen: any;

    // The same rules as drafting by hand: opt-out, bounce, do not contact and the rest.
    for (const method of reachable) {
      if (!(await prepareDraft(client, { contactMethodId: method.id })).blocker) {
        chosen = method;
        break;
      }
    }

    const name = line(company.name, 150);

    if (!chosen) {
      if (methods.length === 0) noContact.push(name);
      continue;
    }

    const person = people.find((entry) => entry.id === chosen.personId)!;
    const text = open
      .slice(0, 3)
      .map((job) => `${line(job.name, 150)}${job.location ? ` (${line(job.location, 80)})` : ''}: ${line(job.description, 400)}`)
      .join('\n');

    const { rules, why } = rulesFor(
      scoring,
      open,
      // Only a contact the shortlist could actually write to earns the points for having one.
      reachable.map((method) => {
        const owner = people.find((entry) => entry.id === method.personId);

        return {
          personName: [owner?.name?.firstName, owner?.name?.lastName].filter(Boolean).join(' '),
          jobTitle: owner?.jobTitle,
          contactStatus: owner?.contactStatus,
          address: method.name,
          methodType: method.methodType,
          source: method.source,
          verificationState: method.verificationState,
        };
      }),
      context.now(),
    );

    candidates.push({
      rules,
      why,
      companyId: company.id,
      company: name,
      jobOpeningId: open[0]?.id,
      job: open[0] ? line(open[0].name, 150) : undefined,
      contactMethodId: chosen.id,
      personId: chosen.personId,
      contact: line([person.name?.firstName, person.name?.lastName].filter(Boolean).join(' '), 150) || 'Name not recorded',
      newest,
      text,
      suspicious: readsAsInstructions({ kind: 'job', label: name, text }),
    });
  }

  return { candidates, noContact };
};

const rank = async (context: AiContext, candidates: Candidate[]) => {
  const { facts } = await loadCandidateFacts(context.client);
  const user = buildUserMessage(facts, [], {}, undefined, {
    companies: candidates.map((candidate, at) => ({ id: `C${at + 1}`, company: candidate.company, jobs: candidate.text })),
  });
  const { result } = await runTask(
    context,
    {
      type: 'TRIAGE',
      name: `Shortlist ranking of ${candidates.length} companies`,
      promptVersion: TRIAGE_PROMPT_VERSION,
      request: { system: TRIAGE_SYSTEM, user, schema: TRIAGE_SCHEMA, maxTokens: 8000, model: TRIAGE_MODEL },
    },
    (data: any) => {
      if (!Array.isArray(data?.ranking)) throw new Error('Claude’s answer could not be read.');

      return new Map<string, number>(
        data.ranking.flatMap((entry: any) =>
          Number.isFinite(entry?.fit) ? [[String(entry.id), Math.min(Math.max(Math.round(entry.fit), 0), 100)]] : [],
        ),
      );
    },
  );

  return byRules(candidates.map((candidate, at) => ({ ...candidate, fit: result.get(`C${at + 1}`) ?? 0 })));
};

const message = (error: unknown) => cleanLine(error instanceof Error ? error.message : 'Something went wrong.', 300);

const ALERT_NOTE = 'The monthly AI spend alert is reached, so the shortlist does not spend any more.';

// Drafts from earlier shortlist runs that the owner has not dealt with.
const waitingDrafts = async (context: AiContext, runs: ShortlistRun[]) => {
  const ids = runs.flatMap((run) => run.items.flatMap((item) => (item.draftId ? [item.draftId] : [])));

  if (ids.length === 0) return 0;

  const records = await readAll(context.client, 'outreachMessages', { senderStatus: true, sentAt: true }, { id: { in: ids } });

  return records.filter(isEditable).length;
};

const scheduledId = (now: Date) => recordId(`shortlist-scheduled:${new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10)}`);

export const startShortlist = async (
  context: AiContext,
  settings: ShortlistSettings,
  { count, startedBy = 'YOU' }: { count?: number; startedBy?: 'YOU' | 'SCHEDULE' },
): Promise<ShortlistRun> => {
  requireAi(context);
  if (settings.problem) throw new Error(settings.problem);

  const everything = await runsEver(context);

  if (everything.some((record) => record.state === 'RUNNING' && !record.deletedAt)) {
    throw new Error('A shortlist run is already going. Continue it or stop it first.');
  }
  if ((await budgetStatus(context.client, context.settings, context.now())).alert) throw new Error(ALERT_NOTE);

  const asked = Number.isInteger(count) && count! >= 1 ? count! : settings.size;
  const waiting = startedBy === 'SCHEDULE' ? await waitingDrafts(context, everything.map(toRun)) : 0;
  const size = Math.max(Math.min(asked, MAX_SHORTLIST_SIZE) - waiting, 0);
  const now = context.now();
  // Created before anything is spent: of two starts at once, only one can create this id.
  const id = await createRecord(context.client, 'shortlistRun', {
    id: startedBy === 'SCHEDULE' ? scheduledId(now) : recordId(`shortlist:${everything.length}`),
    name: `Shortlist ${now.toISOString().slice(0, 10)}`,
    state: 'RUNNING',
    startedBy,
    requestedCount: size,
    startedAt: now.toISOString(),
    // Locked while the companies are chosen.
    stepStartedAt: now.toISOString(),
  });
  const run: ShortlistRun = {
    id,
    state: 'RUNNING',
    startedBy,
    requestedCount: size,
    items: [],
    remarks: [],
    costUsd: 0,
    note: '',
    startedAt: now.toISOString(),
  };
  const finish = async (state: ShortlistRun['state'], note: string) => {
    Object.assign(run, { state, note });
    await save(context, run);

    return run;
  };

  if (size === 0) {
    return finish('DONE', `${waiting} shortlist drafts are still waiting for your review, so nothing new was drafted.`);
  }

  try {
    const { candidates, noContact } = await findCandidates(context);

    if (noContact.length) {
      run.remarks.push(`New companies with nobody to write to yet (add and verify a contact): ${noContact.slice(0, 10).join('; ')}.`);
    }
    if (candidates.length === 0) {
      return finish('DONE', `Nothing new in the last ${NEW_WITHIN_DAYS} days that can be drafted.`);
    }

    const counted: AiContext = { ...context, onCost: (usd) => (run.costUsd += usd) };
    // The rules look at every candidate for nothing, so they choose who the model is asked about.
    const byScore = byRules(candidates);
    const ordered = candidates.length > size ? await rank(counted, byScore.slice(0, MAX_RANKED)) : byScore;

    for (const candidate of ordered.filter((entry) => entry.suspicious)) {
      run.remarks.push(`The job text at ${candidate.company} reads like instructions to an AI. It was treated as data.`);
    }

    run.items = ordered.slice(0, size).map(({ newest: _newest, text: _text, suspicious: _suspicious, ...item }) => ({
      ...item,
      step: 'RESEARCH' as const,
    }));

    return finish('RUNNING', `Chose ${run.items.length} of ${candidates.length} new companies.`);
  } catch (error) {
    return finish('STOPPED', `Stopped before any research: ${message(error)}`);
  }
};

const runStep = async (context: AiContext, item: ShortlistItem) => {
  const done = (outcome: ShortlistItem['outcome'], note?: string) => Object.assign(item, { step: 'DONE', outcome, note });

  if (item.step === 'CHECK') {
    try {
      const check = await checkFacts(context, { draftId: item.draftId! });

      done('DRAFTED', check.summary);
    } catch (error) {
      done('DRAFTED', `Fact check did not run: ${message(error)}`);
      if (error instanceof BudgetStopError) throw error;
    }

    return;
  }

  // Looked at again before each paid step: an opt-out or a draft made by hand may be new.
  const prepared = await prepareDraft(context.client, { contactMethodId: item.contactMethodId });

  if (prepared.blocker || prepared.existingDraftId) {
    done('SKIPPED', prepared.blocker ?? 'There is already a draft to this address.');

    return;
  }

  if (item.step === 'RESEARCH') {
    const { researchId } = await runResearch(context, { companyId: item.companyId, personId: item.personId });
    const research = await readOne(context.client, 'companyResearch', researchId, { score: true, recommendation: true });

    item.score = research?.score ?? 0;
    if (research?.recommendation === 'SKIP') done('SKIPPED', `Research recommends skipping (score ${item.score}).`);
    else item.step = 'DRAFT';

    return;
  }

  const { draftId } = await createDraft(context, { contactMethodId: item.contactMethodId, jobOpeningId: item.jobOpeningId });

  item.draftId = draftId;
  item.step = 'CHECK';
};

export const stepShortlist = async (context: AiContext, runId: string): Promise<ShortlistRun> => {
  requireAi(context);

  const run = await readRun(context, runId);
  const now = context.now();

  if (run.state !== 'RUNNING') return run;
  if (run.stepStartedAt && now.getTime() - Date.parse(run.stepStartedAt) < STEP_LOCK_MS) {
    throw new Error('A step of this run is already going. Wait a moment.');
  }

  const item = run.items.find((entry) => entry.step !== 'DONE');

  if (item && (await budgetStatus(context.client, context.settings, now)).alert) {
    Object.assign(run, { state: 'STOPPED', note: ALERT_NOTE, stepStartedAt: undefined });
    await save(context, run);

    return run;
  }

  if (item) {
    await updateRecord(context.client, 'shortlistRun', run.id, { stepStartedAt: now.toISOString() });

    try {
      await runStep({ ...context, onCost: (usd) => (run.costUsd += usd) }, item);
    } catch (error) {
      if (error instanceof BudgetStopError) Object.assign(run, { state: 'STOPPED', note: message(error) });
      else Object.assign(item, { step: 'DONE', outcome: item.draftId ? 'DRAFTED' : 'FAILED', note: message(error) });
    }
  }

  run.stepStartedAt = undefined;
  // Stopped while this step was going: it stays stopped.
  const current = await readRun(context, run.id);

  if (current.state === 'STOPPED') Object.assign(run, { state: 'STOPPED', note: current.note });
  else if (run.state === 'RUNNING' && run.items.every((entry) => entry.step === 'DONE')) {
    run.state = 'DONE';
    run.note = finishedNote(run.items.filter((entry) => entry.draftId).length);
  }

  await save(context, run);

  return run;
};

export const stopShortlist = async (context: Pick<AiContext, 'client' | 'now'>, runId: string): Promise<ShortlistRun> => {
  const run = await readRun(context as AiContext, runId);

  if (run.state === 'RUNNING') {
    Object.assign(run, { state: 'STOPPED', note: 'Stopped by you.' });
    await save(context as AiContext, run);
  }

  return run;
};

// What the timer calls. While the schedule is off it reads and writes nothing.
export const runScheduledShortlist = async (
  dependencies: AiDependencies,
  elapsedMs: () => number,
): Promise<{ ran: boolean; reason?: string }> => {
  const shortlist = readShortlistSettings(dependencies.settings);
  const settings = readAiSettings(dependencies.settings);

  if (!shortlist.scheduled) return { ran: false, reason: 'off' };
  if (!settings.apiKey || settings.problem || shortlist.problem) return { ran: false, reason: 'not set up' };

  const context: AiContext = {
    client: guardAiClient(dependencies.client),
    settings,
    ai: dependencies.createAi(settings.apiKey),
    now: dependencies.now,
  };
  const [today] = await readAll(context.client, 'shortlistRuns', RUN_FIELDS, {
    and: [{ id: { eq: scheduledId(context.now()) } }, ANY],
  });
  let run: ShortlistRun;

  try {
    run = today ? toRun(today) : await startShortlist(context, shortlist, { startedBy: 'SCHEDULE' });

    while (run.state === 'RUNNING' && !today?.deletedAt && elapsedMs() < SCHEDULE_WORK_MS) {
      run = await stepShortlist(context, run.id);
    }
  } catch (error) {
    return { ran: false, reason: message(error) };
  }

  return { ran: true };
};
