import { describe, expect, it } from 'vitest';

import { loadConfig } from '../../src/config.ts';

const files = { local: '/nonexistent/.env.local', admin: '/nonexistent/sender-db.env' };
const secrets = { SENDER_DB_PASSWORD: 'p', SENDER_ENCRYPTION_KEY: 'k' };

describe('configuration', () => {
  it('defaults to the fake CRM, fake Gmail, port 3100 and the 127.0.0.1 host only', () => {
    const config = loadConfig(secrets, files);

    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(3100);
    expect(config.allowedHosts).toEqual(['127.0.0.1:3100']);
    expect(config.crm.mode).toBe('fake');
    expect(config.gmail.mode).toBe('fake');
    expect(config.cookieSecure).toBe(false);
  });

  it('needs the CRM key setting for the real CRM client', () => {
    expect(() => loadConfig({ ...secrets, KNITTING_CRM_MODE: 'twenty' }, files)).toThrow(/KNITTING_CRM_API_KEY/);
    expect(loadConfig({ ...secrets, KNITTING_CRM_MODE: 'twenty', KNITTING_CRM_API_KEY: 'x' }, files).crm).toMatchObject({
      mode: 'twenty',
      url: 'http://localhost:2020',
    });
  });

  it('keeps the real Gmail adapter off until the owner sets the mailbox and OAuth client', () => {
    expect(() => loadConfig({ ...secrets, GMAIL_MODE: 'google' }, files)).toThrow(/SENDER_FROM_ADDRESS/);
    expect(() => loadConfig({ ...secrets, GMAIL_MODE: 'google', SENDER_FROM_ADDRESS: 'a@example.test' }, files)).toThrow(
      /GOOGLE_OAUTH_CLIENT_ID/,
    );
  });

  it('validates GMAIL_TIMEOUT_SECONDS: a number from 1 to 120 (G2 L6)', () => {
    expect(loadConfig(secrets, files).gmailTimeoutMs).toBe(20_000);
    expect(loadConfig({ ...secrets, GMAIL_TIMEOUT_SECONDS: '30' }, files).gmailTimeoutMs).toBe(30_000);
    expect(loadConfig({ ...secrets, GMAIL_TIMEOUT_SECONDS: '2.5' }, files).gmailTimeoutMs).toBe(2_500);

    for (const bad of ['', 'abc', '0', '-5', '0.5', '121', '1e9', 'Infinity', 'NaN', '20s']) {
      expect(() => loadConfig({ ...secrets, GMAIL_TIMEOUT_SECONDS: bad }, files), bad).toThrow(/GMAIL_TIMEOUT_SECONDS/);
    }
  });

  it('refuses unknown modes and missing generated secrets', () => {
    expect(() => loadConfig({ ...secrets, GMAIL_MODE: 'smtp' }, files)).toThrow();
    expect(() => loadConfig({}, files)).toThrow(/SENDER_DB_PASSWORD/);
  });
});
