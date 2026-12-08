import { describe, expect, it } from 'vitest';

import { GoogleGmail, type CredentialStore } from '../../src/gmail/google-gmail.ts';
import { buildAuthUrl, completeOAuth, GMAIL_SEND_SCOPE } from '../../src/gmail/google-oauth.ts';
import { pdf } from '../helpers/pdf.ts';

const email = {
  from: 'owner@example.test',
  to: 'person@example.test',
  subject: 'Hello',
  body: 'Hi',
  idempotencyKey: 'key-00000001',
};

class MemoryStore implements CredentialStore {
  saved: { email: string; refreshToken: string } | null = { email: 'owner@example.test', refreshToken: 'refresh-1' };

  async load() {
    return this.saved;
  }

  async save(value: { email: string; refreshToken: string }) {
    this.saved = value;
  }

  async remove() {
    this.saved = null;
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

const setup = (sendResponse: () => Response | Promise<Response>, tokenResponse = () => json({ access_token: 'access-1', expires_in: 3600 })) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });

    return String(url).startsWith('https://oauth2.googleapis.com/token') ? tokenResponse() : sendResponse();
  }) as unknown as typeof globalThis.fetch;
  const store = new MemoryStore();
  const gmail = new GoogleGmail({ clientId: 'cid', clientSecret: 'csecret', store, fetch });

  return { calls, gmail, store, sends: () => calls.filter((call) => call.url.includes('/messages/send')) };
};

const signal = new AbortController().signal;

describe('Google Gmail adapter (gmail.send only, mocked)', () => {
  it('accepts on 200 with an id, calling the send endpoint exactly once with one raw message', async () => {
    const { gmail, sends } = setup(() => json({ id: 'm1', threadId: 't1' }));

    expect(await gmail.send(email, signal)).toEqual({ kind: 'accepted', messageId: 'm1', threadId: 't1' });
    expect(sends()).toHaveLength(1);
    const call = sends()[0]!;
    expect(call.url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    expect(new Headers(call.init.headers).get('authorization')).toBe('Bearer access-1');
    const raw = Buffer.from(JSON.parse(String(call.init.body)).raw, 'base64url').toString('utf8');
    expect(raw).toContain('To: person@example.test\r\n');
  });

  it('puts an attached PDF into the one raw message, still with one send call', async () => {
    const { gmail, sends } = setup(() => json({ id: 'm1', threadId: 't1' }));
    const bytes = pdf('', 'BT (resume) Tj ET');

    expect(await gmail.send({ ...email, attachment: { filename: 'Resume.pdf', contentType: 'application/pdf', content: bytes } }, signal)).toMatchObject({
      kind: 'accepted',
    });
    expect(sends()).toHaveLength(1);

    const raw = Buffer.from(JSON.parse(String(sends()[0]!.init.body)).raw, 'base64url').toString('utf8');
    expect(raw).toContain('Content-Type: multipart/mixed; boundary=');
    expect(raw).toContain('Content-Disposition: attachment; filename="Resume.pdf"\r\n');
    expect(raw).toContain(bytes.toString('base64').slice(0, 60));
  });

  it.each([
    [400, 'refused'],
    [401, 'refused'],
    [403, 'refused'],
    [429, 'refused'],
    [408, 'ambiguous'],
    [500, 'ambiguous'],
    [503, 'ambiguous'],
  ] as const)('HTTP %i is %s', async (status, kind) => {
    const { gmail, sends } = setup(() => json({ error: { message: 'x' } }, status));

    expect(await gmail.send(email, signal)).toMatchObject({ kind });
    expect(sends()).toHaveLength(1);
  });

  it('a dropped connection is ambiguous', async () => {
    const { gmail } = setup(() => Promise.reject(new TypeError('socket hang up')));

    expect(await gmail.send(email, signal)).toMatchObject({ kind: 'ambiguous', code: 'connection_dropped' });
  });

  it('200 without an id is ambiguous (it may have been sent)', async () => {
    const { gmail } = setup(() => new Response('not json', { status: 200 }));

    expect(await gmail.send(email, signal)).toMatchObject({ kind: 'ambiguous', code: 'unreadable_reply' });
  });

  it('a failed token refresh is a definite refusal and never calls send', async () => {
    const { gmail, sends } = setup(
      () => json({ id: 'm1', threadId: 't1' }),
      () => json({ error: 'invalid_grant' }, 400),
    );

    expect(await gmail.send(email, signal)).toMatchObject({ kind: 'refused', code: 'token_refresh_failed' });
    expect(sends()).toHaveLength(0);
  });

  it('is not ready and refuses when no mailbox is connected', async () => {
    const { gmail, store, sends } = setup(() => json({ id: 'm1', threadId: 't1' }));
    store.saved = null;

    expect(await gmail.readiness()).toMatchObject({ ready: false });
    expect(await gmail.send(email, signal)).toMatchObject({ kind: 'refused', code: 'not_connected' });
    expect(sends()).toHaveLength(0);
  });

  it('cannot be built in tests without an injected fetch (no real Gmail in tests)', () => {
    expect(() => new GoogleGmail({ clientId: 'c', clientSecret: 's', store: new MemoryStore() })).toThrow(/test/);
  });
});

const idToken = (claims: object) =>
  ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.');

describe('Google OAuth (authorization code flow)', () => {
  const config = {
    clientId: 'cid',
    clientSecret: 'csecret',
    redirectUri: 'http://127.0.0.1:3100/oauth/google/callback',
    expectedEmail: 'owner@example.test',
  };

  it('asks only for gmail.send plus the sign-in identity, with state and the exact redirect', () => {
    const url = new URL(buildAuthUrl(config, 'state-123'));

    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('scope')!.split(' ').sort()).toEqual(['email', GMAIL_SEND_SCOPE, 'openid'].sort());
    expect(url.searchParams.get('state')).toBe('state-123');
    expect(url.searchParams.get('redirect_uri')).toBe(config.redirectUri);
    expect(url.searchParams.get('access_type')).toBe('offline');
  });

  const tokenFetch = (body: object, status = 200) => {
    const calls: string[] = [];
    const fetch = (async (_url: string, init: RequestInit) => {
      calls.push(String(init.body));

      return json(body, status);
    }) as unknown as typeof globalThis.fetch;

    return { calls, fetch };
  };

  const good = {
    access_token: 'a',
    refresh_token: 'r-secret',
    scope: `openid ${GMAIL_SEND_SCOPE} https://www.googleapis.com/auth/userinfo.email`,
    id_token: idToken({ email: 'Owner@Example.test', email_verified: true }),
  };

  it('rejects a state that does not match the session', async () => {
    const { calls, fetch } = tokenFetch(good);

    await expect(
      completeOAuth(config, { code: 'c', state: 'other', expectedState: 'state-123', stateExpiresAt: new Date(Date.now() + 60_000) }, fetch),
    ).rejects.toThrow(/state/i);
    expect(calls).toHaveLength(0);
  });

  it('rejects an expired state', async () => {
    const { fetch } = tokenFetch(good);

    await expect(
      completeOAuth(config, { code: 'c', state: 's', expectedState: 's', stateExpiresAt: new Date(Date.now() - 1) }, fetch),
    ).rejects.toThrow(/expired/i);
  });

  it('rejects broader Gmail scopes', async () => {
    const { fetch } = tokenFetch({ ...good, scope: `${good.scope} https://www.googleapis.com/auth/gmail.readonly` });

    await expect(
      completeOAuth(config, { code: 'c', state: 's', expectedState: 's', stateExpiresAt: new Date(Date.now() + 60_000) }, fetch),
    ).rejects.toThrow(/scope/i);
  });

  it('rejects a different mailbox than the configured sender address', async () => {
    const { fetch } = tokenFetch({ ...good, id_token: idToken({ email: 'other@example.test', email_verified: true }) });

    await expect(
      completeOAuth(config, { code: 'c', state: 's', expectedState: 's', stateExpiresAt: new Date(Date.now() + 60_000) }, fetch),
    ).rejects.toThrow(/mailbox/i);
  });

  it('returns the refresh token and mailbox on success, sending the exact redirect uri', async () => {
    const { calls, fetch } = tokenFetch(good);

    const result = await completeOAuth(
      config,
      { code: 'c', state: 's', expectedState: 's', stateExpiresAt: new Date(Date.now() + 60_000) },
      fetch,
    );

    expect(result).toEqual({ email: 'owner@example.test', refreshToken: 'r-secret' });
    expect(new URLSearchParams(calls[0]!).get('redirect_uri')).toBe(config.redirectUri);
  });
});
