import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { buildMime, type OutgoingEmail } from './mime.ts';
import type { GmailReadiness, GmailResult, GmailSender } from './types.ts';

export type FakeGmailMode = 'accept' | 'refuse' | 'server-error' | 'timeout' | 'throw' | 'garbled';

/**
 * Stand-in for Gmail. Sends nothing. The default for every environment until the
 * owner configures the Google adapter. Optionally appends each accepted message to
 * a local outbox file so the demo shows what would have gone out.
 */
export class FakeGmail implements GmailSender {
  readonly kind = 'fake' as const;
  readonly sent: (OutgoingEmail & { messageId: string })[] = [];
  calls = 0;
  mode: FakeGmailMode = 'accept';
  delayMs = 0;
  readonly #fromAddress: string;
  readonly #outboxFile: string | undefined;

  constructor(options: { fromAddress: string; outboxFile?: string }) {
    this.#fromAddress = options.fromAddress;
    this.#outboxFile = options.outboxFile;
  }

  async readiness(): Promise<GmailReadiness> {
    return { ready: true, fromAddress: this.#fromAddress };
  }

  async send(email: OutgoingEmail, signal: AbortSignal): Promise<GmailResult> {
    this.calls += 1;
    buildMime(email); // same validation as the real adapter

    if (this.delayMs > 0 || this.mode === 'timeout') {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, this.mode === 'timeout' ? 60_000 : this.delayMs);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('aborted'));
        });
      });
    }

    switch (this.mode) {
      case 'refuse':
        return { kind: 'refused', code: 'gmail_refused', detail: 'HTTP 400: invalid recipient (fake Gmail)' };
      case 'server-error':
        return { kind: 'ambiguous', code: 'server_error', detail: 'HTTP 503 (fake Gmail)' };
      case 'throw':
        throw new Error('fake: connection reset');
      case 'garbled':
        return { kind: 'ambiguous', code: 'unreadable_reply', detail: 'HTTP 200 without a message id (fake Gmail)' };
      default: {
        const messageId = `fake-${Date.now().toString(36)}-${this.calls}`;
        this.sent.push({ ...email, messageId });

        if (this.#outboxFile) {
          // The attachment is logged by name, size and SHA-256, not its bytes.
          const { attachment, ...text } = email;
          const file = attachment
            ? { filename: attachment.filename, size: attachment.content.length, sha256: createHash('sha256').update(attachment.content).digest('hex') }
            : undefined;
          mkdirSync(dirname(this.#outboxFile), { recursive: true });
          appendFileSync(
            this.#outboxFile,
            `${JSON.stringify({ at: new Date().toISOString(), messageId, ...text, ...(file ? { attachment: file } : {}) })}\n`,
            { mode: 0o600 },
          );
        }

        return { kind: 'accepted', messageId, threadId: `thread-${messageId}` };
      }
    }
  }
}
