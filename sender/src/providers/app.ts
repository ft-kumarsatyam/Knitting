// HTTP only. Two callers: the owner (password, session, forms) and the CRM app
// (service token, one JSON route that can ask for a capability and nothing else).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

import { verifyPassword } from '../auth/password.ts';
import { LoginLimiter } from '../auth/rate-limit.ts';
import { createSession, destroySession, getOwner, loadSession, randomToken, safeEqual, type Session } from '../auth/sessions.ts';
import type { Clock } from '../core/clock.ts';
import type { Logger } from '../core/logger.ts';
import type { SecretBox } from '../crypto/secret-box.ts';
import type { Db } from '../db/pool.ts';
import { appendCookie, parseCookies, sameOrigin, SECURITY_HEADERS, serializeCookie } from '../http/security.ts';
import { adapterFor } from './registry.ts';
import { invoke, InvokeError, monthReport, testProvider } from './router.ts';
import {
  audit, createProvider, getChoices, getProvider, InputError, listProviders, removeProvider, saveSettings, setChoice, setEnabled,
  updateProvider, type Provider, type ProviderForm,
} from './store.ts';
import { isCapability } from './types.ts';
import { addView, editView, homeView, loginView } from './views.ts';

declare module 'fastify' {
  interface FastifyRequest {
    providerSession: Session | null;
  }
}

// Cookies ignore ports, so these must not share a name with the sender's.
const SESSION = 'knitting_settings_session';
const LOGIN = 'knitting_settings_login';

const CSS =
  readFileSync(resolve(import.meta.dirname, '../web/static/knitting-sender.css'), 'utf8') +
  readFileSync(resolve(import.meta.dirname, 'settings.css'), 'utf8');

export type ProvidersAppDeps = {
  db: Db;
  box: SecretBox;
  clock: Clock;
  logger: Logger;
  serviceToken: string;
  allowedHosts: string[];
  cookieSecure: boolean;
  fetch?: typeof globalThis.fetch;
};

type Form = Record<string, string>;

const NOTICES: Record<string, string> = {
  added: 'Saved. Test the connection, then switch it on and choose it for a job below.',
  saved: 'Saved.',
  removed: 'Provider removed.',
  tested: 'Test finished.',
  enabled: 'Switched on.',
  disabled: 'Switched off.',
};

const formFrom = (body: Form): ProviderForm => ({
  name: body.name ?? '',
  paid: body.paid === 'yes',
  secret: body.secret ?? '',
  fields: Object.fromEntries(Object.entries(body).filter(([key]) => key.startsWith('f.')).map(([key, value]) => [key.slice(2), value])),
  monthlyCapInr: body.monthlyCapInr ?? '',
  monthlyCalls: body.monthlyCalls ?? '',
  monthlyFeeInr: body.monthlyFeeInr ?? '',
});

const storedForm = (provider: Provider): ProviderForm => ({
  name: provider.name,
  paid: provider.paid,
  secret: '',
  fields: provider.config,
  monthlyCapInr: provider.monthlyCapPaise === null ? '' : String(provider.monthlyCapPaise / 100),
  monthlyCalls: provider.monthlyCalls === null ? '' : String(provider.monthlyCalls),
  monthlyFeeInr: provider.monthlyFeePaise ? String(provider.monthlyFeePaise / 100) : '',
});

export const buildProvidersApp = async (deps: ProvidersAppDeps): Promise<FastifyInstance> => {
  const { db, box, clock, logger } = deps;
  const router = { db, box, clock, fetch: deps.fetch };
  const limiter = new LoginLimiter(clock);
  const origins = deps.allowedHosts.flatMap((host) => (deps.cookieSecure ? [`http://${host}`, `https://${host}`] : [`http://${host}`]));
  const app = Fastify({ logger: false, trustProxy: false, bodyLimit: 512 * 1024 });

  app.decorateRequest('providerSession', null);
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(String(body))));
  });

  const page = (reply: FastifyReply, body: string, status = 200) => reply.code(status).type('text/html; charset=utf-8').send(body);
  const redirect = (reply: FastifyReply, location: string) => reply.code(303).header('location', location).send();
  const cookie = (name: string, value: string, maxAgeSeconds: number) => serializeCookie(name, value, { maxAgeSeconds, secure: deps.cookieSecure });
  const formOf = (request: FastifyRequest): Form => (request.body ?? {}) as Form;

  /** Counted before the slow hash, with the same limit as signing in. */
  const passwordOk = async (password: string): Promise<boolean> => {
    if (!limiter.begin().ok) throw new InputError('Too many wrong passwords. Wait 15 minutes.');

    const owner = await getOwner(db);
    const ok = Boolean(owner && password && (await verifyPassword(password, owner.passwordHash)));

    if (ok) limiter.succeeded();

    return ok;
  };

  app.addHook('onRequest', async (request, reply) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) reply.header(name, value);

    if (!deps.allowedHosts.includes(String(request.headers.host ?? ''))) return reply.code(400).type('text/plain').send('Unknown host.');
  });

  app.addHook('preHandler', async (request, reply) => {
    const path = request.url.split('?')[0]!;

    if (path === '/healthz' || path === '/static/settings.css') return;

    if (path.startsWith('/v1/')) {
      // Server to server only: a browser sends Origin, the CRM's functions do not.
      const token = String(request.headers.authorization ?? '').replace(/^Bearer /, '');

      if (request.headers.origin || !safeEqual(token, deps.serviceToken)) return reply.code(401).send({ error: 'Not allowed.' });

      return;
    }

    if (request.method === 'POST' && !sameOrigin(request, origins)) return reply.code(403).type('text/plain').send('Not allowed.');
    if (path === '/login') return;

    request.providerSession = await loadSession(db, parseCookies(request.headers.cookie)[SESSION], clock);

    if (!request.providerSession) return redirect(reply, '/login');

    if (request.method === 'POST' && !safeEqual(formOf(request).csrf ?? '', request.providerSession.csrfToken)) {
      return reply.code(403).type('text/plain').send('Not allowed.');
    }
  });

  app.setErrorHandler(async (error: Error & { statusCode?: number }, request, reply) => {
    if (error.statusCode && error.statusCode < 500) return reply.code(error.statusCode).type('text/plain').send('Bad request.');

    logger.error('request failed', { path: request.url.split('?')[0], error: error.message });

    return reply.code(500).type('text/plain').send('Something went wrong. See the service log.');
  });

  app.get('/healthz', async (_request, reply) => reply.type('text/plain').send('ok'));
  app.get('/static/settings.css', async (_request, reply) => reply.type('text/css; charset=utf-8').send(CSS));

  // ---------------------------------------------------------------- the CRM app

  app.post('/v1/invoke', async (request, reply) => {
    const body = request.body as { capability?: unknown; input?: unknown } | undefined;

    if (!isCapability(body?.capability) || typeof body.input !== 'object' || body.input === null) {
      return reply.code(400).send({ error: 'Give a capability and its input.' });
    }

    try {
      return await invoke(router, body.capability, body.input);
    } catch (error) {
      if (!(error instanceof InvokeError)) throw error;

      const status = { not_configured: 409, cap_reached: 402, provider_failed: 502 }[error.code];

      return reply.code(status).send({ error: error.message, code: error.code, maybeCharged: error.maybeCharged });
    }
  });

  app.get('/v1/status', async () => {
    const [report, choices, providers] = await Promise.all([monthReport(db, clock()), getChoices(db), listProviders(db)]);
    const on = new Set(providers.filter((provider) => provider.enabled).map((provider) => provider.id));

    return {
      spentPaise: report.spentPaise,
      capPaise: report.settings.capPaise,
      alert: report.alert,
      ready: Object.entries(choices).filter(([, choice]) => on.has(choice!.primaryId ?? '') || on.has(choice!.fallbackId ?? '')).map(([capability]) => capability),
    };
  });

  // ---------------------------------------------------------------- the owner

  const loginPageWith = (request: FastifyRequest, reply: FastifyReply, error?: string, status = 200) => {
    const existing = parseCookies(request.headers.cookie)[LOGIN] ?? '';
    const token = /^[A-Za-z0-9_-]{43}$/.test(existing) ? existing : randomToken();
    appendCookie(reply, cookie(LOGIN, token, 3600));

    return page(reply, loginView(token, error), status);
  };

  app.get('/login', async (request, reply) => loginPageWith(request, reply));
  app.post('/login', async (request, reply) => {
    const form = formOf(request);
    const expected = parseCookies(request.headers.cookie)[LOGIN] ?? '';

    if (!expected || !safeEqual(form.csrf ?? '', expected)) return loginPageWith(request, reply, 'Try again.', 403);

    try {
      if (!(await passwordOk(form.password ?? ''))) {
        await audit(db, 'session.sign_in_failed');

        return loginPageWith(request, reply, 'Wrong password.', 401);
      }
    } catch (error) {
      if (error instanceof InputError) return loginPageWith(request, reply, error.message, 429);
      throw error;
    }

    const session = await createSession(db, (await getOwner(db))!.login, clock);
    appendCookie(reply, cookie(SESSION, session.token, session.maxAgeSeconds));

    return redirect(reply, '/');
  });
  app.post('/logout', async (request, reply) => {
    await destroySession(db, request.providerSession!.tokenHash);
    appendCookie(reply, cookie(SESSION, '', 0));

    return redirect(reply, '/login');
  });

  const home = async (request: FastifyRequest, reply: FastifyReply, message: { notice?: string; error?: string } = {}) => {
    const [providers, choices, report] = await Promise.all([listProviders(db), getChoices(db), monthReport(db, clock())]);

    return page(reply, homeView({ csrf: request.providerSession!.csrfToken, providers, choices, report, ...message }), message.error ? 400 : 200);
  };

  app.get<{ Querystring: { done?: string } }>('/', async (request, reply) => home(request, reply, { notice: NOTICES[request.query.done ?? ''] }));

  /** Runs a change; a mistake in the input is shown on the page it came from. */
  const change = async (work: () => Promise<string>, failed: (message: string) => unknown, reply: FastifyReply) => {
    try {
      return redirect(reply, await work());
    } catch (error) {
      if (error instanceof InputError) return failed(error.message);
      throw error;
    }
  };

  app.post('/settings', async (request, reply) => {
    const form = formOf(request);

    return change(
      async () => {
        await saveSettings(db, { capInr: form.capInr ?? '', alertPercent: form.alertPercent ?? '', inrPerUsd: form.inrPerUsd ?? '', taxPercent: form.taxPercent ?? '' });

        return '/?done=saved';
      },
      (error) => home(request, reply, { error }),
      reply,
    );
  });

  app.post('/choices', async (request, reply) => {
    const form = formOf(request);

    return change(
      async () => {
        if (!isCapability(form.capability)) throw new InputError('Unknown job.');
        await setChoice(db, form.capability, uuidOrNull(form.primary), uuidOrNull(form.fallback));

        return '/?done=saved';
      },
      (error) => home(request, reply, { error }),
      reply,
    );
  });

  app.get<{ Params: { adapter: string } }>('/add/:adapter', async (request, reply) => {
    const adapter = adapterFor(request.params.adapter);

    if (!adapter) return redirect(reply, '/');

    const values: ProviderForm = {
      name: adapter.label,
      paid: adapter.paid,
      secret: '',
      fields: Object.fromEntries(adapter.fields.map((field) => [field.name, field.initial ?? ''])),
      monthlyCapInr: '',
      monthlyCalls: '',
      monthlyFeeInr: '',
    };

    return page(reply, addView(request.providerSession!.csrfToken, adapter, values));
  });

  app.post<{ Params: { adapter: string } }>('/add/:adapter', async (request, reply) => {
    const adapter = adapterFor(request.params.adapter);

    if (!adapter) return redirect(reply, '/');

    const values = formFrom(formOf(request));

    return change(
      async () => `/providers/${await createProvider(db, box, adapter.key, values)}?done=added`,
      (error) => page(reply, addView(request.providerSession!.csrfToken, adapter, { ...values, secret: '' }, error), 400),
      reply,
    );
  });

  type ById = { Params: { id: string }; Querystring: { done?: string } };

  const edit = async (request: FastifyRequest, reply: FastifyReply, id: string, message: { notice?: string; error?: string }) => {
    const provider = uuidOrNull(id) ? await getProvider(db, id) : null;

    if (!provider) return redirect(reply, '/');

    return page(reply, editView(request.providerSession!.csrfToken, provider, storedForm(provider), message), message.error ? 400 : 200);
  };

  app.get<ById>('/providers/:id', async (request, reply) => edit(request, reply, request.params.id, { notice: NOTICES[request.query.done ?? ''] }));

  const providerPost = (suffix: string, work: (id: string, form: Form) => Promise<string>) =>
    app.post<ById>(`/providers/:id${suffix}`, async (request, reply) => {
      const { id } = request.params;

      if (!uuidOrNull(id)) return redirect(reply, '/');

      return change(() => work(id, formOf(request)), (error) => edit(request, reply, id, { error }), reply);
    });

  providerPost('', async (id, form) => {
    await updateProvider(db, box, id, formFrom(form), () => passwordOk(form.password ?? ''));

    return `/providers/${id}?done=saved`;
  });
  providerPost('/test', async (id) => {
    await testProvider(router, id);

    return `/providers/${id}?done=tested`;
  });
  providerPost('/enable', async (id, form) => {
    await setEnabled(db, id, true, form.approve === 'yes');

    return `/providers/${id}?done=enabled`;
  });
  providerPost('/disable', async (id) => {
    await setEnabled(db, id, false, false);

    return `/providers/${id}?done=disabled`;
  });
  providerPost('/remove', async (id) => {
    await removeProvider(db, id);

    return '/?done=removed';
  });

  return app;
};

const uuidOrNull = (value: string | undefined): string | null =>
  value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : null;
