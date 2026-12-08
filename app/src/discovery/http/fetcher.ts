// Every source goes through this. It refuses sites whose terms forbid fetching, obeys
// robots.txt, spaces requests out, and never tries to get around a refusal.
import { isIP } from 'node:net';

import { isPublicAddress } from 'src/discovery/http/addresses';
import { parseRobots, type Robots } from 'src/discovery/http/robots';
import { type FailureReason } from 'src/discovery/types';
import { neverFetchedBecause, parseWebUrl } from 'src/discovery/urls';

export type TransportResponse = { status: number; headers: Record<string, string>; body: string };

export type Transport = (
  url: URL,
  options: { headers: Record<string, string>; timeoutMs: number; maxBytes: number },
) => Promise<TransportResponse>;

export class TransportError extends Error {
  constructor(
    readonly reason: FailureReason,
    message: string,
  ) {
    super(message);
  }
}

export class SourceError extends Error {
  constructor(
    readonly reason: FailureReason,
    message: string,
    readonly retryAfterAt?: string,
  ) {
    super(message);
  }
}

export type Page = { url: string; body: string };

export type Fetcher = {
  get: (
    url: string,
    // allow is asked about the address and every redirect before anything is sent there; it throws to refuse.
    // headers carry a provider's key: they are sent to the address asked for, never on to a redirect elsewhere.
    options?: { obeyRobots?: boolean; accept?: string; maxBytes?: number; allow?: (url: URL) => void; headers?: Record<string, string> },
  ) => Promise<Page>;
};

const MAX_REDIRECTS = 4;
const MAX_BYTES = 5_000_000;
const TIMEOUT_MS = 20_000;
const RETRY_DELAY_MS = 2000;
const MAX_CRAWL_DELAY_SECONDS = 30;
const DEFAULT_BACKOFF_SECONDS = 60 * 60;
// RFC 9309 asks readers to handle at least 500 KiB. A larger file is not read in part.
const MAX_ROBOTS_CHARACTERS = 500 * 1024;

// A generic client name: no personal details go to any site.
const HEADERS = { 'User-Agent': 'KnittingDiscovery/1.0', 'Accept-Encoding': 'gzip' };

export const checkUrl = (value: string): URL => {
  const url = parseWebUrl(value);

  if (!url) throw new SourceError('unsafe address', 'That is not a web address.');

  const never = neverFetchedBecause(url.href);

  if (never) throw new SourceError('never fetched', `${never} Add it by hand or import its own export.`);

  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const isLocalName = /(^|\.)(localhost|local|internal|home\.arpa)$/i.test(host);

  if (url.port !== '' || isLocalName || (isIP(host) !== 0 && !isPublicAddress(host))) {
    throw new SourceError('unsafe address', 'Only public web pages on the usual ports can be fetched.');
  }

  return url;
};

const retryAfter = (header: string | undefined, now: Date) => {
  const seconds = Number(header);
  const date = header ? new Date(header) : undefined;

  if (header && Number.isFinite(seconds)) return new Date(now.getTime() + Math.max(seconds, 60) * 1000).toISOString();
  if (date && !Number.isNaN(date.getTime()) && date > now) return date.toISOString();

  return new Date(now.getTime() + DEFAULT_BACKOFF_SECONDS * 1000).toISOString();
};

const refusal = (status: number, headers: Record<string, string>, host: string, now: Date) => {
  if (status === 429) {
    return new SourceError('rate limited', `${host} asked for fewer requests (429).`, retryAfter(headers['retry-after'], now));
  }
  if (status === 401) return new SourceError('needs a login', `${host} needs a login.`);
  if (status === 403 || status === 451) return new SourceError('blocked', `${host} blocked the request (${status}).`);
  if (status === 404 || status === 410) return new SourceError('not found', `${host} has no page at that address.`);

  return new SourceError('unreachable', `${host} answered with HTTP ${status}.`);
};

export const createFetcher = ({
  transport,
  now = () => new Date(),
  sleep = (milliseconds: number) => new Promise<void>((done) => setTimeout(done, milliseconds)),
  minIntervalMs = 1000,
  deadline = Infinity,
}: {
  transport: Transport;
  now?: () => Date;
  sleep?: (milliseconds: number) => Promise<void>;
  minIntervalMs?: number;
  // When all requests must be over, in epoch milliseconds, so the caller still has time to finish.
  deadline?: number;
}): Fetcher => {
  const lastRequestAt = new Map<string, number>();
  const intervals = new Map<string, number>();
  const robotsByOrigin = new Map<string, Promise<Robots>>();
  // A host that refused once is left alone for the rest of the run.
  const refused = new Map<string, SourceError>();

  const timeLeft = () => deadline - now().getTime();
  const outOfTime = (host: string) => new SourceError('out of time', `Not enough time was left to ask ${host}.`);

  const send = async (url: URL, accept: string, maxBytes = MAX_BYTES, extra: Record<string, string> = {}): Promise<TransportResponse> => {
    const known = refused.get(url.hostname);

    if (known) throw known;

    for (let attempt = 1; ; attempt++) {
      const wait = (lastRequestAt.get(url.hostname) ?? 0) + (intervals.get(url.hostname) ?? minIntervalMs) - now().getTime();

      if (timeLeft() <= Math.max(wait, 0)) throw outOfTime(url.hostname);
      if (wait > 0) await sleep(wait);
      lastRequestAt.set(url.hostname, now().getTime());

      try {
        const response = await transport(url, {
          headers: { ...extra, ...HEADERS, Accept: accept },
          timeoutMs: Math.min(TIMEOUT_MS, timeLeft()),
          maxBytes,
        });

        // One more try for a server fault. A refusal (4xx) is final.
        if (response.status >= 500 && attempt === 1 && timeLeft() > RETRY_DELAY_MS) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }

        return response;
      } catch (error) {
        const reason = error instanceof TransportError ? error.reason : 'unreachable';

        if (reason === 'unreachable' && attempt === 1 && timeLeft() > RETRY_DELAY_MS) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }

        // Cut short by our own limit: the source did nothing wrong.
        if (timeLeft() <= 0) throw outOfTime(url.hostname);

        const detail = error instanceof TransportError ? error.message : 'it could not be reached';

        throw new SourceError(reason, `${url.hostname}: ${detail}.`);
      }
    }
  };

  const redirectTarget = (response: TransportResponse, from: URL) =>
    response.status >= 300 && response.status < 400 && response.headers.location
      ? new URL(response.headers.location, from).href
      : undefined;

  const follow = async (
    start: string,
    accept: string,
    beforeHop: (url: URL) => Promise<void>,
    maxBytes?: number,
    headers?: Record<string, string>,
  ): Promise<{ url: URL; response: TransportResponse }> => {
    let url = checkUrl(start);
    const { origin } = url;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await beforeHop(url);

      const response = await send(url, accept, maxBytes, url.origin === origin ? headers : undefined);
      const target = redirectTarget(response, url);

      if (!target) return { url, response };

      const next = checkUrl(target);

      if (/\/(log-?in|sign-?in|authwall)(\/|$)/i.test(next.pathname)) {
        throw new SourceError('needs a login', `${url.hostname} sends visitors to a login page.`);
      }

      url = next;
    }

    throw new SourceError('unreachable', `${url.hostname} redirects too many times.`);
  };

  const readRobots = async (url: URL): Promise<Robots> => {
    const { response } = await follow(`${url.origin}/robots.txt`, 'text/plain', async () => {});

    if (response.status === 200) {
      if (response.body.length > MAX_ROBOTS_CHARACTERS) {
        throw new SourceError('too large', `The robots.txt of ${url.hostname} is too large to read, so nothing is read there.`);
      }

      return parseRobots(response.body);
    }
    // No robots.txt means no restrictions. A refusal or a fault means stay away.
    if (response.status === 404 || response.status === 410) return parseRobots('');

    throw refusal(response.status, response.headers, url.hostname, now());
  };

  const assertAllowed = async (url: URL) => {
    let robots = robotsByOrigin.get(url.origin);

    if (!robots) {
      robots = readRobots(url);
      robotsByOrigin.set(url.origin, robots);
    }

    const { isAllowed, crawlDelaySeconds } = await robots;

    if (crawlDelaySeconds) {
      intervals.set(url.hostname, Math.max(minIntervalMs, Math.min(crawlDelaySeconds, MAX_CRAWL_DELAY_SECONDS) * 1000));
    }

    if (!isAllowed(`${url.pathname}${url.search}`)) {
      throw new SourceError('not allowed by robots.txt', `${url.hostname} asks programs not to read this page.`);
    }
  };

  return {
    get: async (start, { obeyRobots = true, accept = 'text/html,application/xhtml+xml', maxBytes, allow, headers } = {}) => {
      const beforeHop = async (url: URL) => {
        allow?.(url);
        if (obeyRobots) await assertAllowed(url);
      };
      const { url, response } = await follow(start, accept, beforeHop, maxBytes, headers);

      if (response.status !== 200) {
        const error = refusal(response.status, response.headers, url.hostname, now());

        if (error.reason === 'rate limited' || error.reason === 'blocked') refused.set(url.hostname, error);

        throw error;
      }

      return { url: url.href, body: response.body };
    },
  };
};
