import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

// scrypt N=2^17, r=8, p=1 (about 128 MiB and a few hundred ms per attempt).
const PARAMS = { N: 2 ** 17, r: 8, p: 1 };
const KEY_LENGTH = 64;
export const MIN_PASSWORD_LENGTH = 12;

const derive = (password: string, salt: Buffer, params: typeof PARAMS): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const options: ScryptOptions = { ...params, maxmem: 256 * params.N * params.r };

    scrypt(password.normalize('NFC'), salt, KEY_LENGTH, options, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });

/** Format: `scrypt$N$r$p$<salt b64>$<key b64>`. */
export const hashPassword = async (password: string): Promise<string> => {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const salt = randomBytes(16);
  const key = await derive(password, salt, PARAMS);

  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64'), key.toString('base64')].join('$');
};

export const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  const [scheme, n, r, p, salt, key] = stored.split('$');

  if (scheme !== 'scrypt' || !n || !r || !p || !salt || !key) return false;

  const params = { N: Number(n), r: Number(r), p: Number(p) };

  if (![params.N, params.r, params.p].every(Number.isSafeInteger) || params.N > 2 ** 20) return false;

  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), params);

  return expected.length === actual.length && timingSafeEqual(expected, actual);
};
