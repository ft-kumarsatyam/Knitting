import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import type { Clock } from '../core/clock.ts';
import type { Db } from '../db/pool.ts';

export const SESSION_COOKIE = 'knitting_sender_session';
export const LOGIN_COOKIE = 'knitting_sender_login';
const ABSOLUTE_MS = 12 * 60 * 60 * 1000;
const IDLE_MS = 2 * 60 * 60 * 1000;

export type Session = {
  tokenHash: string;
  login: string;
  csrfToken: string;
  oauthState: string | null;
  oauthStateUntil: Date | null;
};

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export const randomToken = (): string => randomBytes(32).toString('base64url');

export const safeEqual = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  return left.length === right.length && timingSafeEqual(left, right);
};

export const getOwner = async (db: Db): Promise<{ login: string; passwordHash: string } | null> => {
  const { rows } = await db.query('SELECT login, password_hash FROM owner_account WHERE id = 1');

  return rows[0] ? { login: rows[0].login, passwordHash: rows[0].password_hash } : null;
};

/** Only the hash of the session token is stored. */
export const createSession = async (db: Db, login: string, clock: Clock): Promise<{ token: string; maxAgeSeconds: number }> => {
  const token = randomToken();
  const now = clock();

  await db.query(
    'INSERT INTO session (token_hash, csrf_token, login, created_at, last_seen_at, expires_at) VALUES ($1, $2, $3, $4, $4, $5)',
    [hashToken(token), randomToken(), login, now, new Date(now.getTime() + ABSOLUTE_MS)],
  );
  await db.query('DELETE FROM session WHERE expires_at < $1', [now]);

  return { token, maxAgeSeconds: ABSOLUTE_MS / 1000 };
};

export const loadSession = async (db: Db, token: string | undefined, clock: Clock): Promise<Session | null> => {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;

  const now = clock();
  const { rows } = await db.query(
    `UPDATE session SET last_seen_at = $2
      WHERE token_hash = $1 AND expires_at > $2 AND last_seen_at > $3
      RETURNING token_hash, login, csrf_token, oauth_state, oauth_state_until`,
    [hashToken(token), now, new Date(now.getTime() - IDLE_MS)],
  );
  const row = rows[0];

  return row
    ? {
        tokenHash: row.token_hash,
        login: row.login,
        csrfToken: row.csrf_token,
        oauthState: row.oauth_state,
        oauthStateUntil: row.oauth_state_until,
      }
    : null;
};

export const destroySession = async (db: Db, tokenHash: string): Promise<void> => {
  await db.query('DELETE FROM session WHERE token_hash = $1', [tokenHash]);
};

export const setOAuthState = async (db: Db, tokenHash: string, state: string | null, until: Date | null): Promise<void> => {
  await db.query('UPDATE session SET oauth_state = $2, oauth_state_until = $3 WHERE token_hash = $1', [tokenHash, state, until]);
};
