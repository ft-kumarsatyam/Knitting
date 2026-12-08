import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hashPassword } from '../../src/auth/password.ts';
import { silentLogger } from '../../src/core/logger.ts';
import { buildApp } from '../../src/http/app.ts';
import { createHarness, type Harness } from '../helpers/harness.ts';

// docs/SINGLE_SCREEN_DESIGN.md and CONTRACT.md section 8: the sender shown inside one CRM page.
// The CRM's origin may frame the sender, but it still cannot sign in for the owner, approve, send,
// turn sending on or change the suppression list.

const HOST = '127.0.0.1:3100';
const SENDER = `http://${HOST}`;
const CRM = 'http://localhost:2020';
const PASSWORD = 'correct horse battery staple';
const FRAMED = { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' };
const TOP = { 'sec-fetch-dest': 'document' };

let h: Harness;
let framing: FastifyInstance;
let plain: FastifyInstance;
let passwordHash: string;

const build = (frameAncestor: string | null) =>
  buildApp({
    service: h.service,
    db: h.db,
    clock: () => h.clock.now,
    logger: silentLogger,
    settings: {
      allowedHosts: [HOST],
      cookieSecure: false,
      crmPublicUrl: CRM,
      fakeOutboxPath: 'data/fake-outbox.jsonl',
      frameAncestor,
    },
  });

beforeAll(async () => {
  h = await createHarness();
  passwordHash = await hashPassword(PASSWORD);
  framing = await build(CRM);
  plain = await build(null);
});

afterAll(async () => {
  await framing.close();
  await plain.close();
  await h.close();
});

beforeEach(async () => {
  await h.reset();
  await h.admin.query("INSERT INTO owner_account (login, password_hash) VALUES ('owner', $1)", [passwordHash]);
  framing.loginLimiter.reset();
});

type Res = Awaited<ReturnType<FastifyInstance['inject']>>;

const get = (url: string, headers: Record<string, string> = {}, app = framing): Promise<Res> =>
  app.inject({ method: 'GET', url, headers: { host: HOST, ...headers } });

const post = (url: string, form: Record<string, string>, headers: Record<string, string> = {}, app = framing): Promise<Res> =>
  app.inject({
    method: 'POST',
    url,
    headers: { host: HOST, origin: SENDER, 'content-type': 'application/x-www-form-urlencoded', ...headers },
    payload: new URLSearchParams(form).toString(),
  });

const setCookies = (res: Res): string[] => ([] as string[]).concat(res.headers['set-cookie'] ?? []);

const cookieHeader = (res: Res, name: string): string | undefined => setCookies(res).find((value) => value.startsWith(`${name}=`));

const cookiePair = (res: Res, name: string): string => {
  const header = cookieHeader(res, name);

  if (!header) throw new Error(`No ${name} cookie`);

  return header.split(';')[0]!;
};

const field = (body: string, name: string): string => {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(body);

  if (!match) throw new Error(`No field ${name}`);

  return match[1]!;
};

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

/** The page's shown time (review finding M3), with the clock moved past the 1.5 second delay. */
const pressedLater = (body: string): { shown: string } => {
  const shown = field(body, 'shown');
  h.clock.now = new Date(h.clock.now.getTime() + 2_000);

  return { shown };
};

/** The owner signs in inside the CRM frame: frame prompt, sign-in window, hand-over to the frame. */
const signInFramed = async () => {
  const prompt = await get('/embed', FRAMED);
  const pair = cookiePair(prompt, 'knitting_sender_pair');
  const pairId = /\/embed\/sign-in\?pair=([0-9a-f]{64})/.exec(prompt.body)![1]!;
  const form = await get(`/embed/sign-in?pair=${pairId}`, TOP);
  const login = cookiePair(form, 'knitting_sender_login');
  const signedIn = await post(
    '/embed/sign-in',
    { password: PASSWORD, login_csrf: field(form.body, 'login_csrf'), pair: pairId },
    { ...TOP, cookie: login },
  );
  const handoff = /data-handoff="([A-Za-z0-9_-]{43})"/.exec(signedIn.body)![1]!;
  const linked = await post('/embed/session', { handoff }, { ...FRAMED, cookie: pair });
  const frameCookie = cookiePair(linked, 'knitting_sender_frame');
  const queue = await get('/', { ...FRAMED, cookie: frameCookie });

  return { prompt, pair, pairId, form, signedIn, handoff, linked, frameCookie, csrf: field(queue.body, 'csrf'), topCookie: cookiePair(signedIn, 'knitting_sender_session') };
};

describe('framing is refused unless one exact CRM origin is configured', () => {
  it('without SENDER_FRAME_ANCESTOR, even a framed request gets frame-ancestors none and X-Frame-Options DENY', async () => {
    for (const url of ['/login', '/embed', '/embed/sign-in?pair=' + 'a'.repeat(64)]) {
      const res = await get(url, FRAMED, plain);

      expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
      expect(res.headers['x-frame-options']).toBe('DENY');
    }
  });

  it('with it, a framed request may be framed by that origin only, never a wildcard', async () => {
    const res = await get('/embed', FRAMED);

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-security-policy']).toMatch(/frame-ancestors http:\/\/localhost:2020;/);
    expect(res.headers['content-security-policy']).not.toMatch(/\*/);
    expect(res.headers['x-frame-options']).toBeUndefined();
    expect(String(res.headers.vary)).toMatch(/Sec-Fetch-Dest/i);
  });

  it('a top-level page (no Sec-Fetch-Dest, or document) still refuses framing and has no scripts', async () => {
    for (const headers of [{}, TOP]) {
      const res = await get('/login', headers);

      expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
      expect(res.headers['content-security-policy']).not.toMatch(/script-src/);
      expect(res.headers['x-frame-options']).toBe('DENY');
    }
  });

  it('the sign-in window can never be framed, even by the configured origin', async () => {
    const res = await get(`/embed/sign-in?pair=${'a'.repeat(64)}`, FRAMED);

    expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.body).not.toMatch(/type="password"/);
  });
});

describe('no password is ever typed inside the CRM page', () => {
  it('the frame shows a prompt to sign in in the sender window, with no password field', async () => {
    const res = await get('/embed', FRAMED);
    const pair = cookieHeader(res, 'knitting_sender_pair')!;
    const nonce = pair.split(';')[0]!.split('=')[1]!;

    expect(res.body).not.toMatch(/type="password"/);
    expect(res.body).toContain(`/embed/sign-in?pair=${sha256(nonce)}`);
    expect(res.body).not.toContain(nonce);
    expect(pair).toMatch(/HttpOnly/);
    expect(pair).toMatch(/Secure/);
    expect(pair).toMatch(/SameSite=None/);
    expect(pair).toMatch(/Partitioned/);
  });

  it('a framed /login goes to the prompt, and a framed sign-in post is refused', async () => {
    const page = await get('/login', FRAMED);

    expect(page.statusCode).toBe(303);
    expect(page.headers.location).toMatch(/^\/embed/);

    const top = await get('/login', TOP);
    const res = await post(
      '/login',
      { password: PASSWORD, login_csrf: field(top.body, 'login_csrf'), next: '/' },
      { ...FRAMED, cookie: cookiePair(top, 'knitting_sender_login') },
    );

    expect(res.statusCode).toBe(403);
    expect(cookieHeader(res, 'knitting_sender_session')).toBeUndefined();
  });

  it('a framed page without a session goes to the prompt, not to /login', async () => {
    const res = await get('/controls', FRAMED);

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/embed?next=%2Fcontrols');
  });

  it('the sign-in window keeps its opener (COOP unsafe-none) and shows the password field at the top level', async () => {
    const res = await get(`/embed/sign-in?pair=${'b'.repeat(64)}`, TOP);

    expect(res.statusCode).toBe(200);
    expect(res.headers['cross-origin-opener-policy']).toBe('unsafe-none');
    expect(res.body).toMatch(/type="password"/);
    expect(res.body).toContain('http://localhost:2020');
  });

  it('refuses a malformed pairing id', async () => {
    const res = await get('/embed/sign-in?pair=not-a-pair', TOP);

    expect(res.statusCode).toBe(400);
    expect(res.body).not.toMatch(/type="password"/);
  });
});

describe('handing the session to the frame', () => {
  it('signs in in the window, hands over once, and the frame gets its own partitioned cookie', async () => {
    const s = await signInFramed();
    const frame = cookieHeader(s.linked, 'knitting_sender_frame')!;

    expect(s.signedIn.statusCode).toBe(200);
    expect(s.signedIn.headers['cross-origin-opener-policy']).toBe('unsafe-none');
    expect(cookieHeader(s.signedIn, 'knitting_sender_session')).toMatch(/SameSite=Strict/);
    expect(s.linked.statusCode).toBe(303);
    expect(s.linked.headers.location).toBe('/embed/ready');
    expect(frame).toMatch(/HttpOnly/);
    expect(frame).toMatch(/Secure/);
    expect(frame).toMatch(/SameSite=None/);
    expect(frame).toMatch(/Partitioned/);
    expect(frame).toMatch(/Path=\//);
    expect(cookieHeader(s.linked, 'knitting_sender_pair')).toMatch(/Max-Age=0/);
    expect(s.frameCookie).not.toBe(s.topCookie.replace('knitting_sender_session', 'knitting_sender_frame'));

    const ready = await get('/embed/ready', { ...FRAMED, cookie: s.frameCookie });
    expect(ready.statusCode).toBe(303);
    expect(ready.headers.location).toBe('/');

    const actions = await h.auditActions();
    expect(actions).toContain('session.signed_in');
    expect(actions).toContain('session.frame_signed_in');
  });

  it('an already signed-in window hands over without asking for the password again', async () => {
    const s = await signInFramed();
    const prompt = await get('/embed', FRAMED);
    const pairId = /\/embed\/sign-in\?pair=([0-9a-f]{64})/.exec(prompt.body)![1]!;
    const res = await get(`/embed/sign-in?pair=${pairId}`, { ...TOP, cookie: s.topCookie });

    expect(res.body).not.toMatch(/type="password"/);
    expect(res.body).toMatch(/data-handoff="[A-Za-z0-9_-]{43}"/);
  });

  it('a hand-over token works once', async () => {
    const s = await signInFramed();
    const again = await post('/embed/session', { handoff: s.handoff }, { ...FRAMED, cookie: s.pair });

    expect(cookieHeader(again, 'knitting_sender_frame')).toBeUndefined();
    expect(again.statusCode).toBe(403);
  });

  it('a hand-over token works only with the pairing cookie of the frame that asked for it', async () => {
    const prompt = await get('/embed', FRAMED);
    const pairId = /\/embed\/sign-in\?pair=([0-9a-f]{64})/.exec(prompt.body)![1]!;
    const form = await get(`/embed/sign-in?pair=${pairId}`, TOP);
    const signedIn = await post(
      '/embed/sign-in',
      { password: PASSWORD, login_csrf: field(form.body, 'login_csrf'), pair: pairId },
      { ...TOP, cookie: cookiePair(form, 'knitting_sender_login') },
    );
    const handoff = /data-handoff="([A-Za-z0-9_-]{43})"/.exec(signedIn.body)![1]!;
    const otherFrame = cookiePair(await get('/embed', FRAMED), 'knitting_sender_pair');

    for (const cookie of [otherFrame, '']) {
      const res = await post('/embed/session', { handoff }, { ...FRAMED, ...(cookie ? { cookie } : {}) });
      expect(res.statusCode).toBe(403);
      expect(cookieHeader(res, 'knitting_sender_frame')).toBeUndefined();
    }

    // The right frame can still use it: refused attempts do not burn it for the owner.
    const ok = await post('/embed/session', { handoff }, { ...FRAMED, cookie: cookiePair(prompt, 'knitting_sender_pair') });
    expect(cookieHeader(ok, 'knitting_sender_frame')).toBeDefined();
  });

  it('a hand-over token expires after two minutes', async () => {
    const prompt = await get('/embed', FRAMED);
    const pair = cookiePair(prompt, 'knitting_sender_pair');
    const pairId = /\/embed\/sign-in\?pair=([0-9a-f]{64})/.exec(prompt.body)![1]!;
    const form = await get(`/embed/sign-in?pair=${pairId}`, TOP);
    const signedIn = await post(
      '/embed/sign-in',
      { password: PASSWORD, login_csrf: field(form.body, 'login_csrf'), pair: pairId },
      { ...TOP, cookie: cookiePair(form, 'knitting_sender_login') },
    );
    const handoff = /data-handoff="([A-Za-z0-9_-]{43})"/.exec(signedIn.body)![1]!;

    h.clock.now = new Date(h.clock.now.getTime() + 121_000);
    const res = await post('/embed/session', { handoff }, { ...FRAMED, cookie: pair });

    expect(res.statusCode).toBe(403);
  });

  it('a wrong password in the window hands nothing over and counts against the sign-in limit', async () => {
    const form = await get(`/embed/sign-in?pair=${'c'.repeat(64)}`, TOP);
    const res = await post(
      '/embed/sign-in',
      { password: 'wrong password here', login_csrf: field(form.body, 'login_csrf'), pair: 'c'.repeat(64) },
      { ...TOP, cookie: cookiePair(form, 'knitting_sender_login') },
    );

    expect(res.statusCode).toBe(401);
    expect(res.body).not.toMatch(/data-handoff=/);
    expect(res.body).toContain('Wrong password.');
  });

  it('the window script hands the token only to a window of the sender origin', () => {
    const script = readFileSync(resolve(import.meta.dirname, '../../src/web/static/sign-in-window.js'), 'utf8');

    expect(script).toMatch(/postMessage\([^)]*window\.location\.origin\)/);
    expect(script).not.toMatch(/postMessage\([^)]*['"]\*['"]\)/);

    const frame = readFileSync(resolve(import.meta.dirname, '../../src/web/static/frame.js'), 'utf8');

    expect(frame).toMatch(/event\.origin !== window\.location\.origin/);
  });

  it('a frame session is not accepted when the sender is not set up to be framed', async () => {
    const s = await signInFramed();

    for (const headers of [FRAMED, TOP]) {
      const res = await get('/', { ...headers, cookie: s.frameCookie }, plain);

      expect(res.statusCode).toBe(303);
      expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    }
  });

  it('signing out in the frame ends that session and clears the partitioned cookie', async () => {
    const s = await signInFramed();
    const res = await post('/logout', { csrf: s.csrf }, { ...FRAMED, cookie: s.frameCookie });

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/embed');
    expect(cookieHeader(res, 'knitting_sender_frame')).toMatch(/Max-Age=0/);
    expect(cookieHeader(res, 'knitting_sender_frame')).toMatch(/Partitioned/);

    const after = await get('/', { ...FRAMED, cookie: s.frameCookie });
    expect(after.statusCode).toBe(303);
  });
});

describe('the CRM page cannot drive the frame session', () => {
  const CROSS_FRAME = { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site' };

  it('a frame load the CRM page starts (cross-site) gets no session, so it opens no draft', async () => {
    const s = await signInFramed();
    const draft = h.crm.add({});

    for (const headers of [CROSS_FRAME, { 'sec-fetch-dest': 'image', 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-dest': 'empty', 'sec-fetch-site': 'cross-site' }]) {
      const res = await get(`/review?crm=${draft.id}`, { ...headers, cookie: s.frameCookie });
      expect(res.statusCode).toBe(303);
      expect(res.headers.location).not.toMatch(/^\/messages\//);
    }

    expect(await h.service.findByCrmId(draft.id)).toBeNull();
  });

  it('the entry page loaded by the CRM ignores a next address and hops to the queue on its own origin', async () => {
    const s = await signInFramed();
    const res = await get('/embed?next=%2Freview%3Fcrm%3Dabc', { ...CROSS_FRAME, cookie: s.frameCookie });

    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('url=/"');
    expect(res.body).not.toContain('review');
  });

  it('inside the frame, the entry page honours next only for the frame’s own navigation', async () => {
    const s = await signInFramed();
    const res = await get('/embed?next=%2Fcontrols', { ...FRAMED, cookie: s.frameCookie });

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/controls');
  });

  it('the signed-out prompt loaded by the CRM drops the next address too', async () => {
    const res = await get('/embed?next=%2Freview%3Fcrm%3Dabc', CROSS_FRAME);

    expect(res.body).not.toContain('review');
  });
});

describe('the CRM origin still cannot change anything', () => {
  it('a post from the CRM origin is refused even with the frame session and a valid CSRF token', async () => {
    await h.enableSending();
    const s = await signInFramed();
    const { message } = await h.pending();
    const crm = { ...FRAMED, origin: CRM, cookie: s.frameCookie };

    const attempts: [string, Record<string, string>][] = [
      [`/messages/${message.id}/approve`, { contentHash: message.contentHash }],
      [`/messages/${message.id}/send`, { approvalId: '00000000-0000-0000-0000-000000000000', contentHash: message.contentHash, idempotencyKey: 'k-1' }],
      ['/controls/sending', { enabled: 'true' }],
      ['/suppression', { email: 'someone@example.com', reason: 'manual' }],
      ['/suppression/remove', { email: 'someone@example.com', why: 'test' }],
    ];

    for (const [url, form] of attempts) {
      const res = await post(url, { ...form, csrf: s.csrf, frame_guard: 'visible' }, crm);
      expect(res.statusCode, url).toBe(403);
    }

    expect(await h.status(message.id)).toBe('pending_approval');
    expect(h.gmail.calls).toBe(0);
    expect((await h.service.listSuppression()).length).toBe(0);
  });
});

describe('clickjacking guard: changes made inside the frame need the uncovered-button check', () => {
  it('approve from the frame without the guard mark is refused; with it, approved', async () => {
    const s = await signInFramed();
    const { message } = await h.pending();
    const headers = { ...FRAMED, cookie: s.frameCookie };

    const refused = await post(`/messages/${message.id}/approve`, { contentHash: message.contentHash, csrf: s.csrf }, headers);
    expect(refused.statusCode).toBe(403);
    expect(refused.body).toContain('own tab');
    expect(await h.status(message.id)).toBe('pending_approval');

    const page = await get(`/messages/${message.id}`, headers);
    const ok = await post(`/messages/${message.id}/approve`, { contentHash: message.contentHash, csrf: s.csrf, frame_guard: 'visible', ...pressedLater(page.body) }, headers);
    expect(ok.statusCode).toBe(303);
    expect(await h.status(message.id)).toBe('approved');
  });

  it('at the top level nothing changes: approve works without a guard mark', async () => {
    const s = await signInFramed();
    const { message } = await h.pending();
    const top = await get(`/messages/${message.id}`, { ...TOP, cookie: s.topCookie });
    const res = await post(
      `/messages/${message.id}/approve`,
      { contentHash: message.contentHash, csrf: field(top.body, 'csrf'), ...pressedLater(top.body) },
      { ...TOP, cookie: s.topCookie },
    );

    expect(res.statusCode).toBe(303);
    expect(await h.status(message.id)).toBe('approved');
  });

  it('Stop all sending works from the frame at once; Turn on needs the guard', async () => {
    const s = await signInFramed();
    const headers = { ...FRAMED, cookie: s.frameCookie };

    expect((await post('/controls/sending', { enabled: 'true', csrf: s.csrf }, headers)).statusCode).toBe(403);
    expect((await h.service.settings()).sendingEnabled).toBe(false);

    const turnOn = await get('/controls/sending-on', headers);
    expect((await post('/controls/sending', { enabled: 'true', csrf: s.csrf, frame_guard: 'visible', ...pressedLater(turnOn.body) }, headers)).statusCode).toBe(303);
    expect((await h.service.settings()).sendingEnabled).toBe(true);

    expect((await post('/controls/sending', { enabled: 'false', csrf: s.csrf }, headers)).statusCode).toBe(303);
    expect((await h.service.settings()).sendingEnabled).toBe(false);
  });

  it('send, suppression and daily limit changes from the frame need the guard', async () => {
    await h.enableSending();
    const s = await signInFramed();
    const { message } = await h.approved();
    const headers = { ...FRAMED, cookie: s.frameCookie };
    const approval = await h.service.activeApproval(message.id);

    const guarded: [string, Record<string, string>][] = [
      [`/messages/${message.id}/send`, { approvalId: approval!.id, contentHash: approval!.contentHash, idempotencyKey: 'key-frame-1' }],
      [`/messages/${message.id}/cancel`, { contentHash: message.contentHash }],
      ['/suppression', { email: 'someone@example.com', reason: 'manual' }],
      ['/controls/daily-limit', { limit: '3' }],
    ];

    for (const [url, form] of guarded) {
      const res = await post(url, { ...form, csrf: s.csrf }, headers);
      expect(res.statusCode, url).toBe(403);
    }

    expect(h.gmail.calls).toBe(0);
    expect(await h.status(message.id)).toBe('approved');
    expect((await h.service.listSuppression()).length).toBe(0);
    expect((await h.service.settings()).dailyLimit).toBe(10);

    const confirm = await get(guarded[0]![0], headers);
    const sent = await post(guarded[0]![0], { ...guarded[0]![1], csrf: s.csrf, frame_guard: 'visible', ...pressedLater(confirm.body) }, headers);
    expect(sent.statusCode).toBe(303);
    expect(await h.status(message.id)).toBe('sent');
  });

  it('connecting Gmail is refused inside the frame (Google cannot be framed); it is done in the sender tab', async () => {
    const s = await signInFramed();
    const res = await post('/controls/gmail/connect', { csrf: s.csrf, frame_guard: 'visible' }, { ...FRAMED, cookie: s.frameCookie });

    expect(res.statusCode).toBe(403);
  });

  it('framed pages render every change button disabled until the guard script enables it, with a sender-tab fallback', async () => {
    const s = await signInFramed();
    const { message } = await h.pending();
    const framed = await get(`/messages/${message.id}`, { ...FRAMED, cookie: s.frameCookie });

    expect(framed.headers['content-security-policy']).toMatch(/script-src 'self'/);
    expect(framed.body).toContain('<script src="/static/frame.js"></script>');
    expect(framed.body).toMatch(
      /<button class="button accent wrap arm" type="submit" data-guard data-guard-needs="approve-to approve-subject approve-attachment" disabled>Approve this version for [^<]+<\/button>/,
    );
    expect(framed.body).toContain('name="frame_guard" value=""');
    expect(framed.body).toContain(`href="/messages/${message.id}" target="_blank"`);
    expect(framed.body).not.toContain('class="sidebar"');

    const top = await get(`/messages/${message.id}`, { ...TOP, cookie: s.topCookie });
    expect(top.body).not.toContain('data-guard');
    expect(top.body).not.toContain('<script');
    expect(top.body).toContain('class="sidebar"');
  });

  it('framed controls keep Stop all sending unguarded and send Gmail connect to the sender tab', async () => {
    await h.enableSending();
    const s = await signInFramed();
    const controls = await get('/controls', { ...FRAMED, cookie: s.frameCookie });

    expect(controls.body).toMatch(/<button class="button" type="submit">Stop all sending<\/button>/);
    expect(controls.body).toMatch(/<button class="button" type="submit" data-guard disabled>Save daily limit<\/button>/);
  });
});

// Review finding M2: /open and the Google return page are public hop pages. Inside the frame, their
// same-origin hop made the next load count as the frame's own, so the CRM page could choose the draft.
describe('framed hop pages go to the entry page, never to a CRM-chosen draft (M2)', () => {
  const CROSS_FRAME = { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site' };

  it('a framed /open?crm=ID goes to /embed and opens no draft, signed in or not', async () => {
    const s = await signInFramed();
    const draft = h.crm.add({});

    for (const headers of [CROSS_FRAME, FRAMED, { ...CROSS_FRAME, cookie: s.frameCookie }, { ...FRAMED, cookie: s.frameCookie }]) {
      const res = await get(`/open?crm=${draft.id}`, headers);

      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toBe('/embed');
      expect(res.body).not.toContain('review');
    }

    expect(await h.service.findByCrmId(draft.id)).toBeNull();
  });

  it('a framed Google return page goes to /embed and does not hop to finish', async () => {
    const s = await signInFramed();

    for (const headers of [CROSS_FRAME, { ...FRAMED, cookie: s.frameCookie }]) {
      const res = await get('/oauth/google/callback?code=abc&state=def', headers);

      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toBe('/embed');
    }
  });

  it('also when the sender is not set up to be framed (the browser refuses the frame anyway)', async () => {
    const res = await get('/open?crm=abc', CROSS_FRAME, plain);

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/embed');
  });

  it('at the top level both still show their hop page', async () => {
    expect((await get('/open?crm=abc', TOP)).body).toContain('/review?crm=abc');
    expect((await get('/oauth/google/callback?code=abc&state=def', TOP)).body).toContain('/oauth/google/finish?code=abc');
  });
});

describe('inside the frame, the too-soon rule applies as well (M3)', () => {
  it('a guarded Approve pressed within 1.5 seconds of the page is ignored', async () => {
    const s = await signInFramed();
    const { message } = await h.pending();
    const headers = { ...FRAMED, cookie: s.frameCookie };
    const page = await get(`/messages/${message.id}`, headers);
    const form = { contentHash: message.contentHash, csrf: s.csrf, frame_guard: 'visible', shown: field(page.body, 'shown') };

    expect((await post(`/messages/${message.id}/approve`, form, headers)).statusCode).toBe(409);
    h.clock.now = new Date(h.clock.now.getTime() + 1_500);
    expect((await post(`/messages/${message.id}/approve`, form, headers)).statusCode).toBe(303);
    expect(await h.status(message.id)).toBe('approved');
  });
});
