import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { isPublicAddress } from 'src/discovery/http/addresses';
import { createFetcher } from 'src/discovery/http/fetcher';
import { createNodeTransport, nodeTransport, publicOnlyLookup } from 'src/discovery/http/node-transport';
import { parseRobots } from 'src/discovery/http/robots';
import { fakeWeb, ok, status } from 'src/discovery/__tests__/helpers';

const redirect = (location: string) => status(302, { location });

describe('sites that are never fetched', () => {
  it.each([
    'https://www.linkedin.com/in/someone',
    'https://in.linkedin.com/company/acme',
    'HTTPS://LinkedIn.com./jobs',
    'https://lnkd.in/abc',
    'https://www.crunchbase.com/organization/acme',
    'https://www.ycombinator.com/companies/acme',
    'https://news.ycombinator.com/jobs',
    'https://www.workatastartup.com/jobs',
  ])('refuses %s without any request', async (url) => {
    const web = fakeWeb({});

    await expect(web.fetcher.get(url)).rejects.toMatchObject({ reason: 'never fetched' });
    expect(web.requested).toEqual([]);
  });

  it('refuses a redirect to one, and never asks it', async () => {
    const web = fakeWeb({ 'https://acme.example/careers': redirect('https://www.linkedin.com/company/acme/jobs') });

    await expect(web.fetcher.get('https://acme.example/careers')).rejects.toMatchObject({ reason: 'never fetched' });
    expect(web.requested.some((url) => url.includes('linkedin'))).toBe(false);
  });

  it('refuses a robots.txt that redirects to one', async () => {
    const web = fakeWeb({ 'https://acme.example/robots.txt': redirect('https://crunchbase.com/robots.txt') });

    await expect(web.fetcher.get('https://acme.example/careers')).rejects.toMatchObject({ reason: 'never fetched' });
    expect(web.requested).toEqual(['https://acme.example/robots.txt']);
  });

  it('does not mistake look-alike names for them', async () => {
    const web = fakeWeb({ 'https://notlinkedin.com/careers': 'ok' });

    expect((await web.fetcher.get('https://notlinkedin.com/careers')).body).toBe('ok');
  });
});

describe('copies and relays of other sites', () => {
  it.each([
    'https://web.archive.org/web/2026/https://acme.example/careers',
    'https://archive.org/wayback/available?url=acme.example',
    'https://archive.ph/AbCd',
    'https://archive.today/newest/acme.example',
    'https://webcache.googleusercontent.com/search?q=cache:acme.example',
    'https://cc.bingj.com/cache.aspx?d=1',
    'https://acme-example.cdn.ampproject.org/c/s/acme.example',
    'https://acme-example.translate.goog/careers',
    'https://translate.google.com/translate?u=acme.example',
    'https://translate.google.co.in/translate?u=acme.example',
    'https://translate.yandex.com/translate?url=acme.example',
    'https://r.jina.ai/https://acme.example/careers',
    'https://12ft.io/proxy?q=acme.example',
    'https://WEB.ARCHIVE.ORG./web/x',
  ])('refuses %s without any request', async (url) => {
    const web = fakeWeb({});

    await expect(web.fetcher.get(url)).rejects.toMatchObject({ reason: 'never fetched' });
    expect(web.requested).toEqual([]);
  });

  it.each([
    'https://relay.example/https://www.linkedin.com/company/acme',
    'https://relay.example/get?url=https%3A%2F%2Fwww.linkedin.com%2Fin%2Fsomeone',
    'https://relay.example/get?url=https%253A%252F%252Fcrunchbase%252Ecom%252Forg',
    'https://relay.example/p/LinkedIn.com/in/someone',
    'https://relay.example/?site=news.ycombinator.com',
    'https://relay.example/r?u=lnkd.in/abc',
  ])('refuses %s, which names a never-fetched site', async (url) => {
    const web = fakeWeb({});

    await expect(web.fetcher.get(url)).rejects.toMatchObject({ reason: 'never fetched' });
    expect(web.requested).toEqual([]);
  });

  it.each([
    'https://web.archive.org/web/1/https://acme.example',
    'https://relay.example/?to=https%3A%2F%2Flinkedin.com%2Fjobs',
  ])('refuses a redirect to %s, from a page and from robots.txt', async (target) => {
    for (const from of ['https://acme.example/careers', 'https://acme.example/robots.txt']) {
      const web = fakeWeb({ [from]: redirect(target) });

      await expect(web.fetcher.get('https://acme.example/careers')).rejects.toMatchObject({ reason: 'never fetched' });
      expect(web.requested).not.toContain(target);
    }
  });

  it.each([
    'https://acme.example/careers?from=notlinkedin.com',
    'https://acme.example/blog/our-linkedin-community',
    'https://acme.example/archive/2026',
    'https://translate.acme.example/jobs',
  ])('still reads %s', async (url) => {
    const web = fakeWeb({ [url]: 'ok' });

    expect((await web.fetcher.get(url)).body).toBe('ok');
  });
});

describe('private addresses', () => {
  it.each(['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.100.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '2002:7f00:1::', 'not-an-ip'])(
    'treats %s as not public',
    (address) => {
      expect(isPublicAddress(address)).toBe(false);
    },
  );

  it.each(['93.184.216.34', '8.8.8.8', '2606:4700::1111'])('treats %s as public', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://[::1]/',
    'http://localhost.localdomain.local/',
    'http://db.internal/',
    'https://acme.example:3000/',
    'file:///etc/passwd',
    'https://user:pass@acme.example/',
    'http://knitting-sender-db/',
  ])('refuses %s', async (url) => {
    const web = fakeWeb({});

    await expect(web.fetcher.get(url)).rejects.toMatchObject({ reason: 'unsafe address' });
    expect(web.requested).toEqual([]);
  });

  it('refuses a redirect to a private address', async () => {
    const web = fakeWeb({ 'https://acme.example/careers': redirect('http://169.254.169.254/latest/meta-data/') });

    await expect(web.fetcher.get('https://acme.example/careers')).rejects.toMatchObject({ reason: 'unsafe address' });
  });

  it.each([
    [['127.0.0.1'], 'unsafe address'],
    [['93.184.216.34', '10.0.0.1'], 'unsafe address'],
  ])('refuses a name that resolves to %j', (addresses, reason) => {
    const resolve = ((_name: string, _options: unknown, done: Function) =>
      done(null, addresses.map((address) => ({ address, family: 4 })))) as any;

    expect.assertions(1);
    publicOnlyLookup(resolve)('rebind.example', {}, (error) => {
      expect(error).toMatchObject({ reason });
    });
  });

  it('really does not connect to this machine by name', async () => {
    const server = createServer((_request, response) => response.end('secret'));

    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));

    const { port } = server.address() as { port: number };

    // The fetcher refuses ports and local names itself; this checks the transport on its own.
    await expect(
      nodeTransport(new URL(`http://localhost:${port}/`), { headers: {}, timeoutMs: 2000, maxBytes: 100 }),
    ).rejects.toMatchObject({ reason: 'unsafe address' });
    await expect(
      nodeTransport(new URL(`http://127.0.0.1:${port}/`), { headers: {}, timeoutMs: 2000, maxBytes: 100 }),
    ).rejects.toMatchObject({ reason: 'unsafe address' });
    server.close();
  });
});

// A local server stands in for a website; the lookup is replaced so that it can be reached.
describe('the real transport', () => {
  const toThisMachine = createNodeTransport((_name, options, done) =>
    options.all ? (done as any)(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4),
  );

  const ask = async (handler: RequestListener, options: { timeoutMs?: number; maxBytes?: number } = {}) => {
    const server = createServer(handler);

    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));

    const { port } = server.address() as { port: number };

    try {
      return await toThisMachine(new URL(`http://site.example:${port}/page`), {
        headers: { 'User-Agent': 'test' },
        timeoutMs: 2000,
        maxBytes: 1000,
        ...options,
      });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  };

  it('reads a page, packed or not, and reports a redirect without following it', async () => {
    expect(await ask((_request, response) => response.end('héllo'))).toMatchObject({ status: 200, body: 'héllo' });
    expect(
      (await ask((_request, response) => response.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('packed')))).body,
    ).toBe('packed');
    expect(await ask((_request, response) => response.writeHead(302, { location: '/other' }).end())).toMatchObject({
      status: 302,
      headers: { location: '/other' },
    });
  });

  it('stops at the size limit, even when the page is packed small', async () => {
    await expect(ask((_request, response) => response.end('x'.repeat(5000)))).rejects.toMatchObject({ reason: 'too large' });
    await expect(
      ask((_request, response) => response.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('x'.repeat(100_000)))),
    ).rejects.toMatchObject({ reason: 'unreadable' });
  });

  it('gives up on a silent server', async () => {
    await expect(ask(() => {}, { timeoutMs: 100 })).rejects.toMatchObject({ reason: 'unreachable' });
  });
});

describe('robots.txt', () => {
  const robots = parseRobots(
    ['User-agent: *', 'Disallow: /private', 'Allow: /private/careers', 'Disallow: /*.pdf$', 'Crawl-delay: 5', '', 'User-agent: BadBot', 'Disallow: /'].join('\n'),
  );

  it('applies the most specific rule', () => {
    expect(robots.isAllowed('/careers')).toBe(true);
    expect(robots.isAllowed('/private/x')).toBe(false);
    expect(robots.isAllowed('/private/careers')).toBe(true);
    expect(robots.isAllowed('/files/a.pdf')).toBe(false);
    expect(robots.isAllowed('/files/a.pdf?x=1')).toBe(true);
    expect(robots.crawlDelaySeconds).toBe(5);
  });

  it('prefers a group naming Knitting', () => {
    const named = parseRobots('User-agent: *\nDisallow:\nUser-agent: KnittingDiscovery\nDisallow: /');

    expect(named.isAllowed('/anything')).toBe(false);
  });

  it('keeps every rule of a long file', () => {
    const long = parseRobots(['User-agent: *', ...Array.from({ length: 5000 }, (_, at) => `Disallow: /p${at}/`)].join('\n'));

    expect(long.isAllowed('/p4999/x')).toBe(false);
  });

  it('keeps a long pattern whole, so an Allow is not widened', () => {
    const long = `/${'a'.repeat(600)}`;
    const widened = parseRobots(`User-agent: *\nDisallow: /\nAllow: ${long}`);

    expect(widened.isAllowed(long)).toBe(true);
    expect(widened.isAllowed(`/${'a'.repeat(550)}`)).toBe(false);
  });

  it.each([
    ['/caf\u00e9', '/caf%C3%A9'],
    ['/caf%c3%a9', '/caf%C3%A9'],
    ['/%70rivate', '/private'],
    ['/private', '/%70rivate'],
    ['/a%7eb', '/a~b'],
    ['/my page', '/my%20page'],
    ['/literal%2Astar', '/literal*star'],
  ])('reads the rule %s as covering %s', (rule, path) => {
    expect(parseRobots(`User-agent: *\nDisallow: ${rule}`).isAllowed(path)).toBe(false);
  });

  it('does not treat an encoded slash as a slash', () => {
    expect(parseRobots('User-agent: *\nDisallow: /a/b').isAllowed('/a%2Fb')).toBe(true);
  });

  it('reads lines that end with a carriage return only', () => {
    expect(parseRobots('User-agent: *\rDisallow: /x').isAllowed('/x')).toBe(false);
  });

  it('stays away when robots.txt is too large to read whole', async () => {
    const web = fakeWeb({
      'https://acme.example/robots.txt': `User-agent: *\n${'# padding\n'.repeat(60_000)}`,
      'https://acme.example/careers': 'x',
    });

    await expect(web.fetcher.get('https://acme.example/careers')).rejects.toMatchObject({ reason: 'too large' });
    expect(web.requested).toEqual(['https://acme.example/robots.txt']);
  });

  it('is obeyed before the page is asked for', async () => {
    const web = fakeWeb({ 'https://acme.example/robots.txt': 'User-agent: *\nDisallow: /careers' });

    await expect(web.fetcher.get('https://acme.example/careers')).rejects.toMatchObject({
      reason: 'not allowed by robots.txt',
    });
    expect(web.requested).toEqual(['https://acme.example/robots.txt']);
  });

  it.each([403, 500])('stays away when robots.txt answers %d', async (code) => {
    const web = fakeWeb({ 'https://acme.example/robots.txt': status(code), 'https://acme.example/careers': ok('x') });

    await expect(web.fetcher.get('https://acme.example/careers')).rejects.toBeDefined();
    expect(web.requested).not.toContain('https://acme.example/careers');
  });
});

describe('pacing and refusals', () => {
  it('waits between requests to one host and longer when asked', async () => {
    const web = fakeWeb({
      'https://acme.example/robots.txt': 'User-agent: *\nCrawl-delay: 4',
      'https://acme.example/a': 'a',
      'https://acme.example/b': 'b',
    });

    await web.fetcher.get('https://acme.example/a');
    await web.fetcher.get('https://acme.example/b');

    expect(web.slept).toEqual([4000, 4000]);
  });

  it('leaves a host alone after it refused', async () => {
    const web = fakeWeb({ 'https://api.lever.co/a': status(429) });

    await expect(web.fetcher.get('https://api.lever.co/a', { obeyRobots: false })).rejects.toMatchObject({
      reason: 'rate limited',
    });
    await expect(web.fetcher.get('https://api.lever.co/b', { obeyRobots: false })).rejects.toMatchObject({
      reason: 'rate limited',
    });
    expect(web.requested).toEqual(['https://api.lever.co/a']);
  });

  it('calls a redirect to a sign-in page "needs a login"', async () => {
    const web = fakeWeb({ 'https://acme.example/careers': redirect('/login?next=careers') });

    await expect(web.fetcher.get('https://acme.example/careers')).rejects.toMatchObject({ reason: 'needs a login' });
  });

  it('gives up on endless redirects', async () => {
    const web = fakeWeb({ 'https://acme.example/careers': redirect('/careers') });

    await expect(web.fetcher.get('https://acme.example/careers')).rejects.toThrow('too many times');
  });

  it('names only itself to the sites it asks', async () => {
    let sent: Record<string, string> = {};
    const fetcher = createFetcher({
      transport: async (_url, { headers }) => {
        sent = headers;
        return ok('x');
      },
    });

    await fetcher.get('https://api.lever.co/a', { obeyRobots: false });

    expect(Object.keys(sent).sort()).toEqual(['Accept', 'Accept-Encoding', 'User-Agent']);
    expect(sent['User-Agent']).toBe('KnittingDiscovery/1.0');
  });
});

describe('only one way out to the internet', () => {
  const files = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const path = join(folder, name);

      if (name === '__tests__') return [];

      return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
    });

  it('keeps network calls in the guarded transport and the two optional checkers', () => {
    const root = fileURLToPath(new URL('../..', import.meta.url));
    const calling = [...files(join(root, 'discovery')), ...files(join(root, 'contacts'))].filter((path) =>
      /\bfetch\(|from 'node:https?'|XMLHttpRequest|WebSocket/.test(readFileSync(path, 'utf8')),
    );

    expect(calling.map((path) => path.slice(root.length)).sort()).toEqual([
      'contacts/providers/hunter.ts',
      'contacts/providers/reacher.ts',
      'discovery/http/node-transport.ts',
    ]);
  });
});
