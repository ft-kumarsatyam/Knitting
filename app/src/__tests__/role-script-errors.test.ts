// Part B review L8: what the role scripts print when the CRM refuses a request must not hold the
// Admin key, even if the CRM echoes it back. Both scripts are run against a stand-in fetch.
import { describe, expect, it } from 'vitest';

import { createAgentGql } from 'src/roles/agent-role';
import { createSenderGql } from 'src/roles/sender-role';

const ADMIN_KEY = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZG1pbi1rZXktZm9yLXRlc3RzIn0.YWRtaW4tc2lnbmF0dXJl';

const answering = (body: unknown, status = 200): typeof fetch =>
  (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as typeof fetch;

const cases = [
  ['the agent role script', createAgentGql],
  ['the sender role script', createSenderGql],
] as const;

describe.each(cases)('%s', (_name, create) => {
  it('does not print the key when the CRM echoes it in an error', async () => {
    const gql = create({ url: 'http://localhost:2020', key: ADMIN_KEY, fetch: answering({ errors: [{ message: `Invalid token ${ADMIN_KEY} for this request` }] }) });
    const error = await gql('{ objects { id } }').catch((caught: Error) => caught);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain(ADMIN_KEY);
    expect((error as Error).message).not.toContain(ADMIN_KEY.slice(0, 30));
    expect((error as Error).message).toContain('Invalid token');
  });

  it('does not print the key when the request itself fails and the error text holds it', async () => {
    const failing = (async () => {
      throw new Error(`connect ECONNREFUSED while sending Authorization: Bearer ${ADMIN_KEY}`);
    }) as typeof fetch;
    const error = await create({ url: 'http://localhost:2020', key: ADMIN_KEY, fetch: failing })('{ objects { id } }').catch((caught: Error) => caught);

    expect((error as Error).message).not.toContain(ADMIN_KEY);
  });

  it('does not print the key when the answer is not JSON', async () => {
    const odd = (async () => new Response(`<html>${ADMIN_KEY}</html>`, { status: 502 })) as typeof fetch;
    const error = await create({ url: 'http://localhost:2020', key: ADMIN_KEY, fetch: odd })('{ objects { id } }').catch((caught: Error) => caught);

    expect((error as Error).message).not.toContain(ADMIN_KEY);
  });

  it('sends the key only in the Authorization header, and returns the data', async () => {
    let seen: { url: string; headers: Headers; body: string } | undefined;
    const fetcher = (async (url: string, init: RequestInit) => {
      seen = { url, headers: new Headers(init.headers), body: String(init.body) };

      return new Response(JSON.stringify({ data: { ok: true } }));
    }) as unknown as typeof fetch;
    const data = await create({ url: 'http://localhost:2020', key: ADMIN_KEY, fetch: fetcher })('{ objects { id } }', { a: 1 });

    expect(data).toEqual({ ok: true });
    expect(seen?.url).toBe('http://localhost:2020/metadata');
    expect(seen?.headers.get('authorization')).toBe(`Bearer ${ADMIN_KEY}`);
    expect(seen?.body).not.toContain(ADMIN_KEY);
  });

  it('does not follow a redirect with the key', async () => {
    let init: RequestInit | undefined;
    const fetcher = (async (_url: string, options: RequestInit) => {
      init = options;

      return new Response(JSON.stringify({ data: {} }));
    }) as unknown as typeof fetch;

    await create({ url: 'http://localhost:2020', key: ADMIN_KEY, fetch: fetcher })('{ objects { id } }');
    expect(init?.redirect).toBe('error');
  });
});

describe('no source file or comment shows an Admin key on a command line', async () => {
  const { readFileSync } = await import('node:fs');
  const files = ['src/roles/agent-role.ts', 'src/roles/sender-role.ts'];

  it.each(files)('%s', (file) => {
    const text = readFileSync(file, 'utf8');

    expect(text).not.toMatch(/TWENTY_API_KEY=\S/);
    expect(text).toContain('read -rs TWENTY_API_KEY');
  });
});
