import { describe, expect, it } from 'vitest';

import { kolkataDayKey, kolkataMonthKey } from '../../src/core/clock.ts';

describe('Asia/Kolkata month and day keys', () => {
  it('rolls the month at 18:30 UTC on the last day (midnight IST)', () => {
    expect(kolkataMonthKey(new Date('2026-01-31T18:29:59.999Z'))).toBe('2026-01');
    expect(kolkataMonthKey(new Date('2026-01-31T18:30:00.000Z'))).toBe('2026-02');
  });

  it('rolls the year at the IST new year, not the UTC one', () => {
    expect(kolkataMonthKey(new Date('2026-12-31T18:29:59Z'))).toBe('2026-12');
    expect(kolkataMonthKey(new Date('2026-12-31T18:30:00Z'))).toBe('2027-01');
    expect(kolkataMonthKey(new Date('2027-01-01T00:00:00Z'))).toBe('2027-01');
  });

  it('rolls the day at midnight IST', () => {
    expect(kolkataDayKey(new Date('2026-03-10T18:29:59Z'))).toBe('2026-03-10');
    expect(kolkataDayKey(new Date('2026-03-10T18:30:00Z'))).toBe('2026-03-11');
  });

  it('handles leap day', () => {
    expect(kolkataDayKey(new Date('2028-02-28T18:30:00Z'))).toBe('2028-02-29');
    expect(kolkataMonthKey(new Date('2028-02-29T18:30:00Z'))).toBe('2028-03');
  });
});
