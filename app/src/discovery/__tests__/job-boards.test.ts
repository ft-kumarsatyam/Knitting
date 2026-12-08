// Greenhouse, Lever and Ashby against hand-written samples. No board was contacted.
import { describe, expect, it } from 'vitest';

import { importCandidates } from 'src/discovery/import';
import { listSources, runSources } from 'src/discovery/run';
import { parseAshbyJobs } from 'src/discovery/sources/ashby';
import { addGreenhousePay, parseGreenhouseJobs, parseGreenhousePay } from 'src/discovery/sources/greenhouse';
import { parseLeverJobs } from 'src/discovery/sources/lever';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample, status } from 'src/discovery/__tests__/helpers';

const context = { handle: 'exampleco', companyName: 'Example Co', now: new Date('2026-12-08T04:00:00.000Z') };

const GREENHOUSE = 'https://boards-api.greenhouse.io/v1/boards/exampleco/jobs?content=true';
const LEVER = 'https://api.lever.co/v0/postings/exampleco?mode=json';
const ASHBY = 'https://api.ashbyhq.com/posting-api/job-board/exampleco?includeCompensation=true';

const boards = (overrides: Parameters<typeof fakeWeb>[0] = {}) =>
  fakeWeb({
    [GREENHOUSE]: sample('greenhouse-jobs.handwritten.json'),
    [LEVER]: sample('lever-postings.handwritten.json'),
    [ASHBY]: sample('ashby-job-board.handwritten.json'),
    ...overrides,
  });

const all = ['GREENHOUSE', 'LEVER', 'ASHBY'].map((kind) => ({
  kind: kind as 'GREENHOUSE',
  handle: 'exampleco',
  companyName: 'Example Co',
}));

describe('Greenhouse adapter', () => {
  const jobs = parseGreenhouseJobs(sample('greenhouse-jobs.handwritten.json'), context).map(({ job }) => job!);

  it('leaves remote policy and pay unknown unless the posting says', () => {
    expect(jobs.map((job) => job.remotePolicy)).toEqual(['UNKNOWN', 'REMOTE', 'UNKNOWN']);
    expect(jobs.every((job) => job.salaryRange === undefined && job.employmentType === 'UNKNOWN')).toBe(true);
  });

  it('keeps only plain text and the published date', () => {
    expect(jobs[0].description).toBe('Build APIs in Go. We sometimes work remote.');
    expect(jobs[0].postedAt).toBe('2026-11-20T14:00:00.000Z');
    expect(jobs[1].postedAt).toBeUndefined();
  });

  it('records source, time and evidence', () => {
    const [candidate] = parseGreenhouseJobs(sample('greenhouse-jobs.handwritten.json'), context);

    expect(candidate.provenance).toEqual({
      sourceUrl: 'https://boards.greenhouse.io/exampleco/jobs/4100001',
      retrievedAt: '2026-12-08T04:00:00.000Z',
      evidence:
        'Greenhouse board "exampleco" lists "Backend Engineer" in Bengaluru, India. "Build APIs in Go. We sometimes work remote."',
    });
    expect(candidate.job?.externalKey).toBe('greenhouse:exampleco:4100001');
  });

  it('reads published pay from the single-job answer, and only for saved jobs', async () => {
    expect(parseGreenhousePay(sample('greenhouse-job-pay.handwritten.json'))).toBe('Base salary: USD 50,000 - 75,000');
    expect(parseGreenhousePay('{"id":1}')).toBeUndefined();

    const url = 'https://boards-api.greenhouse.io/v1/boards/exampleco/jobs/4100001?pay_transparency=true';
    const web = fakeWeb({ [url]: sample('greenhouse-job-pay.handwritten.json') });
    const saved: any[] = [{ externalKey: 'greenhouse:exampleco:4100001' }, { externalKey: 'greenhouse:exampleco:4100002' }, { externalKey: 'lever:x:1' }];

    await addGreenhousePay(web.fetcher, saved);

    expect(saved.map((job) => job.salaryRange)).toEqual(['Base salary: USD 50,000 - 75,000', undefined, undefined]);
    expect(web.requested).toHaveLength(2);
  });
});

describe('Lever adapter', () => {
  const jobs = parseLeverJobs(sample('lever-postings.handwritten.json'), context).map(({ job }) => job!);

  it('treats "unspecified" as unknown and takes pay only when given', () => {
    expect(jobs[0]).toMatchObject({
      remotePolicy: 'HYBRID',
      employmentType: 'FULL_TIME',
      salaryRange: 'INR 2,500,000 - 3,500,000 (per-year-salary)',
    });
    expect(jobs[1]).toMatchObject({ remotePolicy: 'UNKNOWN', employmentType: 'UNKNOWN', description: 'Help customers.' });
    expect(jobs[1].salaryRange).toBeUndefined();
    expect(jobs[1].postedAt).toBeUndefined();
  });
});

describe('Ashby adapter', () => {
  const jobs = parseAshbyJobs(sample('ashby-job-board.handwritten.json'), context).map(({ job }) => job!);

  it('uses workplaceType, ignores isRemote and skips unlisted jobs', () => {
    expect(jobs.map((job) => [job.title, job.remotePolicy])).toEqual([
      ['AI Engineer', 'HYBRID'],
      ['Data Engineer', 'UNKNOWN'],
    ]);
  });

  it('shows pay only when the company shows it', () => {
    expect(jobs.map((job) => job.salaryRange)).toEqual(['$81K - $87K', undefined]);
    expect(jobs[1].employmentType).toBe('UNKNOWN');
  });
});

describe('source runs', () => {
  it.each([parseGreenhouseJobs, parseLeverJobs, parseAshbyJobs])('rejects an unexpected answer (%o)', (parse) => {
    expect(() => parse('<html>nope</html>', context)).toThrow('could not be read');
    expect(() => parse('{"error":"x"}', context)).toThrow('format Knitting does not know');
  });

  it('previews all three boards without saving, then imports them once', async () => {
    const { client, tables } = fakeCrm();
    const web = boards();
    const first = await runSources({ client, ...web }, { sources: all });

    expect(first.state).toBe('DONE');
    expect(first.preview.summary).toMatchObject({ found: 7, new: 7 });
    expect(tables.jobOpenings).toEqual([]);
    expect(tables.discoveryRuns[0]).toMatchObject({ state: 'DONE', foundCount: 7, newCount: 7, errorCount: 0 });
    expect(tables.discoverySources.map((source) => source.lastState)).toEqual(['DONE', 'DONE', 'DONE']);

    const rows = first.preview.rows.map(({ candidate }) => candidate);
    const imported = await importCandidates(client, rows);

    expect(imported.created).toEqual({ companies: 1, people: 0, contactMethods: 0, jobs: 7 });
    expect((await importCandidates(client, rows)).created.jobs).toBe(0);
    expect(tables.jobOpenings.every((job) => job.sourceLink && job.evidenceSnippet && job.firstSeenAt)).toBe(true);
    expect(tables.jobOpenings.every((job) => job.listingState === 'ACTIVE')).toBe(true);
  });

  it('marks saved jobs checked or closed on a later run', async () => {
    const { client, tables } = fakeCrm();
    const web = boards();
    const request = { sources: [all[0]] };
    const first = await runSources({ client, ...web }, request);

    await importCandidates(client, first.preview.rows.map(({ candidate }) => candidate));

    const shorter = JSON.parse(sample('greenhouse-jobs.handwritten.json'));

    shorter.jobs = shorter.jobs.slice(0, 1);

    const later = () => new Date('2026-12-09T04:00:00.000Z');
    const second = await runSources(
      { client, fetcher: boards({ [GREENHOUSE]: JSON.stringify(shorter) }).fetcher, now: later },
      request,
    );

    expect(second).toMatchObject({ refreshed: 1, closed: 2 });
    expect(second.preview.rows[0]).toMatchObject({ match: 'EXISTS', adds: [] });
    expect(tables.jobOpenings.map((job) => job.listingState)).toEqual(['ACTIVE', 'CLOSED', 'CLOSED']);
    expect(tables.jobOpenings[0].lastCheckedAt).toBe('2026-12-09T04:00:00.000Z');
    expect(tables.jobOpenings[0].firstSeenAt).toBe('2026-12-08T04:00:00.000Z');
  });

  it.each([
    [429, 'rate limited'],
    [403, 'blocked'],
    [401, 'needs a login'],
    [404, 'not found'],
    [500, 'unreachable'],
  ])('shows HTTP %d as "%s", finishes the others and says "Partly done"', async (code, reason) => {
    const { client, tables } = fakeCrm();
    const web = boards({ [LEVER]: status(code) });
    const result = await runSources({ client, ...web }, { sources: all });

    expect(result.state).toBe('PARTLY_DONE');
    expect(result.sources.map((source) => [source.status, source.reason])).toEqual([
      ['DONE', undefined],
      ['FAILED', reason],
      ['DONE', undefined],
    ]);
    expect(result.preview.summary.found).toBe(5);
    expect(tables.discoveryRuns[0]).toMatchObject({ state: 'PARTLY_DONE', errorCount: 1 });
    expect(tables.discoverySources[1].lastMessage.startsWith(`${reason}:`)).toBe(true);
    expect((await listSources(client)).find((source) => source.kind === 'LEVER')).toMatchObject({ status: 'Error' });
    // A refusal is not retried; only a server fault is, once.
    expect(web.requested.filter((url) => url === LEVER)).toHaveLength(code === 500 ? 2 : 1);
  });

  it('says "Failed" when every source fails and keeps saved jobs open', async () => {
    const { client, tables } = fakeCrm({ jobOpenings: [{ id: 'j1', externalKey: 'lever:exampleco:x', listingState: 'ACTIVE' }] });
    const web = boards({ [LEVER]: status(503) });
    const result = await runSources({ client, ...web }, { sources: [all[1]] });

    expect(result).toMatchObject({ state: 'FAILED', closed: 0 });
    expect(tables.jobOpenings[0].listingState).toBe('ACTIVE');
  });

  it('does not ask again just after a run or before the source allows', async () => {
    const { client } = fakeCrm();
    const web = boards({ [LEVER]: status(429, { 'retry-after': '7200' }) });

    await runSources({ client, ...web }, { sources: all });
    const asked = web.requested.length;
    const again = await runSources({ client, ...web }, { sources: all });

    expect(web.requested).toHaveLength(asked);
    expect(again.sources.map((source) => source.reason)).toEqual(['rate limited', 'rate limited', 'rate limited']);
    expect(Date.parse(again.sources[1].retryAfterAt!) - web.now().getTime()).toBeGreaterThan(7_000_000);
  });

  it('accepts a board link, remembers the company and does not run a switched-off source', async () => {
    const { client, tables } = fakeCrm({ companies: [{ id: 'c1', name: 'Example Co' }] });
    const web = boards();

    await runSources({ client, ...web }, { sources: [{ kind: 'LEVER', handle: 'https://jobs.lever.co/exampleco', companyId: 'c1' }] });
    expect(tables.discoverySources[0]).toMatchObject({ sourceKey: 'LEVER:exampleco', companyId: 'c1' });

    const later = () => new Date('2026-12-09T04:00:00.000Z');
    const second = await runSources({ client, fetcher: boards().fetcher, now: later }, { sources: [{ kind: 'LEVER', handle: 'exampleco' }] });

    expect(second.preview.rows[0].candidate.company).toMatchObject({ id: 'c1', name: 'Example Co' });

    tables.discoverySources[0].isEnabled = false;
    const off = await runSources({ client, ...boards() }, { sources: [{ kind: 'LEVER', handle: 'exampleco' }] });

    expect(off.sources[0].reason).toBe('off');
  });

  it('asks for the company rather than guessing it from the board name', async () => {
    const web = boards();
    const result = await runSources({ client: fakeCrm().client, ...web }, { sources: [{ kind: 'LEVER', handle: 'exampleco' }] });

    expect(result.sources[0]).toMatchObject({ status: 'FAILED', reason: 'not set up' });
    expect(web.requested).toEqual([]);
  });

  it.each(['../secret', 'a/b', 'x?y=1', ''])('refuses the board name %j', async (handle) => {
    const web = boards();
    const result = await runSources({ client: fakeCrm().client, ...web }, { sources: [{ kind: 'LEVER', handle, companyName: 'X' }] });

    expect(result.sources[0].status).toBe('FAILED');
    expect(web.requested).toEqual([]);
  });

  it('filters by role, place and arrangement without hiding unknown values, and honours "at most"', async () => {
    const web = boards();
    const result = await runSources(
      { client: fakeCrm().client, ...web },
      { sources: all, criteria: { roles: ['engineer'], workArrangements: ['REMOTE'], limit: 2 } },
    );

    expect(result.preview.rows).toHaveLength(2);
    expect(result.preview.rows.every((row) => ['REMOTE', 'UNKNOWN'].includes(row.candidate.job!.remotePolicy))).toBe(true);
    expect(result.preview.notices.join(' ')).toContain('did not match your filters');
  });
});
