import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { readAiSettings } from 'src/ai/settings';
import {
  type AnalyticsData,
  budgetStanding,
  fetchAnalytics,
  isEmpty,
  MIN_SAMPLE,
  periodFor,
  replyRateText,
  runRows,
  shareText,
  sourceRows,
} from 'src/components/analytics-model';
import { AnalyticsError, AnalyticsLoading, AnalyticsView, type AnalyticsViewProps } from 'src/components/analytics-view';
import {
  describeOutcome,
  fetchDraftOutcome,
  fetchEntryOutcome,
  OUTCOME_DISPLAY,
  OUTCOME_TEXT,
  OUTCOME_VALUES,
  type OutcomeSnapshot,
} from 'src/components/outcome-model';
import { OutcomeError, OutcomeLoading, OutcomeView } from 'src/components/outcome-view';
import {
  ANALYTICS_COMPONENT_ID,
  ANALYTICS_PAGE_ID,
  DRAFT_OUTCOME_COMPONENT_ID,
  PIPELINE_ENTRY_FIELDS_VIEW_ID,
  PIPELINE_OUTCOME_COMPONENT_ID,
} from 'src/components/screen-ids';
import { FIELD_IDS, OBJECT_IDS } from 'src/constants/universal-identifiers';
import analyticsNavigation from 'src/navigation-menu-items/analytics.navigation-menu-item';
import campaignContact from 'src/objects/campaign-contact.object';
import analyticsPage from 'src/page-layouts/analytics.page-layout';
import draftPage from 'src/page-layouts/draft-record.page-layout';
import pipelineEntryPage from 'src/page-layouts/pipeline-entry-record.page-layout';
import pipelineEntryFields from 'src/views/pipeline-entry-fields.view';

const SENDER = { kind: 'ok', url: 'http://127.0.0.1:3100' } as const;
const NOW = new Date('2026-12-08T09:00:00.000Z');
const render = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element);
const noop = () => {};

const snapshot = (overrides: Partial<OutcomeSnapshot> = {}): OutcomeSnapshot => ({
  entry: { id: 'entry-1', name: 'Asha Rao · Northwind Labs', outcome: 'NONE' },
  addresses: [],
  sent: true,
  senderBounced: false,
  ...overrides,
});

const entryWith = (outcome: OutcomeSnapshot['entry'] extends infer T ? (T extends { outcome: infer O } ? O : never) : never) => ({
  id: 'entry-1',
  name: 'Asha Rao · Northwind Labs',
  outcome,
});

// A stand-in CRM: answers each query from a table keyed by its root name.
const fakeClient = (answers: Record<string, (args: any) => any>) => {
  const asked: { name: string; args: any }[] = [];

  return {
    asked,
    query: async (selection: any) => {
      const [name] = Object.keys(selection);
      const args = selection[name].__args ?? {};

      asked.push({ name, args });

      return { [name]: answers[name]?.(args) ?? null };
    },
  };
};

const edges = (nodes: object[]) => ({ totalCount: nodes.length, pageInfo: { hasNextPage: false, endCursor: null }, edges: nodes.map((node) => ({ node })) });

describe('outcome option words', () => {
  it('match the labels of the pipeline entry Outcome field', () => {
    const field = (campaignContact.config as any).fields.find((entry: any) => entry.name === 'outcome');
    const labels = Object.fromEntries(field.options.map((option: any) => [option.value, option.label]));

    expect(Object.keys(labels).sort()).toEqual([...OUTCOME_VALUES, 'NONE'].sort());
    for (const value of OUTCOME_VALUES) expect(OUTCOME_DISPLAY[value].word).toBe(labels[value]);
    for (const label of Object.values(labels)) expect(label).not.toContain(',');
  });

  it('gives every outcome a word and a glyph, so it is never shown by colour alone', () => {
    for (const display of Object.values(OUTCOME_DISPLAY)) {
      expect(display.word.length).toBeGreaterThan(0);
      expect(display.glyph.length).toBeGreaterThan(0);
    }
  });
});

describe('describeOutcome', () => {
  it('explains that a draft without a pipeline entry has nowhere to record an outcome', () => {
    const model = describeOutcome(snapshot({ entry: undefined }), SENDER, false);

    expect(model.hint).toBe(OUTCOME_TEXT.noEntry);
    expect(model.entryId).toBeUndefined();
    expect(model.notice).toBeUndefined();
  });

  it('asks to wait until the email is sent, then to record the outcome', () => {
    expect(describeOutcome(snapshot({ sent: false }), SENDER, false).hint).toBe(OUTCOME_TEXT.notSent);
    expect(describeOutcome(snapshot(), SENDER, false)).toMatchObject({ hint: OUTCOME_TEXT.record, actionLabel: 'Record outcome' });
    expect(describeOutcome(snapshot(), SENDER, true).hint).toBe(OUTCOME_TEXT.recordHere);
  });

  it('offers to change an outcome that is already recorded, without a notice', () => {
    const model = describeOutcome(snapshot({ entry: entryWith('INTERVIEW') }), SENDER, false);

    expect(model).toMatchObject({ status: OUTCOME_DISPLAY.INTERVIEW, actionLabel: 'Change outcome', entryId: 'entry-1' });
    expect(model.notice).toBeUndefined();
  });

  it.each([
    ['OPT_OUT', 'Opt-out'],
    ['BOUNCED', 'Bounce'],
  ] as const)('tells the owner to add the address to the sender suppression list after %s', (outcome, reason) => {
    const notice = describeOutcome(snapshot({ entry: entryWith(outcome), addresses: ['asha@northwind.example'] }), SENDER, true).notice!;

    expect(notice.link).toBe('http://127.0.0.1:3100/suppression');
    expect(notice.addresses).toEqual(['asha@northwind.example']);
    expect(notice.text).toContain('Knitting cannot do this for you');
    expect(notice.text).toContain('asha@northwind.example');
    expect(notice.text).toContain(`reason ${reason}`);
    expect(notice.title).toContain('suppression list in the sender');
  });

  it('still gives the instruction when the sender address is not set, and says why the link is missing', () => {
    const notice = describeOutcome(snapshot({ entry: entryWith('OPT_OUT') }), { kind: 'missing' }, true).notice!;

    expect(notice.link).toBeUndefined();
    expect(notice.linkProblem).toBe(OUTCOME_TEXT.missingSenderUrl);
    expect(notice.text).toContain('refuses to email this contact');
  });
});

describe('reading outcomes', () => {
  it('reads a draft, its pipeline entry and, after an opt out, its address', async () => {
    const client = fakeClient({
      outreachMessage: () => ({ id: 'draft-1', senderStatus: 'SENT', pipelineEntryId: 'entry-1', contactMethodId: 'method-1' }),
      campaignContact: () => ({ id: 'entry-1', name: 'Asha', outcome: 'OPT_OUT' }),
      contactMethods: (args) => {
        expect(args.filter).toEqual({ id: { in: ['method-1'] } });

        return edges([{ id: 'method-1', name: 'asha@northwind.example' }]);
      },
    });

    expect(await fetchDraftOutcome(client, 'draft-1')).toEqual({
      entry: { id: 'entry-1', name: 'Asha', outcome: 'OPT_OUT' },
      addresses: ['asha@northwind.example'],
      sent: true,
      senderBounced: false,
    });
  });

  it('does not read addresses when the outcome needs no suppression', async () => {
    const client = fakeClient({
      outreachMessage: () => ({ id: 'draft-1', senderStatus: 'REPLIED', pipelineEntryId: 'entry-1', contactMethodId: 'method-1' }),
      campaignContact: () => ({ id: 'entry-1', name: 'Asha', outcome: 'POSITIVE_REPLY' }),
    });

    expect((await fetchDraftOutcome(client, 'draft-1'))?.addresses).toEqual([]);
    expect(client.asked.map(({ name }) => name)).toEqual(['outreachMessage', 'campaignContact']);
  });

  it('returns nothing for a deleted draft, and no entry for a draft without one', async () => {
    expect(await fetchDraftOutcome(fakeClient({}), 'gone')).toBeUndefined();

    const result = await fetchDraftOutcome(fakeClient({ outreachMessage: () => ({ id: 'draft-1', senderStatus: 'DRAFT' }) }), 'draft-1');

    expect(result).toMatchObject({ entry: undefined, sent: false });
  });

  it('on a pipeline entry, lists the addresses that were emailed and notices a bounce the sender recorded', async () => {
    const client = fakeClient({
      campaignContact: () => ({ id: 'entry-1', name: 'Asha', outcome: 'BOUNCED' }),
      outreachMessages: (args) => {
        expect(args.filter).toEqual({ pipelineEntryId: { eq: 'entry-1' } });

        return edges([
          { id: 'm1', senderStatus: 'BOUNCED', contactMethodId: 'method-1' },
          { id: 'm2', senderStatus: 'DRAFT', contactMethodId: 'method-2' },
        ]);
      },
      contactMethods: (args) => {
        expect(args.filter).toEqual({ id: { in: ['method-1'] } });

        return edges([{ id: 'method-1', name: 'asha@northwind.example' }]);
      },
    });

    expect(await fetchEntryOutcome(client, 'entry-1')).toMatchObject({
      addresses: ['asha@northwind.example'],
      sent: true,
      senderBounced: true,
    });
  });
});

describe('outcome widget', () => {
  it('shows the notice as an alert with the address, the link and the plain instruction', () => {
    const model = describeOutcome(snapshot({ entry: entryWith('OPT_OUT'), addresses: ['asha@northwind.example'] }), SENDER, false);
    const html = render(createElement(OutcomeView, { model, onOpenEntry: noop }));

    expect(html).toContain('role="alert"');
    expect(html).toContain('asha@northwind.example');
    expect(html).toContain('href="http://127.0.0.1:3100/suppression"');
    expect(html).toContain('Knitting cannot do this for you');
    expect(html).toContain('Change outcome');
    expect(html).toContain('never sends');
    expect(html).not.toMatch(/undefined|NaN/);
  });

  it('mentions that the sender may already have added a bounce it recorded', () => {
    const model = describeOutcome(snapshot({ entry: entryWith('BOUNCED'), senderBounced: true }), SENDER, true);
    const html = render(createElement(OutcomeView, { model }));

    expect(html).toContain('The sender also recorded this bounce');
    expect(html).toContain('No email address is linked here');
    // On the entry page the native field is right below, so there is no button.
    expect(html).not.toContain('<button');
  });

  it('has loading and error states', () => {
    expect(render(createElement(OutcomeLoading))).toContain('Loading the outcome');

    const error = render(createElement(OutcomeError, { message: 'Network down', onRetry: noop }));

    expect(error).toContain('Could not load the outcome: Network down.');
    expect(error).toContain('Try again');
  });
});

describe('record pages', () => {
  const widgetIds = (layout: any) =>
    layout.config.tabs.flatMap((tab: any) => tab.widgets.map((widget: any) => widget.configuration.frontComponentUniversalIdentifier ?? widget.configuration.viewUniversalIdentifier));

  it('puts the outcome widget on the draft page and on a new pipeline entry page with the native tabs', () => {
    expect(widgetIds(draftPage)).toContain(DRAFT_OUTCOME_COMPONENT_ID);

    const config = (pipelineEntryPage as any).config;

    expect(config.objectUniversalIdentifier).toBe(OBJECT_IDS.campaignContact);
    expect(config.tabs.map((tab: any) => tab.title)).toEqual(['Home', 'Timeline', 'Tasks', 'Notes', 'Files']);
    expect(widgetIds(pipelineEntryPage).slice(0, 2)).toEqual([PIPELINE_OUTCOME_COMPONENT_ID, PIPELINE_ENTRY_FIELDS_VIEW_ID]);
  });

  it('keeps every widget index on the draft page distinct', () => {
    const indexes = (draftPage as any).config.tabs[0].widgets.map((widget: any) => widget.position.index);

    expect(new Set(indexes).size).toBe(indexes.length);
  });

  it('shows the native Outcome field first on the pipeline entry page', () => {
    const fields = (pipelineEntryFields as any).config.fields;

    expect(fields[0].fieldMetadataUniversalIdentifier).toBe(FIELD_IDS.campaignContact.outcome);
    expect(new Set(fields.map((field: any) => field.fieldMetadataUniversalIdentifier)).size).toBe(fields.length);
  });
});

describe('analytics numbers', () => {
  it('uses calendar months in India', () => {
    const thisMonth = periodFor('THIS_MONTH', NOW);
    const lastMonth = periodFor('LAST_MONTH', NOW);

    expect(thisMonth).toMatchObject({ label: 'December 2026', start: new Date('2026-11-30T18:30:00.000Z') });
    expect(thisMonth.end).toBeUndefined();
    expect(lastMonth).toMatchObject({ label: 'November 2026', start: new Date('2026-10-31T18:30:00.000Z'), end: thisMonth.start });
    expect(periodFor('LAST_90_DAYS', NOW).start).toEqual(new Date(NOW.getTime() - 90 * 86_400_000));
    // 1 December 00:10 in India is still the evening of 30 November in UTC.
    expect(periodFor('THIS_MONTH', new Date('2026-11-30T18:40:00.000Z')).label).toBe('December 2026');
  });

  it('shows a share only from 20, and always with the counts', () => {
    expect(MIN_SAMPLE).toBe(20);
    expect(shareText(3, 19)).toBe('3 of 19');
    expect(shareText(6, 20)).toBe('30% (6 of 20)');
    expect(replyRateText(2, 5)).toBe('Too few emails to compare (n = 5)');
    expect(replyRateText(6, 50)).toBe('12% (6 of 50)');
  });

  it('groups addresses by source and verification state', () => {
    expect(
      sourceRows([
        { source: 'HUNTER', verificationState: 'VALID' },
        { source: 'HUNTER', verificationState: 'CATCH_ALL' },
        { source: 'PATTERN_GUESS', verificationState: 'UNVERIFIED' },
        { source: null, verificationState: 'UNKNOWN' },
      ]),
    ).toEqual([
      { source: 'HUNTER', label: 'Hunter', found: 2, valid: 1, invalidOrRisky: 1, unchecked: 0 },
      { source: 'PATTERN_GUESS', label: 'Pattern guess', found: 1, valid: 0, invalidOrRisky: 0, unchecked: 1 },
      { source: 'OTHER', label: 'Other', found: 1, valid: 0, invalidOrRisky: 0, unchecked: 1 },
    ]);
  });

  it('adds up discovery runs by the sources they used', () => {
    expect(
      runRows([
        { name: 'Greenhouse', state: 'DONE', foundCount: 10, newCount: 6, duplicateCount: 4, errorCount: 0 },
        { name: 'Greenhouse', state: 'FAILED', foundCount: null, newCount: null, duplicateCount: null, errorCount: 1 },
        { name: 'Lever', state: 'DONE', foundCount: 3, newCount: 3, duplicateCount: 0, errorCount: 0 },
      ]),
    ).toEqual([
      { name: 'Greenhouse', runs: 2, failed: 1, found: 10, added: 6, duplicates: 4, errors: 1 },
      { name: 'Lever', runs: 1, failed: 0, found: 3, added: 3, duplicates: 0, errors: 0 },
    ]);
  });

  it('names the budget state in words', () => {
    const settings = readAiSettings({});

    expect(budgetStanding(1, settings).word).toBe('Under budget');
    expect(budgetStanding(settings.softAlertUsd, settings).word).toBe('Alert reached');
    expect(budgetStanding(settings.hardStopUsd, settings).word).toBe('Stopped: new AI tasks are paused');
    expect(budgetStanding(1, settings).line).toBe(`Alert at $${settings.softAlertUsd} · stops at $${settings.hardStopUsd}`);
  });
});

describe('fetchAnalytics', () => {
  const run = (answers: Record<string, (args: any) => any>) => {
    const client = fakeClient(answers);

    return { client, result: fetchAnalytics(client, 'THIS_MONTH', NOW) };
  };
  const has = (args: any, text: string) => JSON.stringify(args.filter ?? {}).includes(text);

  it('counts sends by the sentAt copy, outcomes for all time and AI spend including deleted tasks', async () => {
    const { client, result } = run({
      companies: (args) => ({ totalCount: has(args, 'createdAt') ? 4 : 9 }),
      people: () => ({ totalCount: 7 }),
      contactMethods: (args) =>
        has(args, 'VALID')
          ? { totalCount: 1 }
          : edges([
              { source: 'HUNTER', verificationState: 'VALID' },
              { source: 'USER_IMPORT', verificationState: 'UNVERIFIED' },
            ]),
      outreachMessages: (args) => {
        if (has(args, 'REPLIED')) return { totalCount: 1 };
        if (has(args, 'BOUNCED')) return { totalCount: 1 };
        if (has(args, '"sentAt":{"gte"')) return { totalCount: 5 };
        if (has(args, '"sentAt":{"is":"NOT_NULL"}') && has(args, 'createdAt')) return { totalCount: 4 };
        if (has(args, 'NOT_NULL')) return { totalCount: 12 };

        return { totalCount: 6 };
      },
      discoveryRuns: () => edges([{ name: 'Greenhouse', state: 'DONE', foundCount: 10, newCount: 6, duplicateCount: 4, errorCount: 0 }]),
      aiUsages: (args) => {
        expect(has(args, 'deletedAt')).toBe(true);

        return edges([
          { state: 'DONE', inputTokens: 1000, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0, estimatedCostUsd: 0.25 },
          { state: 'UNKNOWN', inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, estimatedCostUsd: 0.5 },
        ]);
      },
      campaignContacts: (args) => {
        expect(args.filter).toEqual({ outcome: { in: [...OUTCOME_VALUES] } });

        return edges([{ outcome: 'POSITIVE_REPLY' }, { outcome: 'INTERVIEW' }, { outcome: 'OPT_OUT' }]);
      },
    });
    const data = await result;

    expect(data.funnel).toEqual({ companies: 4, people: 7, addresses: 2, valid: 1, drafts: 6, draftsSent: 4 });
    expect(data.outreach).toEqual({ sent: 5, markedReplied: 1, markedBounced: 1 });
    expect(data.standing).toMatchObject({ sentThisMonth: 5, sentAllTime: 12, thisMonth: 'December 2026', aiMonthUsd: 0.75, recordsAllTime: 16 });
    expect(data.standing.outcomes).toMatchObject({ POSITIVE_REPLY: 1, INTERVIEW: 1, OPT_OUT: 1, BOUNCED: 0 });
    expect(data.ai).toEqual({ tasks: 2, tokens: 1200, costUsd: 0.75, unknownCost: 1, truncated: false });
    expect(data.runs.rows).toHaveLength(1);

    // Every query is bounded by the period, except the all-time and this-month ones.
    const created = client.asked.filter(({ args }) => has(args, 'createdAt'));

    for (const { args } of created) expect(has(args, '2026-11-30T18:30:00.000Z')).toBe(true);
  });

  it('stops listing after 2000 records and says so', async () => {
    let pages = 0;
    const { result } = run({
      contactMethods: (args) => {
        if (has(args, 'VALID')) return { totalCount: 0 };
        pages += 1;

        return {
          totalCount: 5000,
          pageInfo: { hasNextPage: true, endCursor: `cursor-${pages}` },
          edges: Array.from({ length: 200 }, () => ({ node: { source: 'USER_IMPORT', verificationState: 'UNVERIFIED' } })),
        };
      },
    });
    const data = await result;

    expect(pages).toBe(10);
    expect(data.sources).toMatchObject({ total: 5000, truncated: true });
    expect(data.funnel.addresses).toBe(5000);
  });

  it('surfaces a failed request instead of showing zeros', async () => {
    const client = {
      query: async () => {
        throw new Error('Too many requests');
      },
    };

    await expect(fetchAnalytics(client, 'LAST_MONTH', NOW)).rejects.toThrow('Too many requests');
  });
});

const sample = (overrides: Partial<AnalyticsData> = {}): AnalyticsData => {
  const outcomes = Object.fromEntries([...OUTCOME_VALUES, 'NONE'].map((value) => [value, 0])) as AnalyticsData['standing']['outcomes'];

  return {
    period: periodFor('THIS_MONTH', NOW),
    funnel: { companies: 4, people: 7, addresses: 12, valid: 5, drafts: 6, draftsSent: 4 },
    sources: { rows: sourceRows([{ source: 'HUNTER', verificationState: 'VALID' }]), total: 1, truncated: false },
    outreach: { sent: 5, markedReplied: 1, markedBounced: 0 },
    runs: { rows: [], total: 0, truncated: false },
    ai: { tasks: 2, tokens: 1200, costUsd: 0.75, unknownCost: 0, truncated: false },
    standing: { sentThisMonth: 5, thisMonth: 'December 2026', sentAllTime: 12, outcomes: { ...outcomes, POSITIVE_REPLY: 2, INTERVIEW: 1 }, outcomesTruncated: false, aiMonthUsd: 0.75, recordsAllTime: 11 },
    ...overrides,
  };
};

const props = (data: AnalyticsData, extra: Partial<AnalyticsViewProps> = {}): AnalyticsViewProps => ({
  data,
  periodKey: 'THIS_MONTH',
  onPeriod: noop,
  senderUrl: 'http://127.0.0.1:3100',
  aiSettings: readAiSettings({}),
  ...extra,
});

describe('analytics screen', () => {
  it('shows counts, labels the sent numbers as copies and shows no share from a small sample', () => {
    const html = render(createElement(AnalyticsView, props(sample())));

    expect(html).toContain('<h1');
    expect(html).toContain('Analytics');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('copy from the sender');
    expect(html).toContain('Too few emails to compare (n = 12)');
    expect(html).toContain('5 of 12');
    expect(html).not.toMatch(/\d+% \(/);
    expect(html).toContain('href="http://127.0.0.1:3100/controls"');
    expect(html).toContain('The sender’s own count is the one that limits sending');
    expect(html).toContain('Under budget');
    expect(html).toContain('No discovery runs in December 2026.');
    expect(html).toContain('cost per valid address is not shown');
    expect(html).not.toMatch(/undefined|NaN|null/);
  });

  it('shows rates once there are enough emails', () => {
    const data = sample();

    data.standing.sentAllTime = 50;
    data.standing.outcomes.POSITIVE_REPLY = 5;
    data.funnel = { ...data.funnel, addresses: 40, valid: 10 };

    const html = render(createElement(AnalyticsView, props(data)));

    expect(html).toContain('12% (6 of 50)');
    expect(html).toContain('25% (10 of 40)');
  });

  it('says what is missing when the sender address is not set', () => {
    const html = render(createElement(AnalyticsView, props(sample(), { senderUrl: undefined, senderUrlProblem: 'The sender address is not set.' })));

    expect(html).toContain('The sender address is not set.');
    expect(html).not.toContain('/controls');
  });

  it('has an empty state for a fresh install', () => {
    const outcomes = sample().standing.outcomes;

    for (const key of Object.keys(outcomes)) outcomes[key as keyof typeof outcomes] = 0;

    const empty = sample({
      funnel: { companies: 0, people: 0, addresses: 0, valid: 0, drafts: 0, draftsSent: 0 },
      sources: { rows: [], total: 0, truncated: false },
      outreach: { sent: 0, markedReplied: 0, markedBounced: 0 },
      ai: { tasks: 0, tokens: 0, costUsd: 0, unknownCost: 0, truncated: false },
      standing: { sentThisMonth: 0, thisMonth: 'December 2026', sentAllTime: 0, outcomes, outcomesTruncated: false, aiMonthUsd: 0, recordsAllTime: 0 },
    });

    expect(isEmpty(empty)).toBe(true);
    expect(isEmpty(sample())).toBe(false);

    const html = render(createElement(AnalyticsView, props(empty)));

    expect(html).toContain('Nothing to measure yet. Numbers appear after your first discovery run or sent email.');
    expect(html).not.toContain('<table');
  });

  it('has loading and error states that keep the period control', () => {
    const loading = render(createElement(AnalyticsLoading, { periodKey: 'LAST_MONTH', onPeriod: noop }));

    expect(loading).toContain('Loading analytics');
    expect(loading).toContain('Last month');

    const error = render(createElement(AnalyticsError, { message: 'Network down', onRetry: noop, periodKey: 'THIS_MONTH', onPeriod: noop }));

    expect(error).toContain('role="alert"');
    expect(error).toContain('Could not load analytics: Network down.');
    expect(error).toContain('Try again');
  });

  it('is a page in the sidebar', () => {
    const tab = (analyticsPage as any).config.tabs[0];

    expect((analyticsPage as any).config.universalIdentifier).toBe(ANALYTICS_PAGE_ID);
    expect(tab.widgets[0].configuration.frontComponentUniversalIdentifier).toBe(ANALYTICS_COMPONENT_ID);
    expect((analyticsNavigation as any).config).toMatchObject({ name: 'Analytics', icon: 'IconChartBar', pageLayoutUniversalIdentifier: ANALYTICS_PAGE_ID });
  });
});
