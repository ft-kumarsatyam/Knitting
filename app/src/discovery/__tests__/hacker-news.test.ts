import { describe, expect, it } from 'vitest';

import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample, status } from 'src/discovery/__tests__/helpers';
import { importCandidates } from 'src/discovery/import';
import { listSources, runSources } from 'src/discovery/run';
import {
  HACKER_NEWS_THREADS_URL,
  hackerNewsThreadUrl,
  parseHackerNewsThread,
} from 'src/discovery/sources/hacker-news';

const NOW = new Date('2026-12-08T04:00:00.000Z');
const thread = () => parseHackerNewsThread(sample('hacker-news-thread.handwritten.json'), NOW);
const web = () =>
  fakeWeb({
    [HACKER_NEWS_THREADS_URL]: sample('hacker-news-search.handwritten.json'),
    [hackerNewsThreadUrl('900001')]: sample('hacker-news-thread.handwritten.json'),
  });
const titles = (header: string) =>
  parseHackerNewsThread(JSON.stringify({ children: [{ id: 1, text: header }] }), NOW).candidates.map(({ job }) => job?.title);

describe('Hacker News posts', () => {
  it('copies titles from the heading and leaves out what is not clearly one', () => {
    const { candidates, posts, skipped } = thread();

    expect(candidates.flatMap(({ company, job }) => (job ? [[company!.name, job.title]] : []))).toEqual([
      ['Acme', 'Senior Backend Engineer'],
      ['Acme', 'Frontend Developer'],
      ['Umbrella', 'Staff Software Engineer'],
    ]);
    // Initech (no title), Hooli (sales) and the comment without a heading.
    expect([posts, skipped]).toEqual([6, 3]);
  });

  it('keeps only addresses written plainly, with where they were seen', () => {
    const found = thread().candidates.filter(({ email }) => email);

    expect(found.map(({ email }) => email)).toEqual([
      { address: 'jo@acme.example', source: 'PUBLIC_PAGE' },
      { address: 'hiring@globex.example', source: 'PUBLIC_PAGE' },
    ]);
    expect(found[1].job).toBeUndefined();
    expect(found[1].provenance).toMatchObject({
      sourceUrl: 'https://news.ycombinator.com/item?id=102',
      retrievedAt: NOW.toISOString(),
    });
    expect(found[1].provenance.evidence).toContain('hiring@globex.example');
  });

  it('takes a website only when its domain carries the company name', () => {
    const websites = new Map(thread().candidates.map(({ company }) => [company!.name, company!.website]));

    expect(websites.get('Acme')).toBe('https://acme.example');
    expect(websites.get('Umbrella')).toBeUndefined();
  });

  it('states the place and terms only as written', () => {
    expect(thread().candidates[0].job).toMatchObject({
      location: 'REMOTE (US)',
      remotePolicy: 'REMOTE',
      employmentType: 'FULL_TIME',
      postedAt: '2026-12-02T16:00:00.000Z',
    });
  });

  it('handles messy headings', () => {
    expect(titles('A | Senior Engineer, Payments | NYC')).toEqual(['Senior Engineer, Payments']);
    expect(titles('A | We are hiring a Data Engineer! | NYC')).toEqual([]);
    expect(titles('A | Hiring: Data Engineer (Remote) | $150k')).toEqual(['Data Engineer']);
    expect(titles('A | Developer Experience | Developer Relations | Berlin')).toEqual([]);
    expect(titles('Senior Backend Engineer | Remote')).toEqual([]);
  });

  it('refuses an answer in another format', () => {
    expect(() => parseHackerNewsThread('{}', NOW)).toThrow('format');
    expect(() => parseHackerNewsThread('<html>', NOW)).toThrow('could not be read');
  });
});

describe('Hacker News source', () => {
  it('runs through preview and import once, and never opens the post links', async () => {
    const crm = fakeCrm();
    const network = web();
    const dependencies = { client: crm.client, fetcher: network.fetcher, now: network.now };
    const run = await runSources(dependencies, { sources: [{ kind: 'HACKER_NEWS' }] });

    expect(run.state).toBe('DONE');
    expect(network.requested).toEqual([HACKER_NEWS_THREADS_URL, hackerNewsThreadUrl('900001')]);
    expect(crm.tables.jobOpenings).toEqual([]);

    const rows = run.preview.rows.map((row) => row.candidate);

    await importCandidates(crm.client, rows);
    const again = await importCandidates(crm.client, rows);

    expect(again.created).toEqual({ companies: 0, people: 0, contactMethods: 0, jobs: 0 });
    expect(crm.tables.jobOpenings).toHaveLength(3);
    expect(crm.tables.contactMethods.map((method) => [method.name, method.source, method.verificationState])).toEqual([
      ['jo@acme.example', 'PUBLIC_PAGE', 'UNVERIFIED'],
      ['hiring@globex.example', 'PUBLIC_PAGE', 'ROLE_BASED'],
    ]);
    expect(crm.tables.contactMethods[0].evidenceSnippet).toContain('jo@acme.example');
  });

  it('records a refusal and does not ask again', async () => {
    const crm = fakeCrm();
    const network = fakeWeb({ [HACKER_NEWS_THREADS_URL]: status(403) });
    const dependencies = { client: crm.client, fetcher: network.fetcher, now: network.now };

    await runSources(dependencies, { sources: [{ kind: 'HACKER_NEWS' }] });
    await runSources(dependencies, { sources: [{ kind: 'HACKER_NEWS' }] });

    expect(network.requested).toHaveLength(1);
    expect(crm.tables.discoverySources[0]).toMatchObject({ kind: 'HACKER_NEWS', lastState: 'FAILED' });
  });
});

describe('source policy', () => {
  it('says that no terms are reviewed, and that each source is off until they are', async () => {
    const crm = fakeCrm({ sourceRules: [], discoverySources: [{ id: 's1', kind: 'HACKER_NEWS', isEnabled: false }] });
    const sources = await listSources(crm.client, NOW);

    for (const source of sources) {
      expect(source.policy!.termsReviewedOn).toBeNull();
      expect(source.limits).toContain('Terms: not reviewed.');
    }

    expect(sources.find(({ kind }) => kind === 'HACKER_NEWS')).toMatchObject({ status: 'Off', policy: { enabled: false } });
  });
});
