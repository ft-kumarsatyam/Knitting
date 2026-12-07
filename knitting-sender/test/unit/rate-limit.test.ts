import { describe, expect, it } from 'vitest';

import { LoginLimiter } from '../../src/auth/rate-limit.ts';

describe('sign-in rate limit counts attempts before the slow hash (G2 L4)', () => {
  it('admits at most 5 attempts that have not finished yet', () => {
    const now = new Date('2026-03-15T06:00:00Z');
    const limiter = new LoginLimiter(() => now);
    const admitted = Array.from({ length: 12 }, () => limiter.begin());

    expect(admitted.filter((attempt) => attempt.ok)).toHaveLength(5);
    expect(admitted.slice(5).every((attempt) => !attempt.ok && attempt.lockedMinutes === 15)).toBe(true);
  });

  it('a right password clears the count; wrong ones keep counting', () => {
    const now = new Date('2026-03-15T06:00:00Z');
    const limiter = new LoginLimiter(() => now);

    for (let attempt = 0; attempt < 4; attempt++) expect(limiter.begin().ok).toBe(true);
    limiter.succeeded();

    for (let attempt = 0; attempt < 5; attempt++) expect(limiter.begin().ok).toBe(true);
    expect(limiter.begin()).toEqual({ ok: false, lockedMinutes: 15 });
  });

  it('the lock ends after 15 minutes', () => {
    const clock = { now: new Date('2026-03-15T06:00:00Z') };
    const limiter = new LoginLimiter(() => clock.now);

    for (let attempt = 0; attempt < 5; attempt++) limiter.begin();
    expect(limiter.begin().ok).toBe(false);

    clock.now = new Date('2026-03-15T06:15:01Z');
    expect(limiter.begin().ok).toBe(true);
  });
});
