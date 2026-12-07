import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { hashPassword, verifyPassword } from '../../src/auth/password.ts';
import { SecretBox } from '../../src/crypto/secret-box.ts';

describe('secret box (refresh tokens at rest)', () => {
  const key = randomBytes(32).toString('base64');

  it('round-trips and never stores the plaintext', () => {
    const box = new SecretBox(key);
    const sealed = box.seal('1//refresh-token-value');

    expect(sealed).not.toContain('refresh-token-value');
    expect(box.open(sealed)).toBe('1//refresh-token-value');
  });

  it('uses a fresh nonce each time', () => {
    const box = new SecretBox(key);

    expect(box.seal('same')).not.toBe(box.seal('same'));
  });

  it('rejects tampered ciphertext and the wrong key', () => {
    const box = new SecretBox(key);
    const sealed = box.seal('token');
    const parts = sealed.split(':');
    const ct = Buffer.from(parts[3]!, 'base64');
    ct[0] = ct[0]! ^ 1;
    const tampered = [...parts.slice(0, 3), ct.toString('base64')].join(':');

    expect(() => box.open(tampered)).toThrow();
    expect(() => new SecretBox(randomBytes(32).toString('base64')).open(sealed)).toThrow();
  });

  it('refuses keys that are not 32 bytes', () => {
    expect(() => new SecretBox(randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
  });
});

describe('owner password hash', () => {
  it('is salted and slow (scrypt) and verifies only the right password', async () => {
    const one = await hashPassword('correct horse battery staple');
    const two = await hashPassword('correct horse battery staple');

    expect(one).toMatch(/^scrypt\$/);
    expect(one).not.toBe(two);
    expect(await verifyPassword('correct horse battery staple', one)).toBe(true);
    expect(await verifyPassword('wrong', one)).toBe(false);
    expect(await verifyPassword('anything', 'garbage')).toBe(false);
  });

  it('refuses short passwords', async () => {
    await expect(hashPassword('short')).rejects.toThrow(/12/);
  });
});
