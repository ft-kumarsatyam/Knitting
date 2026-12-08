// Fake network for source tests: no request ever leaves the machine.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createFetcher, type Transport, type TransportResponse } from 'src/discovery/http/fetcher';

// All hand-written from documented formats: see samples/README.md.
export const sample = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../samples/${name}`, import.meta.url)), 'utf8');

export const ok = (body: string): TransportResponse => ({ status: 200, headers: {}, body });
export const status = (code: number, headers: Record<string, string> = {}): TransportResponse => ({
  status: code,
  headers,
  body: '',
});

// Answers by exact URL; anything else is 404. Records every URL asked for.
export const fakeWeb = (pages: Record<string, TransportResponse | string>) => {
  const requested: string[] = [];
  const slept: number[] = [];
  const transport: Transport = async (url) => {
    requested.push(url.href);

    const page = pages[url.href];

    if (page === undefined) return status(404);

    return typeof page === 'string' ? ok(page) : page;
  };
  let clock = Date.parse('2026-12-08T04:00:00.000Z');
  const now = () => new Date(clock);
  const fetcher = createFetcher({
    transport,
    now,
    sleep: async (milliseconds) => {
      slept.push(milliseconds);
      clock += milliseconds;
    },
  });

  return { fetcher, transport, requested, slept, now };
};
