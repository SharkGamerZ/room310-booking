import { describe, expect, it } from 'vitest';
import type { AwayRangeView, BookingView, Person, WeekData } from './api';
import {
  clampHour,
  freeRunFrom,
  isOpenHour,
  myDay,
  nowChip,
  startDay,
  planAt,
  runAt,
  seatAt,
  tileName,
  weekHeat,
  whoAt
} from './plan';

const MON = '2026-12-07';
const WED = '2026-12-09';

const people: Person[] = [
  { id: 'lorenzo', name: 'Lorenzo', fixedSeat: 1 },
  { id: 'francesco', name: 'Francesco', fixedSeat: 4 },
  { id: 'vladimiro', name: 'Vladimiro', fixedSeat: 5 },
  { id: 'taha', name: 'Taha', fixedSeat: 10 },
  { id: 'andrea', name: 'Andrea', fixedSeat: null },
  { id: 'marco', name: 'Marco', fixedSeat: null },
  { id: 'matteo', name: 'Matteo', fixedSeat: null },
  { id: 'chiara', name: 'Chiara', fixedSeat: null }
];

function booking(
  id: string,
  personId: string,
  date: string,
  seat: number,
  startHour: number,
  endHour: number,
  extra: Partial<BookingView> = {}
): BookingView {
  return {
    id,
    personId,
    name: people.find((person) => person.id === personId)?.name ?? '',
    date,
    seat,
    startHour,
    endHour,
    isGuest: false,
    guestName: null,
    ...extra
  };
}

function week(bookings: BookingView[] = [], away: AwayRangeView[] = []): WeekData {
  return {
    weekStart: MON,
    days: [MON, '2026-12-08', WED, '2026-12-10', '2026-12-11'],
    today: WED,
    nowHour: 11,
    windowEnd: '2027-01-03',
    me: people[6],
    people,
    bookings,
    away
  };
}

describe('planAt', () => {
  it('follows the hour: a 09-13 booking is taken at 12 and free at 13', () => {
    const data = week([booking('b1', 'andrea', WED, 2, 9, 13)]);
    expect(seatAt(data, WED, 12, 2, 'matteo')).toMatchObject({ kind: 'taken', name: 'Andrea' });
    expect(seatAt(data, WED, 13, 2, 'matteo').kind).toBe('free');
    expect(seatAt(data, WED, 8, 2, 'matteo').kind).toBe('free');
  });

  it('marks the viewer own booking as mine', () => {
    const data = week([booking('b1', 'matteo', WED, 6, 9, 17)]);
    expect(seatAt(data, WED, 10, 6, 'matteo')).toMatchObject({ kind: 'mine', name: 'Matteo' });
    expect(seatAt(data, WED, 10, 6, 'andrea')).toMatchObject({ kind: 'taken', name: 'Matteo' });
  });

  it('fixed owner in, away, and booked while away', () => {
    const data = week(
      [booking('b1', 'chiara', WED, 4, 14, 18)],
      [{ personId: 'francesco', date: WED, startHour: 12, endHour: 19 }]
    );
    expect(seatAt(data, WED, 10, 4, 'matteo')).toMatchObject({
      kind: 'fixed',
      name: 'Francesco',
      owner: 'Francesco',
      fixedSeat: true
    });
    expect(seatAt(data, WED, 12, 4, 'matteo')).toMatchObject({ kind: 'away', owner: 'Francesco' });
    expect(seatAt(data, WED, 15, 4, 'matteo')).toMatchObject({ kind: 'taken', name: 'Chiara' });
  });

  it('own fixed seat reads as mine while the owner is in', () => {
    const data = week();
    expect(seatAt(data, WED, 9, 1, 'lorenzo')).toMatchObject({ kind: 'mine', fixedSeat: true });
  });

  it('guest booking shows the guest name and is never mine', () => {
    const data = week([
      booking('g1', 'matteo', WED, 9, 10, 12, { isGuest: true, guestName: 'Saverio' })
    ]);
    expect(seatAt(data, WED, 10, 9, 'matteo')).toMatchObject({
      kind: 'taken',
      name: 'Saverio',
      isGuest: true
    });
  });

  it('returns all ten seats', () => {
    expect(planAt(week(), WED, 11, 'matteo').map((seat) => seat.seat)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10
    ]);
  });
});

describe('runs', () => {
  const data = week(
    [booking('b1', 'marco', WED, 3, 9, 13), booking('b2', 'andrea', WED, 3, 15, 18)],
    [{ personId: 'francesco', date: WED, startHour: 7, endHour: 19 }]
  );

  it('runAt spans the same state around the hour', () => {
    expect(runAt(data, WED, 10, 3, 'matteo')).toEqual([9, 13]);
    expect(runAt(data, WED, 14, 3, 'matteo')).toEqual([13, 15]);
    expect(runAt(data, WED, 18, 3, 'matteo')).toEqual([18, 19]);
    expect(runAt(data, WED, 11, 4, 'matteo')).toEqual([7, 19]);
  });

  it('freeRunFrom finds the next free stretch, away counts as free', () => {
    expect(freeRunFrom(data, WED, 10, 3, 'matteo')).toEqual([13, 15]);
    expect(freeRunFrom(data, WED, 16, 3, 'matteo')).toEqual([18, 19]);
    expect(freeRunFrom(data, WED, 11, 4, 'matteo')).toEqual([11, 19]);
    expect(freeRunFrom(data, WED, 11, 5, 'matteo')).toBeNull();
    expect(freeRunFrom(data, WED, 19, 3, 'matteo')).toBeNull();
  });
});

describe('heat and who', () => {
  it('counts fixed owners unless away, plus bookings', () => {
    const data = week(
      [booking('b1', 'matteo', WED, 6, 9, 18), booking('b2', 'chiara', WED, 8, 10, 12)],
      [{ personId: 'vladimiro', date: WED, startHour: 7, endHour: 19 }]
    );
    const heat = weekHeat(data);
    expect(heat).toHaveLength(5);
    expect(heat[0]).toHaveLength(12);
    // Monday: 4 owners in all day.
    expect(heat[0][0]).toBe(4);
    // Wednesday 07: Lorenzo, Francesco, Taha (Vladimiro away).
    expect(heat[2][0]).toBe(3);
    // Wednesday 10: plus Matteo and Chiara.
    expect(heat[2][3]).toBe(5);
    expect(whoAt(data, WED, 10, 'matteo')).toEqual([
      { seat: 1, name: 'Lorenzo', me: false },
      { seat: 4, name: 'Francesco', me: false },
      { seat: 6, name: 'Matteo', me: true },
      { seat: 8, name: 'Chiara', me: false },
      { seat: 10, name: 'Taha', me: false }
    ]);
  });
});

describe('myDay', () => {
  it('reports a booked seat with its ranges', () => {
    const data = week([booking('b1', 'matteo', WED, 6, 7, 19)]);
    expect(myDay(data, WED, 'matteo')).toMatchObject({ kind: 'booked', seat: 6, ranges: [[7, 19]] });
    expect(myDay(data, MON, 'matteo')).toEqual({ kind: 'none' });
  });

  it('reports the fixed seat and away ranges for an owner', () => {
    const data = week([], [{ personId: 'lorenzo', date: WED, startHour: 14, endHour: 19 }]);
    expect(myDay(data, WED, 'lorenzo')).toEqual({ kind: 'owner', seat: 1, awayRanges: [[14, 19]] });
  });

  it('ignores guest bookings made by the viewer', () => {
    const data = week([
      booking('g1', 'matteo', WED, 9, 10, 12, { isGuest: true, guestName: 'Saverio' })
    ]);
    expect(myDay(data, WED, 'matteo')).toEqual({ kind: 'none' });
  });
});

describe('helpers', () => {
  it('clampHour keeps 07..18', () => {
    expect(clampHour(3)).toBe(7);
    expect(clampHour(23)).toBe(18);
    expect(clampHour(Number.NaN)).toBe(7);
  });

  it('tileName truncates only past 10 characters', () => {
    expect(tileName('Vladimiro')).toBe('Vladimiro');
    expect(tileName('De Sensi')).toBe('De Sensi');
    expect(tileName('Francesco Maria')).toBe('Francesco…');
  });
});

describe('the "Now" chip', () => {
  const base = { canGoNow: true, selectedDate: WED, today: WED };

  it('says Now only on the current hour inside opening hours', () => {
    expect(nowChip({ ...base, nowHour: 11, hour: 11 })).toEqual({ kind: 'static', text: 'Now' });
    expect(nowChip({ ...base, nowHour: 11, hour: 14 })).toEqual({ kind: 'button', text: 'Now' });
    expect(nowChip({ ...base, nowHour: 11, hour: 11, selectedDate: '2026-12-10' })).toEqual({ kind: 'button', text: 'Now' });
  });

  it('outside 07:00 to 19:00 the room is "Closed now", and 18:00 is not "now" at 19:00', () => {
    expect(nowChip({ ...base, nowHour: 19, hour: 18 })).toEqual({ kind: 'static', text: 'Closed now' });
    expect(nowChip({ ...base, nowHour: 23, hour: 8 })).toEqual({ kind: 'static', text: 'Closed now' });
    expect(nowChip({ ...base, nowHour: 6, hour: 8 })).toEqual({ kind: 'static', text: 'Closed now' });
    expect(nowChip({ ...base, nowHour: 23, hour: 8, selectedDate: '2026-12-10' })).toEqual({ kind: 'button', text: 'Today' });
  });

  it('opens on the next weekday once today is over', () => {
    expect(startDay('2026-12-10', 11)).toBe('2026-12-10');
    expect(startDay('2026-12-10', 5)).toBe('2026-12-10');
    expect(startDay('2026-12-10', 19)).toBe('2026-12-11');
    expect(startDay('2026-12-11', 21)).toBe('2026-12-14');
    expect(startDay('2026-12-12', 21)).toBe('2026-12-12');
  });

  it('has no chip when today is not in the booking window', () => {
    expect(nowChip({ ...base, canGoNow: false, nowHour: 11, hour: 11 })).toBeNull();
  });

  it('opening hours are 07 to 18 as plan hours', () => {
    expect([6, 7, 18, 19].map(isOpenHour)).toEqual([false, true, true, false]);
  });
});
