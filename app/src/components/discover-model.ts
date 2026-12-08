// Words, validation and data shaping for the Discover page (DESIGN_SPEC 4.2). Pure, so tests and the
// browser harness can use it without the CRM.
import { type StatusDisplay } from 'src/components/ui';
import {
  MAX_CSV_CHARACTERS,
  type readCsv,
  type CsvField,
  type CsvMapping,
  type EmploymentType,
  type ImportResult,
  type ManualInput,
  type Part,
  type PreviewRow,
  type PreviewSummary,
  type RemotePolicy,
  type RunCriteria,
  type RunState,
  type SourceKind,
  type SourceOutcome,
  type SourceRequest,
  type SourceStatus,
} from 'src/discovery/api';
import { decodeYcFilters, describeYcFilters, encodeYcFilters, YC_DEFAULTS } from 'src/discovery/yc-filters';

export const DISCOVER_TEXT = {
  title: 'Discover',
  subtitle:
    'Find companies and jobs from public sources and your own files. New records are created when you import, or by sources you set to check automatically.',
  scheduleLabel: 'Check automatically',
  scheduleNote:
    '“Check automatically” looks at that source every 6 hours or so and adds new engineering jobs, companies and published addresses without asking you. Possible duplicates are left out. The Y Combinator directory is looked at once a day, at most 200 new companies at a time.',
  runNote:
    'Running a source records the run and the source’s status, and updates “last checked” and the listing state of jobs you already saved from it. New records are created only when you import.',
  previewNote: 'Previewing saves nothing. Records are created only when you import.',
  runDoneNote: 'This run and the source’s status are saved. New records are created only when you import.',
  csvNote: 'Email addresses from files are saved as Unverified. Guessed addresses are never marked Valid.',
  manualNote: 'The link is saved as the source. Knitting does not open it.',
  guessNote: 'A guessed address is saved as Guessed and is never marked Valid.',
  unstatedNote: 'Until you choose, the address is saved as a guess and is never marked Valid.',
  noRuns: 'No runs yet. Pick a source and preview what it finds.',
};

export type CsvTable = ReturnType<typeof readCsv>;

// ---- Dates

const pad = (value: number) => String(value).padStart(2, '0');

const parse = (iso?: string | null) => {
  if (!iso) return undefined;

  const date = new Date(iso);

  return Number.isNaN(date.getTime()) ? undefined : date;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const formatDate = (iso?: string | null): string | undefined => {
  const date = parse(iso);

  return date ? `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}` : undefined;
};

export const formatTime = (iso?: string | null): string | undefined => {
  const date = parse(iso);

  return date ? `${pad(date.getHours())}:${pad(date.getMinutes())}` : undefined;
};

export const formatDateTime = (iso?: string | null): string | undefined => {
  const day = formatDate(iso);

  return day ? `${day}, ${formatTime(iso)}` : undefined;
};

export const hostOf = (link?: string | null): string | undefined => {
  if (!link) return undefined;

  try {
    return new URL(link).hostname.replace(/^www\./, '');
  } catch {
    return undefined;
  }
};

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

// ---- Errors

export const errorText = (reason: unknown): string => {
  const error = reason as { status?: number; body?: { error?: unknown }; message?: unknown } | undefined;

  if (typeof error?.body?.error === 'string') return error.body.error;
  if (error?.status === 401 || error?.status === 403) return 'You are signed out or not allowed. Reload the page and sign in again.';
  if (typeof error?.status === 'number') return `Knitting’s discovery service answered with an error (${error.status}).`;
  if (typeof error?.message === 'string' && error.message) return error.message;

  return String(reason ?? 'Something went wrong.');
};

// ---- Sources

const BOARD_KINDS: SourceKind[] = ['GREENHOUSE', 'LEVER', 'ASHBY', 'RECRUITEE', 'WORKABLE', 'SMARTRECRUITERS'];

export const isBoard = (kind: SourceKind) => BOARD_KINDS.includes(kind);
export const needsHandle = (kind: SourceKind) => isBoard(kind) || kind === 'CAREERS_PAGE' || kind === 'HUNTER';
// Funding feeds and the YC directory list companies, Hunter lists people; every other source lists jobs.
export const findsJobs = (kind: SourceKind) => !['ENTRACKR', 'INC42', 'TECHCRUNCH', 'YC_DIRECTORY', 'HUNTER'].includes(kind);

export const SOURCE_STATUS: Record<'Ready' | 'NotSetUp' | 'Off' | 'Error', StatusDisplay> = {
  Ready: { word: 'Ready', glyph: '✓', tone: 'green' },
  NotSetUp: { word: 'Not set up', glyph: '○', tone: 'gray' },
  Off: { word: 'Off', glyph: '⊘', tone: 'gray' },
  Error: { word: 'Error', glyph: '✕', tone: 'red' },
};

export type SourceAction = { kind: 'run' | 'setup' | 'open'; label: string };

export type SourceRowModel = {
  key: string;
  source: SourceStatus;
  title: string;
  handle?: string;
  finds: string;
  limits: string;
  status: StatusDisplay;
  lastRun?: string;
  lastLine?: string;
  // Absent when nothing can be done here: the source waits for its rule under Sources.
  action?: SourceAction;
};

const retryLine = (retryAfterAt: string | undefined, now: Date) =>
  retryAfterAt && Date.parse(retryAfterAt) > now.getTime()
    ? ` Try again after ${formatTime(retryAfterAt)}${formatDate(retryAfterAt) !== formatDate(now.toISOString()) ? ` on ${formatDate(retryAfterAt)}` : ''}.`
    : '';

const sentence = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

// With a retry time to show, a vague "Try again later." from the source would repeat it.
const withRetry = (message: string, retryAfterAt: string | undefined, now: Date) => {
  const retry = retryLine(retryAfterAt, now);

  return retry ? `${sentence(message.replace(/\s*Try again (later|shortly)\.?\s*$/i, '') || message)}${retry}` : sentence(message);
};

export const sourceKey = (source: SourceStatus) => source.recordId ?? `${source.kind}:${source.handle ?? ''}`;

// A saved source is named "{kind} · {company}".
export const savedCompany = (source?: SourceStatus): string | undefined => source?.name.split(' · ').slice(1).join(' · ') || undefined;

// Sources that can run without typing anything else, so several can run together.
// A paid people search is left out: it runs one at a time and never on a schedule.
export const runnableSources = (sources: SourceStatus[]) =>
  sources.filter(
    (source) =>
      source.kind !== 'HUNTER' &&
      source.status !== 'Off' &&
      (!needsHandle(source.kind) || Boolean(source.handle && (source.companyId || savedCompany(source)))),
  );

export const describeSource = (source: SourceStatus, now: Date): SourceRowModel => {
  const base = {
    key: sourceKey(source),
    source,
    title: source.name,
    handle:
      source.kind === 'YC_DIRECTORY' && source.handle
        ? describeYcFilters(decodeYcFilters(source.handle) ?? YC_DEFAULTS)
        : source.handle,
    finds: source.finds,
    limits: source.limits,
    lastRun: formatDate(source.lastRunAt),
  };

  if (source.blocked) return { ...base, status: SOURCE_STATUS.Off, lastLine: source.blocked };

  if (source.kind === 'HUNTER' && !source.handle) {
    return {
      ...base,
      status: SOURCE_STATUS.NotSetUp,
      lastLine: 'Needs a company’s web domain.',
      action: { kind: 'setup', label: 'Find people' },
    };
  }

  if (needsHandle(source.kind) && !source.handle) {
    return {
      ...base,
      status: SOURCE_STATUS.NotSetUp,
      lastLine: source.kind === 'CAREERS_PAGE' ? 'Needs a careers page link.' : 'Needs a company’s board name.',
      action: { kind: 'setup', label: source.kind === 'CAREERS_PAGE' ? 'Add a careers page' : 'Add a board' },
    };
  }

  if (source.status === 'Off') {
    return {
      ...base,
      status: SOURCE_STATUS.Off,
      lastLine: 'Switched off. Open the source to turn it on.',
      action: source.recordId ? { kind: 'open', label: 'Open source' } : { kind: 'run', label: 'New run' },
    };
  }

  if (source.status === 'Error') {
    return {
      ...base,
      status: SOURCE_STATUS.Error,
      lastLine: `Last run failed: ${withRetry(source.lastMessage ?? 'no reason was recorded', source.retryAfterAt, now)}`,
      action: { kind: 'run', label: 'New run' },
    };
  }

  return {
    ...base,
    status: SOURCE_STATUS.Ready,
    lastLine: source.lastMessage
      ? `Last run: ${withRetry(source.lastMessage, source.retryAfterAt, now)}`
      : source.lastRunAt
        ? undefined
        : 'Not run yet.',
    action: { kind: 'run', label: 'New run' },
  };
};

// ---- Run form

export type RunForm = {
  kind: SourceKind;
  // A saved source keeps its board or page; a new one is typed in.
  saved: boolean;
  handle: string;
  companyName: string;
  companyId?: string;
  roles: string;
  india: boolean;
  worldwideRemote: boolean;
  otherPlaces: string;
  remote: boolean;
  hybrid: boolean;
  onsite: boolean;
  postedWithin: '7' | '14' | '30' | 'any';
  limit: string;
  // Y Combinator directory only.
  ycMinSize: string;
  ycMaxSize: string;
  ycCountry: string;
  ycRemoteOnly: boolean;
  ycHiringOnly: boolean;
};

export type RunFormErrors = Partial<Record<'handle' | 'companyName' | 'limit' | 'ycMinSize', string>>;

export const SETUP_KINDS: { value: SourceKind; label: string }[] = [
  { value: 'GREENHOUSE', label: 'Greenhouse job board' },
  { value: 'LEVER', label: 'Lever job board' },
  { value: 'ASHBY', label: 'Ashby job board' },
  { value: 'RECRUITEE', label: 'Recruitee job board' },
  { value: 'WORKABLE', label: 'Workable job board' },
  { value: 'SMARTRECRUITERS', label: 'SmartRecruiters job board' },
  { value: 'CAREERS_PAGE', label: 'Careers page' },
  { value: 'HUNTER', label: 'Find people at a company (Hunter)' },
];

export const POSTED_WITHIN_OPTIONS = [
  { value: '7', label: '7 days' },
  { value: '14', label: '14 days' },
  { value: '30', label: '30 days' },
  { value: 'any', label: 'Any time' },
] as const;

export const MAX_RUN_LIMIT = 500;

export const newRunForm = (source?: SourceStatus): RunForm => ({
  kind: source?.kind ?? 'GREENHOUSE',
  saved: Boolean(source?.handle),
  handle: source?.handle ?? '',
  companyName: savedCompany(source) ?? '',
  companyId: source?.companyId,
  roles: '',
  india: false,
  worldwideRemote: false,
  otherPlaces: '',
  remote: false,
  hybrid: false,
  onsite: false,
  postedWithin: 'any',
  limit: '50',
  ...ycFields(source),
});

const ycFields = (source?: SourceStatus) => {
  const filters = (source?.kind === 'YC_DIRECTORY' && decodeYcFilters(source.handle)) || YC_DEFAULTS;

  return {
    ycMinSize: String(filters.minSize),
    ycMaxSize: String(filters.maxSize),
    ycCountry: filters.country,
    ycRemoteOnly: filters.remoteOnly,
    ycHiringOnly: filters.hiringOnly,
  };
};

const ycHandle = (form: RunForm) =>
  encodeYcFilters({
    minSize: Number(form.ycMinSize.trim()),
    maxSize: Number(form.ycMaxSize.trim()),
    country: form.ycCountry,
    remoteOnly: form.ycRemoteOnly,
    hiringOnly: form.ycHiringOnly,
  });

const list = (value: string) =>
  value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);

export const handleLabel = (kind: SourceKind) =>
  kind === 'CAREERS_PAGE' ? 'Careers page link' : kind === 'HUNTER' ? 'Company web domain' : 'Board name or board link';

export const handlePlaceholder = (kind: SourceKind) =>
  ({
    GREENHOUSE: 'northwind or https://boards.greenhouse.io/northwind',
    LEVER: 'northwind or https://jobs.lever.co/northwind',
    ASHBY: 'northwind or https://jobs.ashbyhq.com/northwind',
    RECRUITEE: 'northwind or https://northwind.recruitee.com',
    WORKABLE: 'northwind or https://apply.workable.com/northwind',
    SMARTRECRUITERS: 'northwind or https://jobs.smartrecruiters.com/northwind',
    CAREERS_PAGE: 'https://northwind.example/careers',
    HUNTER: 'northwind.com',
  })[kind as string] ?? '';

type RunRequest = { ok: true; sources: SourceRequest[]; criteria: RunCriteria } | { ok: false; errors: RunFormErrors };

const limitError = (form: RunForm): string | undefined => {
  const limit = Number(form.limit.trim());

  return !Number.isInteger(limit) || limit < 1 || limit > MAX_RUN_LIMIT ? `Enter a whole number from 1 to ${MAX_RUN_LIMIT}.` : undefined;
};

// Role, place and arrangement filters only apply to jobs; funding feeds ignore them.
const criteriaOf = (form: RunForm, jobs: boolean): RunCriteria => {
  const criteria: RunCriteria = {
    limit: Number(form.limit.trim()),
    postedWithinDays: form.postedWithin === 'any' ? null : Number(form.postedWithin),
  };

  if (!jobs) return criteria;

  const places = [...(form.india ? ['India'] : []), ...(form.worldwideRemote ? ['Worldwide remote'] : []), ...list(form.otherPlaces)];
  const workArrangements = [
    ...(form.remote ? (['REMOTE'] as const) : []),
    ...(form.hybrid ? (['HYBRID'] as const) : []),
    ...(form.onsite ? (['ONSITE'] as const) : []),
  ];

  if (list(form.roles).length > 0) criteria.roles = list(form.roles);
  if (places.length > 0) criteria.places = places;
  if (workArrangements.length > 0) criteria.workArrangements = workArrangements;

  return criteria;
};

export const buildSeveralRequest = (form: RunForm, sources: SourceStatus[]): RunRequest => {
  const limit = limitError(form);

  if (limit) return { ok: false, errors: { limit } };

  const requests = sources.map((source): SourceRequest => {
    // A saved directory source keeps its filters.
    if (source.kind === 'YC_DIRECTORY' && source.handle) return { kind: source.kind, handle: source.handle };
    if (!needsHandle(source.kind)) return { kind: source.kind };

    const companyName = savedCompany(source);

    return {
      kind: source.kind,
      handle: source.handle,
      ...(source.companyId ? { companyId: source.companyId } : {}),
      ...(companyName ? { companyName } : {}),
    };
  });

  return { ok: true, sources: requests, criteria: criteriaOf(form, sources.some((source) => findsJobs(source.kind))) };
};

export const buildRunRequest = (form: RunForm): RunRequest => {
  const errors: RunFormErrors = {};
  const handle = form.handle.trim();
  const companyName = form.companyName.trim();

  if (needsHandle(form.kind) && !handle) {
    errors.handle =
      form.kind === 'CAREERS_PAGE'
        ? 'Enter the careers page link.'
        : form.kind === 'HUNTER'
          ? 'Enter the company’s web domain.'
          : 'Enter the board name or the board link.';
  }

  if (needsHandle(form.kind) && form.kind !== 'HUNTER' && !companyName && !form.companyId) {
    errors.companyName = 'Enter the company this source belongs to.';
  }

  const limit = limitError(form);

  if (limit) errors.limit = limit;

  if (form.kind === 'YC_DIRECTORY' && !decodeYcFilters(ycHandle(form))) {
    errors.ycMinSize = 'Enter two whole numbers, the first no larger than the second.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const source: SourceRequest = { kind: form.kind };

  if (form.kind === 'YC_DIRECTORY') source.handle = ycHandle(form);

  if (needsHandle(form.kind)) {
    source.handle = handle;
    if (form.companyId) source.companyId = form.companyId;
    if (companyName) source.companyName = companyName;
  }

  return { ok: true, sources: [source], criteria: criteriaOf(form, findsJobs(form.kind)) };
};

// ---- Run results

export const RUN_STATE: Record<RunState, StatusDisplay> = {
  RUNNING: { word: 'Running', glyph: '↻', tone: 'gray' },
  DONE: { word: 'Done', glyph: '✓', tone: 'green' },
  PARTLY_DONE: { word: 'Partly done', glyph: '!', tone: 'orange' },
  FAILED: { word: 'Failed', glyph: '✕', tone: 'red' },
};

export const OUTCOME_STATUS: Record<SourceOutcome['status'], StatusDisplay> = {
  DONE: { word: 'Done', glyph: '✓', tone: 'green' },
  FAILED: { word: 'Failed', glyph: '✕', tone: 'red' },
};

export const outcomeLine = (outcome: SourceOutcome, now: Date): string =>
  outcome.status === 'FAILED'
    ? `${outcome.reason ? `${outcome.reason[0].toUpperCase()}${outcome.reason.slice(1)}: ` : ''}${withRetry(outcome.message, outcome.retryAfterAt, now)}`
    : sentence(outcome.message);

export const refreshLine = (refreshed: number, closed: number): string | undefined => {
  const parts = [
    refreshed > 0 && `${plural(refreshed, 'saved job')} still listed`,
    closed > 0 && `${plural(closed, 'saved job')} no longer listed, marked Closed`,
  ].filter(Boolean);

  return parts.length > 0 ? `${parts.join('; ')}.` : undefined;
};

// ---- Preview

export const MATCH: Record<PreviewRow['match'], StatusDisplay> = {
  NEW: { word: 'New', glyph: '+', tone: 'green' },
  EXISTS: { word: 'Already in Knitting', glyph: '=', tone: 'gray' },
  POSSIBLE_DUPLICATE: { word: 'Possible duplicate', glyph: '≈', tone: 'orange' },
  NOT_IMPORTABLE: { word: 'Cannot import', glyph: '✕', tone: 'red' },
};

export const matchStatus = (row: PreviewRow): StatusDisplay =>
  row.match === 'POSSIBLE_DUPLICATE' && row.matched
    ? { ...MATCH.POSSIBLE_DUPLICATE, word: `Possible duplicate of ${row.matched.label}` }
    : MATCH[row.match];

export const KIND_WORD: Record<PreviewRow['kind'], string> = {
  job: 'Job',
  person: 'Person',
  company: 'Company',
  funding: 'Funding news',
};

const PART_WORD: Record<Part, [one: string, many: string]> = {
  company: ['company', 'companies'],
  person: ['person', 'people'],
  email: ['address', 'addresses'],
  job: ['job', 'jobs'],
  signal: ['hiring signal', 'hiring signals'],
};

export const addsLine = (row: PreviewRow): string =>
  row.adds.length === 0 ? 'Adds nothing new' : `Adds ${row.adds.map((part) => PART_WORD[part][0]).join(', ')}`;

export const isSelectable = (row: PreviewRow) => row.match !== 'NOT_IMPORTABLE' && row.adds.length > 0;

export const defaultSelection = (rows: PreviewRow[]) =>
  new Set(rows.filter((row) => isSelectable(row) && row.selectedByDefault).map((row) => row.key));

export const summaryLine = (summary: PreviewSummary): string =>
  [
    `${summary.found} found`,
    `${summary.new} new`,
    `${summary.existing} already in Knitting`,
    plural(summary.possible, 'possible duplicate'),
    summary.notImportable > 0 && `${summary.notImportable} cannot be imported`,
  ]
    .filter(Boolean)
    .join(' · ');

// Rows, not records: one row can add a company, a person, an address and a job.
export const importButtonLabel = (count: number) => `Import ${plural(count, 'row')}`;

// ---- Import result

export type ImportSummary = {
  headline: string;
  created?: string;
  skipped: { key: string; reason: string }[];
  failed: { key: string; message: string }[];
  total: number;
};

export const describeImport = (result: ImportResult, sourceLabel: string): ImportSummary => {
  const total = Object.values(result.created).reduce((sum, value) => sum + value, 0);
  const created = (Object.entries(result.created) as [keyof ImportResult['created'], number][])
    .filter(([, count]) => count > 0)
    .map(([key, count]) => {
      const words = PART_WORD[key === 'companies' ? 'company' : key === 'people' ? 'person' : key === 'contactMethods' ? 'email' : 'job'];

      return `${count} ${count === 1 ? words[0] : words[1]}`;
    });

  if (result.signalsAdded > 0) created.push(plural(result.signalsAdded, 'hiring signal'));

  return {
    headline:
      total > 0
        ? `Imported ${plural(total, 'record')} from ${sourceLabel}.`
        : result.signalsAdded > 0
          ? `Added ${plural(result.signalsAdded, 'hiring signal')} from ${sourceLabel}.`
          : `Nothing new was imported from ${sourceLabel}.`,
    created: created.length > 0 ? `Added: ${created.join(', ')}.` : undefined,
    skipped: result.skipped,
    failed: result.failed,
    total,
  };
};

// ---- Manual add

export type ManualForm = {
  link: string;
  note: string;
  companyName: string;
  companyWebsite: string;
  careersUrl: string;
  firstName: string;
  lastName: string;
  title: string;
  relevance: string;
  email: string;
  emailOrigin: 'unstated' | 'published' | 'guess' | 'other';
  jobTitle: string;
  location: string;
  remotePolicy: RemotePolicy;
  employmentType: EmploymentType;
  salaryRange: string;
};

export type ManualErrors = Partial<Record<'link' | 'form' | 'firstName' | 'email' | 'jobTitle' | 'companyWebsite' | 'careersUrl', string>>;

export const EMPTY_MANUAL_FORM: ManualForm = {
  link: '',
  note: '',
  companyName: '',
  companyWebsite: '',
  careersUrl: '',
  firstName: '',
  lastName: '',
  title: '',
  relevance: '',
  email: '',
  emailOrigin: 'unstated',
  jobTitle: '',
  location: '',
  remotePolicy: 'UNKNOWN',
  employmentType: 'UNKNOWN',
  salaryRange: '',
};

export const EMAIL_ORIGIN_OPTIONS = [
  { value: 'unstated', label: 'Not stated' },
  { value: 'published', label: 'Printed on a public page' },
  { value: 'guess', label: 'Guessed from a pattern' },
  { value: 'other', label: 'Somewhere else' },
] as const;

export const REMOTE_POLICY_OPTIONS: { value: RemotePolicy; label: string }[] = [
  { value: 'UNKNOWN', label: 'Not stated' },
  { value: 'REMOTE', label: 'Remote' },
  { value: 'HYBRID', label: 'Hybrid' },
  { value: 'ONSITE', label: 'Onsite' },
];

export const EMPLOYMENT_TYPE_OPTIONS: { value: EmploymentType; label: string }[] = [
  { value: 'UNKNOWN', label: 'Not stated' },
  { value: 'FULL_TIME', label: 'Full time' },
  { value: 'PART_TIME', label: 'Part time' },
  { value: 'CONTRACT', label: 'Contract' },
  { value: 'INTERNSHIP', label: 'Internship' },
];

const isWebLink = (value: string) => {
  try {
    const url = new URL(value);

    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

const optional = (value: string) => value.trim() || undefined;

export const buildManualInput = (form: ManualForm): { ok: true; input: ManualInput } | { ok: false; errors: ManualErrors } => {
  const errors: ManualErrors = {};
  const value = (key: keyof ManualForm) => String(form[key]).trim();
  const hasPerson = ['firstName', 'lastName', 'title', 'relevance', 'email'].some((key) => value(key as keyof ManualForm));
  const hasJob = ['jobTitle', 'location', 'salaryRange'].some((key) => value(key as keyof ManualForm)) ||
    form.remotePolicy !== 'UNKNOWN' ||
    form.employmentType !== 'UNKNOWN';

  if (!value('link')) errors.link = 'Paste the web link where you found this. It is saved as the source.';
  else if (!isWebLink(value('link'))) errors.link = 'Enter a full web link that starts with https://';

  if (!value('companyName') && !hasPerson && !hasJob) {
    errors.form = 'Fill in at least a company name, a person’s first name or a job title.';
  }

  if (hasPerson && !value('firstName')) errors.firstName = 'Enter the person’s first name.';
  if (value('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value('email'))) {
    errors.email = 'Enter an email address like name@example.com.';
  }
  if (hasJob && !value('jobTitle')) errors.jobTitle = 'Enter the job title.';
  if (value('companyWebsite') && !isWebLink(value('companyWebsite'))) {
    errors.companyWebsite = 'Enter a full web link that starts with https://';
  }
  if (value('careersUrl') && !isWebLink(value('careersUrl'))) errors.careersUrl = 'Enter a full web link that starts with https://';

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const input: ManualInput = { link: value('link'), note: optional(form.note) };

  if (value('companyName')) {
    input.company = {
      name: value('companyName'),
      website: optional(form.companyWebsite),
      careersUrl: optional(form.careersUrl),
    };
  }

  if (hasPerson) {
    input.person = {
      firstName: value('firstName'),
      lastName: optional(form.lastName),
      title: optional(form.title),
      relevance: optional(form.relevance),
      email: optional(form.email),
      emailOrigin: value('email') && form.emailOrigin !== 'unstated' ? form.emailOrigin : undefined,
    };
  }

  if (hasJob) {
    input.job = {
      title: value('jobTitle'),
      location: optional(form.location),
      remotePolicy: form.remotePolicy,
      employmentType: form.employmentType,
      salaryRange: optional(form.salaryRange),
    };
  }

  return { ok: true, input };
};

// ---- CSV

const CSV_TOO_LARGE = 'The file is larger than 2 MB. Split it and import the parts.';
const CSV_UNREADABLE = 'Could not read the file here. Open it in a text editor and paste its text below instead.';

// The size is checked first, so a very large file is never read into the page.
export const readCsvFile = (file: { size: number; text: () => Promise<string> }): Promise<string> =>
  file.size > MAX_CSV_CHARACTERS
    ? Promise.reject(new Error(CSV_TOO_LARGE))
    : file.text().catch(() => {
        throw new Error(CSV_UNREADABLE);
      });

export const CSV_FIELD_LABELS: Record<CsvField, string> = {
  skip: 'Skip this column',
  companyName: 'Company name',
  companyWebsite: 'Company website',
  fullName: 'Full name',
  firstName: 'First name',
  lastName: 'Last name',
  position: 'Person’s position',
  email: 'Email address',
  profileLink: 'Profile link',
  sourceLink: 'Source link',
  note: 'Note',
  connectedOn: 'Connected on',
  jobTitle: 'Job title (an open job)',
  jobLink: 'Job link',
  location: 'Job location',
};

export const CSV_FIELD_OPTIONS = (Object.keys(CSV_FIELD_LABELS) as CsvField[]).map((value) => ({
  value,
  label: CSV_FIELD_LABELS[value],
}));

const IDENTIFYING: CsvField[] = ['companyName', 'fullName', 'firstName', 'lastName', 'jobTitle'];

export const mappingProblems = (mapping: CsvMapping): string[] => {
  const chosen = Object.values(mapping).filter((field) => field !== 'skip');
  const repeated = [...new Set(chosen.filter((field, at) => chosen.indexOf(field) !== at))];
  const problems = repeated.map((field) => `Two columns are set to ${CSV_FIELD_LABELS[field]}. Set one of them to Skip.`);

  if (chosen.length === 0) problems.push('Choose at least one column to import.');
  else if (!chosen.some((field) => IDENTIFYING.includes(field))) {
    problems.push('Choose a company name, a person’s name or a job title column. Rows without one cannot be imported.');
  }

  return problems;
};

export const sampleValue = (table: CsvTable, header: string): string | undefined => {
  const column = table.headers.indexOf(header);
  const value = table.rows.map((row) => (row[column] ?? '').trim()).find(Boolean);

  if (!value) return undefined;

  return value.length > 60 ? `${value.slice(0, 59)}…` : value;
};

export const csvSummary = (table: CsvTable, fileName: string) =>
  `${fileName} · ${plural(table.rows.length, 'row')} · ${plural(table.headers.length, 'column')}`;

// ---- Runs history

export type RunRecord = {
  id: string;
  name: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  state: RunState | null;
  criteria: string | null;
  foundCount: number | null;
  newCount: number | null;
  duplicateCount: number | null;
  errorCount: number | null;
  message: string | null;
};

export type RunsPage = { runs: RunRecord[]; hasMore: boolean; endCursor?: string; total?: number };

export const RUNS_PAGE_SIZE = 20;

type QueryClient = { query: (selection: any) => Promise<any> };

export const fetchRuns = async (client: QueryClient, after?: string, first = RUNS_PAGE_SIZE): Promise<RunsPage> => {
  const result = await client.query({
    discoveryRuns: {
      __args: { first, orderBy: [{ startedAt: 'DescNullsLast' }], ...(after ? { after } : {}) },
      totalCount: true,
      pageInfo: { hasNextPage: true, endCursor: true },
      edges: {
        node: {
          id: true,
          name: true,
          startedAt: true,
          finishedAt: true,
          state: true,
          criteria: true,
          foundCount: true,
          newCount: true,
          duplicateCount: true,
          errorCount: true,
          message: true,
        },
      },
    },
  });
  const page = result?.discoveryRuns;

  return {
    runs: (page?.edges ?? []).map((edge: { node: RunRecord }) => edge.node),
    hasMore: Boolean(page?.pageInfo?.hasNextPage),
    endCursor: page?.pageInfo?.endCursor ?? undefined,
    total: page?.totalCount ?? undefined,
  };
};

export const runCounts = (run: RunRecord): string[] => {
  const count = (value: number | null, word: string) => (value === null || value === undefined ? undefined : `${value} ${word}`);

  return [
    count(run.foundCount, 'found'),
    count(run.newCount, 'new'),
    count(run.duplicateCount, run.duplicateCount === 1 ? 'duplicate' : 'duplicates'),
    count(run.errorCount, run.errorCount === 1 ? 'error' : 'errors'),
  ].filter((part): part is string => part !== undefined);
};

export const runStatus = (run: RunRecord): StatusDisplay =>
  run.state && RUN_STATE[run.state] ? RUN_STATE[run.state] : { word: 'Unknown', glyph: '?', tone: 'gray' };

export const runMessageLines = (run: RunRecord): string[] =>
  (run.message ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
