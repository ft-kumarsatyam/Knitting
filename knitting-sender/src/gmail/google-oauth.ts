import { timingSafeEqual } from 'node:crypto';

import { normalizeAddress } from '../core/content-hash.ts';

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

/** gmail.send plus the sign-in identity (to check the mailbox matches the configured sender address). */
const REQUESTED_SCOPES = ['openid', 'email', GMAIL_SEND_SCOPE];
const ALLOWED_GRANTED = new Set(['openid', 'email', GMAIL_SEND_SCOPE, 'https://www.googleapis.com/auth/userinfo.email']);

export type OAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  /** The configured sender address; the connected mailbox must be this one. */
  expectedEmail: string;
};

export const buildAuthUrl = (config: OAuthConfig, state: string): string => {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: REQUESTED_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'false',
    login_hint: config.expectedEmail,
    state,
  }).toString();

  return url.href;
};

const sameString = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  return left.length === right.length && timingSafeEqual(left, right);
};

/**
 * Validates state, exchanges the code (exact redirect URI), and checks the granted
 * scopes and the mailbox. Returns the refresh token for encrypted storage. Never logs it.
 */
export const completeOAuth = async (
  config: OAuthConfig,
  input: { code: string; state: string; expectedState: string | null; stateExpiresAt: Date | null },
  fetch: typeof globalThis.fetch = globalThis.fetch,
  now: Date = new Date(),
): Promise<{ email: string; refreshToken: string }> => {
  if (!input.expectedState || !sameString(input.state, input.expectedState)) {
    throw new Error('The sign-in state did not match. Start again from Sending controls.');
  }

  if (!input.stateExpiresAt || input.stateExpiresAt.getTime() < now.getTime()) {
    throw new Error('The sign-in request expired. Start again from Sending controls.');
  }

  if (!/^[\w./-]{1,2048}$/.test(input.code)) throw new Error('Google returned an unexpected code.');

  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
    }).toString(),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) throw new Error(`Google refused the code exchange (HTTP ${response.status}).`);

  const token = (await response.json()) as { refresh_token?: unknown; scope?: unknown; id_token?: unknown };
  const granted = typeof token.scope === 'string' ? token.scope.split(' ').filter(Boolean) : [];

  if (!granted.includes(GMAIL_SEND_SCOPE) || granted.some((scope) => !ALLOWED_GRANTED.has(scope))) {
    throw new Error('Google granted a different scope than send-only. Nothing was saved.');
  }

  if (typeof token.refresh_token !== 'string' || token.refresh_token === '') {
    throw new Error('Google did not return a refresh token. Remove the app from your Google account and connect again.');
  }

  // The ID token comes straight from Google's token endpoint over TLS, so its claims can be read without a signature check (OIDC 3.1.3.7).
  let claims: { email?: unknown; email_verified?: unknown } = {};

  try {
    claims = JSON.parse(Buffer.from(String(token.id_token).split('.')[1] ?? '', 'base64url').toString('utf8'));
  } catch {
    // handled below
  }

  const mailbox = typeof claims.email === 'string' ? normalizeAddress(claims.email) : '';

  if (!mailbox || claims.email_verified !== true || mailbox !== normalizeAddress(config.expectedEmail)) {
    throw new Error('That Google mailbox is not the configured sender address. Nothing was saved.');
  }

  return { email: mailbox, refreshToken: token.refresh_token };
};

/** Best effort; the credential is deleted locally either way. */
export const revokeToken = async (refreshToken: string, fetch: typeof globalThis.fetch = globalThis.fetch): Promise<void> => {
  try {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: refreshToken }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // ignore
  }
};
