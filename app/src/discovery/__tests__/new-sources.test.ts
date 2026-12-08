// Recruitee, Workable, SmartRecruiters, Working Nomads, We Work Remotely and the Hunter people search.
import { describe, expect, it } from 'vitest';

import { runnableSources } from 'src/components/discover-model';
import { createFetcher } from 'src/discovery/http/fetcher';
import { importCandidates } from 'src/discovery/import';
import { listSources, runSources, setSchedule } from 'src/discovery/run';
import { dueSources } from 'src/discovery/schedule';
import { parseHunterPeople, roleOf } from 'src/discovery/sources/hunter-people';
import { fetchSmartRecruitersJobs, parseRecruiteeJobs, parseSmartRecruitersPage, parseWorkableJobs } from 'src/discovery/sources/more-boards';
import { parseWeWorkRemotely, parseWorkingNomads } from 'src/discovery/sources/remote-boards';
import { boardFromLink } from 'src/discovery/urls';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, ok, sample, status } from 'src/discovery/__tests__/helpers';

const NOW = new Date('2026-12-08T04:00:00.000Z');
const context = { handle: 'exampleco', companyName: 'Example Co', now: NOW };
const SEARCH =
  'https://api.hunter.io/v2/domain-search?domain=example.com&type=personal&department=executive,it,management,hr&limit=10';
const ACCOUNT = 'https://api.hunter.io/v2/account';
const settings = { HUNTER_API_KEY: 'test-key' };

describe('the new job boards', () => {
  it('reads a Recruitee board, guessing nothing', () => {
    const [first, second] = parseRecruiteeJobs(sample('recruitee.handwritten.json'), context).map(({ job }) => job!);

    expect(first).toMatchObject({ title: 'Backend Engineer', remotePolicy: 'REMOTE', employmentType: 'FULL_TIME', salaryRange: 'EUR 1,000 - 2,000 month' });
    // Both remote and hybrid says neither.
    expect(second).toMatchObject({ remotePolicy: 'UNKNOWN', employmentType: 'UNKNOWN' });
  });

  it('reads Workable and SmartRecruiters', () => {
    expect(parseWorkableJobs(sample('workable.handwritten.json'), context)[0].job).toMatchObject({
      location: 'Paris, France',
      remotePolicy: 'REMOTE',
      externalKey: 'workable:exampleco:AB12',
    });
    expect(parseSmartRecruitersPage(sample('smartrecruiters.handwritten.json'), context).candidates[0].job).toMatchObject({
      location: 'Bengaluru, IN',
      remotePolicy: 'HYBRID',
      url: 'https://jobs.smartrecruiters.com/exampleco/744',
    });
  });

  it('reads every SmartRecruiters page, since a job left out would be marked closed', async () => {
    const page = (offset: number) => `https://api.smartrecruiters.com/v1/companies/exampleco/postings?limit=100&offset=${offset}`;
    const answer = (id: string) => JSON.stringify({ totalFound: 150, content: [{ id, name: 'Engineer' }] });
    const web = fakeWeb({ [page(0)]: answer('1'), [page(100)]: answer('2') });

    expect(await fetchSmartRecruitersJobs(web.fetcher, context)).toHaveLength(2);
    await expect(fetchSmartRecruitersJobs(fakeWeb({ [page(0)]: answer('1') }).fetcher, context)).rejects.toThrow();
  });

  it('knows their board links', () => {
    expect(boardFromLink('https://exampleco.recruitee.com/o/x')).toEqual({ kind: 'RECRUITEE', handle: 'exampleco' });
    expect(boardFromLink('https://apply.workable.com/exampleco/')).toEqual({ kind: 'WORKABLE', handle: 'exampleco' });
    expect(boardFromLink('https://jobs.smartrecruiters.com/ExampleCo/1')).toEqual({ kind: 'SMARTRECRUITERS', handle: 'ExampleCo' });
    expect(boardFromLink('https://apply.workable.com/j/AB12')).toBeUndefined();
  });

  it('reads Working Nomads and We Work Remotely, keeping only their own links', () => {
    const nomads = parseWorkingNomads(sample('working-nomads.handwritten.json'), NOW);

    expect(nomads.candidates.map(({ job }) => job!.externalKey)).toEqual(['working_nomads'.replace('_', '') + ':123']);
    expect(parseWeWorkRemotely(sample('we-work-remotely.handwritten.xml'), NOW).candidates[0]).toMatchObject({
      company: { name: 'Example Co' },
      job: { title: 'Senior Backend Engineer', employmentType: 'FULL_TIME', location: 'Anywhere in the World', remotePolicy: 'REMOTE' },
    });
  });
});

describe('the Hunter people search', () => {
  const people = () => parseHunterPeople(sample('hunter-domain-search.handwritten.json'), { domain: 'example.com', now: NOW });

  it('keeps named people at the company domain, recruiters first, without phone numbers', () => {
    const { candidates, companyName } = people();

    expect(companyName).toBe('Example Co');
    expect(candidates.map(({ person }) => `${person!.firstName}: ${person!.relevance}`)).toEqual(['Rita: Recruiting contact', 'Dee: Engineer']);
    expect(candidates[0]).toMatchObject({
      email: { address: 'rita@example.com', source: 'HUNTER' },
      provenance: { sourceUrl: 'https://example.com/team' },
    });
    expect(JSON.stringify(candidates)).not.toContain('+10000000000');
  });

  it('sorts titles by who hires engineers', () => {
    expect(['Head of Talent', 'VP of Engineering', 'CTO', 'Co-founder', 'Developer', 'Sales Director'].map((title) => roleOf(title).why)).toEqual([
      'Recruiting contact',
      'Engineering leadership',
      'CTO',
      'Founder or CEO',
      'Engineer',
      'Other role',
    ]);
  });

  it('sends the key in a header, says what is left, and saves people only on import', async () => {
    const crm = fakeCrm();
    const sent: [string, string | undefined][] = [];
    const fetcher = createFetcher({
      sleep: async () => {},
      transport: async (url, { headers }) => {
        sent.push([url.href, headers['X-API-KEY']]);

        return ok(
          url.href === ACCOUNT ? '{"data":{"requests":{"credits":{"remaining":48}}}}' : sample('hunter-domain-search.handwritten.json'),
        );
      },
    });
    const result = await runSources(
      { client: crm.client, fetcher, now: () => NOW, settings },
      { sources: [{ kind: 'HUNTER', handle: 'https://www.example.com/about' }] },
    );

    expect(sent).toEqual([
      [SEARCH, 'test-key'],
      [ACCOUNT, 'test-key'],
    ]);
    expect(result.sources[0]).toMatchObject({ status: 'DONE', handle: 'example.com', label: 'Hunter people search · Example Co' });
    expect(result.sources[0].message).toContain('48 Hunter credits left');
    expect(crm.tables.people).toEqual([]);

    const imported = await importCandidates(crm.client, result.preview.rows.map(({ candidate }) => candidate));

    expect(imported.created).toMatchObject({ companies: 1, people: 2, contactMethods: 2 });
    expect(crm.tables.contactMethods.map(({ verificationState }) => verificationState)).toEqual(['UNVERIFIED', 'UNVERIFIED']);
  });

  it('asks nothing without a key', async () => {
    const web = fakeWeb({});
    const result = await runSources(
      { client: fakeCrm().client, fetcher: web.fetcher, now: () => NOW },
      { sources: [{ kind: 'HUNTER', handle: 'example.com' }] },
    );

    expect(web.requested).toEqual([]);
    expect(result.sources[0]).toMatchObject({ status: 'FAILED', reason: 'not set up' });
  });

  it('searches one company in a run', async () => {
    const web = fakeWeb({ [SEARCH]: sample('hunter-domain-search.handwritten.json') });
    const result = await runSources(
      { client: fakeCrm().client, fetcher: web.fetcher, now: () => NOW, settings },
      { sources: [{ kind: 'HUNTER', handle: 'example.com' }, { kind: 'HUNTER', handle: 'example.org' }] },
    );

    expect(web.requested.some((url) => url.includes('example.org'))).toBe(false);
    expect(result.sources[1]).toMatchObject({ status: 'FAILED', reason: 'rate limited' });
  });

  it('never runs on a schedule or with other sources', async () => {
    const saved = { id: 'h1', kind: 'HUNTER', handle: 'example.com', sourceKey: 'HUNTER:example.com', runOnSchedule: true };
    const crm = fakeCrm({ discoverySources: [saved] });

    expect(dueSources([saved], NOW)).toEqual([]);
    await expect(setSchedule(crm.client, { kind: 'HUNTER', recordId: 'h1', on: true })).rejects.toThrow('only runs when you start it');
    expect(runnableSources(await listSources(crm.client, NOW)).some(({ kind }) => kind === 'HUNTER')).toBe(false);
  });

  it('does not hand the key to another site that Hunter redirects to', async () => {
    const seen: (string | undefined)[] = [];
    const fetcher = createFetcher({
      sleep: async () => {},
      transport: async (url, { headers }) => {
        seen.push(headers['X-API-KEY']);

        return url.hostname === 'api.hunter.io' ? status(302, { location: 'https://other.example/x' }) : ok('{}');
      },
    });

    await fetcher.get(SEARCH, { obeyRobots: false, headers: { 'X-API-KEY': 'test-key' } });

    expect(seen).toEqual(['test-key', undefined]);
  });
});
