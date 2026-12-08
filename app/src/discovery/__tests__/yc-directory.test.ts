// The Y Combinator directory source against a hand-written copy of yc-oss. Nothing was contacted.
import { describe, expect, it } from 'vitest';

import { buildRunRequest, buildSeveralRequest, findsJobs, newRunForm } from 'src/components/discover-model';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample, status } from 'src/discovery/__tests__/helpers';
import { createFetcher } from 'src/discovery/http/fetcher';
import { listSources, runSources, setSchedule } from 'src/discovery/run';
import { dueSources, runScheduledDiscovery } from 'src/discovery/schedule';
import { parseYcDirectory, YC_LIST_URL, YC_MAX_BYTES } from 'src/discovery/sources/yc-directory';
import { type SourceStatus } from 'src/discovery/types';
import { decodeYcFilters, encodeYcFilters, YC_DEFAULTS } from 'src/discovery/yc-filters';

const NOW = new Date('2026-12-08T04:00:00.000Z');
const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const FILE = sample('yc-directory.handwritten.json');
const HANDLE = encodeYcFilters(YC_DEFAULTS);
const names = (filters = YC_DEFAULTS) => parseYcDirectory(FILE, filters, NOW).candidates.map(({ company }) => company!.name);
const web = (body = FILE) => fakeWeb({ [YC_LIST_URL]: body });
const source = (extra: object = {}) => ({
  id: 's1',
  name: 'Y Combinator directory',
  kind: 'YC_DIRECTORY',
  handle: HANDLE,
  sourceKey: `YC_DIRECTORY:${HANDLE}`,
  runOnSchedule: true,
  ...extra,
});
const tick = (crm: ReturnType<typeof fakeCrm>, net: ReturnType<typeof fakeWeb>, hours = 0) =>
  runScheduledDiscovery({ client: crm.client, fetcher: net.fetcher, now: () => later(hours), elapsedMs: () => 0 });

describe('reading the copy', () => {
  it('keeps active companies of 11 to 50 people in the United States, hiring first', () => {
    expect(names()).toEqual(['Bravoco', 'Alphaco', 'Edgeco', 'Fiftyco']);
    expect(names({ ...YC_DEFAULTS, remoteOnly: true })).toEqual(['Bravoco']);
    expect(names({ ...YC_DEFAULTS, hiringOnly: true })).toEqual(['Bravoco']);
    expect(names({ ...YC_DEFAULTS, country: 'India' })).toEqual(['Elsewhere']);
    expect(names({ ...YC_DEFAULTS, country: '' })).toContain('Elsewhere');
  });

  it('takes companies only, says it is an unofficial copy, and invents nothing', () => {
    const { candidates, message } = parseYcDirectory(FILE, YC_DEFAULTS, NOW);

    for (const candidate of candidates) {
      expect(Object.keys(candidate).sort()).toEqual(['company', 'key', 'origin', 'provenance']);
      expect(Object.keys(candidate.company!).sort()).toEqual(['name', 'website']);
      expect(candidate.provenance.evidence).toContain('Unofficial copy (yc-oss)');
      expect(candidate.provenance.evidence).toContain('retrieved 2026-12-08');
    }
    expect(JSON.stringify(candidates)).not.toMatch(/Invented Person|person@/);
    expect(candidates.find(({ key }) => key === 'yc:9')!.provenance).toMatchObject({
      sourceUrl: YC_LIST_URL,
      evidence:
        'Unofficial copy (yc-oss) of the Y Combinator directory, retrieved 2026-12-08: 11 people, remote not stated, not marked as hiring.',
    });
    expect(message).toContain('unofficial yc-oss copy');
  });

  it('refuses an answer in another shape and a filter it cannot read', () => {
    expect(() => parseYcDirectory('{}', YC_DEFAULTS, NOW)).toThrow('does not know');
    expect(decodeYcFilters('size=50-11;country=;remote=no;hiring=no')).toBeUndefined();
    expect(decodeYcFilters('https://www.ycombinator.com/companies')).toBeUndefined();
    expect(decodeYcFilters('')).toEqual(YC_DEFAULTS);
  });

  it('allows the one large file and asks only yc-oss', async () => {
    const asked: [string, number][] = [];
    const fetcher = createFetcher({
      transport: async (url, { maxBytes }) => {
        asked.push([url.href, maxBytes]);
        return { status: 200, headers: {}, body: FILE };
      },
    });

    await runSources({ client: fakeCrm().client, fetcher, now: () => NOW }, { sources: [{ kind: 'YC_DIRECTORY' }] });
    expect(asked).toEqual([[YC_LIST_URL, YC_MAX_BYTES]]);
  });
});

describe('automatic checking', () => {
  it('is off until ticked', async () => {
    const crm = fakeCrm();
    const [entry] = (await listSources(crm.client, NOW)).filter(({ kind }) => kind === 'YC_DIRECTORY');

    expect(entry.scheduled).toBeUndefined();
    await setSchedule(crm.client, { kind: 'YC_DIRECTORY', on: true });
    expect(crm.tables.discoverySources[0]).toMatchObject({ handle: HANDLE, runOnSchedule: true });
  });

  it('imports companies only, once a day, with source and date', async () => {
    const crm = fakeCrm({ discoverySources: [source()] });
    const net = web();

    expect(await tick(crm, net)).toMatchObject({ checked: 1, added: 4, failed: 0 });
    expect(crm.tables.companies).toHaveLength(4);
    expect(crm.tables.companies[0]).toMatchObject({
      name: 'Bravoco',
      retrievedAt: NOW.toISOString(),
      sourceLink: { primaryLinkUrl: 'https://www.ycombinator.com/companies/bravoco' },
    });
    expect(crm.tables.people).toEqual([]);
    expect(crm.tables.contactMethods).toEqual([]);
    expect(await tick(crm, net, 23)).toMatchObject({ checked: 0 });
    expect(await tick(crm, net, 25)).toMatchObject({ checked: 1, added: 0 });
    expect(net.requested).toEqual([YC_LIST_URL, YC_LIST_URL]);
  });

  it('works through more matches than one batch holds, without adding deleted ones back', async () => {
    const many = Array.from({ length: 450 }, (_, at) => ({
      id: at,
      name: `Company${at}x`,
      website: `https://company${at}x.example`,
      status: 'Active',
      team_size: 20,
      regions: ['United States of America'],
    }));
    const crm = fakeCrm({
      discoverySources: [source()],
      companies: [
        { id: 'd', name: 'Company0x', domainName: { primaryLinkUrl: 'https://company0x.example' }, deletedAt: NOW.toISOString() },
      ],
    });
    const net = web(JSON.stringify(many));

    expect(await tick(crm, net)).toMatchObject({ added: 200 });
    expect(await tick(crm, net, 25)).toMatchObject({ added: 200 });
    expect(await tick(crm, net, 50)).toMatchObject({ added: 49 });
    expect(crm.tables.companies).toHaveLength(450);
    expect(crm.tables.companies.filter(({ name }) => name === 'Company0x')).toHaveLength(1);
  });

  it('shares one daily request between sets of filters', async () => {
    const remote = encodeYcFilters({ ...YC_DEFAULTS, remoteOnly: true });
    const other = source({ id: 's2', handle: remote, sourceKey: `YC_DIRECTORY:${remote}` });
    const crm = fakeCrm({ discoverySources: [source(), other] });
    const net = web();

    expect(await tick(crm, net)).toMatchObject({ checked: 1, failed: 0 });
    expect(await tick(crm, net, 1)).toMatchObject({ checked: 0 });
    expect(net.requested).toHaveLength(1);

    const manual = await runSources(
      { client: crm.client, fetcher: net.fetcher, now: () => later(1) },
      { sources: [{ kind: 'YC_DIRECTORY', handle: encodeYcFilters({ ...YC_DEFAULTS, hiringOnly: true }) }] },
    );

    expect(manual.sources[0]).toMatchObject({ status: 'FAILED', reason: 'rate limited' });
    expect(net.requested).toHaveLength(1);

    const both = fakeCrm();
    const once = web();

    await runSources(
      { client: both.client, fetcher: once.fetcher, now: () => NOW },
      { sources: [{ kind: 'YC_DIRECTORY' }, { kind: 'YC_DIRECTORY', handle: remote }] },
    );
    expect(once.requested).toHaveLength(1);
  });

  it('waits a day after a refusal', async () => {
    const crm = fakeCrm({ discoverySources: [source()] });
    const net = fakeWeb({ [YC_LIST_URL]: status(403) });

    expect(await tick(crm, net)).toMatchObject({ failed: 1 });
    expect(dueSources(crm.tables.discoverySources, later(23))).toEqual([]);
  });
});

describe('the run form', () => {
  const saved = (handle: string) =>
    ({ kind: 'YC_DIRECTORY', name: 'Y Combinator directory', finds: 'Companies', limits: '', status: 'Ready', handle }) as SourceStatus;

  it('starts from the defaults and keeps a saved choice', () => {
    expect(findsJobs('YC_DIRECTORY')).toBe(false);
    expect(buildRunRequest({ ...newRunForm(), kind: 'YC_DIRECTORY' })).toMatchObject({ ok: true, sources: [{ handle: HANDLE }] });

    const handle = encodeYcFilters({ ...YC_DEFAULTS, country: 'India', hiringOnly: true });

    expect(newRunForm(saved(handle))).toMatchObject({ ycCountry: 'India', ycHiringOnly: true });
    expect(buildSeveralRequest(newRunForm(), [saved(handle)])).toMatchObject({ sources: [{ kind: 'YC_DIRECTORY', handle }] });
    expect(buildRunRequest({ ...newRunForm(), kind: 'YC_DIRECTORY', ycMinSize: '60' })).toMatchObject({ ok: false });
  });
});
