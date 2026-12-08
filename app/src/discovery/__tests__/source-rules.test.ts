// Nothing is asked of a provider the owner has not approved, by hand or on a schedule.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { handleDiscoveryRequest } from 'src/discovery/handle-request';
import { PROVIDERS, providerForHost } from 'src/discovery/registry';
import { listSources, runSources, setSchedule } from 'src/discovery/run';
import { runScheduledDiscovery } from 'src/discovery/schedule';
import { gatedPay, listRegistry, recordReview, setSourceOn } from 'src/discovery/source-rules';
import { REMOTIVE_URL } from 'src/discovery/sources/remote-boards';
import { BOARD_KINDS, type SourceRequest } from 'src/discovery/types';
import { NEVER_FETCHED_DOMAINS } from 'src/discovery/urls';
import { OWNER_APPROVED, seedSourceRules } from 'src/seed/seed-source-rules';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, sample, status } from 'src/discovery/__tests__/helpers';

const NOW = new Date('2026-12-08T04:00:00.000Z');
const connectors = PROVIDERS.filter((provider) => provider.connector);

const rule = (providerKey: string, extra: object = {}) => ({
  id: `rule-${providerKey}`,
  providerKey,
  reviewStatus: 'APPROVED',
  reviewedOn: '2026-12-01',
  isOn: true,
  ...extra,
});

const requestFor = (key: string): SourceRequest => ({
  kind: key as SourceRequest['kind'],
  companyName: 'Example Co',
  ...(key === 'CAREERS_PAGE' ? { handle: 'https://example.com/careers' } : {}),
  ...((BOARD_KINDS as readonly string[]).includes(key) ? { handle: 'exampleco' } : {}),
  ...(key === 'HUNTER' ? { handle: 'example.com' } : {}),
});

const REFUSING: [string, object[]][] = [
  ['no rule', []],
  ['not reviewed', [{ reviewStatus: 'UNREVIEWED' }]],
  ['restricted', [{ reviewStatus: 'RESTRICTED' }]],
  ['manual only', [{ reviewStatus: 'MANUAL_ONLY' }]],
  ['disabled', [{ reviewStatus: 'DISABLED' }]],
  ['switched off', [{ isOn: false }]],
  ['no review date', [{ reviewedOn: null }]],
  ['a review date in the future', [{ reviewedOn: '2027-01-01' }]],
  ['a date that does not exist', [{ reviewedOn: '2026-02-30' }]],
  ['a deleted rule', [{ deletedAt: '2026-12-02T00:00:00.000Z' }]],
];

describe('a source that is not approved', () => {
  it.each(REFUSING)('is not asked anything with %s', async (_name, changes) => {
    for (const { key } of connectors) {
      const crm = fakeCrm({ sourceRules: changes.map((change) => rule(key, change)) });
      const web = fakeWeb({});
      const result = await runSources({ client: crm.client, fetcher: web.fetcher, now: () => NOW }, { sources: [requestFor(key)] });

      expect(web.requested, key).toEqual([]);
      expect(result.sources[0], key).toMatchObject({ status: 'FAILED', reason: 'not approved' });
      // Nothing about the source is recorded: it was never asked.
      expect(crm.tables.discoverySources, key).toEqual([]);
    }
  });

  it('is not asked when the rules cannot be read', async () => {
    const crm = fakeCrm();
    const web = fakeWeb({});
    const client = {
      ...crm.client,
      query: async (selection: object) => {
        if ('sourceRules' in selection) throw new Error('no permission');

        return crm.client.query(selection);
      },
    };

    await expect(runSources({ client, fetcher: web.fetcher, now: () => NOW }, { sources: [requestFor('LEVER')] })).rejects.toThrow();
    expect(web.requested).toEqual([]);
    expect(crm.tables.discoveryRuns[0].state).toBe('FAILED');
  });

  const remotive = {
    id: 's1',
    name: 'Remotive',
    kind: 'REMOTIVE',
    handle: REMOTIVE_URL,
    sourceKey: `REMOTIVE:${REMOTIVE_URL}`,
    runOnSchedule: true,
  };

  it('is not checked automatically, and does not take the place of an approved one', async () => {
    const waiting = ['a', 'b', 'c', 'd'].map((id) => ({
      id,
      kind: 'LEVER',
      handle: id,
      sourceKey: `LEVER:${id}`,
      runOnSchedule: true,
    }));
    const crm = fakeCrm({ sourceRules: [rule('REMOTIVE')], discoverySources: [...waiting, { ...remotive, lastRunAt: '2026-12-01T00:00:00Z' }] });
    const web = fakeWeb({ [REMOTIVE_URL]: sample('remotive.handwritten.json') });
    const summary = await runScheduledDiscovery({ client: crm.client, fetcher: web.fetcher, now: () => NOW, elapsedMs: () => 0 });

    expect(web.requested).toEqual([REMOTIVE_URL]);
    expect(summary).toMatchObject({ checked: 1, failed: 0 });
  });

  it('cannot be set to check automatically, but can always be unticked', async () => {
    const crm = fakeCrm({ sourceRules: [], discoverySources: [remotive] });

    await expect(setSchedule(crm.client, { kind: 'REMOTIVE', recordId: 's1', on: true })).rejects.toThrow('not reviewed');
    // The saved record decides, not the kind the caller claims.
    await expect(setSchedule(crm.client, { kind: 'TECHCRUNCH', recordId: 's1', on: true })).rejects.toThrow('Remotive');
    await expect(setSchedule(crm.client, { kind: 'JOBICY', on: true })).rejects.toThrow('not reviewed');
    await expect(setSchedule(crm.client, { kind: 'REMOTIVE', recordId: 's1', on: false })).resolves.toEqual({ recordId: 's1' });
  });

  it('is shown as off, with where to change that', async () => {
    const crm = fakeCrm({ sourceRules: [rule('LEVER')] });
    const sources = await listSources(crm.client, NOW);

    expect(sources.find(({ kind }) => kind === 'LEVER')).toMatchObject({ status: 'Ready', policy: { termsReviewedOn: '2026-12-01' } });
    expect(sources.find(({ kind }) => kind === 'ASHBY')).toMatchObject({ status: 'Off', blocked: expect.stringContaining('Sources') });
  });
});

describe('a careers page cannot be used to get round a rule', () => {
  const careers = (handle: string): SourceRequest => ({ kind: 'CAREERS_PAGE', handle, companyName: 'Example Co' });

  it.each([
    ['an unapproved provider', 'https://remotive.com/jobs'],
    ['a manual-only network', 'https://talent.fonzi.ai/careers'],
  ])('refuses %s before asking it anything', async (_name, handle) => {
    const crm = fakeCrm({ sourceRules: [rule('CAREERS_PAGE')] });
    const web = fakeWeb({});
    const result = await runSources({ client: crm.client, fetcher: web.fetcher, now: () => NOW }, { sources: [careers(handle)] });

    expect(web.requested).toEqual([]);
    expect(result.sources[0].reason).toBe('not approved');
  });

  it('refuses a redirect to an unapproved provider', async () => {
    const crm = fakeCrm({ sourceRules: [rule('CAREERS_PAGE')] });
    const web = fakeWeb({
      'https://example.com/careers': status(302, { location: 'https://api.lever.co/v0/postings/exampleco' }),
    });
    const result = await runSources(
      { client: crm.client, fetcher: web.fetcher, now: () => NOW },
      { sources: [careers('https://example.com/careers')] },
    );

    expect(web.requested.filter((url) => url.includes('lever.co'))).toEqual([]);
    expect(result.sources[0].reason).toBe('not approved');
  });

  it.each(['https://wellfound.com/company/x/jobs', 'https://www.f6s.com/x', 'https://app.dealroom.co/x'])(
    'never fetches %s, even with every rule approved',
    async (handle) => {
      const web = fakeWeb({});
      const result = await runSources({ client: fakeCrm().client, fetcher: web.fetcher, now: () => NOW }, { sources: [careers(handle)] });

      expect(web.requested).toEqual([]);
      expect(result.sources[0].reason).toBe('never fetched');
    },
  );

  it('keeps the provider of every connector and link recognisable by its host', () => {
    for (const provider of PROVIDERS) {
      for (const host of provider.hosts) expect(providerForHost(`www.${host}`)?.key, host).toBeDefined();
    }
  });
});

describe('Greenhouse pay on import', () => {
  const job = () => [{ externalKey: 'greenhouse:exampleco:4100001' }];

  it('is asked only when Greenhouse is approved', async () => {
    const web = fakeWeb({});

    await gatedPay(fakeCrm({ sourceRules: [] }).client, web.fetcher, () => NOW)(job());
    expect(web.requested).toEqual([]);

    await gatedPay(fakeCrm().client, web.fetcher, () => NOW)(job());
    expect(web.requested).toHaveLength(1);
  });
});

describe('recording a review', () => {
  const approve = { providerKey: 'LEVER', reviewStatus: 'APPROVED' as const, reviewedOn: '2026-12-08' };

  it('approves and switches on with the date the owner gave', async () => {
    const crm = fakeCrm({ sourceRules: [] });

    await recordReview(crm.client, approve, NOW);

    expect(crm.tables.sourceRules).toHaveLength(1);
    expect(crm.tables.sourceRules[0]).toMatchObject({ providerKey: 'LEVER', name: 'Lever', reviewedOn: '2026-12-08', isOn: true });
  });

  it.each([
    ['no date', { reviewedOn: undefined }],
    ['a future date', { reviewedOn: '2027-01-01' }],
    ['an unknown source', { providerKey: 'NOPE' }],
    ['an unknown decision', { reviewStatus: 'YES' as never }],
    ['a source that is opened by hand', { providerKey: 'WELLFOUND' }],
    ['a forbidden source without a reason', { providerKey: 'INC42' }],
  ])('refuses %s', async (_name, change) => {
    const crm = fakeCrm({ sourceRules: [] });

    await expect(recordReview(crm.client, { ...approve, ...change }, NOW)).rejects.toThrow();
    expect(crm.tables.sourceRules).toEqual([]);
  });

  it('switches off on any other decision, and cannot be switched on without approval', async () => {
    const crm = fakeCrm({ sourceRules: [rule('LEVER')] });

    await recordReview(crm.client, { providerKey: 'LEVER', reviewStatus: 'DISABLED' }, NOW);
    expect(crm.tables.sourceRules[0]).toMatchObject({ reviewStatus: 'DISABLED', isOn: false, reviewedOn: null });
    await expect(setSourceOn(crm.client, { providerKey: 'LEVER', on: true })).rejects.toThrow('Approve');
  });

  it('does not bring back a deleted rule', async () => {
    const crm = fakeCrm({ sourceRules: [rule('LEVER', { deletedAt: '2026-12-02T00:00:00.000Z' })] });

    await expect(recordReview(crm.client, approve, NOW)).rejects.toThrow('Restore');
  });

  it.each(['recordReview', 'setSourceOn', 'listRegistry'])('refuses %s from an API key', async (action) => {
    const crm = fakeCrm({ sourceRules: [] });
    const response = await handleDiscoveryRequest(
      { userWorkspaceId: null, body: { action, input: approve, providerKey: 'LEVER', on: true } },
      { client: crm.client, fetcher: fakeWeb({}).fetcher, now: () => NOW, settings: {} },
    );

    expect(response.ok).toBe(false);
    expect(crm.tables.sourceRules).toEqual([]);
  });

  it('is written only by the rules module and the install seed', () => {
    const root = fileURLToPath(new URL('../..', import.meta.url));
    const writers = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((path) => /\.tsx?$/.test(path) && !path.includes('__tests__'))
      .filter((path) => /(create|update)Record\(client, 'sourceRule'|(create|update)SourceRules?\b/.test(readFileSync(`${root}/${path}`, 'utf8')));

    expect(writers.sort()).toEqual(['discovery/source-rules.ts', 'seed/seed-source-rules.ts']);
  });
});

describe('the screen’s list', () => {
  it('has every provider, with the owner’s decision and what is waiting', async () => {
    const crm = fakeCrm({
      sourceRules: [],
      discoverySources: [
        { id: 's1', kind: 'LEVER', runOnSchedule: true, lastRunAt: '2026-12-07T00:00:00Z', lastState: 'FAILED', lastMessage: 'blocked: no' },
      ],
    });
    const entries = await listRegistry(crm.client, NOW);

    expect(entries).toHaveLength(PROVIDERS.length);
    expect(entries.find(({ key }) => key === 'LEVER')).toMatchObject({ reviewStatus: 'UNREVIEWED', paused: 1, lastError: 'blocked: no' });
    expect(entries.find(({ key }) => key === 'FONZI')).toMatchObject({ reviewStatus: 'MANUAL_ONLY', connector: false, isOn: false });
  });
});

describe('the approvals the owner gave', () => {
  it('are added once, and never over a change or a deletion', async () => {
    const crm = fakeCrm({
      sourceRules: [rule('INC42', { reviewStatus: 'DISABLED', isOn: false }), rule('ENTRACKR', { deletedAt: '2026-12-09T00:00:00Z' })],
    });

    expect(await seedSourceRules(crm.client)).toEqual({ added: ['YC_DIRECTORY'] });
    expect(await seedSourceRules(crm.client)).toEqual({ added: [] });
    expect(crm.tables.sourceRules).toHaveLength(3);
    expect(crm.tables.sourceRules[0]).toMatchObject({ providerKey: 'INC42', reviewStatus: 'DISABLED' });
  });

  it('are dated, say the reply is not saved, and let those three be read', async () => {
    const crm = fakeCrm({ sourceRules: [] });

    await seedSourceRules(crm.client);
    const entries = await listRegistry(crm.client, NOW);

    expect(entries.filter(({ connector, blocked }) => connector && !blocked).map(({ key }) => key).sort()).toEqual(
      OWNER_APPROVED.map(({ providerKey }) => providerKey).sort(),
    );

    for (const saved of crm.tables.sourceRules) {
      expect(saved.reviewedOn).toBe('2026-12-08');
      expect(saved.reviewNote).toContain('not saved');
    }
  });
});

describe('sites that are never fetched', () => {
  it('are the same in the app and the Python collector', () => {
    const script = readFileSync(fileURLToPath(new URL('../../../../scraper/knitting_scrape.py', import.meta.url)), 'utf8');
    const never = [...script.match(/^NEVER = \(([\s\S]*?)\)/m)![1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);

    expect(never.sort()).toEqual([...NEVER_FETCHED_DOMAINS].sort());
  });
});
