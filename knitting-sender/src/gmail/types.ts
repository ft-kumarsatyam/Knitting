import type { OutgoingEmail } from './mime.ts';

/**
 * accepted:  Gmail returned a message id. The only result that may become `sent`.
 * refused:   Gmail definitely did not send (4xx before acceptance, or the send call was never made).
 * ambiguous: anything else (timeout, 5xx, dropped connection, unreadable reply, the sender stopped
 *            while waiting). Becomes `unknown`.
 */
export type RefusedCode = 'gmail_refused' | 'not_connected' | 'token_refresh_failed';
export type AmbiguousCode = 'timeout' | 'server_error' | 'connection_dropped' | 'unreadable_reply' | 'stopped';

export type GmailResult =
  | { kind: 'accepted'; messageId: string; threadId: string }
  | { kind: 'refused'; code: RefusedCode; detail: string }
  | { kind: 'ambiguous'; code: AmbiguousCode; detail: string };

export type GmailReadiness = { ready: true; fromAddress: string } | { ready: false; reason: string };

export interface GmailSender {
  readonly kind: 'fake' | 'google';
  readiness(): Promise<GmailReadiness>;
  /** Called at most once per reservation. Must not retry internally. */
  send(email: OutgoingEmail, signal: AbortSignal): Promise<GmailResult>;
}
