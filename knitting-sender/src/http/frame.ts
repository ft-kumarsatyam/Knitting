/**
 * Showing the sender inside one CRM page (docs/SINGLE_SCREEN_DESIGN.md, CONTRACT.md section 8).
 *
 * - Framing is allowed only for a request the browser marks as a frame load (Sec-Fetch-Dest),
 *   and only for the one exact origin in SENDER_FRAME_ANCESTOR. Otherwise frame-ancestors 'none'.
 * - Framed pages get a small same-origin script (the uncovered-button check and the sign-in hand-over).
 *   Top-level pages keep no scripts at all, except the sign-in window.
 */

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** One exact origin, or null when unset. http is allowed only on this machine. Anything else stops start-up. */
export const parseFrameAncestor = (raw: string | undefined): string | null => {
  const value = (raw ?? '').trim();

  if (value === '') return null;

  const fail = (): never => {
    throw new Error(
      'SENDER_FRAME_ANCESTOR must be one exact origin such as https://crm.example.com (http only for localhost or 127.0.0.1), with no path, wildcard or list.',
    );
  };

  if (!/^https?:\/\/[A-Za-z0-9.:[\]-]+$/.test(value)) return fail();

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    return fail();
  }

  if (url.origin !== value) return fail();
  if (url.protocol === 'http:' && !LOOPBACK.has(url.hostname)) return fail();

  return url.origin;
};

/** Browsers set Sec-Fetch-Dest themselves; page scripts cannot. A browser that sends none is treated as top level. */
export const isFramedRequest = (headers: Record<string, string | string[] | undefined>): boolean => {
  const dest = headers['sec-fetch-dest'];

  return dest === 'iframe' || dest === 'frame';
};

export type HeaderOptions = {
  /** The origin allowed to frame this response, or null for frame-ancestors 'none'. */
  frameAncestor: string | null;
  /** Allow same-origin script files (never inline). */
  scripts: boolean;
  /** The sign-in window must keep its opener (the frame) to hand the session over. */
  opener: boolean;
};

export const securityHeaders = (o: HeaderOptions): Record<string, string> => {
  const csp = [
    "default-src 'none'",
    ...(o.scripts ? ["script-src 'self'"] : []),
    "style-src 'self'",
    "img-src 'self'",
    "form-action 'self' https://accounts.google.com",
    `frame-ancestors ${o.frameAncestor ?? "'none'"}`,
    "base-uri 'none'",
  ].join('; ');

  return {
    'content-security-policy': csp,
    // X-Frame-Options cannot name one origin. Every browser that understands frame-ancestors ignores it,
    // so it is sent only when framing is refused.
    ...(o.frameAncestor ? {} : { 'x-frame-options': 'DENY' }),
    'x-content-type-options': 'nosniff',
    // same-origin (not no-referrer) so browsers still send Origin on form posts.
    'referrer-policy': 'same-origin',
    'cache-control': 'no-store',
    'cross-origin-opener-policy': o.opener ? 'unsafe-none' : 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    vary: 'Sec-Fetch-Dest',
  };
};
