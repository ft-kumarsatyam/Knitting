// Analytics (DESIGN_SPEC 4.9): counts read from the CRM, nothing estimated or compared with a
// baseline. Sending numbers are copies the sender wrote back; the sender holds the real limit.
import { monthStart } from 'src/ai/budget';
import { type AiSettings } from 'src/ai/settings';
import { OUTCOME_VALUES, type OutcomeValue, REPLY_OUTCOMES, toOutcome } from 'src/components/outcome-model';
import { type StatusDisplay } from 'src/components/ui';

type QueryClient = { query: (selection: any) => Promise<any> };

export type PeriodKey = 'THIS_MONTH' | 'LAST_MONTH' | 'LAST_90_DAYS';

export const PERIOD_OPTIONS: { value: PeriodKey; label: string }[] = [
  { value: 'THIS_MONTH', label: 'This month' },
  { value: 'LAST_MONTH', label: 'Last month' },
  { value: 'LAST_90_DAYS', label: 'Last 90 days' },
];

export type Period = { key: PeriodKey; label: string; start: Date; end?: Date };

// A share is shown only from this many; below it, only the counts.
export const MIN_SAMPLE = 20;
const PAGE_SIZE = 200;
const MAX_PAGES = 10;
export const MAX_LISTED = PAGE_SIZE * MAX_PAGES;
const DAY_MS = 86_400_000;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const monthLabel = (instant: Date) => {
  const local = new Date(instant.getTime() + IST_OFFSET_MS);

  return `${MONTHS[local.getUTCMonth()]} ${local.getUTCFullYear()}`;
};

export const periodFor = (key: PeriodKey, now: Date): Period => {
  const thisMonth = monthStart(now);

  if (key === 'LAST_MONTH') {
    const start = monthStart(new Date(thisMonth.getTime() - 1));

    return { key, label: monthLabel(start), start, end: thisMonth };
  }
  if (key === 'LAST_90_DAYS') return { key, label: 'the last 90 days', start: new Date(now.getTime() - 90 * DAY_MS) };

  return { key, label: monthLabel(now), start: thisMonth };
};

const within = (field: string, period: Period) => [
  { [field]: { gte: period.start.toISOString() } },
  ...(period.end ? [{ [field]: { lt: period.end.toISOString() } }] : []),
];

const all = (...filters: object[]) => ({ and: filters });

// AI usage that was deleted still counts, as in the budget stop (src/ai/budget.ts).
const WITH_DELETED = { or: [{ deletedAt: { is: 'NULL' } }, { deletedAt: { is: 'NOT_NULL' } }] };

const count = async (client: QueryClient, plural: string, filter: object): Promise<number> => {
  const result = await client.query({ [plural]: { __args: { filter }, totalCount: true } });

  return Number(result?.[plural]?.totalCount ?? 0);
};

type Listed = { records: any[]; total: number; truncated: boolean };

const list = async (client: QueryClient, plural: string, fields: object, filter: object): Promise<Listed> => {
  const records: any[] = [];
  let after: string | undefined;
  let total = 0;
  let pages = 0;
  let hasNext = false;

  do {
    const page = (
      await client.query({
        [plural]: {
          __args: { first: PAGE_SIZE, filter, ...(after ? { after } : {}) },
          totalCount: true,
          pageInfo: { hasNextPage: true, endCursor: true },
          edges: { node: { id: true, ...fields } },
        },
      })
    )?.[plural];

    records.push(...(page?.edges ?? []).map((edge: { node: object }) => edge.node));
    total = Number(page?.totalCount ?? records.length);
    hasNext = Boolean(page?.pageInfo?.hasNextPage && page?.pageInfo?.endCursor);
    after = hasNext ? page.pageInfo.endCursor : undefined;
    pages += 1;
  } while (after && pages < MAX_PAGES);

  return { records, total, truncated: hasNext };
};

// Contact method sources and verification states, in the field's own words.
export const SOURCE_LABELS: Record<string, string> = {
  PUBLIC_PAGE: 'Public page',
  USER_IMPORT: 'User import',
  HUNTER: 'Hunter',
  PROSPEO: 'Prospeo',
  PATTERN_GUESS: 'Pattern guess',
  OTHER: 'Other',
};

const INVALID_OR_RISKY = new Set(['INVALID', 'RISKY', 'CATCH_ALL', 'DISPOSABLE', 'ROLE_BASED']);

export type SourceRow = { source: string; label: string; found: number; valid: number; invalidOrRisky: number; unchecked: number };

export type RunRow = { name: string; runs: number; failed: number; found: number; added: number; duplicates: number; errors: number };

export type AnalyticsData = {
  period: Period;
  funnel: { companies: number; people: number; addresses: number; valid: number; drafts: number; draftsSent: number };
  sources: { rows: SourceRow[]; total: number; truncated: boolean };
  outreach: { sent: number; markedReplied: number; markedBounced: number };
  runs: { rows: RunRow[]; total: number; truncated: boolean };
  ai: { tasks: number; tokens: number; costUsd: number; unknownCost: number; truncated: boolean };
  // Not tied to the chosen period.
  standing: {
    sentThisMonth: number;
    thisMonth: string;
    sentAllTime: number;
    outcomes: Record<OutcomeValue, number>;
    outcomesTruncated: boolean;
    aiMonthUsd: number;
    recordsAllTime: number;
  };
};

const sumOf = (records: any[], field: string) => records.reduce((total, record) => total + (Number(record[field]) || 0), 0);

const money = (value: number) => Math.round(value * 1_000_000) / 1_000_000;

export const sourceRows = (methods: { source?: string | null; verificationState?: string | null }[]): SourceRow[] => {
  const rows = new Map<string, SourceRow>();

  for (const method of methods) {
    const source = method.source && SOURCE_LABELS[method.source] ? method.source : 'OTHER';
    const row = rows.get(source) ?? { source, label: SOURCE_LABELS[source], found: 0, valid: 0, invalidOrRisky: 0, unchecked: 0 };
    const state = method.verificationState ?? 'UNVERIFIED';

    row.found += 1;
    if (state === 'VALID') row.valid += 1;
    else if (INVALID_OR_RISKY.has(state)) row.invalidOrRisky += 1;
    else row.unchecked += 1;
    rows.set(source, row);
  }

  return Object.keys(SOURCE_LABELS).flatMap((source) => (rows.has(source) ? [rows.get(source)!] : []));
};

export const runRows = (runs: { name?: string | null; state?: string | null; foundCount?: number | null; newCount?: number | null; duplicateCount?: number | null; errorCount?: number | null }[]): RunRow[] => {
  const rows = new Map<string, RunRow>();

  for (const run of runs) {
    const name = run.name?.trim() || 'Unnamed run';
    const row = rows.get(name) ?? { name, runs: 0, failed: 0, found: 0, added: 0, duplicates: 0, errors: 0 };

    row.runs += 1;
    if (run.state === 'FAILED') row.failed += 1;
    row.found += Number(run.foundCount) || 0;
    row.added += Number(run.newCount) || 0;
    row.duplicates += Number(run.duplicateCount) || 0;
    row.errors += Number(run.errorCount) || 0;
    rows.set(name, row);
  }

  return [...rows.values()].sort((first, second) => second.found - first.found || first.name.localeCompare(second.name));
};

export const fetchAnalytics = async (client: QueryClient, key: PeriodKey, now: Date): Promise<AnalyticsData> => {
  const period = periodFor(key, now);
  const created = within('createdAt', period);
  const thisMonth = { key: 'THIS_MONTH' as const, label: monthLabel(now), start: monthStart(now) };

  const emails = { methodType: { eq: 'EMAIL' } };
  const [companies, people, methods, valid, drafts, draftsSent, sent, markedReplied, markedBounced, runs, ai, sentThisMonth, sentAllTime, outcomes, aiMonth, companiesAllTime, peopleAllTime] =
    await Promise.all([
      count(client, 'companies', all(...created)),
      count(client, 'people', all(...created)),
      list(client, 'contactMethods', { source: true, verificationState: true }, all(...created, emails)),
      count(client, 'contactMethods', all(...created, emails, { verificationState: { eq: 'VALID' } })),
      count(client, 'outreachMessages', all(...created)),
      count(client, 'outreachMessages', all(...created, { sentAt: { is: 'NOT_NULL' } })),
      count(client, 'outreachMessages', all(...within('sentAt', period))),
      count(client, 'outreachMessages', all(...within('sentAt', period), { senderStatus: { eq: 'REPLIED' } })),
      count(client, 'outreachMessages', all(...within('sentAt', period), { senderStatus: { eq: 'BOUNCED' } })),
      list(client, 'discoveryRuns', { name: true, state: true, foundCount: true, newCount: true, duplicateCount: true, errorCount: true }, all(...within('startedAt', period))),
      list(
        client,
        'aiUsages',
        { state: true, inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true, estimatedCostUsd: true },
        all(...within('startedAt', period), WITH_DELETED),
      ),
      count(client, 'outreachMessages', all(...within('sentAt', thisMonth))),
      count(client, 'outreachMessages', { sentAt: { is: 'NOT_NULL' } }),
      list(client, 'campaignContacts', { outcome: true }, { outcome: { in: [...OUTCOME_VALUES] } }),
      list(client, 'aiUsages', { estimatedCostUsd: true }, all(...within('startedAt', thisMonth), WITH_DELETED)),
      count(client, 'companies', {}),
      count(client, 'people', {}),
    ]);

  const outcomeCounts = Object.fromEntries([...OUTCOME_VALUES, 'NONE'].map((value) => [value, 0])) as Record<OutcomeValue, number>;

  for (const record of outcomes.records) outcomeCounts[toOutcome(record.outcome)] += 1;

  return {
    period,
    funnel: {
      companies,
      people,
      addresses: methods.total,
      valid,
      drafts,
      draftsSent,
    },
    sources: { rows: sourceRows(methods.records), total: methods.total, truncated: methods.truncated },
    outreach: { sent, markedReplied, markedBounced },
    runs: { rows: runRows(runs.records), total: runs.total, truncated: runs.truncated },
    ai: {
      tasks: ai.total,
      tokens: ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'].reduce((total, field) => total + sumOf(ai.records, field), 0),
      costUsd: money(sumOf(ai.records, 'estimatedCostUsd')),
      unknownCost: ai.records.filter((record) => record.state === 'UNKNOWN' || record.state === 'RUNNING').length,
      truncated: ai.truncated,
    },
    standing: {
      sentThisMonth,
      thisMonth: thisMonth.label,
      sentAllTime,
      outcomes: outcomeCounts,
      outcomesTruncated: outcomes.truncated,
      aiMonthUsd: money(sumOf(aiMonth.records, 'estimatedCostUsd')),
      recordsAllTime: companiesAllTime + peopleAllTime,
    },
  };
};

// "30% (6 of 20)" from MIN_SAMPLE on; below it only "6 of 15".
export const shareText = (part: number, whole: number): string =>
  whole >= MIN_SAMPLE ? `${Math.round((part / whole) * 100)}% (${part} of ${whole})` : `${part} of ${whole}`;

export const replyCount = (outcomes: Record<OutcomeValue, number>) => REPLY_OUTCOMES.reduce((total, value) => total + outcomes[value], 0);

export const replyRateText = (replies: number, sent: number): string =>
  sent >= MIN_SAMPLE ? `${Math.round((replies / sent) * 100)}% (${replies} of ${sent})` : `Too few emails to compare (n = ${sent})`;

export const budgetStanding = (spentUsd: number, settings: AiSettings): StatusDisplay & { line: string } => {
  const line = `Alert at $${settings.softAlertUsd} · stops at $${settings.hardStopUsd}`;

  if (spentUsd >= settings.hardStopUsd) return { word: 'Stopped: new AI tasks are paused', glyph: '⊘', tone: 'red', line };
  if (spentUsd >= settings.softAlertUsd) return { word: 'Alert reached', glyph: '⚠︎', tone: 'orange', line };

  return { word: 'Under budget', glyph: '✓', tone: 'green', line };
};

// True only for a workspace with nothing to count yet, whatever the period.
export const isEmpty = (data: AnalyticsData) =>
  data.standing.recordsAllTime === 0 &&
  data.standing.sentAllTime === 0 &&
  OUTCOME_VALUES.every((value) => data.standing.outcomes[value] === 0) &&
  data.standing.aiMonthUsd === 0 &&
  data.funnel.companies + data.funnel.people + data.funnel.addresses + data.funnel.drafts === 0 &&
  data.runs.total === 0 &&
  data.ai.tasks === 0;

export const formatUsd = (value: number) => (value > 0 && value < 0.01 ? 'under $0.01' : `$${value.toFixed(2)}`);

export const formatCount = (value: number) => value.toLocaleString('en-IN');
