import type { Clock } from '../core/clock.ts';

export type LoginAttempt = { ok: true } | { ok: false; lockedMinutes: number };

/**
 * Sign-in rate limit. One owner, local only, so one shared bucket: 5 attempts
 * in 15 minutes that did not succeed lock sign-in for 15 minutes. In memory; a
 * restart clears it.
 *
 * Every attempt is counted when it starts, before the slow password hash, so
 * parallel requests cannot all reach the hash before the first one fails. A
 * successful sign-in clears the count.
 */
export class LoginLimiter {
  readonly #clock: Clock;
  readonly #maxAttempts: number;
  readonly #windowMs: number;
  #attempts: number[] = [];
  #lockedUntil = 0;

  constructor(clock: Clock, maxAttempts = 5, windowMs = 15 * 60 * 1000) {
    this.#clock = clock;
    this.#maxAttempts = maxAttempts;
    this.#windowMs = windowMs;
  }

  /** Minutes left in a lockout, or 0 when sign-in is allowed. */
  lockedMinutes(): number {
    const remaining = this.#lockedUntil - this.#clock().getTime();

    return remaining > 0 ? Math.ceil(remaining / 60_000) : 0;
  }

  /** Call before checking the password. Counts the attempt as failed until `succeeded()`. */
  begin(): LoginAttempt {
    const locked = this.lockedMinutes();

    if (locked > 0) return { ok: false, lockedMinutes: locked };

    const now = this.#clock().getTime();
    this.#attempts = [...this.#attempts.filter((at) => at > now - this.#windowMs), now];

    // This attempt is the last one allowed; later ones wait out the lock.
    if (this.#attempts.length >= this.#maxAttempts) {
      this.#lockedUntil = now + this.#windowMs;
      this.#attempts = [];
    }

    return { ok: true };
  }

  /** The right password: the earlier attempts no longer count. */
  succeeded(): void {
    this.#attempts = [];
    this.#lockedUntil = 0;
  }

  reset(): void {
    this.#attempts = [];
    this.#lockedUntil = 0;
  }
}
