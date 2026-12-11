import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, sameWeekday, weekRange } from './dates';

describe('week moves', () => {
  it('counts days between two dates', () => {
    expect(daysBetween('2026-12-07', '2026-12-10')).toBe(3);
    expect(daysBetween('2026-12-10', '2026-12-07')).toBe(-3);
    expect(daysBetween('2026-12-28', '2027-01-01')).toBe(4);
  });

  it('keeps the weekday when the week changes', () => {
    // Thursday 10 December, next week: Thursday 17 December
    expect(sameWeekday('2026-12-10', '2026-12-07', '2026-12-14')).toBe('2026-12-17');
    // and back
    expect(sameWeekday('2026-12-17', '2026-12-14', '2026-12-07')).toBe('2026-12-10');
    // across the new year
    expect(sameWeekday('2026-12-30', '2026-12-28', '2027-01-04')).toBe('2027-01-06');
  });

  it('clamps a weekend date to Friday and a stray date to Monday', () => {
    expect(sameWeekday('2026-12-12', '2026-12-07', '2026-12-14')).toBe('2026-12-18');
    expect(sameWeekday('2026-12-01', '2026-12-07', '2026-12-14')).toBe('2026-12-14');
  });

  it('names the dates of a week for the swipe pill', () => {
    expect(weekRange('2026-12-14')).toBe('14–18 Dec');
    expect(weekRange('2026-12-28')).toBe('28 Dec – 1 Jan');
    expect(addDays('2026-12-14', 4)).toBe('2026-12-18');
  });
});
