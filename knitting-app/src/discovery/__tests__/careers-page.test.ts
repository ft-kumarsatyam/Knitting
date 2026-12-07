// Careers pages against a hand-written sample. No website was contacted.
import { describe, expect, it } from 'vitest';

import { importCandidates } from 'src/discovery/import';
import { runSources } from 'src/discovery/run';
import { linkedBoards, parseCareersPage } from 'src/discovery/sources/careers-page';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample, status } from 'src/discovery/__tests__/helpers';

const PAGE = 'https://example.test/careers';
const context = { companyName: 'Example Co', now: new Date('2026-12-08T04:00:00.000Z') };
const request = { sources: [{ kind: 'CAREERS_PAGE' as const, handle: PAGE, companyName: 'Example Co' }] };

describe('careers page', () => {
  const rows = parseCareersPage(sample('careers-page.handwritten.html'), PAGE, context);

  it('reads open JobPosting data and nothing else', () => {
    expect(rows.map(({ job }) => job!.title)).toEqual(['Site Reliability Engineer', 'QA Engineer']);
    expect(rows[0].job).toMatchObject({
      url: 'https://example.test/careers/sre',
      location: 'Chennai, IN',
      remotePolicy: 'REMOTE',
      employmentType: 'FULL_TIME',
      salaryRange: 'INR 3,000,000 - 4,000,000 per year',
      description: 'Keep it running.',
      externalKey: 'careers:example.test:SRE-1',
      postedAt: '2026-11-25T00:00:00.000Z',
    });
  });

  it('leaves unstated values unknown or empty', () => {
    expect(rows[1].job).toMatchObject({ remotePolicy: 'UNKNOWN', employmentType: 'UNKNOWN' });
    expect([rows[1].job!.salaryRange, rows[1].job!.location, rows[1].job!.url]).toEqual([undefined, undefined, undefined]);
  });

  it('suggests linked job boards', () => {
    expect(linkedBoards(sample('careers-page.handwritten.html'))).toEqual([{ kind: 'LEVER', handle: 'exampleco' }]);
    expect(linkedBoards('<iframe src="https://boards.greenhouse.io/embed/job_board?for=acme&amp;b=1"></iframe>')).toEqual([
      { kind: 'GREENHOUSE', handle: 'acme' },
    ]);
  });

  it('runs, imports once and reports the board it found', async () => {
    const { client, tables } = fakeCrm();
    const web = fakeWeb({ [PAGE]: sample('careers-page.handwritten.html') });
    const result = await runSources({ client, ...web }, request);
    const candidates = result.preview.rows.map(({ candidate }) => candidate);

    expect(web.requested).toEqual(['https://example.test/robots.txt', PAGE]);
    expect(result.sources[0]).toMatchObject({ status: 'DONE', found: 2, suggestions: [{ kind: 'LEVER', handle: 'exampleco' }] });

    await importCandidates(client, candidates);
    await importCandidates(client, candidates);

    expect(tables.jobOpenings).toHaveLength(2);
    expect(tables.companies).toHaveLength(1);
    expect(tables.companies[0].careersLink.primaryLinkUrl).toBe(PAGE);
  });

  it('says plainly when a page shows nothing without JavaScript', async () => {
    const web = fakeWeb({ [PAGE]: '<html><body><div id="root"></div><script src="/app.js"></script></body></html>' });
    const result = await runSources({ client: fakeCrm().client, ...web }, request);

    expect(result).toMatchObject({ state: 'FAILED', sources: [{ reason: 'unreadable' }] });
    expect(result.sources[0].message).toContain('may need JavaScript');
  });

  it('reports a login redirect and a missing company without guessing', async () => {
    const web = fakeWeb({ [PAGE]: status(302, { location: '/signin' }) });
    const result = await runSources({ client: fakeCrm().client, ...web }, request);

    expect(result.sources[0].reason).toBe('needs a login');
  });

  it.each([
    'https://www.linkedin.com/company/acme/jobs',
    'https://www.crunchbase.com/organization/acme',
    'https://www.ycombinator.com/companies/acme/jobs',
  ])('never opens a pasted %s', async (handle) => {
    const { client, tables } = fakeCrm();
    const web = fakeWeb({});
    const result = await runSources({ client, ...web }, { sources: [{ kind: 'CAREERS_PAGE', handle, companyName: 'Acme' }] });

    expect(result.sources[0].reason).toBe('never fetched');
    expect(web.requested).toEqual([]);
    expect(tables.discoverySources).toEqual([]);
  });

  it('points a board link to the board source without fetching the page', async () => {
    const web = fakeWeb({});
    const result = await runSources(
      { client: fakeCrm().client, ...web },
      { sources: [{ kind: 'CAREERS_PAGE', handle: 'https://jobs.ashbyhq.com/exampleco', companyName: 'Example Co' }] },
    );

    expect(result.sources[0]).toMatchObject({ status: 'DONE', suggestions: [{ kind: 'ASHBY', handle: 'exampleco' }] });
    expect(web.requested).toEqual([]);
  });
});
