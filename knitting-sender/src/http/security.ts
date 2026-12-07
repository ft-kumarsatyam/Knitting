import type { FastifyReply, FastifyRequest } from 'fastify';

/** Headers on every response. No scripts at all; styles only from this origin. */
export const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy':
    "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  // same-origin (not no-referrer) so browsers still send Origin on form posts.
  'referrer-policy': 'same-origin',
  'cache-control': 'no-store',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

export const parseCookies = (header: string | undefined): Record<string, string> => {
  const cookies: Record<string, string> = {};

  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');

    if (index > 0) cookies[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  }

  return cookies;
};

export const serializeCookie = (
  name: string,
  value: string,
  options: { maxAgeSeconds: number; secure: boolean },
): string =>
  [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${options.maxAgeSeconds}`,
    ...(options.secure ? ['Secure'] : []),
  ].join('; ');

export const appendCookie = (reply: FastifyReply, cookie: string): void => {
  const existing = reply.getHeader('set-cookie');
  const list = existing === undefined ? [] : Array.isArray(existing) ? existing.map(String) : [String(existing)];
  reply.header('set-cookie', [...list, cookie]);
};

/** True when the request came from one of our own pages. */
export const sameOrigin = (request: FastifyRequest, allowedOrigins: string[]): boolean => {
  const origin = request.headers.origin;

  if (typeof origin === 'string' && origin !== '') return allowedOrigins.includes(origin);

  const referer = request.headers.referer;

  return typeof referer === 'string' && allowedOrigins.some((allowed) => referer.startsWith(`${allowed}/`));
};

/** A local path only (no scheme, no host, no backslashes). */
export const safeNext = (value: unknown): string =>
  typeof value === 'string' && /^\/(?![/\\])[A-Za-z0-9/_?=&%.#-]*$/.test(value) && value.length < 500 ? value : '/';

export const formValue = (form: Record<string, string>, name: string): string => {
  const value = form[name];

  return typeof value === 'string' ? value : '';
};
