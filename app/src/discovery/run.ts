// A source run: fetch each chosen source, show what is new, and record how each one went.
// Nothing new is saved here (that is import), but jobs already saved are marked as checked.
import { policyLine, SOURCE_CATALOG, sourceName } from 'src/discovery/catalog';
import {
  type CrmClient,
  createRecord,
  listRecords,
  updateRecord,
  updateRecords,
} from 'src/discovery/crm';
import { checkUrl, type Fetcher, SourceError } from 'src/discovery/http/fetcher';
import { previewCandidates } from 'src/discovery/import';
import { fetchAshbyJobs } from 'src/discovery/sources/ashby';
import { fetchCareersPage } from 'src/discovery/sources/careers-page';
import { FEEDS, fetchFunding } from 'src/discovery/sources/funding-feed';
import { fetchGreenhouseJobs } from 'src/discovery/sources/greenhouse';
import { fetchHackerNews, HACKER_NEWS_THREADS_URL } from 'src/discovery/sources/hacker-news';
import { type BoardContext } from 'src/discovery/sources/job-board';
import { fetchLeverJobs } from 'src/discovery/sources/lever';
import { cleanLine } from 'src/discovery/text';
import {
  BOARD_KINDS,
  type BoardKind,
  type Candidate,
  type FailureReason,
  FEED_KINDS,
  type FeedKind,
  MAX_SOURCES_PER_RUN,
  type PreviewResult,
  type PreviewRow,
  type RunCriteria,
  type RunResult,
  type SourceOutcome,
  type SourceRequest,
  type SourceStatus,
} from 'src/discovery/types';
import { boardFromLink, isBoardName } from 'src/discovery/urls';

export { MAX_SOURCES_PER_RUN };
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;
// A source that just answered is not asked again straight away.
export const MINUTES_BETWEEN_RUNS = 5;
// A refusal is remembered between runs: the source is left alone for this long.
const WAIT_MINUTES_AFTER: Partial<Record<FailureReason, number>> = {
  blocked: 24 * 60,
  'needs a login': 24 * 60,
  unreachable: 60,
};
// The platform stops the function at the first. Requests and new sources stop at the second,
// which leaves time to compare with the CRM and record the run.
export const FUNCTION_TIMEOUT_SECONDS = 300;
export const FETCH_BUDGET_MS = 200_000;
// A run still "Running" after this was cut off and will never finish.
const ABANDONED_AFTER_MS = 2 * FUNCTION_TIMEOUT_SECONDS * 1000;

export type RunDependencies = { client: CrmClient; fetcher: Fetcher; now: () => Date };

const BOARDS: Record<BoardKind, (fetcher: Fetcher, context: BoardContext) => Promise<Candidate[]>> = {
  GREENHOUSE: fetchGreenhouseJobs,
  LEVER: fetchLeverJobs,
  ASHBY: fetchAshbyJobs,
};

const isBoardKind = (kind: string): kind is BoardKind => (BOARD_KINDS as readonly string[]).includes(kind);

const isFeedKind = (kind: string): kind is FeedKind => (FEED_KINDS as readonly string[]).includes(kind);

const SOURCE_FIELDS = {
  name: true,
  sourceKey: true,
  kind: true,
  handle: true,
  isEnabled: true,
  lastRunAt: true,
  lastState: true,
  lastMessage: true,
  retryAfterAt: true,
  companyId: true,
};

const readSources = (client: CrmClient) => listRecords(client, 'discoverySources', SOURCE_FIELDS, {});

const normalizeHandle = (request: SourceRequest): string => {
  const handle = (request.handle ?? '').trim();

  if (isBoardKind(request.kind)) {
    const fromLink = boardFromLink(handle);

    if (fromLink && fromLink.kind === request.kind) return fromLink.handle;
    if (isBoardName(handle)) return handle;

    throw new SourceError('not set up', `Give the ${sourceName(request.kind)} board name or its board link.`);
  }

  // Feed addresses are fixed here; whatever the caller sends is not fetched.
  if (isFeedKind(request.kind)) return FEEDS[request.kind].url;
  if (request.kind === 'HACKER_NEWS') return HACKER_NEWS_THREADS_URL;

  // Refused here for sites that are never fetched, before anything is asked of them.
  if (request.kind === 'CAREERS_PAGE') return checkUrl(handle).href;

  throw new SourceError('not set up', 'Knitting does not know this source.');
};

type Fetched = {
  candidates: Candidate[];
  message: string;
  suggestions?: SourceOutcome['suggestions'];
};

const companyFor = async (
  client: CrmClient,
  request: SourceRequest,
  saved: any,
): Promise<{ companyId?: string; companyName: string }> => {
  const companyId = request.companyId ?? saved?.companyId ?? undefined;

  if (companyId) {
    const { company } = await client.query({ company: { __args: { filter: { id: { eq: companyId } } }, name: true } });

    if (company) return { companyId, companyName: company.name };
  }

  const companyName = cleanLine(request.companyName);

  if (!companyName) throw new SourceError('not set up', 'Say which company this source belongs to.');

  return { companyName };
};

const fetchSource = async (
  { fetcher, now }: RunDependencies,
  request: SourceRequest,
  handle: string,
  company?: { companyId?: string; companyName: string },
): Promise<Fetched & { companyId?: string; companyName?: string }> => {
  if (isBoardKind(request.kind)) {
    const candidates = await BOARDS[request.kind](fetcher, { handle, ...company!, now: now() });

    return { ...company, candidates, message: `${candidates.length} open ${candidates.length === 1 ? 'job' : 'jobs'}.` };
  }

  if (isFeedKind(request.kind)) {
    const { candidates, items } = await fetchFunding(fetcher, request.kind, now());
    const unnamed = candidates.filter((candidate) => !candidate.company).length;
    const note = unnamed > 0 ? ` ${unnamed} without a clear company name.` : '';

    return { candidates, message: `${candidates.length} funding stories in ${items} headlines.${note}` };
  }

  if (request.kind === 'HACKER_NEWS') {
    const { candidates, posts, skipped, month } = await fetchHackerNews(fetcher, now());
    const jobs = candidates.filter((candidate) => candidate.job).length;
    const addresses = candidates.filter((candidate) => candidate.email).length;
    const note = skipped > 0 ? ` ${skipped} without a clear company or engineering role.` : '';

    return {
      candidates,
      message: `${month ? `${month}: ` : ''}${jobs} engineering jobs and ${addresses} addresses in ${posts} posts.${note}`,
    };
  }

  if (request.kind === 'CAREERS_PAGE') {
    return { ...company, ...(await fetchCareersPage(fetcher, handle, { ...company!, now: now() })) };
  }

  throw new SourceError('not set up', 'Knitting does not know this source.');
};

// Saved jobs from this board: still listed ones are active, missing ones are closed.
const refreshBoardJobs = async (client: CrmClient, prefix: string, listed: Set<string>, now: Date) => {
  const saved = (
    await listRecords(client, 'jobOpenings', { externalKey: true, listingState: true }, { externalKey: { startsWith: prefix } })
  ).filter((job) => job.externalKey?.startsWith(prefix));
  const active = saved.filter((job) => listed.has(job.externalKey));
  const gone = saved.filter((job) => !listed.has(job.externalKey) && job.listingState !== 'CLOSED');
  const lastCheckedAt = now.toISOString();

  await updateRecords(client, 'jobOpenings', active.map(({ id }) => id), { listingState: 'ACTIVE', lastCheckedAt });
  await updateRecords(client, 'jobOpenings', gone.map(({ id }) => id), { listingState: 'CLOSED', lastCheckedAt });

  return { refreshed: active.length, closed: gone.length };
};

const matchesCriteria = (candidate: Candidate, criteria: RunCriteria, now: Date): boolean => {
  const contains = (text: string, words: string[]) =>
    words.some((word) => text.toLowerCase().includes(word.trim().toLowerCase()));
  const { job, funding } = candidate;
  const roles = (criteria.roles ?? []).filter((role) => role.trim());
  const places = (criteria.places ?? []).filter((place) => place.trim());
  const posted = job?.postedAt ?? funding?.announcedOn;

  // A value the source does not state never hides a result.
  if (posted && criteria.postedWithinDays && now.getTime() - Date.parse(posted) > criteria.postedWithinDays * 86_400_000) {
    return false;
  }

  if (!job) return true;
  if (roles.length > 0 && !contains(job.title, roles)) return false;

  if (places.length > 0 && job.location) {
    const remoteWanted = places.some((place) => /^worldwide remote$/i.test(place.trim()));

    if (!contains(job.location, places) && !(remoteWanted && job.remotePolicy === 'REMOTE')) return false;
  }

  return (
    !criteria.workArrangements?.length ||
    job.remotePolicy === 'UNKNOWN' ||
    criteria.workArrangements.includes(job.remotePolicy)
  );
};

export const describeCriteria = ({ roles, places, workArrangements, postedWithinDays, limit }: RunCriteria) =>
  cleanLine(
    [
      roles?.length && `roles: ${roles.join(', ')}`,
      places?.length && `places: ${places.join(', ')}`,
      workArrangements?.length && `work: ${workArrangements.join(', ').toLowerCase()}`,
      postedWithinDays && `posted within ${postedWithinDays} days`,
      `at most ${limit ?? DEFAULT_LIMIT}`,
    ]
      .filter(Boolean)
      .join('; '),
    500,
  );

// New things first, so a low limit does not hide them behind what is already saved.
const limitRows = (preview: PreviewResult, limit: number): PreviewResult => {
  const rank = (row: PreviewRow) => (row.adds.length > 0 ? 0 : 1);
  const rows = [...preview.rows].sort((a, b) => rank(a) - rank(b)).slice(0, limit);
  const count = (match: PreviewRow['match']) => rows.filter((row) => row.match === match).length;
  const hidden = preview.rows.length - rows.length;

  return {
    rows,
    summary: {
      found: rows.length,
      new: count('NEW'),
      existing: count('EXISTS'),
      possible: count('POSSIBLE_DUPLICATE'),
      notImportable: count('NOT_IMPORTABLE'),
    },
    notices: [...preview.notices, ...(hidden > 0 ? [`${hidden} more not shown. Raise "At most" to see them.`] : [])],
  };
};

const waitReason = (saved: any, now: Date): SourceError | undefined => {
  if (!saved) return undefined;
  if (saved.isEnabled === false) return new SourceError('off', 'This source is switched off.');

  if (saved.retryAfterAt && Date.parse(saved.retryAfterAt) > now.getTime()) {
    // lastMessage is "<reason>: <message>", as written below.
    const [reason, ...last] = String(saved.lastMessage ?? '').split(': ');

    return reason in WAIT_MINUTES_AFTER
      ? new SourceError(
          reason as FailureReason,
          `Not asked again yet. Last time: ${last.join(': ')}`,
          saved.retryAfterAt,
        )
      : new SourceError('rate limited', 'The source asked for fewer requests. Try again later.', saved.retryAfterAt);
  }

  const next = saved.lastRunAt ? Date.parse(saved.lastRunAt) + MINUTES_BETWEEN_RUNS * 60_000 : 0;

  if (saved.lastState === 'DONE' && next > now.getTime()) {
    return new SourceError('rate limited', 'This source ran a few minutes ago. Try again shortly.', new Date(next).toISOString());
  }

  return undefined;
};

const waitUntil = (reason: FailureReason, now: Date) => {
  const minutes = WAIT_MINUTES_AFTER[reason];

  return minutes === undefined ? undefined : new Date(now.getTime() + minutes * 60_000).toISOString();
};

// The platform can stop a function without letting it record anything.
const closeAbandonedRuns = async (client: CrmClient, now: Date) => {
  const running = await listRecords(client, 'discoveryRuns', { startedAt: true, state: true }, { state: { in: ['RUNNING'] } });
  const abandoned = running.filter(
    (run) => run.state === 'RUNNING' && !(now.getTime() - Date.parse(run.startedAt) < ABANDONED_AFTER_MS),
  );

  await updateRecords(client, 'discoveryRuns', abandoned.map(({ id }) => id), {
    state: 'FAILED',
    finishedAt: now.toISOString(),
    message: 'Stopped before it finished. Run it again.',
  });
};

export const runSources = async (
  dependencies: RunDependencies,
  { sources, criteria = {} }: { sources: SourceRequest[]; criteria?: RunCriteria },
): Promise<RunResult> => {
  const { client, now } = dependencies;

  if (!Array.isArray(sources) || sources.length === 0) throw new Error('Choose at least one source.');
  if (sources.length > MAX_SOURCES_PER_RUN) throw new Error(`Run at most ${MAX_SOURCES_PER_RUN} sources at a time.`);

  // Housekeeping only: it must not stop this run.
  await closeAbandonedRuns(client, now()).catch(() => {});

  const startedAt = now();
  const runId = await createRecord(client, 'discoveryRun', {
    name: cleanLine([...new Set(sources.map(({ kind }) => sourceName(kind)))].join(', '), 200),
    startedAt: startedAt.toISOString(),
    state: 'RUNNING',
    criteria: describeCriteria(criteria),
  });

  try {
    return await collect(dependencies, { sources, criteria, runId, startedAt });
  } catch (error) {
    // Whatever went wrong, the run must not stay "Running".
    await updateRecord(client, 'discoveryRun', runId, {
      state: 'FAILED',
      finishedAt: now().toISOString(),
      message: 'The run stopped with an error. Run it again.',
    }).catch(() => {});
    throw error;
  }
};

const collect = async (
  dependencies: RunDependencies,
  { sources, criteria, runId, startedAt }: { sources: SourceRequest[]; criteria: RunCriteria; runId: string; startedAt: Date },
): Promise<RunResult> => {
  const { client, now } = dependencies;
  const savedSources = await readSources(client);
  const outcomes: SourceOutcome[] = [];
  const candidates: Candidate[] = [];
  const done = new Set<string>();
  let refreshed = 0;
  let closed = 0;

  for (const request of sources) {
    let handle = cleanLine(request.handle, 300);
    let saved: any;
    let fetched: Awaited<ReturnType<typeof fetchSource>> | undefined;
    // Kept outside the fetch, so a source that fails is still named after its company.
    let company: Awaited<ReturnType<typeof companyFor>> | undefined;
    let failure: SourceError | undefined;
    let skipped = false;
    let ownFault = false;

    try {
      handle = normalizeHandle(request);

      const sourceKey = `${request.kind}:${handle}`;

      if (done.has(sourceKey)) continue;
      done.add(sourceKey);
      saved = savedSources.find((source) => source.sourceKey === sourceKey);

      const wait = waitReason(saved, now());

      if (wait) {
        skipped = true;
        throw wait;
      }

      if (now().getTime() - startedAt.getTime() >= FETCH_BUDGET_MS) {
        skipped = true;
        throw new SourceError('out of time', 'Not run: this run had used its time. Run it again on its own.');
      }

      if (isBoardKind(request.kind) || request.kind === 'CAREERS_PAGE') company = await companyFor(client, request, saved);

      fetched = await fetchSource(dependencies, request, handle, company);
    } catch (error) {
      // One source failing, for any reason, must not stop the others.
      ownFault = !(error instanceof SourceError);
      failure =
        error instanceof SourceError
          ? error
          : new SourceError('unreachable', 'This source failed unexpectedly. Try again later.');
    }

    const retryAfterAt =
      failure?.retryAfterAt ?? (failure && !skipped && !ownFault ? waitUntil(failure.reason, now()) : undefined);

    if (fetched && isBoardKind(request.kind)) {
      const prefix = `${request.kind.toLowerCase()}:${handle}:`;
      const listed = new Set(fetched.candidates.map(({ job }) => job!.externalKey!));
      const refresh = await refreshBoardJobs(client, prefix, listed, now()).catch(() => ({ refreshed: 0, closed: 0 }));

      refreshed += refresh.refreshed;
      closed += refresh.closed;
    }

    candidates.push(...(fetched?.candidates ?? []));

    const companyName = company?.companyName ?? (cleanLine(request.companyName) || undefined);

    outcomes.push({
      kind: request.kind,
      handle,
      label: companyName && !isFeedKind(request.kind) ? `${sourceName(request.kind)} · ${companyName}` : sourceName(request.kind),
      status: failure ? 'FAILED' : 'DONE',
      reason: failure?.reason,
      message: failure?.message ?? fetched!.message,
      found: fetched?.candidates.length ?? 0,
      retryAfterAt,
      suggestions: fetched?.suggestions,
    });

    // A skipped run was never made, so the last real result stays.
    if (skipped || ['not set up', 'never fetched', 'unsafe address'].includes(failure?.reason ?? '')) continue;

    const record = {
      lastRunAt: now().toISOString(),
      lastState: failure ? 'FAILED' : 'DONE',
      lastMessage: failure ? `${failure.reason}: ${failure.message}` : fetched!.message,
      lastFoundCount: fetched?.candidates.length ?? 0,
      retryAfterAt: retryAfterAt ?? null,
      ...(fetched?.companyId ? { companyId: fetched.companyId } : {}),
    };

    try {
      if (saved) {
        const label = outcomes.at(-1)!.label;
        // A source saved without its company gets the name once the company is known.
        const rename = saved.name === sourceName(request.kind) && label !== saved.name ? { name: label } : {};

        await updateRecord(client, 'discoverySource', saved.id, { ...record, ...rename });
      } else {
        await createRecord(client, 'discoverySource', {
          name: outcomes.at(-1)!.label,
          sourceKey: `${request.kind}:${handle}`,
          kind: request.kind,
          handle,
          ...record,
        });
      }
    } catch {
      outcomes.at(-1)!.message += ' Its status could not be saved.';
    }
  }

  const failed = outcomes.filter(({ status }) => status === 'FAILED').length;
  const state = failed === 0 ? 'DONE' : failed === outcomes.length ? 'FAILED' : 'PARTLY_DONE';
  const matching = candidates.filter((candidate) => matchesCriteria(candidate, criteria, now()));
  const limit = Math.min(Math.max(Math.trunc(criteria.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const compared = await previewCandidates(client, matching);
  const preview = limitRows(compared, limit);

  if (matching.length < candidates.length) {
    preview.notices.push(`${candidates.length - matching.length} did not match your filters.`);
  }

  await updateRecord(client, 'discoveryRun', runId, {
    state,
    finishedAt: now().toISOString(),
    foundCount: candidates.length,
    // New and duplicates are different rows, counted by each row's main record, before the limit.
    newCount: compared.summary.new,
    duplicateCount: compared.summary.existing + compared.summary.possible,
    errorCount: failed,
    message: outcomes.map((outcome) => `${outcome.label}: ${outcome.message}`).join('\n').slice(0, 2000),
  });

  return { runId, state, sources: outcomes, preview, refreshed, closed };
};

export const listSources = async (client: CrmClient, now = new Date()): Promise<SourceStatus[]> => {
  await closeAbandonedRuns(client, now).catch(() => {});

  const saved = await readSources(client);

  return SOURCE_CATALOG.flatMap(({ policy, ...entry }): SourceStatus[] => {
    // The screen shows "limits", so the policy is written there too.
    const definition = { ...entry, limits: `${entry.limits} ${policyLine(policy)}` };
    const records = saved.filter((record) => record.kind === definition.kind);

    if (records.length === 0) return [{ ...definition, policy: { ...policy, enabled: true }, status: 'Ready' }];

    return records.map((record) => ({
      ...definition,
      name: record.name || definition.name,
      policy: { ...policy, enabled: record.isEnabled !== false },
      status: record.isEnabled === false ? 'Off' : record.lastState === 'FAILED' ? 'Error' : 'Ready',
      handle: record.handle,
      recordId: record.id,
      companyId: record.companyId ?? undefined,
      lastRunAt: record.lastRunAt ?? undefined,
      lastMessage: record.lastMessage ?? undefined,
      retryAfterAt: record.retryAfterAt ?? undefined,
    }));
  });
};
