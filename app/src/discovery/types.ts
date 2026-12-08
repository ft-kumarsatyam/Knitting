// Shared by the server side and by front components: types only, no imports from Node.

export const MAX_SOURCES_PER_RUN = 20;

export const FEED_KINDS = ['ENTRACKR', 'INC42', 'TECHCRUNCH'] as const;
export const BOARD_KINDS = ['GREENHOUSE', 'LEVER', 'ASHBY', 'RECRUITEE', 'WORKABLE', 'SMARTRECRUITERS'] as const;

export type FeedKind = (typeof FEED_KINDS)[number];
export type BoardKind = (typeof BOARD_KINDS)[number];
export type SourceKind = BoardKind | FeedKind | 'CAREERS_PAGE' | 'HACKER_NEWS' | 'REMOTE_OK' | 'REMOTIVE' | 'HIMALAYAS' | 'JOBICY' | 'ARBEITNOW' | 'WORKING_NOMADS' | 'WE_WORK_REMOTELY' | 'YC_DIRECTORY' | 'HUNTER';
export type Origin = SourceKind | 'MANUAL' | 'CSV';

export const REMOTE_POLICIES = ['UNKNOWN', 'REMOTE', 'HYBRID', 'ONSITE'] as const;
export const EMPLOYMENT_TYPES = ['UNKNOWN', 'FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP'] as const;
export const EMAIL_SOURCES = ['PUBLIC_PAGE', 'USER_IMPORT', 'HUNTER', 'PROSPEO', 'PATTERN_GUESS', 'OTHER'] as const;

export type RemotePolicy = (typeof REMOTE_POLICIES)[number];
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export type EmailSource = (typeof EMAIL_SOURCES)[number];

export type Provenance = {
  // Null only for a file row that has no link: the evidence then names the file and row.
  sourceUrl: string | null;
  retrievedAt: string;
  evidence: string;
};

export type CompanyDraft = {
  // Set when the owner picked an existing company.
  id?: string;
  name: string;
  website?: string;
  linkedinUrl?: string;
  careersUrl?: string;
};

export type PersonDraft = {
  firstName: string;
  lastName: string;
  title?: string;
  profileUrl?: string;
  relevance?: string;
};

export type EmailDraft = { address: string; source: EmailSource };

export type JobDraft = {
  title: string;
  url?: string;
  location?: string;
  remotePolicy: RemotePolicy;
  employmentType: EmploymentType;
  // Only what the posting states.
  salaryRange?: string;
  description?: string;
  atsProvider?: string;
  externalKey?: string;
  postedAt?: string;
  // Only when the source states when the listing ends.
  expiresAt?: string;
};

export type FundingDraft = {
  headline: string;
  amount?: string;
  round?: string;
  announcedOn?: string;
};

// One thing found or typed in, before anything is saved.
export type Candidate = {
  key: string;
  origin: Origin;
  provenance: Provenance;
  company?: CompanyDraft;
  person?: PersonDraft;
  email?: EmailDraft;
  job?: JobDraft;
  funding?: FundingDraft;
};

export type Part = 'company' | 'person' | 'email' | 'job' | 'signal';

export type MatchKind = 'NEW' | 'EXISTS' | 'POSSIBLE_DUPLICATE' | 'NOT_IMPORTABLE';

export type RecordRef = { objectNameSingular: string; id: string; label: string };

export type PreviewRow = {
  key: string;
  kind: 'job' | 'person' | 'company' | 'funding';
  label: string;
  // About the main record of the row (job, else person, else company).
  match: MatchKind;
  matched?: RecordRef;
  // What importing this row would add. An existing record can still gain an address or a signal.
  adds: Part[];
  selectedByDefault: boolean;
  notes: string[];
  candidate: Candidate;
};

export type PreviewSummary = { found: number; new: number; existing: number; possible: number; notImportable: number };

export type PreviewResult = { rows: PreviewRow[]; summary: PreviewSummary; notices: string[] };

export type ImportResult = {
  runId?: string;
  created: { companies: number; people: number; contactMethods: number; jobs: number };
  signalsAdded: number;
  // Rows saved by their main record: new, or matching one already there. For the run's counts.
  matched?: { new: number; duplicates: number };
  skipped: { key: string; reason: string }[];
  failed: { key: string; message: string }[];
};

export type ManualInput = {
  // Stored as the source. It is never opened.
  link: string;
  note?: string;
  company?: { id?: string; name: string; website?: string; careersUrl?: string };
  person?: {
    firstName: string;
    lastName?: string;
    title?: string;
    relevance?: string;
    email?: string;
    // published: printed on a public page. guess: made up from a pattern. Left out: treated as a guess.
    emailOrigin?: 'published' | 'guess' | 'other';
  };
  job?: {
    title: string;
    location?: string;
    remotePolicy?: RemotePolicy;
    employmentType?: EmploymentType;
    salaryRange?: string;
  };
};

export const CSV_FIELDS = [
  'skip',
  'companyName',
  'companyWebsite',
  'fullName',
  'firstName',
  'lastName',
  'position',
  'email',
  'profileLink',
  'sourceLink',
  'note',
  'connectedOn',
  'jobTitle',
  'jobLink',
  'location',
] as const;

export type CsvField = (typeof CSV_FIELDS)[number];

// Keyed by the column header as it appears in the file.
export type CsvMapping = Record<string, CsvField>;

export type CsvInput = { fileName: string; text: string; mapping?: CsvMapping };

export type SourceRequest = {
  kind: SourceKind;
  // Board name for a job board, or the page link for a careers page. Feeds need none.
  handle?: string;
  // Required for job boards and careers pages unless companyId is given.
  companyName?: string;
  companyId?: string;
};

export type RunCriteria = {
  // A job matches when its title contains any of these.
  roles?: string[];
  // A job matches when its location contains any of these. "Worldwide remote" means stated as remote.
  places?: string[];
  workArrangements?: Exclude<RemotePolicy, 'UNKNOWN'>[];
  postedWithinDays?: number | null;
  limit?: number;
};

export type FailureReason =
  | 'blocked'
  | 'rate limited'
  | 'needs a login'
  | 'not found'
  | 'not allowed by robots.txt'
  | 'never fetched'
  | 'unsafe address'
  | 'too large'
  | 'out of time'
  | 'unreadable'
  | 'unreachable'
  | 'not set up'
  | 'not approved'
  | 'off';

export type RunState = 'RUNNING' | 'DONE' | 'PARTLY_DONE' | 'FAILED';

export type SourceOutcome = {
  kind: SourceKind;
  handle: string;
  label: string;
  status: 'DONE' | 'FAILED';
  reason?: FailureReason;
  message: string;
  found: number;
  retryAfterAt?: string;
  // Job boards linked from a careers page, to add as sources.
  suggestions?: { kind: BoardKind; handle: string }[];
};

export type RunResult = {
  runId: string;
  state: Exclude<RunState, 'RUNNING'>;
  sources: SourceOutcome[];
  preview: PreviewResult;
  // Jobs already saved whose "last checked" and listing state were updated by this run.
  refreshed: number;
  closed: number;
};

// Blueprint 7.4. Shown with each source; nothing here is a legal opinion.
export type SourcePolicy = {
  access: string;
  // The day the owner read the source's terms. Null until then: shown as not reviewed.
  termsReviewedOn: string | null;
  allowedFields: string;
  rateLimit: string;
  retention: string;
};

export type SourceStatus = {
  kind: SourceKind;
  name: string;
  finds: 'Jobs' | 'Companies' | 'People';
  limits: string;
  policy?: SourcePolicy & { enabled: boolean };
  status: 'Ready' | 'Off' | 'Error';
  // Absent for a job board or careers page that has not been added yet.
  handle?: string;
  recordId?: string;
  companyId?: string;
  lastRunAt?: string;
  lastMessage?: string;
  retryAfterAt?: string;
  // The owner turned on automatic checking.
  scheduled?: boolean;
  // Why Knitting will not fetch this source until the owner changes its rule under Sources.
  blocked?: string;
};

export const REVIEW_STATUSES = ['UNREVIEWED', 'APPROVED', 'RESTRICTED', 'MANUAL_ONLY', 'DISABLED'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export type SourceCategory = 'job_board' | 'ats' | 'company_intelligence' | 'funding_news' | 'professional_network' | 'talent_network' | 'people_intelligence' | 'community';

// A reading of public pages in docs/JOB_SOURCES_RESEARCH.md, not legal advice.
export type Verdict = 'OK with conditions' | 'Not allowed' | 'Manual only' | 'Terms not read' | 'Depends on each site' | 'Not researched';

// What is known about a provider. The owner's decision about it is kept in the CRM.
export type Provider = {
  key: string;
  name: string;
  category: SourceCategory;
  // False: Knitting has no way to read it, and never asks it anything.
  connector: boolean;
  access: string;
  // Requests to these hosts need this provider approved.
  hosts: string[];
  website: string;
  docsUrl?: string;
  termsUrl?: string;
  verdict: Verdict;
  condition?: string;
  stores?: string;
  rateLimit?: string;
  retention?: string;
};

export type RegistryEntry = Provider & {
  reviewStatus: ReviewStatus;
  reviewedOn?: string;
  reviewNote?: string;
  isOn: boolean;
  // Why Knitting will not fetch it. Absent when it may.
  blocked?: string;
  lastRunAt?: string;
  lastError?: string;
  // Saved boards or feeds set to check automatically that are waiting on this rule.
  paused: number;
};

export type ReviewInput = {
  providerKey: string;
  reviewStatus: ReviewStatus;
  // YYYY-MM-DD, chosen by the owner. The server never fills it in.
  reviewedOn?: string;
  reviewNote?: string;
};
