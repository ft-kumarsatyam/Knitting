import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hashPassword } from '../../src/auth/password.ts';
import { MAX_ATTACHMENT_BYTES } from '../../src/core/attachment.ts';
import { silentLogger } from '../../src/core/logger.ts';
import { buildApp } from '../../src/http/app.ts';
import { createHarness, OWNER, type Harness } from '../helpers/harness.ts';
import { otherPdf, pdf } from '../helpers/pdf.ts';

// Picking a resume from RESUME_FOLDER on the review page. It must behave exactly like an upload:
// the same checks, the same content hash, the same withdrawal of an approval, and no new way in.

const HOST = '127.0.0.1:3100';
const SENDER = `http://${HOST}`;
const CRM = 'http://localhost:2020';
const PASSWORD = 'correct horse battery staple';
const FRAMED = { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' };
const TOP = { 'sec-fetch-dest': 'document' };
const NAME = 'Asha-Rao-Backend.pdf';
const RESUME = pdf('', 'BT (Asha Rao backend) Tj ET');
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

let h: Harness;
let on: FastifyInstance;
let off: FastifyInstance;
let passwordHash: string;
let folder: string;
let elsewhere: string;

const settings = (resumeFolder: string | null) => ({
  allowedHosts: [HOST],
  cookieSecure: false,
  crmPublicUrl: CRM,
  fakeOutboxPath: 'data/fake-outbox.jsonl',
  frameAncestor: CRM,
  resumeFolder,
});

beforeAll(async () => {
  h = await createHarness();
  passwordHash = await hashPassword(PASSWORD);
  folder = mkdtempSync(join(tmpdir(), 'resume-folder-'));
  elsewhere = mkdtempSync(join(tmpdir(), 'resume-else-'));
  const deps = { service: h.service, db: h.db, clock: () => h.clock.now, logger: silentLogger };

  on = await buildApp({ ...deps, settings: settings(folder) });
  off = await buildApp({ ...deps, settings: settings(null) });
});

afterAll(async () => {
  await on.close();
  await off.close();
  await h.close();
  rmSync(folder, { recursive: true, force: true });
  rmSync(elsewhere, { recursive: true, force: true });
});

beforeEach(async () => {
  await h.reset();
  await h.admin.query("INSERT INTO owner_account (login, password_hash) VALUES ('owner', $1)", [passwordHash]);
  on.loginLimiter.reset();
  off.loginLimiter.reset();
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder);
  writeFileSync(join(folder, NAME), RESUME);
});

type Res = Awaited<ReturnType<FastifyInstance['inject']>>;

const get = (app: FastifyInstance, url: string, headers: Record<string, string> = {}): Promise<Res> =>
  app.inject({ method: 'GET', url, headers: { host: HOST, ...headers } });

const post = (app: FastifyInstance, url: string, form: Record<string, string>, headers: Record<string, string> = {}): Promise<Res> =>
  app.inject({
    method: 'POST',
    url,
    headers: { host: HOST, origin: SENDER, 'content-type': 'application/x-www-form-urlencoded', ...headers },
    payload: new URLSearchParams(form).toString(),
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

const signIn = async (app: FastifyInstance) => {
  const page = await get(app, '/login');
  const res = await post(app, '/login', { password: PASSWORD, login_csrf: field(page.body, 'login_csrf'), next: '/' }, { cookie: cookiePair(page, 'knitting_sender_login') });
  const cookie = cookiePair(res, 'knitting_sender_session');

  return { cookie, csrf: field((await get(app, '/', { cookie })).body, 'csrf') };
};

const signInFramed = async (app: FastifyInstance) => {
  const prompt = await get(app, '/embed', FRAMED);
  const pair = cookiePair(prompt, 'knitting_sender_pair');
  const pairId = /\/embed\/sign-in\?pair=([0-9a-f]{64})/.exec(prompt.body)![1]!;
  const form = await get(app, `/embed/sign-in?pair=${pairId}`, TOP);
  const signedIn = await post(
    app,
    '/embed/sign-in',
    { password: PASSWORD, login_csrf: field(form.body, 'login_csrf'), pair: pairId },
    { ...TOP, cookie: cookiePair(form, 'knitting_sender_login') },
  );
  const handoff = /data-handoff="([A-Za-z0-9_-]{43})"/.exec(signedIn.body)![1]!;
  const linked = await post(app, '/embed/session', { handoff }, { ...FRAMED, cookie: pair });
  const cookie = cookiePair(linked, 'knitting_sender_frame');

  return { cookie, csrf: field((await get(app, '/', { ...FRAMED, cookie })).body, 'csrf') };
};

const formOf = (page: string, action: string): string => {
  const start = page.indexOf(`action="${action}"`);

  if (start < 0) throw new Error(`No form for ${action}`);

  return page.slice(page.lastIndexOf('<form', start), page.indexOf('</form>', start) + 7);
};

const pick = (app: FastifyInstance, s: { cookie: string; csrf: string }, id: string, name: string, contentHash: string, more: Record<string, string> = {}) =>
  post(app, `/messages/${id}/attachment/from-folder`, { csrf: s.csrf, name, contentHash, ...more }, { cookie: s.cookie });

describe('the picker on the review page', () => {
  it('offers the files of the folder, newest first, with the csrf token and the shown hash', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();
    writeFileSync(join(folder, 'Other.pdf'), otherPdf('other'));

    const page = await get(on, `/messages/${message.id}`, { cookie: s.cookie });
    const form = formOf(page.body, `/messages/${message.id}/attachment/from-folder`);

    expect(form).toContain(`name="csrf" value="${s.csrf}"`);
    expect(form).toContain(`name="contentHash" value="${message.contentHash}"`);
    expect(form).toContain(`<option value="${NAME}">`);
    expect(form).toContain('<option value="Other.pdf">');
    expect(form).toContain('Attach this PDF');
  });

  it('is not shown when the folder is off, and the post is refused with nothing changed', async () => {
    const s = await signIn(off);
    const { message } = await h.pending();
    const page = await get(off, `/messages/${message.id}`, { cookie: s.cookie });

    expect(page.body).not.toContain('from-folder');
    expect(page.body).not.toContain('resume folder');

    const res = await pick(off, s, message.id, NAME, message.contentHash);

    expect(res.statusCode).toBe(404);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('says so when the folder is empty or cannot be read', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    rmSync(join(folder, NAME));
    expect((await get(on, `/messages/${message.id}`, { cookie: s.cookie })).body).toContain('has no PDF the sender can accept');

    rmSync(folder, { recursive: true, force: true });
    expect((await get(on, `/messages/${message.id}`, { cookie: s.cookie })).body).toContain('The resume folder cannot be read');
  });

  it('is not shown once the email is sent or cancelled', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    await h.service.cancel(message.id, OWNER);

    expect(await h.status(message.id)).toBe('cancelled');
    expect((await get(on, `/messages/${message.id}`, { cookie: s.cookie })).body).not.toContain('from-folder');
  });

  it('shows a file name that tries to break the page as plain text', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    // Not a name the sender accepts, so it is not listed at all.
    writeFileSync(join(folder, '<img src=x onerror=alert(1)>.pdf'), RESUME);

    const page = await get(on, `/messages/${message.id}`, { cookie: s.cookie });

    expect(page.body).not.toContain('<img src=x');
    expect(page.body).not.toContain('onerror');
  });
});

describe('picking a file', () => {
  it('stores exactly the bytes in the folder, as an upload would', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    const res = await pick(on, s, message.id, NAME, message.contentHash);

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(`/messages/${message.id}?notice=attachment_added#result`);

    const stored = await h.service.getMessage(message.id);

    expect(stored.attachment).toMatchObject({ filename: NAME, size: RESUME.length, sha256: sha(RESUME) });
    expect((await h.service.attachmentContent(message.id))!.content.equals(RESUME)).toBe(true);
    // The hash the owner will approve now covers the file.
    expect(stored.contentHash).not.toBe(message.contentHash);

    const page = await get(on, res.headers.location as string, { cookie: s.cookie });

    expect(page.body).toContain(sha(RESUME));
  });

  it('replaces a file already attached, and withdraws an approval, as an upload would', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();
    const { message: withFile } = await h.service.attachFile(message.id, { filename: 'First.pdf', content: otherPdf('first') }, OWNER);

    await h.service.approve(message.id, withFile.contentHash, OWNER);

    const res = await pick(on, s, message.id, NAME, withFile.contentHash);

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=attachment_replaced_withdrawn#result`);
    expect(await h.status(message.id)).toBe('pending_approval');
    expect((await h.service.getMessage(message.id)).attachment!.sha256).toBe(sha(RESUME));
  });

  it('refuses when the email changed since the page was shown, and attaches nothing', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();
    const res = await pick(on, s, message.id, NAME, 'a'.repeat(64));

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=changed#result`);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it.each([
    ['a path up a level', '../Secret.pdf', 'bad_name'],
    ['an absolute path', '/etc/hosts.pdf', 'bad_name'],
    ['a subfolder', 'inner/File.pdf', 'bad_name'],
    ['a name that is not a PDF', 'notes.txt', 'bad_name'],
    ['no name', '', 'bad_name'],
    ['a file that is not there', 'Gone.pdf', 'missing'],
  ])('refuses %s and attaches nothing', async (_label, name, reason) => {
    const s = await signIn(on);
    const { message } = await h.pending();

    writeFileSync(join(elsewhere, 'Secret.pdf'), RESUME);

    const res = await pick(on, s, message.id, name, message.contentHash);

    expect(res.headers.location).toBe(`/messages/${message.id}?notice=attachment_refused&reason=${reason}#result`);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('refuses a link out of the folder even to a real PDF', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    writeFileSync(join(elsewhere, 'Secret.pdf'), RESUME);
    symlinkSync(join(elsewhere, 'Secret.pdf'), join(folder, 'Linked.pdf'));

    const res = await pick(on, s, message.id, 'Linked.pdf', message.contentHash);

    expect(res.headers.location).toContain('attachment_refused&reason=missing');
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('runs the same PDF checks as an upload on the file it reads', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    writeFileSync(join(folder, 'Plain.pdf'), 'this is plain text with a pdf name');
    writeFileSync(join(folder, 'Active.pdf'), pdf('4 0 obj\n<< /S /JavaScript /JS (app.alert(1)) >>\nendobj\n'));
    writeFileSync(join(folder, 'Locked.pdf'), pdf('5 0 obj\n<< /Filter /Standard /Encrypt true >>\nendobj\n'));
    writeFileSync(join(folder, 'Huge.pdf'), Buffer.alloc(MAX_ATTACHMENT_BYTES + 1));

    for (const [name, reason] of [['Plain.pdf', 'not_pdf'], ['Active.pdf', 'active_content'], ['Locked.pdf', 'encrypted'], ['Huge.pdf', 'too_large']]) {
      const res = await pick(on, s, message.id, name!, message.contentHash);

      expect(res.headers.location, name).toContain(`attachment_refused&reason=${reason}`);
    }

    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('cannot change a sent or cancelled email', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    await h.service.cancel(message.id, OWNER);

    const res = await pick(on, s, message.id, NAME, message.contentHash);

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(`/messages/${message.id}#result`);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('writes the same history entry as an upload', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    await pick(on, s, message.id, NAME, message.contentHash);

    const page = await get(on, `/messages/${message.id}`, { cookie: s.cookie });

    expect(page.body).toContain(`Attached ${NAME}`);
  });
});

describe('who may pick', () => {
  it('needs a signed-in owner', async () => {
    const { message } = await h.pending();
    const res = await post(on, `/messages/${message.id}/attachment/from-folder`, { csrf: 'x', name: NAME, contentHash: message.contentHash });

    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toContain('/login');
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('needs the csrf token and the sender own origin', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    expect((await pick(on, { ...s, csrf: 'wrong' }, message.id, NAME, message.contentHash)).statusCode).toBe(403);

    const crossSite = await post(on, `/messages/${message.id}/attachment/from-folder`, { csrf: s.csrf, name: NAME, contentHash: message.contentHash }, { cookie: s.cookie, origin: CRM });

    expect(crossSite.statusCode).toBe(403);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();
  });

  it('from the CRM frame, counts only with the uncovered-button mark', async () => {
    const s = await signInFramed(on);
    const { message } = await h.pending();
    const headers = { ...FRAMED, cookie: s.cookie };

    const refused = await post(on, `/messages/${message.id}/attachment/from-folder`, { csrf: s.csrf, name: NAME, contentHash: message.contentHash }, headers);

    expect(refused.statusCode).toBe(403);
    expect((await h.service.getMessage(message.id)).attachment).toBeNull();

    const accepted = await post(
      on,
      `/messages/${message.id}/attachment/from-folder`,
      { csrf: s.csrf, name: NAME, contentHash: message.contentHash, frame_guard: 'visible' },
      headers,
    );

    expect(accepted.statusCode).toBe(303);
    expect((await h.service.getMessage(message.id)).attachment).not.toBeNull();
  });

  it('is not an approval: picking a file never approves or sends', async () => {
    const s = await signIn(on);
    const { message } = await h.pending();

    await pick(on, s, message.id, NAME, message.contentHash);

    expect(await h.status(message.id)).toBe('pending_approval');
    expect(await h.reservations(message.id)).toEqual([]);
  });
});
