import type { FastifyReply, FastifyRequest } from 'fastify';

import { securityHeaders } from './frame.ts';

/** Headers on every top-level response: no scripts at all, styles only from this origin, never framed. */
export const SECURITY_HEADERS: Record<string, string> = securityHeaders({ frameAncestor: null, scripts: false, opener: false });

export const parseCookies = (header: string | undefined): Record<string, string> => {
  const cookies: Record<string, string> = {};

  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');

    if (index > 0) cookies[part.slice(0, index).trim()] = part.slice(index + 1).trim();
  }

  return cookies;
};

/**
 * Default: HttpOnly, SameSite=Strict, host-only.
 * `frame`: for the session inside the CRM frame. A Strict cookie is never stored in a cross-site frame
 * (localhost:2020 framing 127.0.0.1:3100), so it is SameSite=None, which needs Secure (browsers accept
 * Secure on http://127.0.0.1), and Partitioned: kept only under the CRM's top-level site, so another
 * site that frames or calls the sender never gets it, and it survives third-party cookie blocking.
 */
export const serializeCookie = (
  name: string,
  value: string,
  options: { maxAgeSeconds: number; secure: boolean; frame?: boolean },
): string =>
  [
    `${name}=${value}`,
    'Path=/',
    'HttpOnly',
    ...(options.frame ? ['SameSite=None', 'Partitioned'] : ['SameSite=Strict']),
    `Max-Age=${options.maxAgeSeconds}`,
    ...(options.secure || options.frame ? ['Secure'] : []),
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
