import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

import { verifyPassword } from '../auth/password.ts';
import { LoginLimiter } from '../auth/rate-limit.ts';
import {
  createSession,
  destroySession,
  getOwner,
  LOGIN_COOKIE,
  loadSession,
  randomToken,
  safeEqual,
  SESSION_COOKIE,
  setOAuthState,
  type Session,
} from '../auth/sessions.ts';
import { recordAddressProblemText } from '../core/address-proof.ts';
import {
  ATTACHMENT_PROBLEMS,
  AttachmentRefused,
  attachmentProblemText,
  isSafePdfName,
  MAX_ATTACHMENT_BYTES,
  type AttachmentProblem,
} from '../core/attachment.ts';
import type { Clock } from '../core/clock.ts';
import { SenderError } from '../core/errors.ts';
import type { Logger } from '../core/logger.ts';
import { listResumeFolder, readResumeFile } from '../core/resume-folder.ts';
import { DAILY_LIMIT_MAX, type BlockReason, type MessageRecord, type SenderService, type SuppressionReason } from '../core/service.ts';
import type { Db } from '../db/pool.ts';
import type { DbCredentialStore } from '../gmail/credential-store.ts';
import { buildAuthUrl, completeOAuth, revokeToken, type OAuthConfig } from '../gmail/google-oauth.ts';
import { html } from '../web/html.ts';
import { istDate, istDateTime, istTime, monthLabel, nextMonthStart, SUPPRESSION_WORDS } from '../web/format.ts';
import { confirmPage, sendConfirmPage } from '../web/views/confirm.ts';
import { controlsPage, suppressionPage, type ControlsModel } from '../web/views/controls.ts';
import { queuePage } from '../web/views/queue.ts';
import { reviewPage } from '../web/views/review.ts';
import { frameHopPage, framePromptPage, handoffPage, signInWindowPage, type SignInWindowModel } from '../web/views/embed.ts';
import { badHostPage, databaseErrorPage, finishingPage, forbiddenPage, loginPage, messagePage, notFoundPage, openingPage } from '../web/views/simple.ts';
import { isFramedRequest, securityHeaders } from './frame.ts';
import { MultipartError, parseMultipart, type UploadedFile } from './multipart.ts';
import { appendCookie, formValue, parseCookies, safeNext, sameOrigin, serializeCookie } from './security.ts';
import {
  attachmentView,
  blockerText,
  buildChecks,
  loadReviewData,
  queueModel,
  recipientOutcomeNote,
  reviewModel,
  shellFor,
  type CrmState,
  type PageContext,
} from './view-data.ts';

declare module 'fastify' {
  interface FastifyInstance {
    loginLimiter: LoginLimiter;
  }
  interface FastifyRequest {
    session: Session | null;
    form: Record<string, string>;
    /** Loaded in a frame of the configured CRM origin (docs/SINGLE_SCREEN_DESIGN.md). */
    framed: boolean;
    /** The file of a multipart post (the attachment form only). */
    upload: UploadedFile | null;
  }
}

export type AppSettings = {
  /** Host header allow-list, e.g. ["127.0.0.1:3100"]. */
  allowedHosts: string[];
  cookieSecure: boolean;
  crmPublicUrl: string;
  fakeOutboxPath: string;
  /** SENDER_FRAME_ANCESTOR: the one CRM origin allowed to show the sender in a frame. Unset: never framed. */
  frameAncestor?: string | null;
  /** RESUME_FOLDER: where the owner may pick a resume PDF from on the review page. Unset: the picker is off. */
  resumeFolder?: string | null;
  /** Only when GMAIL_MODE=google and the OAuth client is configured. */
  oauth?: { config: OAuthConfig; store: DbCredentialStore; fetch?: typeof globalThis.fetch };
};

export type AppDeps = {
  service: SenderService;
  db: Db;
  clock: Clock;
  logger: Logger;
  settings: AppSettings;
};

const STATIC = resolve(import.meta.dirname, '../web/static');
const CSS = readFileSync(resolve(STATIC, 'knitting-sender.css'), 'utf8');
const SCRIPTS: Record<string, string> = {
  '/static/frame.js': readFileSync(resolve(STATIC, 'frame.js'), 'utf8'),
  '/static/sign-in-window.js': readFileSync(resolve(STATIC, 'sign-in-window.js'), 'utf8'),
};
/** Cookies for the session inside the CRM frame (partitioned) and for the sign-in hand-over to it. */
export const FRAME_COOKIE = 'knitting_sender_frame';
export const PAIR_COOKIE = 'knitting_sender_pair';
const PAIR_ID = /^[0-9a-f]{64}$/;
const HANDOFF_MS = 2 * 60_000;
const PAIR_MAX_AGE_SECONDS = 15 * 60;
/** Posts from inside the frame that only stop or leave, so they need no uncovered-button check. */
const UNGUARDED_FRAME_POSTS = new Set(['/logout', '/embed/session']);
/** Never from inside the frame: the password, and Google's sign-in (Google refuses to be framed). */
const NEVER_FRAMED_POSTS = new Set(['/login', '/embed/sign-in', '/controls/gmail/connect']);
/** Posts that work before a session exists; each has its own token check. */
const NO_SESSION_CSRF = new Set(['/login', '/embed/sign-in', '/embed/session']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CRM_ID = /^[A-Za-z0-9-]{1,100}$/;
// Browsers fetch icons and robots.txt on their own, with no session. Keeping them
// public (and cookie-free) stops them redirecting to /login (T1).
const BROWSER_PROBES = ['/favicon.ico', '/apple-touch-icon.png', '/apple-touch-icon-precomposed.png'];
const PUBLIC_PATHS = new Set([
  '/login', '/open', '/oauth/google/callback', '/static/knitting-sender.css', '/healthz', '/robots.txt', ...BROWSER_PROBES,
  '/embed', '/embed/sign-in', '/embed/session', '/embed/ready', ...Object.keys(SCRIPTS),
]);
const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
/** A login form token as randomToken() makes it (32 random bytes, base64url). */
const LOGIN_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** The one route that takes multipart/form-data (a file upload), and its body limit: the file plus the form's small fields. */
const ATTACHMENT_UPLOAD = /^\/messages\/([^/?]+)\/attachment$/;
const ATTACHMENT_BODY_LIMIT = MAX_ATTACHMENT_BYTES + 64 * 1024;
/**
 * Review finding M3: a CRM page can open a sender page in a window of its own so that the second click of a
 * double click lands on Approve, Send now or Turn on. Those forms carry the time the page was shown, signed
 * with the session's CSRF token; a press less than ARM_MS after it is ignored. Works without scripts and
 * without the frame, so also on the two-subdomain server where the CRM can open sender pages directly.
 */
const ARM_MS = 1_500;
const SHOWN = /^(\d{13})\.([A-Za-z0-9_-]{43})$/;
const shownMac = (csrf: string, at: number): string => createHmac('sha256', csrf).update(`shown|${at}`).digest('base64url');
/** Where to look again after an ignored press: the page that showed the button. */
const armedChange = (path: string, form: Record<string, string>): string | null => {
  const message = /^\/messages\/([^/]+)\/(approve|send)$/.exec(path);

  if (message) return message[2] === 'approve' ? `/messages/${message[1]}` : `/messages/${message[1]}/send`;
  if (path === '/controls/sending' && formValue(form, 'enabled') === 'true') return '/controls/sending-on';

  return null;
};

type Params = { id: string };

/** Builds the approval page server. HTTP and rendering only; every rule lives in SenderService. */
export const buildApp = async (deps: AppDeps): Promise<FastifyInstance> => {
  const { service, db, clock, logger, settings } = deps;
  const allowedOrigins = settings.allowedHosts.map((host) => `http://${host}`).concat(
    settings.cookieSecure ? settings.allowedHosts.map((host) => `https://${host}`) : [],
  );
  const ctx: PageContext = {
    service,
    clock,
    crmPublicUrl: settings.crmPublicUrl,
    fakeOutboxPath: settings.fakeOutboxPath,
    gmailReadiness: () => service.gmailReadiness(),
  };
  const app = Fastify({ logger: false, trustProxy: false, bodyLimit: 128 * 1024 });

  app.decorate('loginLimiter', new LoginLimiter(clock));
  app.decorateRequest('session', null);
  app.decorateRequest('form', null as unknown as Record<string, string>);
  app.decorateRequest('framed', false);
  app.decorateRequest('upload', null);

  // Form posts only. JSON and anything else get 415.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => {
    try {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    } catch (error) {
      done(error as Error, undefined);
    }
  });
  // The attachment form only (a plain HTML form, since top-level pages run no scripts). Any other route: 415.
  // The session and Origin checks (onRequest) run before the body is read; CSRF and the frame guard run after.
  app.addContentTypeParser('multipart/form-data', { parseAs: 'buffer' }, (request, body, done) => {
    if (request.method !== 'POST' || !ATTACHMENT_UPLOAD.test(request.url)) {
      done(Object.assign(new Error('Unsupported content type.'), { statusCode: 415 }), undefined);
      return;
    }

    try {
      const parsed = parseMultipart(body as Buffer, String(request.headers['content-type'] ?? ''), { maxFileBytes: ATTACHMENT_BODY_LIMIT, maxFields: 8 });
      request.upload = parsed.file;
      done(null, parsed.fields);
    } catch (error) {
      done(error instanceof MultipartError ? error : Object.assign(new Error('Bad request.'), { statusCode: 400 }), undefined);
    }
  });

  const sendHtml = (reply: FastifyReply, body: string, status = 200) =>
    reply.code(status).type('text/html; charset=utf-8').send(body);
  const redirect = (reply: FastifyReply, location: string) => reply.code(303).header('location', location).send();
  // "Do this in the sender's own tab" points at this page; after a post, at the section it belongs to.
  const ownTabPath = (request: FastifyRequest) =>
    request.method === 'GET' ? safeNext(request.url) : safeNext(`/${request.url.split('?')[0]!.split('/')[1] ?? ''}`);
  const shell = (request: FastifyRequest, title: string, current: 'approvals' | 'controls' | 'suppression' | null, crumbs: { label: string; href?: string }[]) => {
    const csrf = request.session!.csrfToken;
    const at = clock().getTime();

    return shellFor(ctx, csrf, title, current, crumbs, { embedded: request.framed, path: ownTabPath(request), shown: `${at}.${shownMac(csrf, at)}` });
  };
  /** Milliseconds since the page that holds this form was shown, or null when its shown time is missing or not ours. */
  const shownAge = (request: FastifyRequest): number | null => {
    const match = SHOWN.exec(formValue(request.form, 'shown'));

    if (!match || !safeEqual(match[2]!, shownMac(request.session!.csrfToken, Number(match[1])))) return null;

    const age = clock().getTime() - Number(match[1]);

    return age >= 0 ? age : null;
  };
  const frameCookie = (value: string, maxAgeSeconds: number) => serializeCookie(FRAME_COOKIE, value, { maxAgeSeconds, secure: true, frame: true });
  const pairCookie = (value: string, maxAgeSeconds: number) => serializeCookie(PAIR_COOKIE, value, { maxAgeSeconds, secure: true, frame: true });

  /** The browser marks a request started by one of the sender's own pages as same-origin; page scripts cannot change it. */
  const sameOriginFetch = (request: FastifyRequest) => request.headers['sec-fetch-site'] === 'same-origin';

  /**
   * The owner's session: the sender's own cookie, or (only when framing is set up) the frame's partitioned one.
   * The frame cookie is SameSite=None, so the CRM page could send it with requests it starts itself; it counts
   * only for requests the sender's own pages make, except on the entry pages, which change nothing.
   */
  const findSession = async (request: FastifyRequest, entry = false): Promise<Session | null> => {
    const cookies = parseCookies(request.headers.cookie);
    const main = await loadSession(db, cookies[SESSION_COOKIE], clock);

    if (main || !settings.frameAncestor || !(entry || sameOriginFetch(request))) return main;

    return loadSession(db, cookies[FRAME_COOKIE], clock);
  };

  // One-time hand-over tokens from the sign-in window to the frame. In memory: a restart only means signing in again.
  const handoffs = new Map<string, { pairId: string; login: string; expiresAt: number }>();
  const issueHandoff = (pairId: string, login: string): string => {
    const now = clock().getTime();

    for (const [token, entry] of handoffs) if (entry.expiresAt <= now) handoffs.delete(token);
    if (handoffs.size >= 100) handoffs.delete(handoffs.keys().next().value!);

    const token = randomToken();
    handoffs.set(token, { pairId, login, expiresAt: now + HANDOFF_MS });

    return token;
  };
  const owner = (request: FastifyRequest) => request.session!.login;
  const syncSoon = () => {
    service.syncCrm().catch((error: Error) => logger.warn('crm write-back failed', { error: error.message }));
  };

  app.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0]!;
    const framedByBrowser = isFramedRequest(request.headers);
    // Framed pages are allowed only for the configured CRM origin; the sign-in window never.
    const signInWindow = path === '/embed/sign-in';
    request.framed = framedByBrowser && Boolean(settings.frameAncestor);
    const headers = securityHeaders({
      frameAncestor: request.framed && !signInWindow ? settings.frameAncestor! : null,
      scripts: request.framed || signInWindow,
      opener: signInWindow && !framedByBrowser,
    });

    for (const [name, value] of Object.entries(headers)) reply.header(name, value);

    if (!settings.allowedHosts.includes(String(request.headers.host ?? ''))) {
      return reply.code(400).type('text/plain; charset=utf-8').send(badHostPage());
    }

    // Only the sender's own origin may post. The CRM origin that frames the sender is not on this list.
    if (request.method === 'POST' && !sameOrigin(request, allowedOrigins)) {
      return sendHtml(reply, forbiddenPage(), 403);
    }

    if (request.method === 'POST' && framedByBrowser && NEVER_FRAMED_POSTS.has(path)) {
      return sendHtml(reply, forbiddenPage(), 403);
    }

    if (PUBLIC_PATHS.has(path)) return;

    const cookies = parseCookies(request.headers.cookie);
    request.session = await findSession(request);

    // Inside the frame, only the frame's own navigation counts as signed in, never a load the CRM page started.
    if (request.framed && !sameOriginFetch(request)) request.session = null;

    if (!request.session) {
      const ended = Boolean(cookies[SESSION_COOKIE] || (settings.frameAncestor && cookies[FRAME_COOKIE]));

      if (request.framed) {
        return redirect(reply, request.method === 'GET' ? `/embed?next=${encodeURIComponent(safeNext(request.url))}` : '/embed');
      }

      if (request.method === 'GET') {
        return redirect(reply, `/login?next=${encodeURIComponent(safeNext(request.url))}${ended ? '&ended=1' : ''}`);
      }

      return redirect(reply, '/login?ended=1');
    }
  });

  // CSRF: every POST except sign-in carries the session's token.
  app.addHook('preHandler', async (request, reply) => {
    request.form = (request.body as Record<string, string> | undefined) ?? {};

    const path = request.url.split('?')[0]!;

    if (request.method !== 'POST' || NO_SESSION_CSRF.has(path)) return;

    const token = formValue(request.form, 'csrf');

    if (!request.session || !token || !safeEqual(token, request.session.csrfToken)) {
      return sendHtml(reply, forbiddenPage(), 403);
    }

    // Clickjacking guard (docs/SINGLE_SCREEN_DESIGN.md): inside the frame, a change counts only when it
    // comes from a button frame.js saw fully visible and uncovered. Stopping sending and signing out are instant.
    const stopsSending = path === '/controls/sending' && formValue(request.form, 'enabled') === 'false';

    if (request.framed && !UNGUARDED_FRAME_POSTS.has(path) && !stopsSending && formValue(request.form, 'frame_guard') !== 'visible') {
      return sendHtml(
        reply,
        messagePage(
          await shell(request, 'Use the sender tab', null, [{ label: 'Approvals', href: '/' }]),
          'Do this in the sender\'s own tab',
          'Inside Knitting, a change is accepted only from a button the browser confirmed was not covered. Nothing was changed.',
          [{ href: ownTabPath(request), label: 'Open the sender in its own tab ↗', newTab: true }],
        ),
        403,
      );
    }

    const again = armedChange(path, request.form);

    if (again) {
      const age = shownAge(request);

      if (age === null || age < ARM_MS) {
        return sendHtml(
          reply,
          messagePage(
            await shell(request, 'Press again', null, [{ label: 'Approvals', href: '/' }]),
            'That press was ignored',
            'It came too soon after the page opened, or from a page Knitting cannot confirm it showed you. Nothing was changed. Read the page, then press again.',
            [{ href: again, label: 'Back to the page' }],
          ),
          409,
        );
      }
    }
  });

  app.setErrorHandler(async (error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof SenderError) {
      if (!request.session) return reply.code(error.code === 'not_found' ? 404 : 400).type('text/plain; charset=utf-8').send(error.message);
      if (error.code === 'not_found') return sendHtml(reply, notFoundPage(await shell(request, 'Not found', null, [{ label: 'Approvals', href: '/' }])), 404);

      return sendHtml(
        reply,
        messagePage(await shell(request, 'Not possible', null, [{ label: 'Approvals', href: '/' }]), 'That did not work', error.message, [
          { href: '/', label: 'Back to approvals' },
        ]),
        400,
      );
    }

    if (error.statusCode === 415) return reply.code(415).type('text/plain').send('Unsupported content type.');

    // A file over the limit is refused before it is read in full; say why on the review page. Nothing changed.
    const upload = request.method === 'POST' ? ATTACHMENT_UPLOAD.exec(request.url) : null;

    if (error.statusCode === 413 && upload && request.session && UUID.test(upload[1]!)) {
      return redirect(reply, `/messages/${upload[1]}?notice=attachment_refused&reason=too_large#result`);
    }

    if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode).type('text/plain').send('Bad request.');

    const reference = randomBytes(4).toString('hex');
    logger.error('request failed', { reference, path: request.url.split('?')[0], error: error.message });

    return sendHtml(reply, databaseErrorPage(reference), 500);
  });

  // ------------------------------------------------------------------ public

  app.get('/static/knitting-sender.css', async (_request, reply) => reply.type('text/css; charset=utf-8').send(CSS));

  for (const [path, body] of Object.entries(SCRIPTS)) {
    app.get(path, async (_request, reply) => reply.type('text/javascript; charset=utf-8').send(body));
  }
  app.get('/healthz', async (_request, reply) => reply.type('text/plain').send('ok'));
  app.get('/robots.txt', async (_request, reply) => reply.type('text/plain; charset=utf-8').send('User-agent: *\nDisallow: /\n'));

  for (const path of BROWSER_PROBES) {
    app.get(path, async (_request, reply) => reply.code(204).header('cache-control', 'public, max-age=86400').send());
  }

  app.get<{ Querystring: { crm?: string } }>('/open', async (request, reply) => {
    // Review finding M2: inside a frame, this page's hop would count as the frame's own navigation and open
    // the draft the CRM page chose. A framed load gets the entry page, which drops any choice.
    if (isFramedRequest(request.headers)) return redirect(reply, '/embed');

    const crm = request.query.crm ?? '';

    if (!CRM_ID.test(crm)) return reply.code(400).send('Not a draft id.');

    return sendHtml(reply, openingPage(`/review?crm=${encodeURIComponent(crm)}`));
  });

  // Reuses a well-formed login token the browser already has, so a second tab, an icon request
  // or any redirect to /login cannot replace the token an open sign-in form depends on (T1).
  const renderLogin = async (
    request: FastifyRequest,
    reply: FastifyReply,
    next: string,
    extra: Partial<Parameters<typeof loginPage>[0]> = {},
    status = 200,
  ) => {
    const existing = parseCookies(request.headers.cookie)[LOGIN_COOKIE] ?? '';
    const loginCsrf = LOGIN_TOKEN.test(existing) ? existing : randomToken();
    appendCookie(reply, serializeCookie(LOGIN_COOKIE, loginCsrf, { maxAgeSeconds: 3600, secure: settings.cookieSecure }));

    return sendHtml(reply, loginPage({ loginCsrf, next, ...extra }), status);
  };

  app.get<{ Querystring: { next?: string; ended?: string } }>('/login', async (request, reply) => {
    // The password is never typed inside the CRM page: the frame shows the sign-in window prompt instead.
    if (request.framed) return redirect(reply, `/embed?next=${encodeURIComponent(safeNext(request.query.next))}`);

    return renderLogin(request, reply, safeNext(request.query.next), { sessionEnded: request.query.ended === '1' });
  });

  type SignInResult = { ok: true; login: string } | { ok: false; status: number; error: 'locked' | 'no_owner' | 'wrong'; lockedMinutes?: number };

  /** The password check shared by /login and the sign-in window. The caller has checked the login form token. */
  const checkPassword = async (password: string, where: string): Promise<SignInResult> => {
    // Counted now, before any await and before the slow hash, so parallel attempts cannot slip past the limit.
    const attempt = app.loginLimiter.begin();

    if (!attempt.ok) return { ok: false, status: 429, error: 'locked', lockedMinutes: attempt.lockedMinutes };

    const account = await getOwner(db);

    if (!account) return { ok: false, status: 503, error: 'no_owner' };

    if (!(await verifyPassword(password, account.passwordHash))) {
      await service.recordEvent('owner', 'session.sign_in_failed', where === 'login' ? {} : { where });

      return { ok: false, status: 401, error: 'wrong' };
    }

    app.loginLimiter.succeeded();

    return { ok: true, login: account.login };
  };

  const loginTokenMatches = (request: FastifyRequest): boolean => {
    const cookieToken = parseCookies(request.headers.cookie)[LOGIN_COOKIE] ?? '';
    const formToken = formValue(request.form, 'login_csrf');

    return Boolean(cookieToken && formToken && safeEqual(cookieToken, formToken));
  };

  const startSession = async (reply: FastifyReply, login: string, where: string) => {
    const session = await createSession(db, login, clock);
    appendCookie(reply, serializeCookie(SESSION_COOKIE, session.token, { maxAgeSeconds: session.maxAgeSeconds, secure: settings.cookieSecure }));
    appendCookie(reply, serializeCookie(LOGIN_COOKIE, '', { maxAgeSeconds: 0, secure: settings.cookieSecure }));
    await service.recordEvent('owner', 'session.signed_in', where === 'login' ? { by: login } : { by: login, where });
  };

  app.post('/login', async (request, reply) => {
    const next = safeNext(request.form.next);

    if (!loginTokenMatches(request)) return sendHtml(reply, forbiddenPage(), 403);

    const result = await checkPassword(formValue(request.form, 'password'), 'login');

    if (!result.ok) return renderLogin(request, reply, next, { error: result.error, lockedMinutes: result.lockedMinutes }, result.status);

    await startSession(reply, result.login, 'login');

    return redirect(reply, next);
  });

  app.post('/logout', async (request, reply) => {
    await destroySession(db, request.session!.tokenHash);
    appendCookie(reply, serializeCookie(SESSION_COOKIE, '', { maxAgeSeconds: 0, secure: settings.cookieSecure }));

    if (settings.frameAncestor) appendCookie(reply, frameCookie('', 0));

    return redirect(reply, request.framed ? '/embed' : '/login');
  });

  // ------------------------------------------------------------------ inside the CRM page (docs/SINGLE_SCREEN_DESIGN.md)

  /** The frame, signed out: a prompt to sign in in the sender's own window, with a new pairing secret. */
  const renderFramePrompt = (reply: FastifyReply, next: string, cookieBlocked = false) => {
    const nonce = randomToken();
    appendCookie(reply, pairCookie(nonce, PAIR_MAX_AGE_SECONDS));

    return sendHtml(reply, framePromptPage({ pairId: sha256(nonce), next, cookieBlocked }));
  };

  /**
   * Entry pages. When the CRM page loads them (cross-site), any next address is dropped and a signed-in
   * frame hops to the queue with a fresh navigation of its own, so later requests are same-origin.
   */
  const embedEntry = async (request: FastifyRequest<{ Querystring: { next?: string } }>, reply: FastifyReply, cookieBlocked: boolean) => {
    if (!request.framed) return redirect(reply, '/');

    const own = sameOriginFetch(request);
    const next = own ? safeNext(request.query.next) : '/';

    if (await findSession(request, true)) return own ? redirect(reply, next) : sendHtml(reply, frameHopPage(next));

    return renderFramePrompt(reply, next, cookieBlocked);
  };

  app.get<{ Querystring: { next?: string } }>('/embed', async (request, reply) => embedEntry(request, reply, false));
  app.get<{ Querystring: { next?: string } }>('/embed/ready', async (request, reply) => embedEntry(request, reply, true));

  const renderSignInWindow = async (
    request: FastifyRequest,
    reply: FastifyReply,
    pairId: string,
    extra: Partial<SignInWindowModel> = {},
    status = 200,
  ) => {
    const existing = parseCookies(request.headers.cookie)[LOGIN_COOKIE] ?? '';
    const loginCsrf = LOGIN_TOKEN.test(existing) ? existing : randomToken();
    appendCookie(reply, serializeCookie(LOGIN_COOKIE, loginCsrf, { maxAgeSeconds: 3600, secure: settings.cookieSecure }));

    return sendHtml(reply, signInWindowPage({ loginCsrf, pairId, crmOrigin: settings.frameAncestor ?? '', ...extra }), status);
  };

  // The sender's own top-level window. Never framed (frame-ancestors 'none'); it keeps its opener so it
  // can hand the session to the frame that opened it.
  app.get<{ Querystring: { pair?: string } }>('/embed/sign-in', async (request, reply) => {
    if (isFramedRequest(request.headers)) {
      return reply.code(403).type('text/plain; charset=utf-8').send('The sender sign-in window cannot be shown inside another page.');
    }
    if (!settings.frameAncestor) return reply.code(404).type('text/plain; charset=utf-8').send('Showing the sender inside Knitting is not set up.');

    const pairId = request.query.pair ?? '';

    if (!PAIR_ID.test(pairId)) return reply.code(400).type('text/plain; charset=utf-8').send('Not a sign-in request. Press Sign in inside Knitting again.');

    const session = await loadSession(db, parseCookies(request.headers.cookie)[SESSION_COOKIE], clock);

    if (session) return sendHtml(reply, handoffPage(issueHandoff(pairId, session.login)));

    return renderSignInWindow(request, reply, pairId);
  });

  app.post('/embed/sign-in', async (request, reply) => {
    if (!settings.frameAncestor) return reply.code(404).type('text/plain; charset=utf-8').send('Showing the sender inside Knitting is not set up.');

    const pairId = formValue(request.form, 'pair');

    if (!PAIR_ID.test(pairId)) return reply.code(400).type('text/plain; charset=utf-8').send('Not a sign-in request. Press Sign in inside Knitting again.');
    if (!loginTokenMatches(request)) return sendHtml(reply, forbiddenPage(), 403);

    const result = await checkPassword(formValue(request.form, 'password'), 'sign-in window');

    if (!result.ok) return renderSignInWindow(request, reply, pairId, { error: result.error, lockedMinutes: result.lockedMinutes }, result.status);

    await startSession(reply, result.login, 'sign-in window');

    // Rendered here, not redirected: the window must keep its opener (every hop is checked for COOP).
    return sendHtml(reply, handoffPage(issueHandoff(pairId, result.login)));
  });

  // The frame trades the one-time token, plus its own pairing secret, for a session of its own.
  app.post('/embed/session', async (request, reply) => {
    if (!request.framed) return sendHtml(reply, forbiddenPage(), 403);

    const token = formValue(request.form, 'handoff');
    const nonce = parseCookies(request.headers.cookie)[PAIR_COOKIE] ?? '';
    const entry = handoffs.get(token);

    if (entry && entry.expiresAt <= clock().getTime()) handoffs.delete(token);
    if (!entry || entry.expiresAt <= clock().getTime() || !LOGIN_TOKEN.test(nonce) || !safeEqual(entry.pairId, sha256(nonce))) {
      return sendHtml(reply, forbiddenPage(), 403);
    }

    handoffs.delete(token);
    const session = await createSession(db, entry.login, clock);
    appendCookie(reply, frameCookie(session.token, session.maxAgeSeconds));
    appendCookie(reply, pairCookie('', 0));
    await service.recordEvent('owner', 'session.frame_signed_in', { by: entry.login, crm: settings.frameAncestor });

    const next = safeNext(request.form.next);

    return redirect(reply, `/embed/ready${next === '/' ? '' : `?next=${encodeURIComponent(next)}`}`);
  });

  // ------------------------------------------------------------------ queue and review

  app.get('/', async (request, reply) => {
    const messages = await service.listMessages();
    let drafts: Parameters<typeof queueModel>[3] = null;

    try {
      drafts = (await service.listCrmDrafts())
        .filter((d) => d.contactMethod && d.subject.trim() !== '' && d.body.trim() !== '')
        .map((d) => ({
          id: d.id,
          subject: d.subject,
          to: d.contactMethod!.value,
          verification: d.contactMethod!.verificationState,
          personName: d.personName ?? null,
        }));
    } catch (error) {
      logger.warn('crm list failed', { error: (error as Error).message });
    }

    return sendHtml(reply, queuePage(queueModel(ctx, await shell(request, 'Approvals', 'approvals', [{ label: 'Approvals' }]), messages, drafts)));
  });

  app.get<{ Querystring: { crm?: string } }>('/review', async (request, reply) => {
    const crm = request.query.crm ?? '';

    try {
      const message = await service.openForReview(crm, owner(request));
      syncSoon();

      return redirect(reply, `/messages/${message.id}`);
    } catch (error) {
      if (!(error instanceof SenderError)) throw error;

      const existing = CRM_ID.test(crm) ? await service.findByCrmId(crm) : null;

      if (existing && error.code === 'crm_unreachable') return redirect(reply, `/messages/${existing.id}`);

      const s = await shell(request, 'Could not open', 'approvals', [{ label: 'Approvals', href: '/' }]);

      if (error.code === 'crm_unreachable') {
        return sendHtml(
          reply,
          messagePage(s, 'Could not open this draft', `Knitting did not answer at ${istTime(clock())}. The draft is unchanged and nothing was approved.`, [
            { href: `/review?crm=${encodeURIComponent(crm)}`, label: 'Try again' },
            { href: '/', label: 'Back to approvals' },
          ]),
          502,
        );
      }

      if (error.code === 'not_found') return sendHtml(reply, notFoundPage(s), 404);

      return sendHtml(reply, messagePage(s, 'This draft cannot be reviewed', `${error.message} Fix it in Knitting, then open it again.`, [{ href: '/', label: 'Back to approvals' }]), 400);
    }
  });

  /** Refreshes the snapshot from the CRM for states where content can still change. */
  const refresh = async (request: FastifyRequest, message: MessageRecord): Promise<{ message: MessageRecord; crm: CrmState }> => {
    if (!['draft', 'pending_approval', 'approved'].includes(message.status)) return { message, crm: null };

    try {
      const fresh = await service.openForReview(message.crmMessageId, owner(request));

      return { message: fresh, crm: { reachable: true, readAt: clock() } };
    } catch (error) {
      if (!(error instanceof SenderError)) throw error;

      const problem = error.code === 'crm_unreachable' ? 'unreachable' : error.code === 'not_found' ? 'missing' : 'invalid';
      const text =
        problem === 'unreachable'
          ? 'Could not reach Knitting. Nothing can be approved or sent until it can be read.'
          : problem === 'missing'
            ? 'The draft was not found in Knitting.'
            : error.message;

      return { message: await service.getMessage(message.id), crm: { reachable: false, problem, text } };
    }
  };

  const withdrawnText = 'Your approval was withdrawn because the attachment changed. Open the file to check it, then approve again.';

  const noticeText = (
    key: string | undefined,
    reason: string | undefined,
    m: MessageRecord,
    monthKey: string,
    problem?: AttachmentProblem,
  ): string | null => {
    switch (key) {
      case 'attachment_added':
        return `Attached ${m.attachment?.filename ?? 'the file'}. Open it to check it, then approve this version.`;
      case 'attachment_replaced':
        return `Attachment replaced with ${m.attachment?.filename ?? 'the new file'}. Open it to check it, then approve this version.`;
      case 'attachment_removed':
        return 'Attachment removed. This email will be sent without a file.';
      case 'attachment_added_withdrawn':
        return `Attached ${m.attachment?.filename ?? 'the file'}. ${withdrawnText}`;
      case 'attachment_replaced_withdrawn':
        return `Attachment replaced with ${m.attachment?.filename ?? 'the new file'}. ${withdrawnText}`;
      case 'attachment_removed_withdrawn':
        return `Attachment removed. ${withdrawnText.replace(' Open the file to check it, then approve again.', ' Approve again to send it without a file.')}`;
      case 'attachment_refused':
        return `Not attached. ${attachmentProblemText(problem ?? 'not_pdf')}`;
      case 'approved':
        return `Approved version ${m.draftVersion}. Press Send approved email when you are ready.`;
      case 'approve_changed':
        return 'The draft changed while you were reading. Nothing was approved. Read the new version below.';
      case 'approve_invalid':
        return 'Add a subject and body in Knitting first. Nothing was approved.';
      case 'approve_address':
        return `${recordAddressProblemText(m) ?? 'The address could not be shown to be checked.'} Nothing was approved.`;
      case 'approve_outcome':
        return `${recipientOutcomeNote(m) ?? 'An opt-out or bounce is recorded for this recipient in Knitting.'} Nothing was approved.`;
      case 'approve_unreachable':
        return 'Could not reach Knitting, so the draft and its address could not be checked again. Nothing was approved.';
      case 'changed':
        return 'The draft changed while you were reading. Nothing was changed.';
      case 'rejected':
        return 'Draft rejected. It will not be sent.';
      case 'cancelled':
        return 'Email cancelled. It will not be sent.';
      case 'sent':
        return service.testMode
          ? `Accepted by the fake Gmail at ${istTime(m.sentAt ?? clock())} IST. No real email left this computer.`
          : `Sent. Gmail accepted it at ${istTime(m.sentAt ?? clock())} IST.`;
      case 'failed':
        return `Not sent. Gmail refused it: ${m.resultDetail ?? m.resultCode ?? 'no reason given'}. It does not count against your limit.`;
      case 'content_changed':
        return 'Not sent. The draft changed in Knitting after you approved it, so your approval was withdrawn. Read the new version and approve again.';
      case 'contact_not_valid':
        return `Not sent. ${recordAddressProblemText(m) ?? 'The address can no longer be sent to.'} Your approval was withdrawn: fix it in Knitting, then approve again.`;
      case 'recipient_outcome':
        return `Not sent. ${recipientOutcomeNote(m) ?? 'An opt-out or bounce is recorded for this recipient in Knitting.'} Your approval was withdrawn.`;
      case 'already_sent':
        return 'This email was already sent or is being sent. Nothing was sent twice.';
      case 'blocked':
        return `Not sent: ${blockerText((reason ?? 'not_approved') as BlockReason, { verification: m.contactVerification, monthKey })} Your approval is kept.`;
      case 'resolved_sent':
        return 'Marked as sent.';
      case 'resolved_failed':
        return `Marked as not sent. One place in ${monthLabel(monthKey).split(' ')[0]}'s limit is free again.`;
      case 'replied':
        return 'Reply recorded.';
      case 'bounced':
        return 'Bounce recorded.';
      default:
        return null;
    }
  };

  const BLOCK_REASONS = new Set<string>([
    'kill_switch', 'not_approved', 'approval_changed', 'suppressed', 'monthly_cap', 'daily_limit',
    'crm_unreachable', 'draft_missing', 'gmail_not_ready', 'key_reused', 'attachment_mismatch',
  ]);

  app.get<{ Params: Params; Querystring: { notice?: string; reason?: string } }>('/messages/:id', async (request, reply) => {
    const { message, crm } = await refresh(request, await service.getMessage(request.params.id));
    const data = await loadReviewData(ctx, message, crm);
    const reason = BLOCK_REASONS.has(request.query.reason ?? '') ? request.query.reason : undefined;
    const problem = ATTACHMENT_PROBLEMS.find((p) => p === request.query.reason);
    const s = await shell(request, message.personName ?? message.toAddress, 'approvals', [
      { label: 'Approvals', href: '/' },
      { label: message.personName ?? message.toAddress },
    ]);

    // The picker is offered only where a file can still be changed, so the folder is not read otherwise.
    const resume =
      settings.resumeFolder && ['draft', 'pending_approval', 'approved'].includes(message.status) ? await listResumeFolder(settings.resumeFolder) : null;

    return sendHtml(
      reply,
      reviewPage(reviewModel(ctx, s, data, noticeText(request.query.notice, reason, message, data.quota.monthKey, problem), resume)),
    );
  });

  // ------------------------------------------------------------------ attachment (blueprint 11.2, 11.3)

  // The owner attaches (or replaces) one PDF. Session, Origin, CSRF and the frame guard apply as to every change.
  app.post<{ Params: Params }>('/messages/:id/attachment', { bodyLimit: ATTACHMENT_BODY_LIMIT }, async (request, reply) => {
    const id = request.params.id;
    const file = request.upload?.field === 'file' ? request.upload : null;

    try {
      const change = await service.attachFile(id, { filename: file?.filename ?? '', content: file?.content ?? Buffer.alloc(0) }, owner(request), {
        contentHash: formValue(request.form, 'contentHash'),
      });
      syncSoon();

      return redirect(reply, back(id, `attachment_${change.action}${change.withdrawn ? '_withdrawn' : ''}`));
    } catch (error) {
      if (error instanceof AttachmentRefused) return redirect(reply, back(id, 'attachment_refused', `&reason=${error.problem}`));
      if (error instanceof SenderError && error.code === 'hash_mismatch') return redirect(reply, back(id, 'changed'));
      if (error instanceof SenderError && error.code === 'invalid_state') return redirect(reply, back(id));
      throw error;
    }
  });

  // The owner picks one file by name from RESUME_FOLDER. The same checks, storage and content hash as an upload.
  app.post<{ Params: Params }>('/messages/:id/attachment/from-folder', async (request, reply) => {
    const id = request.params.id;

    if (!settings.resumeFolder) return reply.code(404).type('text/plain').send('Not found.');

    try {
      const file = await readResumeFile(settings.resumeFolder, formValue(request.form, 'name'));
      const change = await service.attachFile(id, file, owner(request), { contentHash: formValue(request.form, 'contentHash') });
      syncSoon();

      return redirect(reply, back(id, `attachment_${change.action}${change.withdrawn ? '_withdrawn' : ''}`));
    } catch (error) {
      if (error instanceof AttachmentRefused) return redirect(reply, back(id, 'attachment_refused', `&reason=${error.problem}`));
      if (error instanceof SenderError && error.code === 'hash_mismatch') return redirect(reply, back(id, 'changed'));
      if (error instanceof SenderError && error.code === 'invalid_state') return redirect(reply, back(id));
      throw error;
    }
  });

  app.post<{ Params: Params }>('/messages/:id/attachment/remove', async (request, reply) => {
    const id = request.params.id;

    try {
      const change = await service.removeAttachment(id, owner(request), { contentHash: formValue(request.form, 'contentHash') });
      syncSoon();

      return redirect(reply, change.action ? back(id, `attachment_removed${change.withdrawn ? '_withdrawn' : ''}`) : back(id));
    } catch (error) {
      if (error instanceof SenderError && error.code === 'hash_mismatch') return redirect(reply, back(id, 'changed'));
      if (error instanceof SenderError && error.code === 'invalid_state') return redirect(reply, back(id));
      throw error;
    }
  });

  // Opens the stored PDF for the signed-in owner. Changes nothing. Never sniffed, no scripts, framed only
  // as the page itself would be (the frame's own navigation inside the CRM page).
  // `?download=1` saves it instead, for a browser that will not show a PDF under these headers.
  app.get<{ Params: Params; Querystring: { download?: string } }>('/messages/:id/attachment', async (request, reply) => {
    const file = await service.attachmentContent(request.params.id);
    const disposition = request.query.download === '1' ? 'attachment' : 'inline';

    if (!file) return sendHtml(reply, notFoundPage(await shell(request, 'Not found', 'approvals', [{ label: 'Approvals', href: '/' }])), 404);
    if (!isSafePdfName(file.filename)) throw new Error('stored attachment name is not safe');

    return reply
      .header(
        'content-security-policy',
        `default-src 'none'; object-src 'self'; frame-ancestors ${request.framed ? settings.frameAncestor! : "'none'"}; base-uri 'none'; form-action 'none'`,
      )
      .header('content-disposition', `${disposition}; filename="${file.filename}"`)
      .type('application/pdf')
      .send(file.content);
  });

  const back = (id: string, notice?: string, extra = '') => `/messages/${id}${notice ? `?notice=${notice}${extra}` : ''}#result`;

  app.post<{ Params: Params }>('/messages/:id/approve', async (request, reply) => {
    const id = request.params.id;

    try {
      await service.approve(id, formValue(request.form, 'contentHash'), owner(request));
      syncSoon();

      return redirect(reply, back(id, 'approved'));
    } catch (error) {
      if (error instanceof SenderError && error.code === 'hash_mismatch') return redirect(reply, back(id, 'approve_changed'));
      if (error instanceof SenderError && error.code === 'invalid_draft') return redirect(reply, back(id, 'approve_invalid'));
      if (error instanceof SenderError && error.code === 'address_not_proven') return redirect(reply, back(id, 'approve_address'));
      if (error instanceof SenderError && error.code === 'recipient_outcome') return redirect(reply, back(id, 'approve_outcome'));
      if (error instanceof SenderError && error.code === 'crm_unreachable') return redirect(reply, back(id, 'approve_unreachable'));
      if (error instanceof SenderError && error.code === 'invalid_state') return redirect(reply, back(id));
      throw error;
    }
  });

  app.post<{ Params: Params }>('/messages/:id/reject', async (request, reply) => {
    const id = request.params.id;

    try {
      await service.reject(id, owner(request), { contentHash: formValue(request.form, 'contentHash'), reason: formValue(request.form, 'reason') });
      syncSoon();

      return redirect(reply, back(id, 'rejected'));
    } catch (error) {
      if (error instanceof SenderError && error.code === 'hash_mismatch') return redirect(reply, back(id, 'changed'));
      throw error;
    }
  });

  app.get<{ Params: Params }>('/messages/:id/cancel', async (request, reply) => {
    const message = await service.getMessage(request.params.id);

    return sendHtml(
      reply,
      confirmPage({
        shell: await shell(request, 'Cancel this email?', 'approvals', [{ label: 'Approvals', href: '/' }, { label: 'Cancel' }]),
        title: 'Cancel this email?',
        text: 'It will not be sent. This cannot be undone.',
        action: `/messages/${message.id}/cancel`,
        hidden: { contentHash: message.contentHash },
        submitLabel: 'Cancel email',
        submitTone: 'danger',
        backHref: `/messages/${message.id}`,
        backLabel: 'Keep it',
        backFirst: true,
      }),
    );
  });

  app.post<{ Params: Params }>('/messages/:id/cancel', async (request, reply) => {
    const id = request.params.id;

    try {
      await service.cancel(id, owner(request), { contentHash: formValue(request.form, 'contentHash') });
      syncSoon();

      return redirect(reply, back(id, 'cancelled'));
    } catch (error) {
      if (error instanceof SenderError && error.code === 'hash_mismatch') return redirect(reply, back(id, 'changed'));
      throw error;
    }
  });

  // DESIGN_SPEC 1.6: separate confirmation page; the server checks everything again on POST.
  app.get<{ Params: Params }>('/messages/:id/send', async (request, reply) => {
    const before = await service.getMessage(request.params.id);

    if (before.status !== 'approved') return redirect(reply, `/messages/${before.id}`);

    const { message, crm } = await refresh(request, before);
    const data = await loadReviewData(ctx, message, crm);
    const { blockers, warnings } = buildChecks(ctx, data);
    const approval = await service.activeApproval(message.id);
    const changed = message.status !== 'approved' ? blockerText('content_changed') : null;
    const used = data.quota.accepted + data.quota.reserved;

    return sendHtml(
      reply,
      sendConfirmPage({
        shell: await shell(request, 'Send this email?', 'approvals', [{ label: 'Approvals', href: '/' }, { label: 'Send' }]),
        id: message.id,
        to: message.toAddress,
        verification: message.contactVerification,
        from: service.testMode ? `${message.fromAddress} (test mode)` : message.fromAddress,
        subject: message.subject,
        body: message.body,
        evidence: message.evidence,
        monthLabel: monthLabel(data.quota.monthKey),
        usedAfter: used + 1,
        leftAfter: Math.max(0, data.quota.remaining - 1),
        todayAfter: data.quota.todayUsed + 1,
        pace: data.quota.dailyLimit,
        warnings,
        blocker: changed ?? blockers[0] ?? (approval ? null : blockerText('not_approved')),
        approvalId: approval?.id ?? '',
        contentHash: approval?.contentHash ?? '',
        idempotencyKey: randomUUID(),
        attachment: attachmentView(message),
      }),
    );
  });

  app.post<{ Params: Params }>('/messages/:id/send', async (request, reply) => {
    const id = request.params.id;
    const form = request.form;
    const approvalId = formValue(form, 'approvalId');

    if (!UUID.test(approvalId)) return redirect(reply, back(id, 'blocked', '&reason=approval_changed'));

    const outcome = await service.send(id, formValue(form, 'idempotencyKey'), owner(request), {
      approvalId,
      contentHash: formValue(form, 'contentHash'),
    });
    syncSoon();

    switch (outcome.result) {
      case 'sent':
        return redirect(reply, back(id, 'sent'));
      case 'failed':
        return redirect(reply, back(id, 'failed'));
      case 'unknown':
        return redirect(reply, back(id));
      case 'duplicate':
        return redirect(reply, back(id, 'already_sent'));
      case 'blocked': {
        if (outcome.reason === 'content_changed' || outcome.reason === 'contact_not_valid' || outcome.reason === 'recipient_outcome') {
          return redirect(reply, back(id, outcome.reason));
        }

        if (outcome.reason === 'not_approved') {
          const now = await service.getMessage(id);

          if (['sending', 'sent', 'unknown', 'bounced', 'replied'].includes(now.status)) return redirect(reply, back(id, 'already_sent'));
        }

        return redirect(reply, back(id, 'blocked', `&reason=${outcome.reason}`));
      }
    }
  });

  app.get<{ Params: Params; Querystring: { outcome?: string } }>('/messages/:id/resolve', async (request, reply) => {
    const message = await service.getMessage(request.params.id);

    const sent = request.query.outcome === 'sent';

    if (message.status !== 'unknown') return redirect(reply, `/messages/${message.id}`);
    // Gmail accepted it (its message id is stored): "It was not sent" is never offered.
    if (!sent && message.gmailMessageId) return redirect(reply, `/messages/${message.id}`);

    const month = monthLabel((await service.reservationFor(message.id))?.monthKey ?? (await service.quotaSummary()).monthKey).split(' ')[0];

    return sendHtml(
      reply,
      confirmPage({
        shell: await shell(request, sent ? 'Mark as sent?' : 'Mark as not sent?', 'approvals', [{ label: 'Approvals', href: '/' }, { label: 'Resolve' }]),
        title: sent ? 'Mark as sent?' : 'Mark as not sent?',
        text: sent
          ? `This records that Gmail sent this email to ${message.toAddress}. It stays counted in ${month}'s limit and moves to Sent.`
          : `Only do this if the email is not in your Sent folder. It frees one place in ${month}'s limit. The message is marked failed and cannot be sent again from here.`,
        action: `/messages/${message.id}/resolve`,
        hidden: { outcome: sent ? 'sent' : 'failed', contentHash: message.contentHash },
        submitLabel: sent ? 'Mark as sent' : 'Mark as not sent',
        submitTone: sent ? 'outline' : 'danger',
        backHref: `/messages/${message.id}`,
        backLabel: 'Back',
        fields: sent
          ? html`<div class="field"><label for="note">Gmail message link (optional)</label>
              <input id="note" name="note" type="url" maxlength="500" placeholder="https://mail.google.com/mail/u/0/#sent/…"></div>`
          : undefined,
      }),
    );
  });

  app.post<{ Params: Params }>('/messages/:id/resolve', async (request, reply) => {
    const id = request.params.id;
    const outcome = formValue(request.form, 'outcome');

    if (outcome !== 'sent' && outcome !== 'failed') throw new SenderError('invalid_input', 'Choose sent or not sent.');

    await service.resolveUnknown(id, outcome, owner(request), { note: formValue(request.form, 'note') });
    syncSoon();

    return redirect(reply, back(id, outcome === 'sent' ? 'resolved_sent' : 'resolved_failed'));
  });

  app.get<{ Params: Params; Querystring: { kind?: string } }>('/messages/:id/outcome', async (request, reply) => {
    const message = await service.getMessage(request.params.id);
    const bounced = request.query.kind === 'bounced';
    const today = istDate(clock());
    const isoToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(clock());

    return sendHtml(
      reply,
      confirmPage({
        shell: await shell(request, bounced ? 'Record a bounce?' : 'Record a reply?', 'approvals', [{ label: 'Approvals', href: '/' }, { label: today }]),
        title: bounced ? 'Record a bounce?' : 'Record a reply?',
        text: bounced ? 'This marks the email as bounced.' : 'Record the details of the reply on the pipeline entry in Knitting.',
        action: `/messages/${message.id}/outcome`,
        hidden: { kind: bounced ? 'bounced' : 'replied' },
        submitLabel: bounced ? 'Record bounce' : 'Record reply',
        submitTone: 'outline',
        backHref: `/messages/${message.id}`,
        backLabel: 'Back',
        fields: html`<div class="field"><label for="on">${bounced ? 'Date' : 'Date received'}</label>
          <input id="on" name="on" type="date" value="${isoToday}"></div>
          ${bounced ? html`<div class="field"><label><input type="checkbox" name="suppress" checked> Add ${message.toAddress} to the suppression list</label></div>` : ''}`,
      }),
    );
  });

  app.post<{ Params: Params }>('/messages/:id/outcome', async (request, reply) => {
    const id = request.params.id;
    const kind = formValue(request.form, 'kind');

    if (kind !== 'bounced' && kind !== 'replied') throw new SenderError('invalid_input', 'Choose reply or bounce.');

    await service.recordOutcome(id, kind, owner(request), { suppress: request.form.suppress === 'on', on: formValue(request.form, 'on') });
    syncSoon();

    return redirect(reply, back(id, kind));
  });

  // ------------------------------------------------------------------ sending controls

  const controlsModel = async (request: FastifyRequest, extra: Partial<ControlsModel> = {}): Promise<ControlsModel> => {
    const [s, settingsNow, quota] = await Promise.all([
      shell(request, 'Sending controls', 'controls', [{ label: 'Sending controls' }]),
      service.settings(),
      service.quotaSummary(),
    ]);
    const connected = settings.oauth ? await settings.oauth.store.connectedAt() : null;

    return {
      shell: s,
      notice: null,
      sendingEnabled: settingsNow.sendingEnabled,
      sendingSince: settingsNow.sendingChangedAt ? istDateTime(settingsNow.sendingChangedAt) : null,
      monthLabel: monthLabel(quota.monthKey),
      used: quota.accepted,
      waiting: quota.reserved,
      left: quota.remaining,
      resets: nextMonthStart(quota.monthKey),
      dailyLimit: settingsNow.dailyLimit,
      dailyMax: DAILY_LIMIT_MAX,
      todayUsed: quota.todayUsed,
      dailyInput: String(settingsNow.dailyLimit),
      dailyError: null,
      gmail: service.testMode
        ? { mode: 'fake' }
        : {
            mode: 'google',
            connected: connected ? { email: connected.email, since: istDate(connected.connectedAt) } : null,
            canConnect: Boolean(settings.oauth),
            error: null,
          },
      ...extra,
    };
  };

  const CONTROL_NOTICES: Record<string, string> = {
    sending_on: 'Sending is on. Approved emails can be sent when you press Send.',
    sending_off: 'Sending is off. Nothing can be sent until you turn it on.',
    daily_saved: 'Daily limit saved.',
    gmail_connected: 'Gmail connected with send-only permission.',
    gmail_disconnected: 'Gmail disconnected. Nothing can be sent until you connect again.',
    gmail_cancelled: 'Gmail was not connected. Google sign-in was cancelled or refused.',
  };

  app.get<{ Querystring: { notice?: string } }>('/controls', async (request, reply) =>
    sendHtml(reply, controlsPage(await controlsModel(request, { notice: CONTROL_NOTICES[request.query.notice ?? ''] ?? null }))),
  );

  app.get('/controls/sending-on', async (request, reply) =>
    sendHtml(
      reply,
      confirmPage({
        shell: await shell(request, 'Turn sending on?', 'controls', [{ label: 'Sending controls', href: '/controls' }, { label: 'Turn on' }]),
        title: 'Turn sending on?',
        text: 'Approved emails can then be sent when you press Send. Nothing is ever sent automatically.',
        action: '/controls/sending',
        hidden: { enabled: 'true' },
        submitLabel: 'Turn on',
        submitTone: 'accent',
        backHref: '/controls',
        backLabel: 'Back',
        arm: true,
      }),
    ),
  );

  app.post('/controls/sending', async (request, reply) => {
    const enabled = formValue(request.form, 'enabled') === 'true';
    await service.setSendingEnabled(enabled, owner(request));

    return redirect(reply, `/controls?notice=${enabled ? 'sending_on' : 'sending_off'}`);
  });

  app.post('/controls/daily-limit', async (request, reply) => {
    const input = formValue(request.form, 'limit').trim();

    try {
      await service.setDailyLimit(/^\d{1,3}$/.test(input) ? Number(input) : Number.NaN, owner(request));
    } catch (error) {
      if (error instanceof SenderError && error.code === 'invalid_input') {
        return sendHtml(reply, controlsPage(await controlsModel(request, { dailyInput: input, dailyError: error.message })), 400);
      }

      throw error;
    }

    return redirect(reply, '/controls?notice=daily_saved');
  });

  app.post('/controls/gmail/connect', async (request, reply) => {
    if (!settings.oauth) throw new SenderError('invalid_state', 'The Google OAuth client is not configured (see OWNER_TASKS.md).');

    const state = randomToken();
    await setOAuthState(db, request.session!.tokenHash, state, new Date(clock().getTime() + 10 * 60_000));

    return redirect(reply, buildAuthUrl(settings.oauth.config, state));
  });

  // Google's redirect back is a cross-site navigation, so the SameSite=Strict cookie is not sent.
  // This public page changes nothing; its same-origin hop to /oauth/google/finish carries the cookie.
  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>('/oauth/google/callback', async (request, reply) => {
    // Google never shows this inside a frame; a framed load is the CRM page's (review finding M2).
    if (isFramedRequest(request.headers)) return redirect(reply, '/embed');

    const code = request.query.code ?? '';
    const state = request.query.state ?? '';

    if (request.query.error || !/^[\w./-]{1,2048}$/.test(code) || !/^[A-Za-z0-9_-]{1,100}$/.test(state)) {
      return redirect(reply, '/controls?notice=gmail_cancelled');
    }

    return sendHtml(reply, finishingPage(`/oauth/google/finish?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`));
  });

  app.get<{ Querystring: { code?: string; state?: string } }>('/oauth/google/finish', async (request, reply) => {
    if (!settings.oauth) throw new SenderError('invalid_state', 'The Google OAuth client is not configured.');

    const session = request.session!;
    // Single use: cleared before the exchange, whatever happens next.
    await setOAuthState(db, session.tokenHash, null, null);

    try {
      const result = await completeOAuth(
        settings.oauth.config,
        { code: request.query.code ?? '', state: request.query.state ?? '', expectedState: session.oauthState, stateExpiresAt: session.oauthStateUntil },
        settings.oauth.fetch,
        clock(),
      );
      await settings.oauth.store.save(result);
      await service.recordEvent('owner', 'gmail.connected', { by: session.login, email: result.email });

      return redirect(reply, '/controls?notice=gmail_connected');
    } catch (error) {
      logger.warn('gmail connect failed', { error: (error as Error).message });
      const model = await controlsModel(request);

      if (model.gmail.mode === 'google') model.gmail.error = `Gmail was not connected: ${(error as Error).message}`;

      return sendHtml(reply, controlsPage(model), 400);
    }
  });

  app.get('/controls/gmail/disconnect', async (request, reply) =>
    sendHtml(
      reply,
      confirmPage({
        shell: await shell(request, 'Disconnect Gmail?', 'controls', [{ label: 'Sending controls', href: '/controls' }, { label: 'Disconnect' }]),
        title: 'Disconnect Gmail?',
        text: 'Nothing can be sent until you connect again.',
        action: '/controls/gmail/disconnect',
        hidden: {},
        submitLabel: 'Disconnect Gmail',
        submitTone: 'danger',
        backHref: '/controls',
        backLabel: 'Back',
        backFirst: true,
      }),
    ),
  );

  app.post('/controls/gmail/disconnect', async (request, reply) => {
    if (settings.oauth) {
      const credential = await settings.oauth.store.load().catch(() => null);
      await settings.oauth.store.remove();
      if (credential) await revokeToken(credential.refreshToken, settings.oauth.fetch);
      await service.recordEvent('owner', 'gmail.disconnected', { by: owner(request) });
    }

    return redirect(reply, '/controls?notice=gmail_disconnected');
  });

  // ------------------------------------------------------------------ suppression list

  const suppressionModel = async (request: FastifyRequest, notice: string | null, error: string | null) => ({
    shell: await shell(request, 'Suppression list', 'suppression', [{ label: 'Suppression list' }]),
    notice,
    error,
    rows: (await service.listSuppression()).map((row) => ({ email: row.email, reason: row.reason, added: istDate(row.createdAt), source: row.source })),
  });

  const SUPPRESSION_NOTICES: Record<string, string> = {
    added: 'Address added to the suppression list.',
    removed: 'Address removed from the suppression list.',
    not_listed: 'That address was not on the suppression list. Nothing was removed.',
  };

  app.get<{ Querystring: { notice?: string } }>('/suppression', async (request, reply) => {
    const notice = SUPPRESSION_NOTICES[request.query.notice ?? ''] ?? null;

    return sendHtml(reply, suppressionPage(await suppressionModel(request, notice, null)));
  });

  app.post('/suppression', async (request, reply) => {
    try {
      await service.addSuppression(formValue(request.form, 'email'), formValue(request.form, 'reason') as SuppressionReason, owner(request), formValue(request.form, 'note'));
    } catch (error) {
      if (error instanceof SenderError && error.code === 'invalid_input') {
        return sendHtml(reply, suppressionPage(await suppressionModel(request, null, error.message)), 400);
      }

      throw error;
    }

    return redirect(reply, '/suppression?notice=added');
  });

  // Shows the entry as listed (the link may carry a +tag or dotted Gmail variant) and posts that address.
  app.get<{ Querystring: { email?: string } }>('/suppression/remove', async (request, reply) => {
    const asked = (request.query.email ?? '').trim().slice(0, 320);
    const crumbs = [{ label: 'Suppression list', href: '/suppression' }, { label: 'Remove' }];
    const entry = asked ? await service.suppressionFor(asked) : null;

    if (!entry) {
      return sendHtml(
        reply,
        messagePage(await shell(request, 'Not on the list', 'suppression', crumbs), 'Not on the list', `${asked || 'That address'} is not on the suppression list.`, [
          { href: '/suppression', label: 'Back to the suppression list' },
        ]),
        404,
      );
    }

    const variant = asked.toLowerCase() === entry.email ? '' : ` You opened this for ${asked}; it is covered by this entry (+tags and Gmail dots are ignored).`;

    return sendHtml(
      reply,
      confirmPage({
        shell: await shell(request, 'Remove from list?', 'suppression', crumbs),
        title: `Remove ${entry.email} from the suppression list?`,
        text: `Listed as ${entry.email} · Reason: ${SUPPRESSION_WORDS[entry.reason] ?? entry.reason} · Added ${istDate(entry.createdAt)}${entry.source === 'owner' ? ' by you' : ` (${entry.source})`}.${variant} Emails to this address become possible again after approval.`,
        action: '/suppression/remove',
        hidden: { email: entry.email },
        submitLabel: 'Remove from list',
        submitTone: 'danger',
        backHref: '/suppression',
        backLabel: 'Back',
        backFirst: true,
        fields: html`<div class="field"><label for="why">Reason for removing</label><input id="why" name="why" type="text" required maxlength="500"></div>`,
      }),
    );
  });

  app.post('/suppression/remove', async (request, reply) => {
    const removed = await service.removeSuppression(formValue(request.form, 'email'), owner(request), formValue(request.form, 'why'));

    return redirect(reply, `/suppression?notice=${removed ? 'removed' : 'not_listed'}`);
  });

  return app;
};
