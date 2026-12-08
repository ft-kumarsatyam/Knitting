// Entrackr, Inc42 and TechCrunch against hand-written feeds. No publisher was contacted.
import { describe, expect, it } from 'vitest';

import { importCandidates } from 'src/discovery/import';
import { runSources } from 'src/discovery/run';
import { companyFromHeadline, FEEDS, fundingCandidates, isFundingHeadline, parseRss } from 'src/discovery/sources/funding-feed';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample, status } from 'src/discovery/__tests__/helpers';

const NOW = new Date('2026-12-08T04:00:00.000Z');

const parse = (kind: 'ENTRACKR' | 'INC42' | 'TECHCRUNCH', file: string) =>
  fundingCandidates(kind, parseRss(sample(file), FEEDS[kind].name), NOW);

const web = (overrides: Parameters<typeof fakeWeb>[0] = {}) =>
  fakeWeb({
    [FEEDS.ENTRACKR.url]: sample('entrackr-rss.handwritten.xml'),
    [FEEDS.INC42.url]: sample('inc42-feed.handwritten.xml'),
    [FEEDS.TECHCRUNCH.url]: sample('techcrunch-venture.handwritten.xml'),
    ...overrides,
  });

const feeds = [{ kind: 'ENTRACKR' as const }, { kind: 'INC42' as const }, { kind: 'TECHCRUNCH' as const }];

describe('reading funding feeds', () => {
  it('takes company, amount, round and date from Entrackr, leaving unstated values empty', () => {
    const rows = parse('ENTRACKR', 'entrackr-rss.handwritten.xml');

    expect(rows.map((row) => [row.company?.name, row.funding?.amount, row.funding?.round])).toEqual([
      ['Examplepay', '$5 Mn', 'Series A'],
      // The $40 Mn is a valuation and the $2 Mn an earlier raise: neither is this raise.
      ['Samplekart', undefined, undefined],
      ['Mockly', 'INR 20 Cr', undefined],
    ]);
    expect(rows[0].funding?.announcedOn).toBe('2026-12-07T05:00:00.000Z');
    expect(rows[2].funding?.announcedOn).toBeUndefined();
  });

  it('keeps the link and a short snippet, never the article', () => {
    const [row] = parse('INC42', 'inc42-feed.handwritten.xml');

    expect(row).toMatchObject({
      company: { name: 'Trialmind' },
      funding: { amount: '$2.5 Mn', round: 'Seed' },
      provenance: { sourceUrl: 'https://inc42.com/buzz/trialmind-seed/', retrievedAt: NOW.toISOString() },
    });
    expect(row.provenance.evidence).toBe(
      'Inc42 headline: "AI Startup Trialmind Raises $2.5 Mn Seed Funding To Build Developer Tools" Trialmind announced the round on Saturday.',
    );
    expect(JSON.stringify(row)).not.toContain('whole article');
  });

  it('leaves the amount out of a TechCrunch story that does not state it', () => {
    const rows = parse('TECHCRUNCH', 'techcrunch-venture.handwritten.xml');

    expect(rows).toHaveLength(1);
    expect(rows[0].company?.name).toBe('Specimen');
    expect(rows[0].funding).not.toHaveProperty('amount', expect.anything());
  });

  it.each([
    'Demo Ventures closes $100 Mn maiden fund',
    'Placeholder Labs in talks to raise $10 Mn',
    'Weekly funding report',
    'Acme closes its Pune office',
    'Streamco raises subscription price to ₹199',
    'This new tool raises big questions about funding',
  ])('does not call "%s" a company funding story', (title) => {
    expect(isFundingHeadline(title)).toBe(false);
  });

  it.each([
    ['Nvidia-backed Examplo raises $20M', 'Examplo'],
    ['Edtech company Learnly Labs secures $3 Mn', 'Learnly Labs'],
    ['How one founder raised $1M', undefined],
    ['This quiet maker of valves that nobody knows raises $1M', undefined],
    ['Indian Startups Raised $200 Mn', undefined],
  ])('reads "%s" as company %s', (title, name) => {
    expect(companyFromHeadline(title)).toBe(name);
  });

  it('refuses something that is not a feed', () => {
    expect(() => parseRss('<html><body>Just a moment...</body></html>', 'Inc42')).toThrow('did not answer with a news feed');
  });
});

describe('funding runs', () => {
  it('saves the news as a dated observation with its link, once', async () => {
    const { client, tables } = fakeCrm({ companies: [{ id: 'c1', name: 'Mockly', hiringSignals: 'Older note' }] });
    const result = await runSources({ client, ...web() }, { sources: feeds });

    expect(result.state).toBe('DONE');
    expect(tables.companies).toHaveLength(1);

    const rows = result.preview.rows.map(({ candidate }) => candidate);
    const imported = await importCandidates(client, rows);

    expect(imported).toMatchObject({ signalsAdded: 5, created: { companies: 4 } });

    const mockly = tables.companies.find((company) => company.name === 'Mockly');

    expect(mockly.hiringSignals).toBe(
      'Older note\n2026-12-08 (date seen): Funding (INR 20 Cr): Mockly secures INR 20 Cr to expand & hire https://entrackr.com/news/mockly-3',
    );
    expect(tables.companies.find((company) => company.name === 'Examplepay')).toMatchObject({
      hiringSignals:
        '2026-12-07: Funding ($5 Mn, Series A): Fintech startup Examplepay raises $5 Mn in Series A round led by Sample Capital https://entrackr.com/news/examplepay-series-a-1',
      sourceLink: { primaryLinkUrl: 'https://entrackr.com/news/examplepay-series-a-1' },
      retrievedAt: expect.any(String),
      evidenceSnippet: expect.stringContaining('Entrackr headline'),
    });

    const again = await importCandidates(client, rows);

    expect(again).toMatchObject({ signalsAdded: 0, created: { companies: 0 } });
    expect(tables.companies).toHaveLength(5);
  });

  it('checks robots.txt first and fetches only the feeds, not the articles', async () => {
    const network = web();

    await runSources({ client: fakeCrm().client, ...network }, { sources: [{ kind: 'ENTRACKR', handle: 'https://evil.example/feed' }] });

    expect(network.requested).toEqual(['https://entrackr.com/robots.txt', 'https://entrackr.com/rss']);
  });

  it('finishes the other feeds when one is blocked', async () => {
    const result = await runSources({ client: fakeCrm().client, ...web({ [FEEDS.INC42.url]: status(403) }) }, { sources: feeds });

    expect(result.state).toBe('PARTLY_DONE');
    expect(result.sources[1]).toMatchObject({ reason: 'blocked', message: 'inc42.com blocked the request (403).' });
    expect(result.preview.summary.found).toBe(4);
  });

  it('reports a feed that robots.txt closes', async () => {
    const result = await runSources(
      { client: fakeCrm().client, ...web({ 'https://entrackr.com/robots.txt': 'User-agent: *\nDisallow: /rss' }) },
      { sources: [{ kind: 'ENTRACKR' }] },
    );

    expect(result).toMatchObject({ state: 'FAILED', sources: [{ reason: 'not allowed by robots.txt' }] });
  });

  it('leaves a story without a clear company for the owner', async () => {
    const feed = '<rss><channel><item><title>A quiet Pune firm that makes valves raises $1 Mn</title><link>https://entrackr.com/x</link></item></channel></rss>';
    const { client, tables } = fakeCrm();
    const result = await runSources({ client, ...web({ [FEEDS.ENTRACKR.url]: feed }) }, { sources: [{ kind: 'ENTRACKR' }] });
    const [row] = result.preview.rows;

    expect(row).toMatchObject({ match: 'NOT_IMPORTABLE', selectedByDefault: false });

    // The owner types the name into the row and imports it.
    await importCandidates(client, [{ ...row.candidate, company: { name: 'Valveco' } }]);

    expect(tables.companies[0].name).toBe('Valveco');
  });
});
