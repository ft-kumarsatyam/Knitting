import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hashPassword } from '../../src/auth/password.ts';
import { silentLogger } from '../../src/core/logger.ts';
import { buildApp } from '../../src/http/app.ts';
import { countHidden } from '../../src/web/format.ts';
import { createHarness, OWNER, type Harness } from '../helpers/harness.ts';

const HOST = '127.0.0.1:3100';
const ORIGIN = `http://${HOST}`;
const PASSWORD = 'correct horse battery staple';

let h: Harness;
let app: FastifyInstance;
let passwordHash: string;

const build = (overrides: { allowedHosts?: string[] } = {}) =>
  buildApp({
    service: h.service,
    db: h.db,
    clock: () => h.clock.now,
    logger: silentLogger,
    settings: {
      allowedHosts: overrides.allowedHosts ?? [HOST],
      cookieSecure: false,
      crmPublicUrl: 'http://localhost:2020',
      fakeOutboxPath: 'data/fake-outbox.jsonl',
    },
  });

beforeAll(async () => {
  h = await createHarness();
  passwordHash = await hashPassword(PASSWORD);
  app = await build();
});

afterAll(async () => {
  await app.close();
  await h.close();
});

beforeEach(async () => {
  await h.reset();
  await h.admin.query("INSERT INTO owner_account (login, password_hash) VALUES ('owner', $1)", [passwordHash]);
  app.loginLimiter.reset();
});

type Res = Awaited<ReturnType<FastifyInstance['inject']>>;

const get = (url: string, cookie?: string, headers: Record<string, string> = {}): Promise<Res> =>
  app.inject({ method: 'GET', url, headers: { host: HOST, ...(cookie ? { cookie } : {}), ...headers } });

const post = (url: string, form: Record<string, string>, cookie?: string, headers: Record<string, string> = {}): Promise<Res> =>
  app.inject({
    method: 'POST',
    url,
    headers: {
      host: HOST,
      origin: ORIGIN,
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    payload: new URLSearchParams(form).toString(),
  });

const hidden = (body: string, name: string): string => {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(body);

  if (!match) throw new Error(`No hidden field ${name}`);

  return match[1]!;
};

/**
 * The page's shown time (review finding M3), with the clock moved past the 1.5 second delay, as when the
 * owner reads the page before pressing.
 */
const pressedLater = (body: string): { shown: string } => {
  const shown = hidden(body, 'shown');
  h.clock.now = new Date(h.clock.now.getTime() + 2_000);

  return { shown };
};

const cookieFrom = (res: Res, name: string): string => {
  const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((value) => value.startsWith(`${name}=`));

  if (!header) throw new Error(`No ${name} cookie`);

  return header.split(';')[0]!;
};

const login = async (password = PASSWORD): Promise<{ res: Res; cookie: string }> => {
  const page = await get('/login');
  const loginCookie = cookieFrom(page, 'knitting_sender_login');
  const res = await post('/login', { password, login_csrf: hidden(page.body, 'login_csrf'), next: '/' }, loginCookie);

  return { res, cookie: res.statusCode === 303 ? cookieFrom(res, 'knitting_sender_session') : '' };
};

const signedIn = async () => {
  const { cookie } = await login();
  const page = await get('/', cookie);

  return { cookie, csrf: hidden(page.body, 'csrf') };
};

describe('approval page security (CONTRACT section 8)', () => {
  it('refuses hosts that are not on the allow-list, including localhost by default', async () => {
    for (const host of ['evil.example', 'localhost:3100', '127.0.0.1:2020']) {
      const res = await app.inject({ method: 'GET', url: '/login', headers: { host } });
      expect(res.statusCode).toBe(400);
    }
  });

  it('can allow localhost:3100 when configured', async () => {
    const other = await build({ allowedHosts: [HOST, 'localhost:3100'] });
    const res = await other.inject({ method: 'GET', url: '/login', headers: { host: 'localhost:3100' } });

    expect(res.statusCode).toBe(200);
    await other.close();
  });

  it('sends security headers on every page', async () => {
    const res = await get('/login');

    expect(res.headers['content-security-policy']).toMatch(/default-src 'none'/);
    expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    expect(res.headers['content-security-policy']).not.toMatch(/script-src/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toMatch(/no-store/);
    expect(res.headers['referrer-policy']).toBe('same-origin');
  });

  it('redirects to sign-in without a session; an API token is not a session', async () => {
    const res = await get('/', undefined, { authorization: 'Bearer some-crm-api-key' });

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/login?next=%2F');
  });

  it('no API token can approve or send', async () => {
    await h.enableSending();
    const { message } = await h.pending();

    for (const path of ['approve', 'send']) {
      const res = await post(`/messages/${message.id}/${path}`, { contentHash: message.contentHash }, undefined, {
        authorization: 'Bearer some-crm-api-key',
        'x-api-key': 'some-crm-api-key',
      });
      expect([303, 403]).toContain(res.statusCode);
    }

    expect(await h.status(message.id)).toBe('pending_approval');
    expect(h.gmail.calls).toBe(0);
  });

  it('signs in with the password and sets an HttpOnly SameSite=Strict session cookie', async () => {
    const { res } = await login();
    const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((value) => value.startsWith('knitting_sender_session='))!;

    expect(res.statusCode).toBe(303);
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=Strict/i);
    expect(header).toMatch(/Path=\//);
    expect(await h.auditActions()).toContain('session.signed_in');
  });

  it('rejects a wrong password with the spec wording', async () => {
    const { res } = await login('wrong password here');

    expect(res.statusCode).toBe(401);
    expect(res.body).toContain('Wrong password.');
  });

  it('rate-limits sign-in: after 5 failures even the right password is refused for a while', async () => {
    for (let attempt = 0; attempt < 5; attempt++) expect((await login('wrong password here')).res.statusCode).toBe(401);

    const blocked = await login();
    expect(blocked.res.statusCode).toBe(429);
    expect(blocked.res.body).toMatch(/Too many attempts. Try again in \d+ minutes?\./);
  });

  it('rate-limits parallel sign-in attempts: at most 5 reach the password check (G2 L4)', async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => login('wrong password here')));
    const codes = results.map(({ res }) => res.statusCode);

    expect(codes.filter((code) => code === 401)).toHaveLength(5);
    expect(codes.filter((code) => code === 429)).toHaveLength(7);
    expect((await login()).res.statusCode).toBe(429);
  });

  it('browser sign-in survives the favicon request: /favicon.ico is public and sets no cookie (T1)', async () => {
    const page = await get('/login');
    const loginCookie = cookieFrom(page, 'knitting_sender_login');

    const icon = await get('/favicon.ico', loginCookie);
    expect(icon.statusCode).toBe(204);
    expect(icon.headers['set-cookie']).toBeUndefined();

    const res = await post('/login', { password: PASSWORD, login_csrf: hidden(page.body, 'login_csrf'), next: '/' }, loginCookie);
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('/');
  });

  it('no unauthenticated request replaces a login token that is in use (T1)', async () => {
    // A browser cookie jar: follow every Set-Cookie and redirect like Chrome would.
    let jar = '';
    const fetchLike = async (url: string): Promise<Res> => {
      let res = await get(url, jar || undefined);

      for (let hops = 0; hops < 3 && res.statusCode === 303; hops++) {
        const set = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((v) => v.startsWith('knitting_sender_login='));
        if (set) jar = set.split(';')[0]!;
        res = await get(String(res.headers.location), jar || undefined);
      }

      const set = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((v) => v.startsWith('knitting_sender_login='));
      if (set) jar = set.split(';')[0]!;

      return res;
    };

    const first = await fetchLike('/login');
    const token = hidden(first.body, 'login_csrf');
    const cookieInUse = jar;

    for (const url of ['/favicon.ico', '/apple-touch-icon.png', '/apple-touch-icon-precomposed.png', '/robots.txt', '/no-such-page', '/messages/x', '/login?next=%2Fcontrols']) {
      await fetchLike(url);
      expect(jar, url).toBe(cookieInUse);
    }

    // A second tab shows the same token, so either tab can sign in.
    const secondTab = await fetchLike('/login');
    expect(hidden(secondTab.body, 'login_csrf')).toBe(token);

    const res = await post('/login', { password: PASSWORD, login_csrf: token, next: '/' }, jar);
    expect(res.statusCode).toBe(303);
  });

  it('robots.txt is public and asks crawlers to stay out (T1)', async () => {
    const res = await get('/robots.txt');

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('User-agent: *\nDisallow: /\n');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('a malformed login cookie is replaced with a fresh token (T1)', async () => {
    const page = await get('/login', 'knitting_sender_login=short');
    const fresh = cookieFrom(page, 'knitting_sender_login');

    expect(fresh).not.toBe('knitting_sender_login=short');
    expect(fresh.split('=')[1]).toBe(hidden(page.body, 'login_csrf'));
  });

  it('sign-in needs the login form token and a same-origin Origin', async () => {
    const page = await get('/login');
    const loginCookie = cookieFrom(page, 'knitting_sender_login');
    const token = hidden(page.body, 'login_csrf');

    expect((await post('/login', { password: PASSWORD, login_csrf: 'forged' }, loginCookie)).statusCode).toBe(403);
    expect((await post('/login', { password: PASSWORD, login_csrf: token }, loginCookie, { origin: 'http://localhost:2020' })).statusCode).toBe(403);
  });

  it('only redirects to local paths after sign-in', async () => {
    const page = await get('/login?next=https://evil.example/');
    const loginCookie = cookieFrom(page, 'knitting_sender_login');
    const res = await post('/login', { password: PASSWORD, login_csrf: hidden(page.body, 'login_csrf'), next: '//evil.example/x' }, loginCookie);

    expect(res.headers.location).toBe('/');
  });

  it('every change needs the CSRF token and a same-origin Origin header', async () => {
    const { cookie, csrf } = await signedIn();
    const { message } = await h.pending();
    const url = `/messages/${message.id}/approve`;
    const page = await get(`/messages/${message.id}`, cookie);

    expect((await post(url, { contentHash: message.contentHash }, cookie)).statusCode).toBe(403);
    expect((await post(url, { contentHash: message.contentHash, csrf: 'x'.repeat(43) }, cookie)).statusCode).toBe(403);
    expect((await post(url, { contentHash: message.contentHash, csrf }, cookie, { origin: 'http://localhost:2020' })).statusCode).toBe(403);
    expect((await post(url, { contentHash: message.contentHash, csrf }, cookie, { origin: '' })).statusCode).toBe(403);
    expect(await h.status(message.id)).toBe('pending_approval');

    expect((await post(url, { contentHash: message.contentHash, csrf, ...pressedLater(page.body) }, cookie)).statusCode).toBe(303);
    expect(await h.status(message.id)).toBe('approved');
  });

  it('accepts only form posts (no JSON bodies)', async () => {
    const { cookie, csrf } = await signedIn();
    const { message } = await h.pending();
    const res = await app.inject({
      method: 'POST',
      url: `/messages/${message.id}/approve`,
      headers: { host: HOST, origin: ORIGIN, cookie, 'content-type': 'application/json' },
      payload: JSON.stringify({ csrf, contentHash: message.contentHash }),
    });

    expect(res.statusCode).toBe(415);
    expect(await h.status(message.id)).toBe('pending_approval');
  });

  it('shows message text escaped, never as HTML', async () => {
    const { cookie } = await signedIn();
    const { message } = await h.pending({
      subject: '<script>alert(1)</script>',
      body: '<img src=x onerror=alert(2)>\n"quoted" & more',
    });
    const page = await get(`/messages/${message.id}`, cookie);

    expect(page.statusCode).toBe(200);
    expect(page.body).not.toContain('<script>alert(1)</script>');
    expect(page.body).not.toContain('<img src=x');
    expect(page.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(page.body).toContain('&lt;img src=x onerror=alert(2)&gt;');
  });

  it('marks hidden characters on every page that shows draft or contact text (T12)', async () => {
    await h.enableSending();
    const { cookie } = await signedIn();
    const hostile = (label: string) => `${label}\u{202E}\u{061C}\u{2062}\u{3164}\u{200B}\u{E0041}end`;
    const draft = h.crm.add({
      subject: hostile('subject'),
      body: hostile('body'),
      factsUsed: hostile('facts'),
      evidence: hostile('evidence'),
      verificationReason: hostile('reason'),
      verificationProvider: hostile('provider'),
    });
    draft.personName = hostile('name');
    // A second draft, never opened: the queue lists it straight from the CRM.
    h.crm.add({ subject: hostile('unopened') }).personName = hostile('unopened-name');
    const message = await h.service.openForReview(draft.id, OWNER);
    await h.service.approve(message.id, message.contentHash, OWNER);

    const pages = {
      queue: await get('/', cookie),
      review: await get(`/messages/${message.id}`, cookie),
      confirm: await get(`/messages/${message.id}/send`, cookie),
      cancel: await get(`/messages/${message.id}/cancel`, cookie),
    };

    for (const [name, page] of Object.entries(pages)) {
      expect(page.statusCode, name).toBe(200);
      expect(countHidden(page.body), `${name} shows a raw hidden character`).toBe(0);
    }

    expect(pages.queue.body).toContain('subject<span class="marker">⟨U+202E⟩</span>');
    expect(pages.queue.body).toContain('unopened<span class="marker">⟨U+202E⟩</span>');
    expect(pages.review.body).toContain('<span class="marker">⟨U+061C⟩</span><span class="marker">⟨U+2062⟩</span><span class="marker">⟨U+3164⟩</span>');
    expect(pages.review.body).toContain('name<span class="marker">⟨U+202E⟩</span>');
    expect(pages.review.body).toContain('facts<span class="marker">⟨U+202E⟩</span>');
    expect(pages.review.body).toContain('evidence<span class="marker">⟨U+202E⟩</span>');
    expect(pages.review.body).toContain('12 hidden characters');
    expect(pages.confirm.body).toContain('body<span class="marker">⟨U+202E⟩</span>');
  });

  it('signs out: the old cookie no longer works', async () => {
    const { cookie, csrf } = await signedIn();

    expect((await post('/logout', { csrf }, cookie)).statusCode).toBe(303);
    expect((await get('/', cookie)).statusCode).toBe(303);
  });

  it('an expired session sends the owner to sign-in with the spec notice', async () => {
    const { cookie } = await signedIn();
    h.clock.now = new Date(h.clock.now.getTime() + 13 * 60 * 60 * 1000);
    const res = await get('/', cookie);

    expect(res.statusCode).toBe(303);
    const page = await get(res.headers.location as string);
    expect(page.body).toContain('Your session ended. Nothing was approved or sent. Sign in to continue.');
  });

  it('does not reveal internals for unknown messages', async () => {
    const { cookie } = await signedIn();
    const res = await get('/messages/00000000-0000-4000-8000-000000000000', cookie);

    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('Email not found');
  });
});

describe('review, approve, send through the page (M1 end to end, fake Gmail)', () => {
  it('opens from a CRM link, approves, confirms, sends once, and copies the status back', async () => {
    const draft = h.crm.add({ subject: 'Backend role at Northwind', to: 'asha@northwind.example' });

    // The CRM link lands on a page that changes nothing and works without the cookie.
    const opening = await get(`/open?crm=${draft.id}`);
    expect(opening.statusCode).toBe(200);
    expect(opening.body).toContain('Opening the draft');
    expect(opening.body).toContain(`/review?crm=${draft.id}`);
    expect(await h.service.findByCrmId(draft.id)).toBeNull();

    const { cookie, csrf } = await signedIn();
    const review = await get(`/review?crm=${draft.id}`, cookie);
    expect(review.statusCode).toBe(303);
    const messagePath = review.headers.location as string;
    const messageId = messagePath.split('/')[2]!;

    let page = await get(messagePath, cookie);
    expect(page.body).toContain('Test mode.');
    expect(page.body).toContain('Approve this version');
    expect(page.body).toContain('asha@northwind.example');

    const approve = await post(`${messagePath}/approve`, { csrf, contentHash: hidden(page.body, 'contentHash'), ...pressedLater(page.body) }, cookie);
    expect(approve.statusCode).toBe(303);
    expect(approve.headers.location).toBe(`${messagePath}?notice=approved#result`);

    // Sending is off on a new install: the confirmation page shows the blocker.
    let confirm = await get(`${messagePath}/send`, cookie);
    expect(confirm.body).toContain('Sending is off');
    expect(confirm.body).not.toContain('Send now');

    const turnOn = await get('/controls/sending-on', cookie);
    expect(turnOn.body).toContain('Turn sending on?');
    expect((await post('/controls/sending', { csrf, enabled: 'true', ...pressedLater(turnOn.body) }, cookie)).statusCode).toBe(303);

    confirm = await get(`${messagePath}/send`, cookie);
    expect(confirm.body).toContain('Send this email?');
    expect(confirm.body).toContain('Send now');
    const form = {
      csrf,
      approvalId: hidden(confirm.body, 'approvalId'),
      contentHash: hidden(confirm.body, 'contentHash'),
      idempotencyKey: hidden(confirm.body, 'idempotencyKey'),
      ...pressedLater(confirm.body),
    };

    const sent = await post(`${messagePath}/send`, form, cookie);
    expect(sent.statusCode).toBe(303);
    expect(sent.headers.location).toBe(`${messagePath}?notice=sent#result`);

    // Double submit of the same form: nothing is sent twice.
    const again = await post(`${messagePath}/send`, form, cookie);
    expect(again.headers.location).toBe(`${messagePath}?notice=already_sent#result`);
    expect(h.gmail.calls).toBe(1);

    page = await get(`${messagePath}?notice=sent`, cookie);
    expect(page.body).toContain('Accepted by the fake Gmail');
    expect(page.body).toContain('No real email left this computer.');

    await h.service.syncCrm();
    expect(h.crm.drafts.get(draft.id)!.senderStatus).toBe('SENT');
    expect((await h.service.getMessage(messageId)).status).toBe('sent');
  });

  it('a CRM edit after the review page loaded blocks the send and says so', async () => {
    await h.enableSending();
    const { cookie, csrf } = await signedIn();
    const { draft, message } = await h.approved();
    const confirm = await get(`/messages/${message.id}/send`, cookie);
    h.crm.edit(draft.id, (d) => {
      d.body = 'Changed in the CRM';
      d.draftVersion = 2;
    });

    const res = await post(
      `/messages/${message.id}/send`,
      {
        csrf,
        approvalId: hidden(confirm.body, 'approvalId'),
        contentHash: hidden(confirm.body, 'contentHash'),
        idempotencyKey: hidden(confirm.body, 'idempotencyKey'),
        ...pressedLater(confirm.body),
      },
      cookie,
    );

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=content_changed#result`);
    expect(h.gmail.calls).toBe(0);
    const page = await get(res.headers.location as string, cookie);
    expect(page.body).toContain('The draft changed in Knitting after you approved it');
  });

  it('kill switch: stopping is one click and blocks sends', async () => {
    await h.enableSending();
    const { cookie, csrf } = await signedIn();

    expect((await post('/controls/sending', { csrf, enabled: 'false' }, cookie)).statusCode).toBe(303);
    expect((await h.service.settings()).sendingEnabled).toBe(false);
    expect((await get('/controls', cookie)).body).toContain('Sending is off');
  });

  it('daily limit: invalid input shows the rule and keeps the value; valid input saves', async () => {
    const { cookie, csrf } = await signedIn();
    const bad = await post('/controls/daily-limit', { csrf, limit: '25' }, cookie);

    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('Enter a whole number from 1 to 20.');
    expect(bad.body).toContain('value="25"');

    expect((await post('/controls/daily-limit', { csrf, limit: '5' }, cookie)).statusCode).toBe(303);
    expect((await h.service.settings()).dailyLimit).toBe(5);
  });

  it('unknown result: the page explains what to check, and the owner resolves it after a confirmation page', async () => {
    await h.enableSending();
    h.gmail.mode = 'timeout';
    const { cookie, csrf } = await signedIn();
    const { message } = await h.approved();
    const confirm = await get(`/messages/${message.id}/send`, cookie);
    await post(
      `/messages/${message.id}/send`,
      {
        csrf,
        approvalId: hidden(confirm.body, 'approvalId'),
        contentHash: hidden(confirm.body, 'contentHash'),
        idempotencyKey: hidden(confirm.body, 'idempotencyKey'),
        ...pressedLater(confirm.body),
      },
      cookie,
    );

    const page = await get(`/messages/${message.id}`, cookie);
    expect(page.body).toContain('Send result unknown. Check Gmail before doing anything else.');
    expect(page.body).toContain('the request timed out after 0.3 seconds');
    expect(page.body).toContain('It has been 0 minutes.');

    const confirmNotSent = await get(`/messages/${message.id}/resolve?outcome=failed`, cookie);
    expect(confirmNotSent.body).toContain('Mark as not sent?');

    const res = await post(`/messages/${message.id}/resolve`, { csrf, outcome: 'failed', contentHash: message.contentHash }, cookie);
    expect(res.headers.location).toBe(`/messages/${message.id}?notice=resolved_failed#result`);
    expect(await h.status(message.id)).toBe('failed');
    expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 0 });
    expect(h.gmail.calls).toBe(1);
  });

  it('the queue lists unopened CRM drafts and sender messages by section', async () => {
    const { cookie } = await signedIn();
    h.crm.add({ subject: 'Not opened yet' });
    await h.pending({ subject: 'Opened one' });
    const page = await get('/', cookie);

    expect(page.body).toContain('Waiting for review');
    expect(page.body).toContain('Not opened yet');
    expect(page.body).toContain('Opened one');
  });

  it('the queue still shows sender data when the CRM is unreachable', async () => {
    const { cookie } = await signedIn();
    await h.pending({ subject: 'Already in the sender' });
    h.crm.unreachable = true;
    const page = await get('/', cookie);

    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Could not reach Knitting');
    expect(page.body).toContain('Already in the sender');
  });

  it('records a bounce through a confirmation page and suppresses the address by default', async () => {
    await h.enableSending();
    const { cookie, csrf } = await signedIn();
    const { message } = await h.approved({ to: 'gone@example.test' });
    await h.service.send(message.id, 'key-http-bounce-1', OWNER);

    expect((await get(`/messages/${message.id}/outcome?kind=bounced`, cookie)).body).toContain('Record a bounce?');
    const res = await post(`/messages/${message.id}/outcome`, { csrf, kind: 'bounced', suppress: 'on' }, cookie);

    expect(res.statusCode).toBe(303);
    expect(await h.status(message.id)).toBe('bounced');
    expect(await h.service.isSuppressed('gone@example.test')).toBe(true);
  });
});

describe('verification record on the review page (T7)', () => {
  it('shows who verified the address and when, from the CRM contact method', async () => {
    const { cookie } = await login();
    const { message } = await h.pending({ verificationProvider: 'Hunter', verifiedAt: '2026-03-10T05:00:00.000Z' });

    expect(message).toMatchObject({ contactVerificationProvider: 'Hunter', contactVerifiedAt: new Date('2026-03-10T05:00:00.000Z') });
    const page = await get(`/messages/${message.id}`, cookie);

    expect(page.body).toContain('Checked by Hunter, 10 Mar 2026');
    expect(page.body).not.toContain('No verification record');
  });

  it('says so when the CRM has no verification record', async () => {
    const { cookie } = await login();
    const { message } = await h.pending({ verificationState: 'UNVERIFIED' });
    const page = await get(`/messages/${message.id}`, cookie);

    expect(message).toMatchObject({ contactVerificationProvider: null, contactVerifiedAt: null });
    expect(page.body).toContain('No verification record');
  });
});

describe('a proven address on the review page, at approve and at confirmation (CONTRACT 3a)', () => {
  const TO = 'asha@northwind.example';
  const approveButton = (body: string) => /<button[^>]*>Approve this version[^<]*<\/button>/.exec(body)?.[0] ?? '';

  it('the review page says why a guessed address cannot be approved, and disables Approve', async () => {
    const { cookie } = await login();
    const { message } = await h.pending({ to: TO, source: 'PATTERN_GUESS' });
    const page = await get(`/messages/${message.id}`, cookie);

    expect(page.body).toContain('The address is a pattern guess.');
    expect(approveButton(page.body)).toContain('disabled');
    expect(page.body).toMatch(/Recipient verified: <strong>Blocked<\/strong>/);
  });

  it('the review page says when the check was for a different address', async () => {
    const { cookie } = await login();
    const { message } = await h.pending({ to: TO, verifiedAddress: 'old@northwind.example' });
    const page = await get(`/messages/${message.id}`, cookie);

    expect(page.body).toContain('The check in Knitting was for old@northwind.example, not this address.');
    expect(approveButton(page.body)).toContain('disabled');
  });

  it('a proven address shows as checked and Approve is enabled', async () => {
    const { cookie } = await login();
    const { message } = await h.pending({ to: TO });
    const page = await get(`/messages/${message.id}`, cookie);

    expect(page.body).toMatch(/Recipient verified: <strong>OK<\/strong>/);
    expect(approveButton(page.body)).not.toContain('disabled');
  });

  it('approving after the check was cleared in the CRM approves nothing and shows the reason', async () => {
    const { cookie, csrf } = await signedIn();
    const { draft, message } = await h.pending({ to: TO });
    const page = await get(`/messages/${message.id}`, cookie);
    h.crm.edit(draft.id, (d) => {
      d.contactMethod!.verifiedAddress = null;
    });

    const res = await post(`/messages/${message.id}/approve`, { csrf, contentHash: hidden(page.body, 'contentHash'), ...pressedLater(page.body) }, cookie);

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=approve_address#result`);
    expect(await h.status(message.id)).toBe('pending_approval');
    const after = await get(res.headers.location as string, cookie);
    expect(after.body).toContain('Nothing was approved.');
    expect(after.body).toContain('which address was checked');
  });

  it('the send confirmation reads the CRM again and blocks with the reason', async () => {
    await h.enableSending();
    const { cookie } = await login();
    const { draft, message } = await h.approved({ to: TO });
    h.crm.edit(draft.id, (d) => {
      d.contactMethod!.source = null;
    });

    const confirm = await get(`/messages/${message.id}/send`, cookie);

    expect(confirm.body).toContain('does not say where the address came from');
    expect(confirm.body).not.toContain('Send now');
    expect(h.gmail.calls).toBe(0);
  });

  it('pressing Send after the address stopped being proven shows the reason and withdraws the approval', async () => {
    await h.enableSending();
    const { cookie, csrf } = await signedIn();
    const { draft, message } = await h.approved({ to: TO });
    const confirm = await get(`/messages/${message.id}/send`, cookie);
    h.crm.edit(draft.id, (d) => {
      d.contactMethod!.source = 'PATTERN_GUESS';
    });

    const res = await post(
      `/messages/${message.id}/send`,
      {
        csrf,
        approvalId: hidden(confirm.body, 'approvalId'),
        contentHash: hidden(confirm.body, 'contentHash'),
        idempotencyKey: hidden(confirm.body, 'idempotencyKey'),
        ...pressedLater(confirm.body),
      },
      cookie,
    );

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=contact_not_valid#result`);
    expect(h.gmail.calls).toBe(0);
    const page = await get(res.headers.location as string, cookie);
    expect(page.body).toContain('Not sent.');
    expect(page.body).toContain('The address is a pattern guess.');
    expect(page.body).toContain('Approval withdrawn: the address counts as a guess');
  });
});

describe('an opt-out or bounce recorded on a pipeline entry in the CRM (review finding M3)', () => {
  const TO = 'asha@northwind.example';
  const PERSON = 'person-asha';
  const approveButton = (body: string) => /<button[^>]*>Approve this version[^<]*<\/button>/.exec(body)?.[0] ?? '';

  it('the review page says why, links to the pipeline entry and disables Approve', async () => {
    const { cookie } = await login();
    const entry = h.crm.addPipelineEntry({ personId: PERSON, outcome: 'OPT_OUT' });
    const { message } = await h.pending({ to: TO, personId: PERSON });
    const page = await get(`/messages/${message.id}`, cookie);

    expect(page.body).toContain('A pipeline entry for this person in Knitting records an opt-out.');
    expect(page.body).toMatch(/Opt-out or bounce in Knitting: <strong>Blocked<\/strong>/);
    expect(page.body).toContain(`http://localhost:2020/object/campaignContact/${entry.id}`);
    expect(approveButton(page.body)).toContain('disabled');
  });

  it('with nothing recorded the check is OK and Approve is enabled', async () => {
    const { cookie } = await login();
    const { message } = await h.pending({ to: TO, personId: PERSON });
    const page = await get(`/messages/${message.id}`, cookie);

    expect(page.body).toMatch(/Opt-out or bounce in Knitting: <strong>OK<\/strong>/);
    expect(approveButton(page.body)).not.toContain('disabled');
  });

  it('approving after an opt-out was recorded approves nothing and shows the reason', async () => {
    const { cookie, csrf } = await signedIn();
    const entry = h.crm.addPipelineEntry({ personId: PERSON, outcome: 'NONE' });
    const { message } = await h.pending({ to: TO, personId: PERSON });
    const page = await get(`/messages/${message.id}`, cookie);
    h.crm.setOutcome(entry.id, 'OPT_OUT');

    const res = await post(`/messages/${message.id}/approve`, { csrf, contentHash: hidden(page.body, 'contentHash'), ...pressedLater(page.body) }, cookie);

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=approve_outcome#result`);
    expect(await h.status(message.id)).toBe('pending_approval');
    const after = await get(res.headers.location as string, cookie);
    expect(after.body).toContain('records an opt-out');
    expect(after.body).toContain('Nothing was approved.');
  });

  it('the send confirmation reads the CRM again and blocks with the reason', async () => {
    await h.enableSending();
    const { cookie } = await login();
    const entry = h.crm.addPipelineEntry({ personId: PERSON, outcome: 'NONE' });
    const { message } = await h.approved({ to: TO, personId: PERSON });
    h.crm.setOutcome(entry.id, 'BOUNCED');

    const confirm = await get(`/messages/${message.id}/send`, cookie);

    expect(confirm.body).toContain('A pipeline entry for this person in Knitting records a bounce.');
    expect(confirm.body).not.toContain('Send now');
    expect(h.gmail.calls).toBe(0);
  });

  it('the send confirmation sends nothing when the pipeline entries cannot be read', async () => {
    await h.enableSending();
    const { cookie } = await login();
    const { message } = await h.approved({ to: TO, personId: PERSON });
    h.crm.outcomesUnreachable = true;

    const confirm = await get(`/messages/${message.id}/send`, cookie);

    expect(confirm.body).toContain('Knitting could not be read');
    expect(confirm.body).not.toContain('Send now');
  });

  it('pressing Send after an opt-out was recorded shows the reason and withdraws the approval', async () => {
    await h.enableSending();
    const { cookie, csrf } = await signedIn();
    const entry = h.crm.addPipelineEntry({ personId: PERSON, outcome: 'NONE' });
    const { message } = await h.approved({ to: TO, personId: PERSON });
    const confirm = await get(`/messages/${message.id}/send`, cookie);
    h.crm.setOutcome(entry.id, 'OPT_OUT');

    const res = await post(
      `/messages/${message.id}/send`,
      {
        csrf,
        approvalId: hidden(confirm.body, 'approvalId'),
        contentHash: hidden(confirm.body, 'contentHash'),
        idempotencyKey: hidden(confirm.body, 'idempotencyKey'),
        ...pressedLater(confirm.body),
      },
      cookie,
    );

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=recipient_outcome#result`);
    expect(h.gmail.calls).toBe(0);
    const page = await get(res.headers.location as string, cookie);
    expect(page.body).toContain('Not sent.');
    expect(page.body).toContain('records an opt-out');
    expect(page.body).toContain('Approval withdrawn: an opt-out is recorded in Knitting');
  });
});

describe('removing an address from the suppression list', () => {
  it('the confirmation shows the entry as listed and its reason, even when opened with a variant', async () => {
    const { cookie } = await login();
    await h.service.addSuppression('ab@gmail.com', 'opt_out', OWNER);

    const page = await get(`/suppression/remove?email=${encodeURIComponent('A.B+news@googlemail.com')}`, cookie);

    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Remove ab@gmail.com from the suppression list?');
    expect(page.body).toContain('Opt-out');
    expect(hidden(page.body, 'email')).toBe('ab@gmail.com');
  });

  it('posts the listed address and audits which entry was removed and why', async () => {
    const { cookie, csrf } = await signedIn();
    await h.service.addSuppression('ab@gmail.com', 'complaint', OWNER, 'asked by email');
    const page = await get('/suppression/remove?email=ab%40gmail.com', cookie);

    const res = await post('/suppression/remove', { csrf, email: hidden(page.body, 'email'), why: 'asked to be contacted again' }, cookie);

    expect(res.headers.location).toBe('/suppression?notice=removed');
    expect(await h.service.listSuppression()).toEqual([]);
    const { rows } = await h.admin.query("SELECT details FROM audit_event WHERE action = 'suppression.removed'");
    expect(rows).toHaveLength(1);
    expect(rows[0].details).toMatchObject({
      by: OWNER,
      reason: 'asked to be contacted again',
      email: 'ab@gmail.com',
      listedReason: 'complaint',
      listedSource: 'owner',
    });
  });

  it('an address that is not on the list gets no remove form, and posting it removes nothing', async () => {
    const { cookie, csrf } = await signedIn();
    await h.service.addSuppression('listed@example.test', 'manual', OWNER);

    const page = await get('/suppression/remove?email=other%40example.test', cookie);
    expect(page.body).toContain('other@example.test is not on the suppression list.');
    expect(page.body).not.toContain('Remove from list');

    const res = await post('/suppression/remove', { csrf, email: 'other@example.test', why: 'test' }, cookie);
    expect(res.headers.location).toBe('/suppression?notice=not_listed');
    expect(await h.service.listSuppression()).toHaveLength(1);
    const { rows } = await h.admin.query("SELECT 1 FROM audit_event WHERE action = 'suppression.removed'");
    expect(rows).toHaveLength(0);
  });
});

describe('unknown result with a Gmail message id stored', () => {
  it('offers only "It was sent", and "It was not sent" is refused on the page and on post', async () => {
    await h.enableSending();
    const { cookie, csrf } = await signedIn();
    const { message } = await h.approved();
    h.hooks.afterReserve = async () => {
      await h.makeService().recoverInterruptedSends();
    };
    await h.service.send(message.id, 'key-http-late-1', OWNER);
    const gmailId = h.gmail.sent[0]!.messageId;

    const page = await get(`/messages/${message.id}`, cookie);
    expect(page.body).toContain('Send result unknown.');
    expect(page.body).toContain(gmailId);
    expect(page.body).toContain(`/messages/${message.id}/resolve?outcome=sent`);
    expect(page.body).not.toContain(`/messages/${message.id}/resolve?outcome=failed`);

    const confirm = await get(`/messages/${message.id}/resolve?outcome=failed`, cookie);
    expect(confirm.statusCode).toBe(303);
    expect(confirm.headers.location).toBe(`/messages/${message.id}`);

    const res = await post(`/messages/${message.id}/resolve`, { csrf, outcome: 'failed', contentHash: message.contentHash }, cookie);
    expect(res.statusCode).toBe(400);
    expect(await h.status(message.id)).toBe('unknown');
    expect(await h.quota('2026-03')).toEqual({ accepted: 0, reserved: 1 });
  });
});

describe('unknown result after a stop (code `stopped`)', () => {
  it('stopped before Gmail was asked: the banner does not say Gmail was asked or that it may have been sent', async () => {
    await h.enableSending();
    const { cookie } = await signedIn();
    const { message } = await h.approved();
    // A service of its own: stopping it must not affect the harness service other tests use.
    const stopping = h.makeService();
    h.hooks.afterReserve = async () => {
      stopping.interruptGmailWaits();
    };
    expect(await stopping.send(message.id, 'key-http-stopped-before', OWNER)).toMatchObject({ result: 'unknown', code: 'stopped' });
    expect(h.gmail.calls).toBe(0);

    const page = await get(`/messages/${message.id}`, cookie);
    expect(page.body).toContain('Send result unknown.');
    expect(page.body).not.toContain('Knitting asked Gmail to send this email');
    expect(page.body).not.toContain('It may have been sent.');
    expect(page.body).toContain('Gmail was never asked to send it');
    expect(page.body).toContain(`/messages/${message.id}/resolve?outcome=failed`);
  });

  it('stopped while waiting for Gmail: the banner still says Gmail was asked and it may have been sent', async () => {
    await h.enableSending();
    const { cookie } = await signedIn();
    const { message } = await h.approved();
    h.gmail.mode = 'timeout';
    const stopping = h.makeService();
    h.hooks.afterReserve = async () => {
      // Stop once the Gmail call is under way (well inside the 300 ms Gmail timeout).
      setTimeout(() => stopping.interruptGmailWaits(), 50);
    };
    expect(await stopping.send(message.id, 'key-http-stopped-waiting', OWNER)).toMatchObject({ result: 'unknown', code: 'stopped' });
    expect(h.gmail.calls).toBe(1);

    const page = await get(`/messages/${message.id}`, cookie);
    expect(page.body).toContain('Knitting asked Gmail to send this email');
    expect(page.body).toContain('the sender was stopped before Gmail answered');
    expect(page.body).toContain('It may have been sent.');
  });
});

describe('connecting Gmail (OAuth return trip, mocked Google)', () => {
  const idToken = (claims: object) => ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');

  it('Google redirects back cross-site (no cookie); a same-origin hop finishes the connection with the session', async () => {
    const { SecretBox } = await import('../../src/crypto/secret-box.ts');
    const { DbCredentialStore } = await import('../../src/gmail/credential-store.ts');
    const { randomBytes } = await import('node:crypto');
    const store = new DbCredentialStore(h.db, new SecretBox(randomBytes(32).toString('base64')));
    const googleCalls: string[] = [];
    const fetch = (async (url: string) => {
      googleCalls.push(String(url));

      return new Response(
        JSON.stringify({
          refresh_token: 'refresh-secret',
          scope: 'openid https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email',
          id_token: idToken({ email: 'owner@knitting.test', email_verified: true }),
        }),
        { status: 200 },
      );
    }) as unknown as typeof globalThis.fetch;
    const oauthApp = await buildApp({
      service: h.service,
      db: h.db,
      clock: () => h.clock.now,
      logger: silentLogger,
      settings: {
        allowedHosts: [HOST],
        cookieSecure: false,
        crmPublicUrl: 'http://localhost:2020',
        fakeOutboxPath: 'data/fake-outbox.jsonl',
        oauth: {
          store,
          fetch,
          config: { clientId: 'cid', clientSecret: 'cs', redirectUri: `${ORIGIN}/oauth/google/callback`, expectedEmail: 'owner@knitting.test' },
        },
      },
    });
    const call = (method: 'GET' | 'POST', url: string, cookie?: string, form?: Record<string, string>) =>
      oauthApp.inject({
        method,
        url,
        headers: { host: HOST, ...(cookie ? { cookie } : {}), ...(form ? { origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' } : {}) },
        ...(form ? { payload: new URLSearchParams(form).toString() } : {}),
      });
    const { cookie, csrf } = await signedIn();

    const start = await call('POST', '/controls/gmail/connect', cookie, { csrf });
    expect(start.statusCode).toBe(303);
    const google = new URL(start.headers.location as string);
    expect(google.hostname).toBe('accounts.google.com');
    const state = google.searchParams.get('state')!;

    const landing = await call('GET', `/oauth/google/callback?code=abc&state=${state}`);
    expect(landing.statusCode).toBe(200);
    expect(landing.body).toContain(`/oauth/google/finish?code=abc&amp;state=${state}`);
    expect(googleCalls).toHaveLength(0);

    const forged = await call('GET', '/oauth/google/finish?code=abc&state=wrong-state', cookie);
    expect(forged.statusCode).toBe(400);
    expect(await store.load()).toBeNull();

    // The state is single-use: start again.
    const again = new URL((await call('POST', '/controls/gmail/connect', cookie, { csrf })).headers.location as string);
    const finish = await call('GET', `/oauth/google/finish?code=abc&state=${again.searchParams.get('state')}`, cookie);
    expect(finish.statusCode).toBe(303);
    expect(finish.headers.location).toBe('/controls?notice=gmail_connected');
    expect(await store.load()).toEqual({ email: 'owner@knitting.test', refreshToken: 'refresh-secret' });
    expect(await h.auditActions()).toContain('gmail.connected');
    expect(JSON.stringify((await h.admin.query('SELECT details FROM audit_event')).rows)).not.toContain('refresh-secret');

    await oauthApp.close();
  });
});

// Review finding M3: a CRM page can open a sender page in a window of its own (on this machine through
// /open?crm=ID, on the two-subdomain server directly, because the hosts are the same site) so that the
// second click of a double click lands on Approve, Send now or Turn on. The page carries the time it was
// shown, signed with the session's token; the server ignores a press that comes less than 1.5 seconds
// after that. No script and no frame needed.
describe('a press too soon after the page opened is ignored (M3)', () => {
  const later = (ms: number) => {
    h.clock.now = new Date(h.clock.now.getTime() + ms);
  };

  it('Approve: ignored within 1.5 seconds of the review page, accepted after', async () => {
    const { cookie, csrf } = await signedIn();
    const { message } = await h.pending();
    const page = await get(`/messages/${message.id}`, cookie);
    const form = { csrf, contentHash: hidden(page.body, 'contentHash'), shown: hidden(page.body, 'shown') };

    later(400);
    const early = await post(`/messages/${message.id}/approve`, form, cookie);
    expect(early.statusCode).toBe(409);
    expect(early.body).toContain('too soon after the page opened');
    expect(early.body).toContain('Nothing was changed.');
    expect(early.body).toContain(`href="/messages/${message.id}"`);
    expect(await h.status(message.id)).toBe('pending_approval');

    later(1_100);
    const res = await post(`/messages/${message.id}/approve`, form, cookie);
    expect(res.statusCode).toBe(303);
    expect(await h.status(message.id)).toBe('approved');
  });

  it('Send now: ignored within 1.5 seconds of the confirmation page, nothing reserved or sent; accepted after', async () => {
    await h.enableSending();
    const { cookie, csrf } = await signedIn();
    const { message } = await h.approved();
    const confirm = await get(`/messages/${message.id}/send`, cookie);
    const form = {
      csrf,
      approvalId: hidden(confirm.body, 'approvalId'),
      contentHash: hidden(confirm.body, 'contentHash'),
      idempotencyKey: hidden(confirm.body, 'idempotencyKey'),
      shown: hidden(confirm.body, 'shown'),
    };

    later(300);
    expect((await post(`/messages/${message.id}/send`, form, cookie)).statusCode).toBe(409);
    expect(h.gmail.calls).toBe(0);
    expect(await h.reservations(message.id)).toEqual([]);

    later(1_500);
    const sent = await post(`/messages/${message.id}/send`, form, cookie);
    expect(sent.headers.location).toBe(`/messages/${message.id}?notice=sent#result`);
    expect(h.gmail.calls).toBe(1);
  });

  it('Turn sending on: ignored within 1.5 seconds of its confirmation page; Stop all sending is never delayed', async () => {
    const { cookie, csrf } = await signedIn();
    const page = await get('/controls/sending-on', cookie);
    const form = { csrf, enabled: 'true', shown: hidden(page.body, 'shown') };

    expect((await post('/controls/sending', form, cookie)).statusCode).toBe(409);
    expect((await h.service.settings()).sendingEnabled).toBe(false);

    later(1_500);
    expect((await post('/controls/sending', form, cookie)).statusCode).toBe(303);
    expect((await h.service.settings()).sendingEnabled).toBe(true);

    expect((await post('/controls/sending', { csrf, enabled: 'false' }, cookie)).statusCode).toBe(303);
    expect((await h.service.settings()).sendingEnabled).toBe(false);
  });

  it('a press without the shown time, with a forged one, one from the future or one from another session is ignored', async () => {
    await h.enableSending();
    const { cookie, csrf } = await signedIn();
    const other = await signedIn();
    const { message } = await h.pending();
    const page = await get(`/messages/${message.id}`, cookie);
    const otherPage = await get(`/messages/${message.id}`, other.cookie);
    const shown = hidden(page.body, 'shown');
    const [at, mac] = shown.split('.') as [string, string];
    later(5_000);

    const forged = [
      undefined,
      '',
      'not-a-time',
      `${Number(at) - 60_000}.${mac}`,
      `${at}.${'0'.repeat(mac.length)}`,
      `${h.clock.now.getTime() + 60_000}.${mac}`,
      hidden(otherPage.body, 'shown'),
    ];

    for (const value of forged) {
      const form: Record<string, string> = { csrf, contentHash: message.contentHash, ...(value === undefined ? {} : { shown: value }) };
      expect((await post(`/messages/${message.id}/approve`, form, cookie)).statusCode, String(value)).toBe(409);
    }

    expect(await h.status(message.id)).toBe('pending_approval');
    expect((await post(`/messages/${message.id}/approve`, { csrf, contentHash: message.contentHash, shown }, cookie)).statusCode).toBe(303);
  });

  it('every page with Approve, Send now or Turn on carries a fresh shown time signed for this session', async () => {
    await h.enableSending();
    const { cookie } = await signedIn();
    const { message } = await h.pending();
    const first = hidden((await get(`/messages/${message.id}`, cookie)).body, 'shown');
    later(1_000);
    const second = hidden((await get(`/messages/${message.id}`, cookie)).body, 'shown');

    expect(first).toMatch(/^\d{13}\.[A-Za-z0-9_-]{43}$/);
    expect(Number(second.split('.')[0]) - Number(first.split('.')[0])).toBe(1_000);
  });
});
