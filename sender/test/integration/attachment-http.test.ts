import { createHash } from 'node:crypto';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hashPassword } from '../../src/auth/password.ts';
import { MAX_ATTACHMENT_BYTES } from '../../src/core/attachment.ts';
import { silentLogger } from '../../src/core/logger.ts';
import { buildApp } from '../../src/http/app.ts';
import { createHarness, OWNER, type Harness } from '../helpers/harness.ts';
import { BOUNDARY, multipartBody, uploadBody } from '../helpers/multipart.ts';
import { otherPdf, pdf } from '../helpers/pdf.ts';

// The owner attaches one PDF on the sender's own review page (no CRM change). Every existing rule
// still applies to the new posts: session, CSRF token, Origin check, and inside the CRM frame the
// uncovered-button mark. Approve and Send now inside the frame also need the attachment name visible.

const HOST = '127.0.0.1:3100';
const SENDER = `http://${HOST}`;
const CRM = 'http://localhost:2020';
const PASSWORD = 'correct horse battery staple';
const FRAMED = { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' };
const TOP = { 'sec-fetch-dest': 'document' };
const RESUME = pdf('', 'BT (Asha Rao) Tj ET');
const NAME = 'Asha-Rao-Backend-Northwind.pdf';
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

let h: Harness;
let app: FastifyInstance;
let passwordHash: string;

beforeAll(async () => {
  h = await createHarness();
  passwordHash = await hashPassword(PASSWORD);
  app = await buildApp({
    service: h.service,
    db: h.db,
    clock: () => h.clock.now,
    logger: silentLogger,
    settings: { allowedHosts: [HOST], cookieSecure: false, crmPublicUrl: CRM, fakeOutboxPath: 'data/fake-outbox.jsonl', frameAncestor: CRM },
  });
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

const get = (url: string, headers: Record<string, string> = {}): Promise<Res> => app.inject({ method: 'GET', url, headers: { host: HOST, ...headers } });

const post = (url: string, form: Record<string, string>, headers: Record<string, string> = {}): Promise<Res> =>
  app.inject({
    method: 'POST',
    url,
    headers: { host: HOST, origin: SENDER, 'content-type': 'application/x-www-form-urlencoded', ...headers },
    payload: new URLSearchParams(form).toString(),
  });

const upload = (url: string, body: Buffer, headers: Record<string, string> = {}): Promise<Res> =>
  app.inject({
    method: 'POST',
    url,
    headers: { host: HOST, origin: SENDER, 'content-type': `multipart/form-data; boundary=${BOUNDARY}`, ...headers },
    payload: body,
  });

const field = (body: string, name: string): string => {
  const match = new RegExp(`name="${name}" value="([^"]*)"`).exec(body);

  if (!match) throw new Error(`No field ${name}`);

  return match[1]!;
};

const cookiePair = (res: Res, name: string): string => {
  const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((value) => value.startsWith(`${name}=`));

  if (!header) throw new Error(`No ${name} cookie`);

  return header.split(';')[0]!;
};

const signIn = async () => {
  const page = await get('/login');
  const res = await post('/login', { password: PASSWORD, login_csrf: field(page.body, 'login_csrf'), next: '/' }, { cookie: cookiePair(page, 'knitting_sender_login') });
  const cookie = cookiePair(res, 'knitting_sender_session');

  return { cookie, csrf: field((await get('/', { cookie })).body, 'csrf') };
};

/** The owner signs in inside the CRM frame (same steps as test/integration/embed.test.ts). */
const signInFramed = async () => {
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
  const linked = await post('/embed/session', { handoff }, { ...FRAMED, cookie: pair });
  const cookie = cookiePair(linked, 'knitting_sender_frame');

  return { cookie, csrf: field((await get('/', { ...FRAMED, cookie })).body, 'csrf') };
};

const pressedLater = (body: string) => {
  const shown = field(body, 'shown');
  h.clock.now = new Date(h.clock.now.getTime() + 2_000);

  return { shown };
};

const formOf = (page: string, action: string): string => {
  const start = page.indexOf(`action="${action}"`);

  if (start < 0) throw new Error(`No form for ${action}`);

  return page.slice(page.lastIndexOf('<form', start), page.indexOf('</form>', start) + 7);
};

describe('attaching a PDF on the review page', () => {
  it('a waiting draft offers a file form that posts multipart to the sender with the CSRF token and the shown hash', async () => {
    const s = await signIn();
    const { message } = await h.pending();
    const page = await get(`/messages/${message.id}`, { cookie: s.cookie });
    const form = formOf(page.body, `/messages/${message.id}/attachment`);

    expect(form).toContain('enctype="multipart/form-data"');
    expect(form).toContain('type="file"');
    expect(form).toContain('accept="application/pdf,.pdf"');
    expect(form).toContain(`name="csrf" value="${s.csrf}"`);
    expect(form).toContain(`name="contentHash" value="${message.contentHash}"`);
    expect(page.body).toContain('No file attached');
  });

  it('stores the upload and shows its exact name, size, SHA-256 and a link to open it before approval', async () => {
    const s = await signIn();
    const { message } = await h.pending();

    const res = await upload(`/messages/${message.id}/attachment`, uploadBody({ csrf: s.csrf, contentHash: message.contentHash }, { filename: NAME, content: RESUME }), {
      cookie: s.cookie,
    });

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(`/messages/${message.id}?notice=attachment_added#result`);

    const page = await get(res.headers.location as string, { cookie: s.cookie });
    expect(page.body).toContain(NAME);
    expect(page.body).toContain(sha(RESUME));
    expect(page.body).toMatch(new RegExp(`${RESUME.length} bytes`));
    expect(page.body).toContain(`href="/messages/${message.id}/attachment"`);
    // Beside the Approve button, with the recipient and subject.
    expect(formOf(page.body, `/messages/${message.id}/approve`)).toMatch(new RegExp(`id="approve-attachment"[^>]*>[^<]*${NAME}`));
    // The approve form posts the hash that covers this file.
    expect(field(formOf(page.body, `/messages/${message.id}/approve`), 'contentHash')).toBe((await h.service.getMessage(message.id)).contentHash);
  });

  it('opens the stored PDF only for the signed-in owner, as a PDF that is never sniffed or framed by others', async () => {
    const s = await signIn();
    const { message } = await h.pending();
    await h.service.attachFile(message.id, { filename: NAME, content: RESUME }, OWNER);

    const res = await get(`/messages/${message.id}/attachment`, { cookie: s.cookie });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(`inline; filename="${NAME}"`);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toMatch(/no-store/);
    expect(res.headers['content-security-policy']).toMatch(/default-src 'none'/);
    expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    expect(res.headers['content-security-policy']).not.toMatch(/script-src/);
    expect(res.rawPayload.equals(RESUME)).toBe(true);

    expect((await get(`/messages/${message.id}/attachment`)).statusCode).toBe(303);
  });

  it('offers the same file as a download, for a browser that will not show it inline', async () => {
    const s = await signIn();
    const { message } = await h.pending();
    await h.service.attachFile(message.id, { filename: NAME, content: RESUME }, OWNER);

    expect((await get(`/messages/${message.id}`, { cookie: s.cookie })).body).toContain(`href="/messages/${message.id}/attachment?download=1"`);

    const res = await get(`/messages/${message.id}/attachment?download=1`, { cookie: s.cookie });
    expect(res.headers['content-disposition']).toBe(`attachment; filename="${NAME}"`);
    expect(res.rawPayload.equals(RESUME)).toBe(true);
  });

  it('answers 404 when no file is attached', async () => {
    const s = await signIn();
    const { message } = await h.pending();

    expect((await get(`/messages/${message.id}/attachment`, { cookie: s.cookie })).statusCode).toBe(404);
  });

  it.each([
    ['not a PDF', { filename: 'Resume.pdf', content: Buffer.from('plain text') }, 'not_pdf', /not a PDF/],
    ['an unsafe name', { filename: 'Resume";.pdf', content: RESUME }, 'bad_name', /letters, digits/],
    ['no file chosen', { filename: '', content: Buffer.alloc(0) }, 'missing', /Choose a PDF/],
    ['a PDF with JavaScript', { filename: 'Resume.pdf', content: pdf('4 0 obj\n<< /S /JavaScript >>\nendobj\n') }, 'active_content', /JavaScript/],
  ])('refuses %s with a plain reason and stores nothing', async (_label, file, reason, text) => {
    const s = await signIn();
    const { message } = await h.pending();

    const res = await upload(`/messages/${message.id}/attachment`, uploadBody({ csrf: s.csrf, contentHash: message.contentHash }, file), { cookie: s.cookie });

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(`/messages/${message.id}?notice=attachment_refused&reason=${reason}#result`);
    expect((await get(res.headers.location as string, { cookie: s.cookie })).body).toMatch(text);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('refuses a file over the size limit before reading it all', async () => {
    const s = await signIn();
    const { message } = await h.pending();
    const big = Buffer.concat([RESUME, Buffer.alloc(MAX_ATTACHMENT_BYTES + 128 * 1024)]);

    const res = await upload(`/messages/${message.id}/attachment`, uploadBody({ csrf: s.csrf, contentHash: message.contentHash }, { filename: NAME, content: big }), {
      cookie: s.cookie,
    });

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(`/messages/${message.id}?notice=attachment_refused&reason=too_large#result`);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('refuses an upload without the CSRF token, from another origin, or without a session', async () => {
    const s = await signIn();
    const { message } = await h.pending();
    const body = (csrf: string) => uploadBody({ csrf, contentHash: message.contentHash }, { filename: NAME, content: RESUME });

    expect((await upload(`/messages/${message.id}/attachment`, body('wrong'), { cookie: s.cookie })).statusCode).toBe(403);
    expect((await upload(`/messages/${message.id}/attachment`, body(s.csrf), { cookie: s.cookie, origin: CRM })).statusCode).toBe(403);
    expect((await upload(`/messages/${message.id}/attachment`, body(s.csrf))).statusCode).toBe(303);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('accepts multipart only on the attachment route', async () => {
    const s = await signIn();
    const { message } = await h.pending();
    const res = await upload(`/messages/${message.id}/approve`, multipartBody([{ name: 'csrf', value: s.csrf }, { name: 'contentHash', value: message.contentHash }]), {
      cookie: s.cookie,
    });

    expect(res.statusCode).toBe(415);
    expect(await h.status(message.id)).toBe('pending_approval');
  });

  it('a change from a page that showed other content changes nothing', async () => {
    const s = await signIn();
    const { message } = await h.pending();

    const res = await upload(`/messages/${message.id}/attachment`, uploadBody({ csrf: s.csrf, contentHash: 'f'.repeat(64) }, { filename: NAME, content: RESUME }), {
      cookie: s.cookie,
    });

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=changed#result`);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });
});

describe('approval and the file, through the pages', () => {
  it('replacing the file of an approved email withdraws the approval and says so', async () => {
    const s = await signIn();
    const { message } = await h.pending();
    const { message: withFile } = await h.service.attachFile(message.id, { filename: NAME, content: RESUME }, OWNER);
    await h.service.approve(message.id, withFile.contentHash, OWNER);

    const page = await get(`/messages/${message.id}`, { cookie: s.cookie });
    const res = await upload(
      `/messages/${message.id}/attachment`,
      uploadBody({ csrf: s.csrf, contentHash: field(formOf(page.body, `/messages/${message.id}/attachment`), 'contentHash') }, { filename: 'v2.pdf', content: otherPdf('v2') }),
      { cookie: s.cookie },
    );

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=attachment_replaced_withdrawn#result`);
    expect(await h.status(message.id)).toBe('pending_approval');

    const after = await get(res.headers.location as string, { cookie: s.cookie });
    expect(after.body).toMatch(/approval was withdrawn/i);
    expect(after.body).toContain('The attachment changed after you approved it.');
    expect(after.body).toContain('Approval withdrawn: the attachment changed');
  });

  it('removing the file is a guarded post that withdraws the approval', async () => {
    const s = await signIn();
    const { message } = await h.pending();
    const { message: withFile } = await h.service.attachFile(message.id, { filename: NAME, content: RESUME }, OWNER);
    await h.service.approve(message.id, withFile.contentHash, OWNER);

    const page = await get(`/messages/${message.id}`, { cookie: s.cookie });
    const form = formOf(page.body, `/messages/${message.id}/attachment/remove`);
    const res = await post(`/messages/${message.id}/attachment/remove`, { csrf: s.csrf, contentHash: field(form, 'contentHash') }, { cookie: s.cookie });

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=attachment_removed_withdrawn#result`);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
    expect(await h.status(message.id)).toBe('pending_approval');
    expect((await post(`/messages/${message.id}/attachment/remove`, { csrf: 'nope', contentHash: field(form, 'contentHash') }, { cookie: s.cookie })).statusCode).toBe(403);
  });

  it('the send confirmation shows the file beside Send now, and sending delivers it', async () => {
    const s = await signIn();
    await h.enableSending();
    const { message } = await h.pending();
    const { message: withFile } = await h.service.attachFile(message.id, { filename: NAME, content: RESUME }, OWNER);
    await h.service.approve(message.id, withFile.contentHash, OWNER);

    const confirm = await get(`/messages/${message.id}/send`, { cookie: s.cookie });
    const form = formOf(confirm.body, `/messages/${message.id}/send`);

    expect(form).toMatch(new RegExp(`id="send-attachment"[^>]*>[^<]*${NAME}`));
    expect(confirm.body).toContain(sha(RESUME));

    const res = await post(
      `/messages/${message.id}/send`,
      { csrf: s.csrf, approvalId: field(form, 'approvalId'), contentHash: field(form, 'contentHash'), idempotencyKey: field(form, 'idempotencyKey'), ...pressedLater(confirm.body) },
      { cookie: s.cookie },
    );

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=sent#result`);
    expect(h.gmail.sent[0]!.attachment!.content.equals(RESUME)).toBe(true);
    // Once sent, the file can no longer be changed from the page.
    expect((await get(`/messages/${message.id}`, { cookie: s.cookie })).body).not.toContain(`action="/messages/${message.id}/attachment"`);
  });
});

describe('inside the CRM frame', () => {
  it('Approve and Send now need the attachment name visible with the recipient and subject', async () => {
    const s = await signInFramed();
    await h.enableSending();
    const { message } = await h.pending();
    const { message: withFile } = await h.service.attachFile(message.id, { filename: NAME, content: RESUME }, OWNER);

    const review = await get(`/messages/${message.id}`, { ...FRAMED, cookie: s.cookie });
    expect(formOf(review.body, `/messages/${message.id}/approve`)).toContain('data-guard-needs="approve-to approve-subject approve-attachment"');

    await h.service.approve(message.id, withFile.contentHash, OWNER);
    const confirm = await get(`/messages/${message.id}/send`, { ...FRAMED, cookie: s.cookie });
    expect(formOf(confirm.body, `/messages/${message.id}/send`)).toContain('data-guard-needs="send-to send-subject send-attachment"');
  });

  it('an email without a file still names that beside the button, and the guard needs it too', async () => {
    const s = await signInFramed();
    const { message } = await h.pending();
    const review = await get(`/messages/${message.id}`, { ...FRAMED, cookie: s.cookie });
    const form = formOf(review.body, `/messages/${message.id}/approve`);

    expect(form).toMatch(/id="approve-attachment"[^>]*>None</);
    expect(form).toContain('data-guard-needs="approve-to approve-subject approve-attachment"');
  });

  it('an upload or removal from the frame without the uncovered-button mark changes nothing', async () => {
    const s = await signInFramed();
    const { message } = await h.pending();
    const headers = { ...FRAMED, cookie: s.cookie };

    const refused = await upload(`/messages/${message.id}/attachment`, uploadBody({ csrf: s.csrf, contentHash: message.contentHash }, { filename: NAME, content: RESUME }), headers);
    expect(refused.statusCode).toBe(403);
    expect(refused.body).toContain('Do this in the sender&#39;s own tab');
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();

    const accepted = await upload(
      `/messages/${message.id}/attachment`,
      uploadBody({ csrf: s.csrf, contentHash: message.contentHash, frame_guard: 'visible' }, { filename: NAME, content: RESUME }),
      headers,
    );
    expect(accepted.statusCode).toBe(303);

    const now = await h.service.getMessage(message.id);
    expect((await post(`/messages/${message.id}/attachment/remove`, { csrf: s.csrf, contentHash: now.contentHash }, headers)).statusCode).toBe(403);
    expect((await h.service.getMessage(message.id)).attachment).not.toBeNull();
  });

  it('the CRM page cannot load the file into the frame itself', async () => {
    const s = await signInFramed();
    const { message } = await h.pending();
    await h.service.attachFile(message.id, { filename: NAME, content: RESUME }, OWNER);

    const res = await get(`/messages/${message.id}/attachment`, { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site', cookie: s.cookie });

    expect(res.statusCode).toBe(303);
    expect(res.rawPayload.length).toBe(0);
  });
});
