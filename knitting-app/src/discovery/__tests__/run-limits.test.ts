// Remembered refusals, the time limit of a run, and runs that must not stay "Running".
import { describe, expect, it } from 'vitest';

import route from 'src/discovery/discovery-route.logic-function';
import { createFetcher, type Transport, TransportError } from 'src/discovery/http/fetcher';
import { FETCH_BUDGET_MS, listSources, runSources } from 'src/discovery/run';
import { fakeCrm } from 'src/discovery/__tests__/fake-crm';
import { fakeWeb, ok, sample, status } from 'src/discovery/__tests__/helpers';

const LEVER = 'https://api.lever.co/v0/postings/exampleco?mode=json';
const lever = { kind: 'LEVER' as const, handle: 'exampleco', companyName: 'Example Co' };
const START = Date.parse('2026-12-08T04:00:00.000Z');
const HOUR = 3_600_000;
const at = (hours: number) => () => new Date(START + hours * HOUR);

describe('refusals are remembered between runs', () => {
  it.each([
    [403, 'blocked', 24],
    [401, 'needs a login', 24],
    [503, 'unreachable', 1],
  ])('after HTTP %d waits, and says "%s" without asking again', async (code, reason, hours) => {
    const { client, tables } = fakeCrm();
    const first = fakeWeb({ [LEVER]: status(code) });
    const refused = await runSources({ client, ...first }, { sources: [lever] });

    expect(refused.sources[0].reason).toBe(reason);
    expect(Date.parse(refused.sources[0].retryAfterAt!)).toBeGreaterThanOrEqual(START + hours * HOUR);
    expect(tables.discoverySources[0].retryAfterAt).toBe(refused.sources[0].retryAfterAt);

    const early = fakeWeb({ [LEVER]: sample('lever-postings.handwritten.json') });
    const waiting = await runSources({ client, fetcher: early.fetcher, now: at(hours - 0.5) }, { sources: [lever] });

    expect(early.requested).toEqual([]);
    expect(waiting.sources[0]).toMatchObject({ status: 'FAILED', reason, retryAfterAt: refused.sources[0].retryAfterAt });

    const later = fakeWeb({ [LEVER]: sample('lever-postings.handwritten.json') });
    const again = await runSources({ client, fetcher: later.fetcher, now: at(hours + 0.5) }, { sources: [lever] });

    expect(later.requested).toEqual([LEVER]);
    expect(again.sources[0].status).toBe('DONE');
    expect(tables.discoverySources[0].retryAfterAt).toBeNull();
  });

  it('does not make a source wait for a fault of Knitting’s own', async () => {
    const { client, tables } = fakeCrm();
    const broken = {
      get: async () => {
        throw new TypeError('bug');
      },
    };
    const result = await runSources({ client, fetcher: broken, now: at(0) }, { sources: [lever] });

    expect(result.sources[0].status).toBe('FAILED');
    expect(tables.discoverySources[0].retryAfterAt).toBeNull();
  });
});

describe('a run stays within the function time limit', () => {
  it('leaves the function time to finish after the last request', () => {
    expect(route.config.timeoutSeconds! * 1000 - FETCH_BUDGET_MS).toBeGreaterThanOrEqual(60_000);
  });

  it('does not start a source once the time is used, and finishes the run', async () => {
    const { client, tables } = fakeCrm();
    let clock = START;
    const requested: string[] = [];
    const fetcher = {
      get: async (url: string) => {
        requested.push(url);
        clock += FETCH_BUDGET_MS + 1000;

        return { url, body: sample('lever-postings.handwritten.json') };
      },
    };
    const result = await runSources(
      { client, fetcher, now: () => new Date(clock) },
      { sources: [lever, { ...lever, handle: 'otherco' }] },
    );

    expect(requested).toEqual([LEVER]);
    expect(result.state).toBe('PARTLY_DONE');
    expect(result.sources[1]).toMatchObject({ status: 'FAILED', reason: 'out of time' });
    expect(tables.discoveryRuns[0].state).toBe('PARTLY_DONE');
    expect(tables.discoverySources.map((source) => source.sourceKey)).toEqual(['LEVER:exampleco']);
  });

  const timed = (pages: Record<string, string>, budgetMs: number, takesMs = 0) => {
    let clock = START;
    const timeouts: number[] = [];
    const slept: number[] = [];
    const transport: Transport = async (url, { timeoutMs }) => {
      timeouts.push(timeoutMs);
      clock += takesMs;

      return url.href in pages ? ok(pages[url.href]) : status(500);
    };
    const fetcher = createFetcher({
      transport,
      now: () => new Date(clock),
      sleep: async (milliseconds) => {
        slept.push(milliseconds);
        clock += milliseconds;
      },
      deadline: START + budgetMs,
    });

    return { fetcher, timeouts, slept };
  };

  it('gives a request no longer than what is left, and then asks nothing', async () => {
    const web = timed({ [LEVER]: '[]' }, 5000, 5000);

    await web.fetcher.get(LEVER, { obeyRobots: false });
    await expect(web.fetcher.get(LEVER, { obeyRobots: false })).rejects.toMatchObject({ reason: 'out of time' });
    expect(web.timeouts).toEqual([5000]);
  });

  it('does not blame the source for a request cut short by the limit', async () => {
    let clock = START;
    const fetcher = createFetcher({
      transport: async () => {
        clock += 5000;
        throw new TransportError('unreachable', 'no answer in time');
      },
      now: () => new Date(clock),
      deadline: START + 5000,
    });

    await expect(fetcher.get(LEVER, { obeyRobots: false })).rejects.toMatchObject({ reason: 'out of time' });
  });

  it('does not sleep past the end for a crawl delay or a retry', async () => {
    const web = timed({ 'https://acme.example/robots.txt': 'User-agent: *\nCrawl-delay: 30' }, 10_000);

    await expect(web.fetcher.get('https://acme.example/a')).rejects.toMatchObject({ reason: 'out of time' });
    expect(web.slept).toEqual([]);

    const faulty = timed({}, 1000);

    await expect(faulty.fetcher.get(LEVER, { obeyRobots: false })).rejects.toMatchObject({ reason: 'unreachable' });
    expect(faulty.slept).toEqual([]);
  });
});

describe('a run is never left "Running"', () => {
  it('is marked Failed when the CRM stops answering part way', async () => {
    const { client, tables } = fakeCrm();
    const failing = {
      ...client,
      query: async (selection: any) => {
        if ('discoverySources' in selection) throw new Error('CRM is away');

        return client.query(selection);
      },
    };

    await expect(runSources({ client: failing, fetcher: fakeWeb({}).fetcher, now: at(0) }, { sources: [lever] })).rejects.toThrow(
      'CRM is away',
    );
    expect(tables.discoveryRuns[0]).toMatchObject({ state: 'FAILED', finishedAt: at(0)().toISOString() });
  });

  it('is marked Failed when a request is malformed', async () => {
    const { client, tables } = fakeCrm();

    await runSources({ client, fetcher: fakeWeb({}).fetcher, now: at(0) }, { sources: [null as any] }).catch(() => {});

    expect(tables.discoveryRuns.every((run) => run.state !== 'RUNNING')).toBe(true);
  });

  it.each(['list', 'run'])('closes a run the platform cut off, at the next %s', async (action) => {
    const { client, tables } = fakeCrm({
      discoveryRuns: [
        { id: 'old', state: 'RUNNING', startedAt: new Date(START - HOUR).toISOString() },
        { id: 'young', state: 'RUNNING', startedAt: new Date(START - 60_000).toISOString() },
      ],
    });

    if (action === 'list') await listSources(client, new Date(START));
    else await runSources({ client, fetcher: fakeWeb({}).fetcher, now: at(0) }, { sources: [lever] });

    expect(tables.discoveryRuns.find((run) => run.id === 'old')).toMatchObject({ state: 'FAILED' });
    expect(tables.discoveryRuns.find((run) => run.id === 'young')).toMatchObject({ state: 'RUNNING' });
  });
});
