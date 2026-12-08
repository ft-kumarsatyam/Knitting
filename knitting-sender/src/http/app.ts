import { randomBytes, randomUUID } from 'node:crypto';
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
import type { Clock } from '../core/clock.ts';
import { SenderError } from '../core/errors.ts';
import type { Logger } from '../core/logger.ts';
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
import { badHostPage, databaseErrorPage, finishingPage, forbiddenPage, loginPage, messagePage, notFoundPage, openingPage } from '../web/views/simple.ts';
import { appendCookie, formValue, parseCookies, safeNext, sameOrigin, SECURITY_HEADERS, serializeCookie } from './security.ts';
import {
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
  }
}

export type AppSettings = {
  /** Host header allow-list, e.g. ["127.0.0.1:3100"]. */
  allowedHosts: string[];
  cookieSecure: boolean;
  crmPublicUrl: string;
  fakeOutboxPath: string;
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

const CSS = readFileSync(resolve(import.meta.dirname, '../web/static/knitting-sender.css'), 'utf8');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CRM_ID = /^[A-Za-z0-9-]{1,100}$/;
// Browsers fetch icons and robots.txt on their own, with no session. Keeping them
// public (and cookie-free) stops them redirecting to /login (T1).
const BROWSER_PROBES = ['/favicon.ico', '/apple-touch-icon.png', '/apple-touch-icon-precomposed.png'];
const PUBLIC_PATHS = new Set(['/login', '/open', '/oauth/google/callback', '/static/knitting-sender.css', '/healthz', '/robots.txt', ...BROWSER_PROBES]);
/** A login form token as randomToken() makes it (32 random bytes, base64url). */
const LOGIN_TOKEN = /^[A-Za-z0-9_-]{43}$/;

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

  // Form posts only. JSON and anything else get 415.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => {
    try {
      done(null, Object.fromEntries(new URLSearchParams(String(body))));
    } catch (error) {
      done(error as Error, undefined);
    }
  });

  const sendHtml = (reply: FastifyReply, body: string, status = 200) =>
    reply.code(status).type('text/html; charset=utf-8').send(body);
  const redirect = (reply: FastifyReply, location: string) => reply.code(303).header('location', location).send();
  const shell = (request: FastifyRequest, title: string, current: 'approvals' | 'controls' | 'suppression' | null, crumbs: { label: string; href?: string }[]) =>
    shellFor(ctx, request.session!.csrfToken, title, current, crumbs);
  const owner = (request: FastifyRequest) => request.session!.login;
  const syncSoon = () => {
    service.syncCrm().catch((error: Error) => logger.warn('crm write-back failed', { error: error.message }));
  };

  app.addHook('onRequest', async (request, reply) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) reply.header(name, value);

    if (!settings.allowedHosts.includes(String(request.headers.host ?? ''))) {
      return reply.code(400).type('text/plain; charset=utf-8').send(badHostPage());
    }

    if (request.method === 'POST' && !sameOrigin(request, allowedOrigins)) {
      return sendHtml(reply, forbiddenPage(), 403);
    }

    const path = request.url.split('?')[0]!;

    if (PUBLIC_PATHS.has(path)) return;

    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE];
    request.session = await loadSession(db, token, clock);

    if (!request.session) {
      if (request.method === 'GET') {
        return redirect(reply, `/login?next=${encodeURIComponent(safeNext(request.url))}${token ? '&ended=1' : ''}`);
      }

      return redirect(reply, '/login?ended=1');
    }
  });

  // CSRF: every POST except sign-in carries the session's token.
  app.addHook('preHandler', async (request, reply) => {
    request.form = (request.body as Record<string, string> | undefined) ?? {};

    if (request.method !== 'POST' || request.url === '/login') return;

    const token = formValue(request.form, 'csrf');

    if (!request.session || !token || !safeEqual(token, request.session.csrfToken)) {
      return sendHtml(reply, forbiddenPage(), 403);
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
    if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode).type('text/plain').send('Bad request.');

    const reference = randomBytes(4).toString('hex');
    logger.error('request failed', { reference, path: request.url.split('?')[0], error: error.message });

    return sendHtml(reply, databaseErrorPage(reference), 500);
  });

  // ------------------------------------------------------------------ public

  app.get('/static/knitting-sender.css', async (_request, reply) => reply.type('text/css; charset=utf-8').send(CSS));
  app.get('/healthz', async (_request, reply) => reply.type('text/plain').send('ok'));
  app.get('/robots.txt', async (_request, reply) => reply.type('text/plain; charset=utf-8').send('User-agent: *\nDisallow: /\n'));

  for (const path of BROWSER_PROBES) {
    app.get(path, async (_request, reply) => reply.code(204).header('cache-control', 'public, max-age=86400').send());
  }

  app.get<{ Querystring: { crm?: string } }>('/open', async (request, reply) => {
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

  app.get<{ Querystring: { next?: string; ended?: string } }>('/login', async (request, reply) =>
    renderLogin(request, reply, safeNext(request.query.next), { sessionEnded: request.query.ended === '1' }),
  );

  app.post('/login', async (request, reply) => {
    const form = request.form;
    const next = safeNext(form.next);
    const cookieToken = parseCookies(request.headers.cookie)[LOGIN_COOKIE] ?? '';
    const formToken = formValue(form, 'login_csrf');

    if (!cookieToken || !formToken || !safeEqual(cookieToken, formToken)) return sendHtml(reply, forbiddenPage(), 403);

    // Counted now, before any await and before the slow hash, so parallel attempts cannot slip past the limit.
    const attempt = app.loginLimiter.begin();

    if (!attempt.ok) return renderLogin(request, reply, next, { error: 'locked', lockedMinutes: attempt.lockedMinutes }, 429);

    const account = await getOwner(db);

    if (!account) return renderLogin(request, reply, next, { error: 'no_owner' }, 503);

    if (!(await verifyPassword(formValue(form, 'password'), account.passwordHash))) {
      await service.recordEvent('owner', 'session.sign_in_failed');

      return renderLogin(request, reply, next, { error: 'wrong' }, 401);
    }

    app.loginLimiter.succeeded();
    const session = await createSession(db, account.login, clock);
    appendCookie(reply, serializeCookie(SESSION_COOKIE, session.token, { maxAgeSeconds: session.maxAgeSeconds, secure: settings.cookieSecure }));
    appendCookie(reply, serializeCookie(LOGIN_COOKIE, '', { maxAgeSeconds: 0, secure: settings.cookieSecure }));
    await service.recordEvent('owner', 'session.signed_in', { by: account.login });

    return redirect(reply, next);
  });

  app.post('/logout', async (request, reply) => {
    await destroySession(db, request.session!.tokenHash);
    appendCookie(reply, serializeCookie(SESSION_COOKIE, '', { maxAgeSeconds: 0, secure: settings.cookieSecure }));

    return redirect(reply, '/login');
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

  const noticeText = (key: string | undefined, reason: string | undefined, m: MessageRecord, monthKey: string): string | null => {
    switch (key) {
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
    'crm_unreachable', 'draft_missing', 'gmail_not_ready', 'key_reused',
  ]);

  app.get<{ Params: Params; Querystring: { notice?: string; reason?: string } }>('/messages/:id', async (request, reply) => {
    const { message, crm } = await refresh(request, await service.getMessage(request.params.id));
    const data = await loadReviewData(ctx, message, crm);
    const reason = BLOCK_REASONS.has(request.query.reason ?? '') ? request.query.reason : undefined;
    const s = await shell(request, message.personName ?? message.toAddress, 'approvals', [
      { label: 'Approvals', href: '/' },
      { label: message.personName ?? message.toAddress },
    ]);

    return sendHtml(reply, reviewPage(reviewModel(ctx, s, data, noticeText(request.query.notice, reason, message, data.quota.monthKey))));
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
