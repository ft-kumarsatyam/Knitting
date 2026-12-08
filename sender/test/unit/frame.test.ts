import { describe, expect, it } from 'vitest';

import { loadConfig } from '../../src/config.ts';
import { isFramedRequest, parseFrameAncestor, securityHeaders } from '../../src/http/frame.ts';

// docs/SINGLE_SCREEN_DESIGN.md: the CRM may frame the sender only from one exact, configured origin.
describe('SENDER_FRAME_ANCESTOR (the one CRM origin allowed to frame the sender)', () => {
  it('is off when not set or empty', () => {
    expect(parseFrameAncestor(undefined)).toBeNull();
    expect(parseFrameAncestor('')).toBeNull();
    expect(parseFrameAncestor('   ')).toBeNull();
  });

  it('accepts one exact origin: http only on this machine, otherwise https', () => {
    expect(parseFrameAncestor('http://localhost:2020')).toBe('http://localhost:2020');
    expect(parseFrameAncestor('http://127.0.0.1:2020')).toBe('http://127.0.0.1:2020');
    expect(parseFrameAncestor('https://crm.example.com')).toBe('https://crm.example.com');
    expect(parseFrameAncestor(' https://crm.example.com:8443 ')).toBe('https://crm.example.com:8443');
  });

  it.each([
    '*',
    'http://*',
    'https://*.example.com',
    "'self'",
    "'none'",
    'self',
    'localhost:2020',
    'http://localhost:2020/',
    'http://localhost:2020/path',
    'http://localhost:2020?x=1',
    'http://localhost:2020#x',
    'https://crm.example.com https://evil.example',
    'https://crm.example.com,https://evil.example',
    'https://crm.example.com;script-src *',
    'http://crm.example.com',
    'ftp://crm.example.com',
    'data:',
    'blob:https://crm.example.com',
    'https://user:pass@crm.example.com',
    'https://CRM.example.com',
  ])('refuses %j (wildcards, keywords, paths, lists, plain http off this machine)', (value) => {
    expect(() => parseFrameAncestor(value)).toThrow(/SENDER_FRAME_ANCESTOR/);
  });

  it('is read by loadConfig and stops start-up when invalid', () => {
    const base = { SENDER_DB_PASSWORD: 'x', SENDER_ENCRYPTION_KEY: 'y' };
    const files = { local: '/nonexistent/.env.local', admin: '/nonexistent/sender-db.env' };

    expect(loadConfig({ ...base }, files).frameAncestor).toBeNull();
    expect(loadConfig({ ...base, SENDER_FRAME_ANCESTOR: 'http://localhost:2020' }, files).frameAncestor).toBe('http://localhost:2020');
    expect(() => loadConfig({ ...base, SENDER_FRAME_ANCESTOR: '*' }, files)).toThrow(/SENDER_FRAME_ANCESTOR/);
  });
});

describe('framed requests', () => {
  it('counts only the browser-set Sec-Fetch-Dest iframe or frame as framed', () => {
    expect(isFramedRequest({ 'sec-fetch-dest': 'iframe' })).toBe(true);
    expect(isFramedRequest({ 'sec-fetch-dest': 'frame' })).toBe(true);
    expect(isFramedRequest({ 'sec-fetch-dest': 'document' })).toBe(false);
    expect(isFramedRequest({ 'sec-fetch-dest': 'embed' })).toBe(false);
    expect(isFramedRequest({})).toBe(false);
  });
});

describe('security headers', () => {
  it('refuse framing and scripts by default', () => {
    const headers = securityHeaders({ frameAncestor: null, scripts: false, opener: false });

    expect(headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    expect(headers['content-security-policy']).not.toMatch(/script-src/);
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['cross-origin-opener-policy']).toBe('same-origin');
  });

  it('allow exactly one origin to frame, never a wildcard, and drop X-Frame-Options only then', () => {
    const headers = securityHeaders({ frameAncestor: 'http://localhost:2020', scripts: true, opener: false });
    const csp = headers['content-security-policy']!;

    expect(csp).toMatch(/frame-ancestors http:\/\/localhost:2020;/);
    expect(csp).not.toMatch(/\*/);
    expect(csp).toMatch(/script-src 'self';/);
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
    expect(headers['x-frame-options']).toBeUndefined();
  });

  it('let the sign-in window keep its opener but never be framed', () => {
    const headers = securityHeaders({ frameAncestor: null, scripts: true, opener: true });

    expect(headers['cross-origin-opener-policy']).toBe('unsafe-none');
    expect(headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    expect(headers['x-frame-options']).toBe('DENY');
  });
});
