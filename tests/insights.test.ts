import { describe, expect, it } from 'vitest';
import {
  buildInsights,
  headCounts,
  insightsFrom,
  ownHistory,
  roomAverages
} from '../worker/insights';
import type { AwayHour, Booking, Person, RoomState } from '../worker/rules';

const people: Person[] = [
  { id: 'lorenzo', name: 'Lorenzo', fixedSeat: 1 },
  { id: 'francesco', name: 'Francesco', fixedSeat: 4 },
  { id: 'marco', name: 'Marco', fixedSeat: null },
  { id: 'matteo', name: 'Matteo', fixedSeat: null }
];

function booking(
  id: string,
  personId: string,
  date: string,
  seat: number,
  startHour: number,
  endHour: number,
  isGuest = false
): Booking {
  return { id, personId, date, seat, startHour, endHour, isGuest, guestName: isGuest ? 'Guest' : null };
}

function state(bookings: Booking[] = [], away: AwayHour[] = []): RoomState {
  return { people, bookings, away };
}

// 2026-12-07 is a Monday.
const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';

describe('insightsFrom', () => {
  it('goes back to the Monday seven weeks before this week', () => {
    expect(insightsFrom('2026-12-10')).toBe('2026-10-19');
  });

  it('can look back fewer weeks', () => {
    expect(insightsFrom('2026-12-10', 1)).toBe('2026-12-07');
  });
});

describe('ownHistory', () => {
  it('keeps only the own, non-guest bookings from the start day, oldest first', () => {
    const history = ownHistory(
      state([
        booking('b3', 'marco', WED, 7, 9, 17),
        booking('b1', 'marco', MON, 7, 8, 13),
        booking('b2', 'matteo', MON, 2, 7, 19),
        booking('g1', 'marco', MON, 9, 8, 12, true),
        booking('old', 'marco', '2026-10-05', 7, 9, 17)
      ]),
      'marco',
      '2026-10-19'
    );
    expect(history).toEqual([
      { date: MON, seat: 7, startHour: 8, endHour: 13 },
      { date: WED, seat: 7, startHour: 9, endHour: 17 }
    ]);
  });
});

describe('headCounts', () => {
  it('counts fixed owners as in unless they released the hour', () => {
    const counts = headCounts(state([], [{ personId: 'lorenzo', date: MON, hour: 8 }]), MON);
    expect(counts[0]).toBe(2); // Lorenzo and Francesco at 07
    expect(counts[1]).toBe(1); // Lorenzo released 08
    expect(counts[2]).toBe(2);
  });

  it('counts a booked seat once per hour, guests included', () => {
    const counts = headCounts(
      state([booking('b1', 'marco', MON, 7, 8, 10), booking('g1', 'matteo', MON, 9, 9, 11, true)]),
      MON
    );
    expect(counts.slice(0, 5)).toEqual([2, 3, 4, 3, 2]);
  });

  it('counts a released fixed seat that someone booked as one person', () => {
    const counts = headCounts(
      state(
        [booking('b1', 'marco', MON, 1, 7, 19)],
        Array.from({ length: 12 }, (_, index) => ({ personId: 'lorenzo', date: MON, hour: 7 + index }))
      ),
      MON
    );
    expect(counts.every((count) => count === 2)).toBe(true);
  });
});

describe('roomAverages', () => {
  it('averages over the finished weekdays only', () => {
    const room = roomAverages(
      state([booking('b1', 'marco', MON, 7, 7, 19), booking('b2', 'marco', '2026-12-14', 7, 7, 19)]),
      MON,
      '2026-12-15'
    );
    // Two Mondays (7 and 14 Dec), one Tuesday (8 Dec) finished; Tuesday 15 is today and left out.
    expect(room.samples).toEqual([2, 1, 1, 1, 1]);
    expect(room.avg[0][0]).toBe(3); // Mondays: Marco plus both fixed owners
    expect(room.avg[1][0]).toBe(2); // Tuesday: just the owners
  });

  it('ignores weekends and returns zeros when nothing is finished yet', () => {
    const room = roomAverages(state(), MON, MON);
    expect(room.samples).toEqual([0, 0, 0, 0, 0]);
    expect(room.avg.flat().every((value) => value === 0)).toBe(true);
  });

  it('rounds to one decimal', () => {
    // Mondays 7, 14 and 21 December finished; only the first has Marco in at 07.
    const room = roomAverages(state([booking('b1', 'marco', MON, 7, 7, 8)]), MON, '2026-12-22');
    expect(room.samples[0]).toBe(3);
    expect(room.avg[0][0]).toBe(2.3);
  });
});

describe('buildInsights', () => {
  it('bundles the history of the person with the room averages', () => {
    const insights = buildInsights(state([booking('b1', 'marco', MON, 7, 9, 17)]), 'marco', '2026-12-10');
    expect(insights.from).toBe('2026-10-19');
    expect(insights.history).toEqual([{ date: MON, seat: 7, startHour: 9, endHour: 17 }]);
    expect(insights.room.samples).toEqual([8, 8, 8, 7, 7]); // today (Thursday) is not finished
    expect(insights.room.avg[0]).toHaveLength(12);
    expect(insights.room.avg).toHaveLength(5);
  });

  it('gives a person with no bookings an empty history', () => {
    const insights = buildInsights(state(), 'lorenzo', '2026-12-10');
    expect(insights.history).toEqual([]);
  });
});
