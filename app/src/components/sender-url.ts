export const SENDER_URL_VARIABLE = 'SENDER_URL';
export const DEFAULT_SENDER_URL = 'http://127.0.0.1:3100';

/**
 * The address the Approvals page frames (docs/SINGLE_SCREEN_DESIGN.md). An IFRAME widget's address is fixed
 * when the app is built: it cannot follow the SENDER_URL setting. For another sender address (for example
 * https://sender.example.com on a server), change this line and reinstall the app.
 */
export const SENDER_EMBED_URL = `${DEFAULT_SENDER_URL}/embed`;

export type SenderUrl = { kind: 'ok'; url: string } | { kind: 'missing' } | { kind: 'invalid'; value: string };

export const parseSenderUrl = (raw: string | undefined): SenderUrl => {
  const value = raw?.trim() ?? '';

  if (value === '') {
    return { kind: 'missing' };
  }

  try {
    const parsed = new URL(value);

    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.search || parsed.hash) {
      return { kind: 'invalid', value };
    }

    return { kind: 'ok', url: `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}` };
  } catch {
    return { kind: 'invalid', value };
  }
};

// The sender's /open route hands over to the message page on its own origin, so the session cookie is sent (DESIGN_SPEC 2.6).
export const senderReviewUrl = (senderUrl: string, draftId: string): string =>
  `${senderUrl}/open?crm=${encodeURIComponent(draftId)}`;
