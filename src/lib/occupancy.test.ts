import { describe, expect, it } from 'vitest';
import type {
  AwayRangeView,
  BookingView,
  Person,
  WeekData
} from './api';
import { occupantsAt } from './occupancy';

const MONDAY = '2026-12-07';
const TUESDAY = '2026-12-08';

const people: Person[] = [
  { id: 'lorenzo', name: 'Lorenzo', fixedSeat: 1 },
  { id: 'anna', name: 'Anna', fixedSeat: null },
  { id: 'bruno', name: 'Bruno', fixedSeat: null }
];

function booking(
  input: Pick<
    BookingView,
    'id' | 'personId' | 'date' | 'seat' | 'startHour' | 'endHour'
  > &
    Partial<BookingView>
): BookingView {
  const owner = people.find((person) => person.id === input.personId);
  return {
    name: owner?.name ?? '',
    isGuest: false,
    guestName: null,
    ...input
  };
}

function week(
  bookings: BookingView[] = [],
  away: AwayRangeView[] = []
): WeekData {
  return {
    weekStart: MONDAY,
    days: [MONDAY, TUESDAY, '2026-12-09', '2026-12-10', '2026-12-11'],
    today: MONDAY,
    nowHour: 9,
    windowEnd: '2027-01-03',
    me: people[1],
    people,
    bookings,
    away
  };
}

describe('occupantsAt', () => {
  it('booking 8-13 shows its occupant at 12 and nothing at 13', () => {
    const data = week([
      booking({
        id: 'b1',
        personId: 'anna',
        date: MONDAY,
        seat: 5,
        startHour: 8,
        endHour: 13
      })
    ]);

    expect(occupantsAt(data, MONDAY, 12).get(5)).toEqual({
      name: 'Anna',
      isGuest: false,
      personId: 'anna'
    });
    expect(occupantsAt(data, MONDAY, 13).has(5)).toBe(false);
  });

  it('booking 13-20 is absent at 12 and shows from 13', () => {
    const data = week([
      booking({
        id: 'b2',
        personId: 'bruno',
        date: MONDAY,
        seat: 6,
        startHour: 13,
        endHour: 19
      })
    ]);

    expect(occupantsAt(data, MONDAY, 12).has(6)).toBe(false);
    expect(occupantsAt(data, MONDAY, 13).get(6)).toEqual({
      name: 'Bruno',
      isGuest: false,
      personId: 'bruno'
    });
    expect(occupantsAt(data, MONDAY, 18).has(6)).toBe(true);
  });

  it('fixed owner sits by default, disappears while away, and a guest booked in released hours shows instead', () => {
    const data = week(
      [
        booking({
          id: 'g1',
          personId: 'anna',
          date: MONDAY,
          seat: 1,
          startHour: 13,
          endHour: 15,
          isGuest: true,
          guestName: 'Marta'
        })
      ],
      [{ personId: 'lorenzo', date: MONDAY, startHour: 13, endHour: 16 }]
    );

    expect(occupantsAt(data, MONDAY, 12).get(1)).toEqual({
      name: 'Lorenzo',
      isGuest: false,
      personId: 'lorenzo'
    });
    expect(occupantsAt(data, MONDAY, 13).get(1)).toEqual({
      name: 'Marta',
      isGuest: true,
      personId: 'anna'
    });
    expect(occupantsAt(data, MONDAY, 14).get(1)).toEqual({
      name: 'Marta',
      isGuest: true,
      personId: 'anna'
    });
    expect(occupantsAt(data, MONDAY, 15).size).toBe(0);
    expect(occupantsAt(data, MONDAY, 16).get(1)).toEqual({
      name: 'Lorenzo',
      isGuest: false,
      personId: 'lorenzo'
    });
  });

  it('a guest without a name is shown as Guest', () => {
    const data = week([
      booking({
        id: 'g2',
        personId: 'bruno',
        date: MONDAY,
        seat: 7,
        startHour: 9,
        endHour: 11,
        isGuest: true,
        guestName: null
      })
    ]);

    expect(occupantsAt(data, MONDAY, 10).get(7)).toEqual({
      name: 'Guest',
      isGuest: true,
      personId: 'bruno'
    });
  });

  it('two bookings on the same seat at different hours', () => {
    const data = week([
      booking({
        id: 'b3',
        personId: 'anna',
        date: MONDAY,
        seat: 3,
        startHour: 8,
        endHour: 11
      }),
      booking({
        id: 'b4',
        personId: 'bruno',
        date: MONDAY,
        seat: 3,
        startHour: 13,
        endHour: 19
      })
    ]);

    expect(occupantsAt(data, MONDAY, 10).get(3)?.name).toBe('Anna');
    expect(occupantsAt(data, MONDAY, 12).has(3)).toBe(false);
    expect(occupantsAt(data, MONDAY, 14).get(3)?.name).toBe('Bruno');
  });

  it('another date in the same week does not leak', () => {
    const data = week([
      booking({
        id: 'b5',
        personId: 'anna',
        date: TUESDAY,
        seat: 5,
        startHour: 8,
        endHour: 13
      })
    ]);

    expect(occupantsAt(data, MONDAY, 10).has(5)).toBe(false);
    expect(occupantsAt(data, TUESDAY, 10).get(5)?.name).toBe('Anna');
  });

  it('an hour outside 7..18 returns an empty map', () => {
    const data = week([
      booking({
        id: 'b6',
        personId: 'anna',
        date: MONDAY,
        seat: 5,
        startHour: 7,
        endHour: 19
      })
    ]);

    for (const hour of [6, 19, 23, 0, -1, 8.5]) {
      expect(occupantsAt(data, MONDAY, hour).size, `hour ${hour}`).toBe(0);
    }
    expect(occupantsAt(data, MONDAY, 7).has(5)).toBe(true);
    expect(occupantsAt(data, MONDAY, 18).has(5)).toBe(true);
  });
});
