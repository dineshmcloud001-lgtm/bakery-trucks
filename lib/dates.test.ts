import { describe, expect, it } from 'vitest';
import { niceDate, todayIST } from './dates';

describe('India dates', () => {
  it('uses the India date, not UTC', () => {
    // 3 Dec 20:00 UTC = 4 Dec 01:30 IST
    expect(todayIST(new Date('2026-12-03T20:00:00Z'))).toBe('2026-12-04');
    // 3 Dec 18:29 UTC = 3 Dec 23:59 IST
    expect(todayIST(new Date('2026-12-03T18:29:00Z'))).toBe('2026-12-03');
  });
  it('formats a trip date', () => {
    expect(niceDate('2026-12-03')).toMatch(/3 Dec,? 2026/); // ICU versions differ on the comma
  });
});
