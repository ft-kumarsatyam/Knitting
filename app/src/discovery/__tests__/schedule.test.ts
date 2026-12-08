import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { buildRunRequest, newRunForm } from 'src/components/discover-model';
import { DiscoverHome } from 'src/components/discover-view';

import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample, status } from 'src/discovery/__tests__/helpers';
import discoverySchedule from 'src/discovery/discovery-schedule.logic-function';
import { handleDiscoveryRequest } from 'src/discovery/handle-request';
import { runSources, setSchedule } from 'src/discovery/run';
import { dueSources, MAX_SOURCES_PER_TICK, runScheduledDiscovery, START_CUTOFF_MS } from 'src/discovery/schedule';
import { REMOTIVE_URL } from 'src/discovery/sources/remote-boards';

const NOW = new Date('2026-12-08T04:00:00.000Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();
const remotive = (extra: object = {}) => ({
  id: 's1',
  name: 'Remotive',
  kind: 'REMOTIVE',
  handle: REMOTIVE_URL,
  sourceKey: `REMOTIVE:${REMOTIVE_URL}`,
  runOnSchedule: true,
  ...extra,
});

const tick = (crm: ReturnType<typeof fakeCrm>, web: ReturnType<typeof fakeWeb>, hours = 0, elapsed = 0) =>
  runScheduledDiscovery({
    client: crm.client,
    fetcher: web.fetcher,
    now: () => new Date(NOW.getTime() + hours * 3_600_000),
    elapsedMs: () => elapsed,
  });

const web = () => fakeWeb({ [REMOTIVE_URL]: sample('remotive.handwritten.json') });

describe('which sources are due', () => {
  it('takes only opted-in, switched-on, rested sources, longest unchecked first', () => {
    const source = (id: string, extra: object = {}) => remotive({ id, ...extra });
    const due = dueSources(
      [
        source('recent', { lastRunAt: ago(1), lastState: 'DONE' }),
        source('older', { lastRunAt: ago(10), lastState: 'DONE' }),
        source('never'),
        source('failed', { lastRunAt: ago(10), lastState: 'FAILED' }),
        source('failed-long-ago', { lastRunAt: ago(25), lastState: 'FAILED' }),
        source('not-opted-in', { runOnSchedule: false }),
        source('unset', { runOnSchedule: null }),
        source('off', { isEnabled: false }),
        source('told-to-wait', { retryAfterAt: ago(-1) }),
        source('running', { runningSince: ago(0.01) }),
      ],
      NOW,
    );

    expect(due.map(({ id }) => id)).toEqual(['never', 'failed-long-ago', 'older']);
  });
});

describe('a scheduled check', () => {
  it('does nothing when nothing is opted in', async () => {
    const crm = fakeCrm({ discoverySources: [remotive({ runOnSchedule: false })] });
    const net = web();

    expect(await tick(crm, net)).toEqual({ checked: 0, added: 0, failed: 0 });
    expect(net.requested).toEqual([]);
    expect(crm.tables.discoveryRuns).toEqual([]);
  });

  it('saves new results with their source, once', async () => {
    const crm = fakeCrm({ discoverySources: [remotive()] });
    const net = web();

    expect(await tick(crm, net)).toMatchObject({ checked: 1, failed: 0 });
    expect(crm.tables.jobOpenings).toHaveLength(2);
    expect(crm.tables.jobOpenings[0]).toMatchObject({ atsProvider: 'Remotive', lastCheckedAt: NOW.toISOString() });
    expect(crm.tables.jobOpenings[0].sourceLink.primaryLinkUrl).toContain('remotive.com');
    expect(crm.tables.discoveryRuns[0]).toMatchObject({ name: 'Automatic: Remotive', state: 'DONE' });
    expect(crm.tables.discoveryRuns[0].message).toContain('Added automatically: 2 jobs');
    expect(crm.tables.discoverySources[0].runningSince).toBeNull();

    expect(await tick(crm, net, 1)).toMatchObject({ checked: 0 });
    expect(await tick(crm, net, 7)).toMatchObject({ checked: 1, added: 0 });
    expect(crm.tables.jobOpenings).toHaveLength(2);
  });

  it.each([401, 403, 429])('records a %s and leaves the source alone for a day', async (code) => {
    const crm = fakeCrm({ discoverySources: [remotive()] });
    const net = fakeWeb({ [REMOTIVE_URL]: status(code) });

    expect(await tick(crm, net)).toMatchObject({ checked: 1, failed: 1 });
    expect(crm.tables.discoveryRuns[0].state).toBe('FAILED');
    expect(await tick(crm, net, 23)).toMatchObject({ checked: 0 });
    expect(net.requested).toHaveLength(1);
  });

  it('adds only engineering jobs from a company board', async () => {
    const url = 'https://api.lever.co/v0/postings/exampleco?mode=json';
    const crm = fakeCrm({
      discoverySources: [
        { id: 's1', name: 'Lever · Example Co', kind: 'LEVER', handle: 'exampleco', sourceKey: 'LEVER:exampleco', runOnSchedule: true },
      ],
    });
    const posting = (id: string, text: string) => ({ id, text, hostedUrl: `https://jobs.lever.co/exampleco/${id}` });
    const net = fakeWeb({ [url]: JSON.stringify([posting('1', 'Backend Engineer'), posting('2', 'Account Executive')]) });

    await tick(crm, net);
    expect(crm.tables.jobOpenings.map(({ name }) => name)).toEqual(['Backend Engineer']);
  });

  it('is bounded per tick and by time', async () => {
    const many = Array.from({ length: 5 }, (_, at) =>
      remotive({ id: `s${at}`, name: `Lever · C${at}`, kind: 'LEVER', handle: `c${at}`, sourceKey: `LEVER:c${at}` }),
    );

    expect(await tick(fakeCrm({ discoverySources: many }), fakeWeb({}))).toMatchObject({ checked: MAX_SOURCES_PER_TICK });
    expect(await tick(fakeCrm({ discoverySources: many }), fakeWeb({}), 0, START_CUTOFF_MS)).toMatchObject({ checked: 0 });
  });

  it('records a source that cannot be set up, so it is not retried every tick', async () => {
    const crm = fakeCrm({
      discoverySources: [remotive({ name: 'Lever', kind: 'LEVER', handle: 'c', sourceKey: 'LEVER:c' })],
    });
    const net = fakeWeb({});

    expect(await tick(crm, net)).toMatchObject({ failed: 1 });
    expect(crm.tables.discoverySources[0].lastState).toBe('FAILED');
    expect(await tick(crm, net, 1)).toMatchObject({ checked: 0 });
  });

  it('does not run a source that another run holds', async () => {
    const crm = fakeCrm({ discoverySources: [remotive({ runningSince: ago(0.01) })] });
    const net = web();
    const manual = await runSources(
      { client: crm.client, fetcher: net.fetcher, now: () => NOW },
      { sources: [{ kind: 'REMOTIVE' }] },
    );

    expect(manual.sources[0].message).toContain('being run right now');
    expect(net.requested).toEqual([]);
  });

  it('is a timed function with no web address', () => {
    expect(discoverySchedule.config.cronTriggerSettings).toEqual({ pattern: '*/30 * * * *' });
    expect(discoverySchedule.config.httpRouteTriggerSettings).toBeUndefined();
  });
});

describe('opting in', () => {
  it('creates the record of a feed that was never run, and switches it off again', async () => {
    const crm = fakeCrm();
    const { recordId } = await setSchedule(crm.client, { kind: 'REMOTIVE', on: true });

    expect(crm.tables.discoverySources[0]).toMatchObject({ sourceKey: `REMOTIVE:${REMOTIVE_URL}`, runOnSchedule: true });
    await setSchedule(crm.client, { kind: 'REMOTIVE', recordId, on: false });
    expect(crm.tables.discoverySources).toHaveLength(1);
    expect(crm.tables.discoverySources[0].runOnSchedule).toBe(false);
    await expect(setSchedule(crm.client, { kind: 'LEVER', on: true })).rejects.toThrow('running it once');
  });

  it('is refused for an API key', async () => {
    const crm = fakeCrm();
    const response = await handleDiscoveryRequest(
      { userWorkspaceId: null, body: { action: 'setSchedule', kind: 'REMOTIVE', on: true } },
      { client: crm.client, fetcher: web().fetcher, now: () => NOW, settings: {} },
    );

    expect(response.ok).toBe(false);
    expect(crm.tables.discoverySources).toEqual([]);
  });
});

describe('the Discover screen', () => {
  const source = (extra: object = {}) =>
    ({ kind: 'REMOTIVE', name: 'Remotive', finds: 'Jobs', limits: '', status: 'Ready', ...extra }) as const;
  const noop = () => {};
  const home = (sources: object[]) =>
    renderToStaticMarkup(
      createElement(DiscoverHome, {
        now: NOW,
        sources: { kind: 'ready', data: sources },
        runs: { kind: 'loading' },
        onSchedule: noop,
      } as any),
    );

  it('offers automatic checking, off until chosen, and says what it adds', () => {
    expect(home([source()])).toContain('Check automatically: Remotive');
    expect(home([source()])).toContain('without asking you');
    expect(home([source()])).not.toMatch(/id="schedule-[^>]*checked/);
    expect(home([source({ scheduled: true })])).toMatch(/id="schedule-[^>]*checked/);
    expect(home([source({ kind: 'LEVER', name: 'Lever' })])).not.toContain('Check automatically: Lever');
  });

  it('applies job filters to job sources that need no board name', () => {
    const built = buildRunRequest({ ...newRunForm(), kind: 'REMOTIVE', roles: 'Backend' });

    expect(built).toMatchObject({ ok: true, sources: [{ kind: 'REMOTIVE' }], criteria: { roles: ['Backend'] } });
  });
});

describe('the funding feeds', () => {
  const feed = (kind: string, extra: object = {}) => remotive({ id: kind, kind, handle: 'u', sourceKey: `${kind}:u`, ...extra });

  it('run only when ticked', () => {
    expect(dueSources([feed('ENTRACKR'), feed('INC42')], NOW).map(({ kind }) => kind)).toEqual(['ENTRACKR', 'INC42']);
    expect(dueSources([feed('ENTRACKR', { runOnSchedule: false }), feed('INC42', { runOnSchedule: null })], NOW)).toEqual([]);
  });
});
