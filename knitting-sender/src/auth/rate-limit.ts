import type { Clock } from '../core/clock.ts';

/**
 * Sign-in rate limit. One owner, local only, so one shared bucket: 5 failures in
 * 15 minutes locks sign-in for 15 minutes. In memory; a restart clears it, and
 * each attempt also costs a slow scrypt hash.
 */
export class LoginLimiter {
  readonly #clock: Clock;
  readonly #maxFailures: number;
  readonly #windowMs: number;
  #failures: number[] = [];
  #lockedUntil = 0;

  constructor(clock: Clock, maxFailures = 5, windowMs = 15 * 60 * 1000) {
    this.#clock = clock;
    this.#maxFailures = maxFailures;
    this.#windowMs = windowMs;
  }

  /** Minutes left in a lockout, or 0 when sign-in is allowed. */
  lockedMinutes(): number {
    const remaining = this.#lockedUntil - this.#clock().getTime();

    return remaining > 0 ? Math.ceil(remaining / 60_000) : 0;
  }

  recordFailure(): void {
    const now = this.#clock().getTime();
    this.#failures = [...this.#failures.filter((at) => at > now - this.#windowMs), now];

    if (this.#failures.length >= this.#maxFailures) {
      this.#lockedUntil = now + this.#windowMs;
      this.#failures = [];
    }
  }

  recordSuccess(): void {
    this.#failures = [];
  }

  reset(): void {
    this.#failures = [];
    this.#lockedUntil = 0;
  }
}
