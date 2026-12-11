import { buildMime, type OutgoingEmail } from './mime.ts';
import type { GmailReadiness, GmailResult, GmailSender } from './types.ts';

/** Where the encrypted refresh token lives (see gmail/credential-store.ts). */
export interface CredentialStore {
  load(): Promise<{ email: string; refreshToken: string } | null>;
  save(value: { email: string; refreshToken: string }): Promise<void>;
  remove(): Promise<void>;
}

export type GoogleGmailOptions = {
  clientId: string;
  clientSecret: string;
  store: CredentialStore;
  fetch?: typeof globalThis.fetch;
  tokenTimeoutMs?: number;
};

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

/**
 * The real Gmail adapter (scope gmail.send). Off unless the owner configures it
 * (GMAIL_MODE=google plus OAuth client settings) and connects a mailbox.
 * One HTTP call to the send endpoint per message; never retries.
 */
export class GoogleGmail implements GmailSender {
  readonly kind = 'google' as const;
  readonly #options: GoogleGmailOptions;
  readonly #fetch: typeof globalThis.fetch;

  constructor(options: GoogleGmailOptions) {
    if (!options.fetch && (process.env.VITEST || process.env.NODE_ENV === 'test')) {
      throw new Error('The real Gmail adapter cannot run in tests without an injected fetch.');
    }

    this.#options = options;
    this.#fetch = options.fetch ?? globalThis.fetch;
  }

  async readiness(): Promise<GmailReadiness> {
    const credential = await this.#options.store.load();

    return credential ? { ready: true, fromAddress: credential.email } : { ready: false, reason: 'Gmail is not connected.' };
  }

  async #accessToken(refreshToken: string): Promise<string | null> {
    try {
      const response = await this.#fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: this.#options.clientId,
          client_secret: this.#options.clientSecret,
        }).toString(),
        signal: AbortSignal.timeout(this.#options.tokenTimeoutMs ?? 10_000),
      });

      if (!response.ok) return null;

      const payload = (await response.json()) as { access_token?: unknown };

      return typeof payload.access_token === 'string' ? payload.access_token : null;
    } catch {
      return null;
    }
  }

  async send(email: OutgoingEmail, signal: AbortSignal): Promise<GmailResult> {
    const credential = await this.#options.store.load();

    if (!credential) return { kind: 'refused', code: 'not_connected', detail: 'Gmail is not connected.' };

    const raw = Buffer.from(buildMime(email), 'utf8').toString('base64url');

    // The send endpoint has not been called yet, so any failure here is a definite "not sent".
    const accessToken = await this.#accessToken(credential.refreshToken);

    if (!accessToken) {
      return { kind: 'refused', code: 'token_refresh_failed', detail: 'Google did not issue an access token. Reconnect Gmail.' };
    }

    let response: Response;

    try {
      response = await this.#fetch(SEND_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(email.threadId ? { raw, threadId: email.threadId } : { raw }),
        signal,
      });
    } catch {
      return { kind: 'ambiguous', code: 'connection_dropped', detail: 'the connection dropped' };
    }

    const status = response.status;

    if (status >= 200 && status < 300) {
      try {
        const payload = (await response.json()) as { id?: unknown; threadId?: unknown };

        if (typeof payload.id === 'string' && payload.id !== '') {
          return { kind: 'accepted', messageId: payload.id, threadId: typeof payload.threadId === 'string' ? payload.threadId : '' };
        }
      } catch {
        // fall through
      }

      return { kind: 'ambiguous', code: 'unreadable_reply', detail: `Gmail answered HTTP ${status} without a message id` };
    }

    // 408 means the request may not have been read in full: treat as ambiguous.
    if (status >= 400 && status < 500 && status !== 408) {
      return { kind: 'refused', code: 'gmail_refused', detail: `HTTP ${status}` };
    }

    return { kind: 'ambiguous', code: 'server_error', detail: `Gmail returned a server error (${status})` };
  }
}
