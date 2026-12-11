import { describe, expect, it } from 'vitest';
import {
  asWeek,
  closedLabel,
  dayEvents,
  dayRoster,
  freeSeatCount,
  hoursText,
  isOpenDay,
  nextOpenDay,
  phaseAt,
  whoIsIn,
  type TvData
} from './summary';

// Thursday 10 December 2026. Lorenzo has seat 1 (fixed), Marco books seat 3, Elia seat 6.
function data(overrides: Partial<TvData> = {}): TvData {
  return {
    serverTime: '2026-12-10T09:00:00.000Z',
    today: '2026-12-10',
    nowHour: 10,
    rangeStart: '2026-12-07',
    rangeEnd: '2026-12-20',
    people: [
      { id: 'p-lorenzo', name: 'Lorenzo', fixedSeat: 1 },
      { id: 'p-marco', name: 'Marco', fixedSeat: null },
      { id: 'p-elia', name: 'Elia', fixedSeat: null }
    ],
    bookings: [
      { id: 'b1', personId: 'p-marco', date: '2026-12-10', seat: 3, startHour: 9, endHour: 17, isGuest: false, guestName: null, name: 'Marco' },
      { id: 'b2', personId: 'p-elia', date: '2026-12-10', seat: 6, startHour: 13, endHour: 18, isGuest: false, guestName: null, name: 'Elia' },
      { id: 'b3', personId: 'p-marco', date: '2026-12-11', seat: 3, startHour: 10, endHour: 12, isGuest: false, guestName: null, name: 'Marco' }
    ],
    away: [],
    closed: [{ date: '2026-12-24', label: 'Christmas closure' }],
    ...overrides
  };
}

describe('who is in', () => {
  it('lists fixed owners and bookings by seat at a whole hour', () => {
    const week = asWeek(data());
    expect(whoIsIn(week, '2026-12-10', 10)).toEqual([
      { seat: 1, name: 'Lorenzo', isGuest: false },
      { seat: 3, name: 'Marco', isGuest: false }
    ]);
    expect(whoIsIn(week, '2026-12-10', 14).map((p) => p.name)).toEqual(['Lorenzo', 'Marco', 'Elia']);
  });

  it('counts free seats', () => {
    const week = asWeek(data());
    expect(freeSeatCount(week, '2026-12-10', 10)).toBe(8);
    expect(freeSeatCount(week, '2026-12-10', 14)).toBe(7);
  });

  it('drops a fixed owner who marked the hour as away', () => {
    const away = [{ personId: 'p-lorenzo', date: '2026-12-10', startHour: 10, endHour: 12 }];
    const week = asWeek(data({ away }));
    expect(whoIsIn(week, '2026-12-10', 10).map((p) => p.name)).toEqual(['Marco']);
    expect(whoIsIn(week, '2026-12-10', 12).map((p) => p.name)).toEqual(['Lorenzo', 'Marco']);
  });
});

describe('dayEvents', () => {
  it('lists later arrivals and leaves, earliest first, not the closing-time exit', () => {
    const events = dayEvents(asWeek(data()), '2026-12-10', 10);
    expect(events).toEqual([
      { hour: 13, kind: 'arrives', name: 'Elia', seat: 6 },
      { hour: 17, kind: 'leaves', name: 'Marco', seat: 3 },
      { hour: 18, kind: 'leaves', name: 'Elia', seat: 6 }
    ]);
  });

  it('is empty late in the day', () => {
    expect(dayEvents(asWeek(data()), '2026-12-10', 18)).toEqual([]);
  });

  it('shows a seat change as a leave and an arrival', () => {
    const swap = data({
      bookings: [
        { id: 'b1', personId: 'p-marco', date: '2026-12-10', seat: 3, startHour: 9, endHour: 12, isGuest: false, guestName: null, name: 'Marco' },
        { id: 'b2', personId: 'p-marco', date: '2026-12-10', seat: 4, startHour: 12, endHour: 16, isGuest: false, guestName: null, name: 'Marco' }
      ]
    });
    const events = dayEvents(asWeek(swap), '2026-12-10', 10);
    expect(events).toEqual([
      { hour: 12, kind: 'arrives', name: 'Marco', seat: 4 },
      { hour: 12, kind: 'leaves', name: 'Marco', seat: 3 },
      { hour: 16, kind: 'leaves', name: 'Marco', seat: 4 }
    ]);
  });
});

describe('phase', () => {
  it('is open in office hours on an open weekday only', () => {
    const d = data();
    expect(phaseAt(d, '2026-12-10', 10)).toBe('open');
    expect(phaseAt(d, '2026-12-10', 6)).toBe('before');
    expect(phaseAt(d, '2026-12-10', 19)).toBe('after');
    expect(phaseAt(d, '2026-12-12', 10)).toBe('closed'); // Saturday
    expect(phaseAt(d, '2026-12-24', 10)).toBe('closed'); // closed day
    expect(isOpenDay(d, '2026-12-11')).toBe(true);
    expect(closedLabel(d, '2026-12-24')).toBe('Christmas closure');
  });
});

describe('nextOpenDay', () => {
  const d = data({ closed: [{ date: '2026-12-14', label: 'Closed' }] });
  it('is today before opening, else the next open weekday', () => {
    expect(nextOpenDay(d, '2026-12-10', 6)).toBe('2026-12-10');
    expect(nextOpenDay(d, '2026-12-10', 20)).toBe('2026-12-11');
  });
  it('skips the weekend and a closed Monday', () => {
    expect(nextOpenDay(d, '2026-12-11', 20)).toBe('2026-12-15');
    expect(nextOpenDay(d, '2026-12-12', 11)).toBe('2026-12-15');
  });
  it('gives up after the horizon', () => {
    const shut = data({ closed: Array.from({ length: 20 }, (_, n) => ({ date: `2026-12-${String(11 + n).padStart(2, '0')}`, label: 'x' })).filter((day) => day.date <= '2026-12-30') });
    expect(nextOpenDay(shut, '2026-12-10', 20, 5)).toBeNull();
  });
});

describe('dayRoster', () => {
  it('gives one line per person and stretch', () => {
    const roster = dayRoster(asWeek(data()), '2026-12-10');
    expect(roster).toEqual([
      { name: 'Lorenzo', seat: 1, startHour: 7, endHour: 19 },
      { name: 'Marco', seat: 3, startHour: 9, endHour: 17 },
      { name: 'Elia', seat: 6, startHour: 13, endHour: 18 }
    ]);
    expect(hoursText(9, 17)).toBe('09–17');
  });

  it('splits a stretch broken by away hours', () => {
    const away = [{ personId: 'p-lorenzo', date: '2026-12-10', startHour: 12, endHour: 14 }];
    const roster = dayRoster(asWeek(data({ away })), '2026-12-10').filter((entry) => entry.name === 'Lorenzo');
    expect(roster).toEqual([
      { name: 'Lorenzo', seat: 1, startHour: 7, endHour: 12 },
      { name: 'Lorenzo', seat: 1, startHour: 14, endHour: 19 }
    ]);
  });
});
