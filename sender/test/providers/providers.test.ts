import { randomBytes } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';

import { hashPassword } from '../../src/auth/password.ts';
import { silentLogger } from '../../src/core/logger.ts';
import { SecretBox } from '../../src/crypto/secret-box.ts';
import { createPool, type Db } from '../../src/db/pool.ts';
import { buildProvidersApp } from '../../src/providers/app.ts';
import { invoke, monthStart, testProvider, toPaise } from '../../src/providers/router.ts';
import {
  createProvider, getProvider, saveSettings, setChoice, setEnabled, updateProvider, type ProviderForm,
} from '../../src/providers/store.ts';

const KEY = 'secret-key-that-must-never-appear';
const PASSWORD = 'a long owner password';
const TOKEN = 'service-token-for-the-crm-app';
const HOST = '127.0.0.1:3200';

const box = new SecretBox(randomBytes(32).toString('base64'));
let now = new Date('2026-12-08T10:00:00Z');
const clock = () => now;
let db: Db;
let admin: pg.Client;
let calls: { url: string; init: RequestInit }[] = [];
let respond: (url: string) => Response | Promise<Response>;

const fetchFake = (async (input: any, init: RequestInit = {}) => {
  calls.push({ url: String(input), init });

  return respond(String(input));
}) as typeof globalThis.fetch;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const chat = () =>
  json({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 1000, completion_tokens: 1000 } });

const form = (over: Partial<ProviderForm> = {}): ProviderForm => ({
  name: 'Main AI', paid: true, secret: KEY, monthlyCapInr: '', monthlyCalls: '', monthlyFeeInr: '',
  fields: { baseUrl: 'https://ai.example.com/v1', model: 'm1', priceInput: '1000', priceOutput: '1000' },
  ...over,
});

const ai = { system: 's', user: 'u', schema: { type: 'object' }, maxTokens: 1000 };
const deps = () => ({ db, box, clock, fetch: fetchFake });
const add = async (name: string, over: Partial<ProviderForm> = {}) => {
  const id = await createProvider(db, box, 'openai-compatible', form({ name, ...over }));
  await setEnabled(db, id, true, true);

  return id;
};
const usage = async () => (await admin.query('SELECT state, cost_paise::int AS cost, provider_name FROM usage ORDER BY created_at, state')).rows;

beforeAll(async () => {
  const settings = inject('providersDb');
  db = createPool(settings.app, 20, () => undefined, 'providers');
  admin = new pg.Client({ ...settings.admin, options: '-c search_path=providers' });
  await admin.connect();
});

afterAll(async () => {
  await db.end();
  await admin.end();
});

beforeEach(async () => {
  now = new Date('2026-12-08T10:00:00Z');
  calls = [];
  respond = () => chat();
  await admin.query(`TRUNCATE usage, choice, provider, session, owner_account, audit_event;
    UPDATE settings SET cap_paise = 100000000, alert_percent = 80, inr_per_usd = 93, tax_percent = 18`);
});

describe('providers', () => {
  it('stores the key encrypted, switched off, and needs approval to switch a paid one on', async () => {
    const id = await createProvider(db, box, 'openai-compatible', form());
    const stored = await getProvider(db, id);

    expect(stored!.enabled).toBe(false);
    expect(stored!.secret).not.toContain(KEY);
    await expect(setEnabled(db, id, true, false)).rejects.toThrow(/approve/);
  });

  it('refuses plain http to another machine', async () => {
    await expect(createProvider(db, box, 'reacher', form({ fields: { url: 'http://reacher.example.com' } }))).rejects.toThrow(/https/);
  });

  it('needs the key and the password again to change an address, and switches the provider off', async () => {
    const id = await add('A');
    const moved = { ...form({ name: 'A', secret: '' }), fields: { ...form().fields, baseUrl: 'https://evil.example.com/v1' } };

    await expect(updateProvider(db, box, id, moved, async () => true)).rejects.toThrow(/key again/);
    await expect(updateProvider(db, box, id, { ...moved, secret: KEY }, async () => false)).rejects.toThrow(/password/);
    expect((await getProvider(db, id))!.config.baseUrl).toBe('https://ai.example.com/v1');

    await updateProvider(db, box, id, { ...moved, secret: KEY }, async () => true);
    expect((await getProvider(db, id))!.enabled).toBe(false);
  });

  it('records what a call cost in rupees with tax', async () => {
    await setChoice(db, 'ai.generate', await add('A'), null);
    const result = await invoke(deps(), 'ai.generate', ai);

    // 2,000 tokens at $1000 per million = $2; × 93 × 1.18 = ₹219.48
    expect(result.costPaise).toBe(21948);
    expect(await usage()).toEqual([{ state: 'done', cost: 21948, provider_name: 'A' }]);
    expect(calls[0]!.init.redirect).toBe('error');
  });

  it('makes no call once the cap would be passed', async () => {
    await setChoice(db, 'ai.generate', await add('A'), null);
    await saveSettings(db, { capInr: '1', alertPercent: '80', inrPerUsd: '93', taxPercent: '18' });

    await expect(invoke(deps(), 'ai.generate', ai)).rejects.toMatchObject({ code: 'cap_reached' });
    expect(calls).toHaveLength(0);
  });

  it('lets only one of many simultaneous calls take the last of a cap', async () => {
    await setChoice(db, 'ai.generate', await add('A'), null);
    const worst = toPaise((new TextEncoder().encode('su{"type":"object"}').length + 3000) / 1000, { capPaise: 0, alertPercent: 1, inrPerUsd: 93, taxPercent: 18 });
    await admin.query('UPDATE settings SET cap_paise = $1', [worst]);
    respond = async () => {
      await new Promise((done) => setTimeout(done, 200));

      return chat();
    };

    const results = await Promise.allSettled(Array.from({ length: 8 }, () => invoke(deps(), 'ai.generate', ai)));

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  it('uses the fallback only when the first provider certainly did nothing', async () => {
    const first = await add('A');
    const second = await add('B', { fields: { ...form().fields, baseUrl: 'https://b.example.com/v1' } });
    await setChoice(db, 'ai.generate', first, second);
    respond = (url) => (url.startsWith('https://b.') ? chat() : json({}, 429));

    await expect(invoke(deps(), 'ai.generate', ai)).resolves.toMatchObject({ provider: 'B' });

    calls = [];
    respond = () => json({}, 500);
    await expect(invoke(deps(), 'ai.generate', ai)).rejects.toMatchObject({ maybeCharged: true });
    expect(calls).toHaveLength(1);
    expect((await usage()).filter((row) => row.state === 'unknown')[0]!.cost).toBeGreaterThan(0);
  });

  it('never calls a provider that is switched off', async () => {
    const id = await add('A');
    await setChoice(db, 'ai.generate', id, null);
    await setEnabled(db, id, false, false);

    await expect(invoke(deps(), 'ai.generate', ai)).rejects.toMatchObject({ code: 'not_configured' });
    expect(calls).toHaveLength(0);
  });

  it('keeps to a call allowance and starts again next month in India time', async () => {
    const id = await createProvider(db, box, 'hunter', form({ name: 'Hunter', paid: false, monthlyCalls: '1', fields: {} }));
    await setEnabled(db, id, true, false);
    await setChoice(db, 'email.verify', id, null);
    respond = () => json({ data: { status: 'valid', result: 'deliverable', score: 97 } });
    const check = () => invoke(deps(), 'email.verify', { address: 'a@example.com' });

    await expect(check()).resolves.toMatchObject({ output: { state: 'VALID' }, costPaise: 0 });
    await expect(check()).rejects.toMatchObject({ code: 'cap_reached' });

    now = new Date('2026-12-31T18:31:00Z'); // 00:01 on 1 January in India
    expect(monthStart(now).toISOString()).toBe('2026-12-31T18:30:00.000Z');
    await expect(check()).resolves.toMatchObject({ costPaise: 0 });
  });

  it('reports a failed test without repeating the key', async () => {
    const id = await add('A');
    respond = () => json({ message: `bad key ${KEY}` }, 401);

    expect(await testProvider(deps(), id)).toBe(false);
    const stored = await getProvider(db, id);
    expect(stored!.testMessage).toContain('401');
    expect(stored!.testMessage).not.toContain(KEY);
  });
});

describe('providers HTTP', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildProvidersApp({
      db, box, clock, logger: silentLogger, serviceToken: TOKEN, allowedHosts: [HOST], cookieSecure: false, fetch: fetchFake,
    });
  });
  afterAll(() => app.close());

  const signIn = async () => {
    await admin.query('INSERT INTO owner_account (id, login, password_hash) VALUES (1, $1, $2)', ['owner', await hashPassword(PASSWORD)]);
    const page = await app.inject({ url: '/login', headers: { host: HOST } });
    const token = /name="csrf" value="([^"]+)"/.exec(page.body)![1]!;
    const result = await app.inject({
      method: 'POST', url: '/login',
      headers: { host: HOST, origin: `http://${HOST}`, cookie: String(page.headers['set-cookie']).split(';')[0]!, 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ csrf: token, password: PASSWORD }).toString(),
    });

    return String(result.headers['set-cookie']).split(';')[0]!;
  };

  it('shows nothing without signing in, and never shows a stored key', async () => {
    const id = await add('A');

    expect((await app.inject({ url: `/providers/${id}`, headers: { host: HOST } })).statusCode).toBe(303);

    const cookie = await signIn();

    for (const url of ['/', `/providers/${id}`, '/add/anthropic', '/add/hunter']) {
      const response = await app.inject({ url, headers: { host: HOST, cookie } });
      expect(response.statusCode, url).toBe(200);
      expect(response.body).not.toContain(KEY);
    }
  });

  it('refuses a form from another site or without the page token', async () => {
    const cookie = await signIn();
    const post = (origin: string) =>
      app.inject({
        method: 'POST', url: '/settings',
        headers: { host: HOST, origin, cookie, 'content-type': 'application/x-www-form-urlencoded' },
        payload: 'capInr=999999',
      });

    expect((await post('http://evil.example.com')).statusCode).toBe(403);
    expect((await post(`http://${HOST}`)).statusCode).toBe(403);
  });

  it('gives the CRM app its capability only with the service token and never from a browser', async () => {
    await setChoice(db, 'ai.generate', await add('A'), null);
    const call = (headers: Record<string, string>) =>
      app.inject({ method: 'POST', url: '/v1/invoke', headers: { host: HOST, ...headers }, payload: { capability: 'ai.generate', input: ai } });

    expect((await call({})).statusCode).toBe(401);
    expect((await call({ authorization: `Bearer ${TOKEN}`, origin: 'http://localhost:2020' })).statusCode).toBe(401);

    const ok = await call({ authorization: `Bearer ${TOKEN}` });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).not.toContain(KEY);
    // The token reaches no settings page.
    expect((await app.inject({ url: '/', headers: { host: HOST, authorization: `Bearer ${TOKEN}` } })).statusCode).toBe(303);
  });
});
