import type { SecretBox } from '../crypto/secret-box.ts';
import type { Db } from '../db/pool.ts';
import type { CredentialStore } from './google-gmail.ts';
import { GMAIL_SEND_SCOPE } from './google-oauth.ts';

/** The Gmail refresh token, encrypted with SENDER_ENCRYPTION_KEY (AES-256-GCM) in gmail_credential. */
export class DbCredentialStore implements CredentialStore {
  readonly #db: Db;
  readonly #box: SecretBox;

  constructor(db: Db, box: SecretBox) {
    this.#db = db;
    this.#box = box;
  }

  async load(): Promise<{ email: string; refreshToken: string } | null> {
    const { rows } = await this.#db.query('SELECT email, refresh_token_encrypted FROM gmail_credential WHERE id = 1');

    return rows[0] ? { email: rows[0].email, refreshToken: this.#box.open(rows[0].refresh_token_encrypted) } : null;
  }

  async connectedAt(): Promise<{ email: string; connectedAt: Date } | null> {
    const { rows } = await this.#db.query('SELECT email, connected_at FROM gmail_credential WHERE id = 1');

    return rows[0] ? { email: rows[0].email, connectedAt: rows[0].connected_at } : null;
  }

  async save(value: { email: string; refreshToken: string }): Promise<void> {
    await this.#db.query(
      `INSERT INTO gmail_credential (id, email, scope, refresh_token_encrypted, connected_at) VALUES (1, $1, $2, $3, now())
       ON CONFLICT (id) DO UPDATE SET email = $1, scope = $2, refresh_token_encrypted = $3, connected_at = now()`,
      [value.email, GMAIL_SEND_SCOPE, this.#box.seal(value.refreshToken)],
    );
  }

  async remove(): Promise<void> {
    await this.#db.query('DELETE FROM gmail_credential WHERE id = 1');
  }
}
