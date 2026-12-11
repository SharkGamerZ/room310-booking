import { describe, expect, it } from 'vitest';
import {
  closedDaysInRange,
  easterMonday,
  easterSunday,
  nationalHolidayOn,
  nationalHolidays
} from '../worker/holidays';
import {
  canBook,
  canMarkAway,
  isBookableDate,
  type Person,
  type RoomState
} from '../worker/rules';

describe('Easter', () => {
  it('computes Easter Sunday for known years', () => {
    expect(easterSunday(2024)).toEqual({ month: 3, day: 31 });
    expect(easterSunday(2025)).toEqual({ month: 4, day: 20 });
    expect(easterSunday(2026)).toEqual({ month: 4, day: 5 });
    expect(easterSunday(2027)).toEqual({ month: 3, day: 28 });
    expect(easterSunday(2000)).toEqual({ month: 4, day: 23 });
    expect(easterSunday(2038)).toEqual({ month: 4, day: 25 });
    expect(easterSunday(1818)).toEqual({ month: 3, day: 22 });
  });

  it('gives Easter Monday as the next day, across a month end', () => {
    expect(easterMonday(2026)).toBe('2026-04-06');
    expect(easterMonday(2027)).toBe('2027-03-29');
    expect(easterMonday(2025)).toBe('2025-04-21');
    // Easter on 31 March: Monday is 1 April.
    expect(easterMonday(2024)).toBe('2024-04-01');
    // Easter on 30 April would roll into May, 25 April 2038 stays in April.
    expect(easterMonday(2038)).toBe('2038-04-26');
  });
});

describe('national holidays', () => {
  it('lists the fixed days, Easter Monday and the Rome patron day', () => {
    const dates = nationalHolidays(2026).map((day) => day.date);
    expect(dates).toEqual([
      '2026-01-01',
      '2026-01-06',
      '2026-04-06',
      '2026-04-25',
      '2026-05-01',
      '2026-06-02',
      '2026-06-29',
      '2026-08-15',
      '2026-10-04',
      '2026-11-01',
      '2026-12-08',
      '2026-12-25',
      '2026-12-26'
    ]);
    expect(nationalHolidays(2026).every((day) => day.label.length > 0)).toBe(true);
  });

  it('works for any year', () => {
    expect(nationalHolidays(2031).map((day) => day.date)).toContain(easterMonday(2031));
    expect(nationalHolidayOn('2030-06-29')?.label).toMatch(/Rome/);
    expect(nationalHolidayOn('2030-06-30')).toBeUndefined();
  });

  it('closedDaysInRange adds admin rows, honours overrides and crosses years', () => {
    const closed = closedDaysInRange('2026-12-01', '2027-01-07', [
      { date: '2026-12-07', label: 'Office closed', source: 'admin' },
      { date: '2026-12-24', label: 'Christmas closure', source: 'admin' },
      { date: '2026-12-26', label: '', source: 'open' }
    ]);
    expect(closed.map((day) => day.date)).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-24',
      '2026-12-25',
      '2027-01-01',
      '2027-01-06'
    ]);
    expect(closed[0]).toMatchObject({ label: 'Office closed', source: 'admin' });
    expect(closed[1]).toMatchObject({ source: 'national' });
  });

  it('an admin row on a built-in date keeps its own label; empty labels get a default', () => {
    const closed = closedDaysInRange('2026-12-25', '2026-12-25', [
      { date: '2026-12-25', label: '  ', source: 'admin' }
    ]);
    expect(closed).toEqual([
      { date: '2026-12-25', label: 'Office closed', source: 'admin' }
    ]);
  });
});

const people: Person[] = [
  { id: 'lorenzo', name: 'Lorenzo', fixedSeat: 1 },
  { id: 'marco', name: 'Marco', fixedSeat: null }
];

function state(closed: Array<{ date: string; label: string }>): RoomState {
  return { people, bookings: [], away: [], closedDays: closed };
}

describe('closed days in the booking rules', () => {
  const TODAY = '2026-12-10';
  const closed = [{ date: '2026-12-24', label: 'Christmas closure' }];

  it('refuses a booking on a closed day with the label as reason', () => {
    const result = canBook(state(closed), 'marco', '2026-12-24', 2, 9, 13, TODAY);
    expect(result).toMatchObject({ ok: false, code: 'closed' });
    expect(result.ok === false && result.reason).toContain('Christmas closure');
  });

  it('refuses away on a closed day, allows the day next to it', () => {
    expect(
      canMarkAway(state(closed), 'lorenzo', '2026-12-24', 9, 13, TODAY)
    ).toMatchObject({ ok: false, code: 'closed' });
    expect(canMarkAway(state(closed), 'lorenzo', '2026-12-28', 9, 13, TODAY)).toEqual({ ok: true });
    expect(canBook(state(closed), 'marco', '2026-12-28', 2, 9, 13, TODAY)).toEqual({ ok: true });
  });

  it('weekend and past still win over closed, a state without closed days is open', () => {
    expect(isBookableDate('2026-12-12', TODAY, state([{ date: '2026-12-12', label: 'x' }]))).toMatchObject({
      code: 'weekend'
    });
    expect(isBookableDate('2026-12-09', TODAY, state([{ date: '2026-12-09', label: 'x' }]))).toMatchObject({
      code: 'past'
    });
    expect(isBookableDate('2026-12-24', TODAY)).toEqual({ ok: true });
  });
});
