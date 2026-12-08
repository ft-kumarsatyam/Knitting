import { describe, expect, it } from 'vitest';

import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample, status } from 'src/discovery/__tests__/helpers';
import { importCandidates } from 'src/discovery/import';
import { runSources } from 'src/discovery/run';
import { dueSources } from 'src/discovery/schedule';
import {
  ARBEITNOW_URL,
  HIMALAYAS_URL,
  JOBICY_URL,
  parseArbeitnow,
  parseHimalayas,
  parseJobicy,
  parseRemoteOk,
  parseRemotive,
  REMOTE_OK_URL,
  REMOTIVE_URL,
} from 'src/discovery/sources/remote-boards';

const NOW = new Date('2026-12-08T04:00:00.000Z');
const later = (hours: number) => () => new Date(NOW.getTime() + hours * 3_600_000);

describe('Remote OK', () => {
  const { candidates, listed } = parseRemoteOk(sample('remote-ok.handwritten.json'), NOW);

  it('keeps engineering roles that link back to Remote OK', () => {
    expect(candidates.map(({ company, job }) => [company!.name, job!.title])).toEqual([
      ['Acme & Co', 'Senior Backend Engineer'],
      ['Globex', 'Platform Engineer (Hybrid)'],
    ]);
    expect(listed).toBe(4);
    expect(candidates[0].provenance).toMatchObject({
      sourceUrl: 'https://remoteOK.com/remote-jobs/11',
      retrievedAt: NOW.toISOString(),
    });
    expect(candidates[0].provenance.evidence).toContain('Source: Remote OK');
  });

  it('states pay and remote work only as listed, and drops the anti-spam code', () => {
    expect(candidates[0].job).toMatchObject({
      remotePolicy: 'REMOTE',
      salaryRange: '80,000 - 100,000 (as listed on Remote OK, currency not stated)',
      employmentType: 'UNKNOWN',
      externalKey: 'remoteok:11',
    });
    expect(candidates[0].job!.description).toBe('Build APIs.');
    expect(candidates[1].job!.remotePolicy).toBe('UNKNOWN');
    expect(candidates[1].job!.salaryRange).toBeUndefined();
  });
});

describe('Remotive', () => {
  const { candidates } = parseRemotive(sample('remotive.handwritten.json'), NOW);

  it('copies the stated pay, place and terms', () => {
    expect(candidates.map(({ job }) => [job!.title, job!.salaryRange, job!.employmentType, job!.location])).toEqual([
      ['Frontend Developer', '$85k - $155k', 'FULL_TIME', 'Europe'],
      ['Software Engineer', undefined, 'UNKNOWN', 'Worldwide'],
    ]);
    expect(candidates[0].job!.atsProvider).toBe('Remotive');
  });

  it('refuses an answer in another format', () => {
    expect(() => parseRemotive('{}', NOW)).toThrow('format');
    expect(() => parseRemoteOk('{}', NOW)).toThrow('format');
  });
});

describe('Himalayas', () => {
  const { candidates, listed } = parseHimalayas(sample('himalayas.handwritten.json'), NOW);

  it('drops expired, non-engineering and foreign apply links', () => {
    expect(candidates.map(({ company }) => company!.name)).toEqual(['Acme', 'Globex']);
    expect(listed).toBe(5);
  });

  it('applies through their link unchanged, with the listing as the source', () => {
    expect(candidates[0].job).toMatchObject({
      url: 'https://himalayas.app/companies/acme/jobs/backend-engineer?utm_source=api',
      location: 'Colombia, Peru',
      employmentType: 'CONTRACT',
      salaryRange: 'USD 1,200 - 3,500 monthly (as listed on Himalayas)',
      expiresAt: new Date(1803000000 * 1000).toISOString(),
    });
    expect(candidates[0].provenance.sourceUrl).toBe('https://himalayas.app/companies/acme/jobs/backend-engineer');
    expect(candidates[0].job!.description).toContain('Time zones (UTC offsets) listed by Himalayas: -5.');
    expect(candidates[0].job!.postedAt).toBeUndefined();
    expect(candidates[1].job!.location).toBeUndefined();
    expect(candidates[1].job!.salaryRange).toBeUndefined();
  });
});

describe('Jobicy', () => {
  const { candidates } = parseJobicy(sample('jobicy.handwritten.json'), NOW);

  it('keeps places and pay as stated, and drops expired listings', () => {
    expect(candidates.map(({ job }) => [job!.title, job!.location, job!.employmentType, job!.salaryRange])).toEqual([
      ['Backend Engineer', 'Canada, USA', 'FULL_TIME', 'PLN 248,000 - 372,000 yearly (as listed on Jobicy)'],
      ['Software Engineer', 'Anywhere', 'UNKNOWN', undefined],
    ]);
    expect(candidates[1].job!.expiresAt).toBeUndefined();
  });
});

describe('Arbeitnow', () => {
  const { candidates } = parseArbeitnow(sample('arbeitnow.handwritten.json'), NOW);

  it('says remote only when the listing does, and never invents onsite or pay', () => {
    expect(candidates.map(({ job }) => [job!.title, job!.remotePolicy, job!.employmentType])).toEqual([
      ['SW-Architect (m/w/x)', 'UNKNOWN', 'UNKNOWN'],
      ['Backend Developer', 'REMOTE', 'INTERNSHIP'],
    ]);
    expect(candidates[0].job).not.toHaveProperty('salaryRange');
    expect(candidates[0].job).not.toHaveProperty('expiresAt');
    expect(candidates[0].job!.postedAt).toBe(new Date(1796000000 * 1000).toISOString());
  });

  it('refuses an answer in another format', () => {
    expect(() => parseArbeitnow('{}', NOW)).toThrow('format');
    expect(() => parseJobicy('{}', NOW)).toThrow('format');
    expect(() => parseHimalayas('{}', NOW)).toThrow('format');
  });
});

describe('listings that end', () => {
  it('closes a saved job once its end date has passed', async () => {
    const crm = fakeCrm();
    const web = fakeWeb({ [JOBICY_URL]: sample('jobicy.handwritten.json') });
    const run = (hours: number) =>
      runSources({ client: crm.client, fetcher: web.fetcher, now: later(hours) }, { sources: [{ kind: 'JOBICY' }] });
    const first = await run(0);

    await importCandidates(crm.client, first.preview.rows.map(({ candidate }) => candidate));
    expect((await run(7)).closed).toBe(0);
    expect((await run(24 * 40)).closed).toBe(1);
    expect(crm.tables.jobOpenings.map(({ listingState }) => listingState)).toEqual(['CLOSED', 'ACTIVE']);
  });

  it('keeps timed Jobicy checks off the first minute of an hour', () => {
    const source = { kind: 'JOBICY', handle: JOBICY_URL, sourceKey: `JOBICY:${JOBICY_URL}`, runOnSchedule: true };

    expect(dueSources([source], NOW)).toEqual([]);
    expect(dueSources([source], later(0.5)())).toEqual([source]);
  });
});

describe.each([
  ['REMOTE_OK' as const, REMOTE_OK_URL, 'remote-ok.handwritten.json'],
  ['REMOTIVE' as const, REMOTIVE_URL, 'remotive.handwritten.json'],
  ['HIMALAYAS' as const, HIMALAYAS_URL, 'himalayas.handwritten.json'],
  ['JOBICY' as const, JOBICY_URL, 'jobicy.handwritten.json'],
  ['ARBEITNOW' as const, ARBEITNOW_URL, 'arbeitnow.handwritten.json'],
])('running %s', (kind, url, file) => {
  it('imports once, and is not asked again for 6 hours', async () => {
    const crm = fakeCrm();
    const web = fakeWeb({ [url]: sample(file) });
    const run = (hours: number) =>
      runSources({ client: crm.client, fetcher: web.fetcher, now: later(hours) }, { sources: [{ kind }] });
    const first = await run(0);

    await importCandidates(crm.client, first.preview.rows.map(({ candidate }) => candidate));
    await importCandidates(crm.client, first.preview.rows.map(({ candidate }) => candidate));
    expect(crm.tables.jobOpenings).toHaveLength(2);
    expect((await run(5)).sources[0]).toMatchObject({ status: 'FAILED', reason: 'rate limited' });
    expect(web.requested).toEqual([url]);
    expect((await run(7)).state).toBe('DONE');
  });

  it('waits 6 hours after a failure too', async () => {
    const crm = fakeCrm();
    const web = fakeWeb({ [url]: status(500) });
    const run = (hours: number) =>
      runSources({ client: crm.client, fetcher: web.fetcher, now: later(hours) }, { sources: [{ kind }] });

    await run(0);
    const asked = web.requested.length;

    await run(2);
    expect(web.requested).toHaveLength(asked);
  });
});
