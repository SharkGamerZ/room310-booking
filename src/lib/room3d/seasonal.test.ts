import { describe, expect, it } from 'vitest';
import { isTreeSeason, monthOf } from './seasonal';

describe('December tree rule', () => {
  it('reads the month of an ISO date', () => {
    expect(monthOf('2026-12-09')).toBe(12);
    expect(monthOf('2027-01-04')).toBe(1);
    expect(monthOf('2026-13-01')).toBeNull();
    expect(monthOf('9 Dec')).toBeNull();
    expect(monthOf(undefined)).toBeNull();
  });

  it('shows the tree on every December date and on no other', () => {
    expect(isTreeSeason('2026-12-01')).toBe(true);
    expect(isTreeSeason('2026-12-31')).toBe(true);
    expect(isTreeSeason('2026-11-30')).toBe(false);
    expect(isTreeSeason('2027-01-01')).toBe(false);
    expect(isTreeSeason('2027-07-15')).toBe(false);
    expect(isTreeSeason('')).toBe(false);
  });
});
