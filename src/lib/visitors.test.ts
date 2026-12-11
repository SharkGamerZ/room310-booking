import { describe, expect, it } from 'vitest';
import type { WeekData } from './api';
import { withoutVisitors } from './visitors';

function week(): WeekData {
  return {
    weekStart: '2026-12-14',
    days: ['2026-12-14'],
    today: '2026-12-14',
    nowHour: 9,
    windowEnd: '2026-12-31',
    me: { id: 'm', name: 'Marco', fixedSeat: null },
    people: [
      { id: 'm', name: 'Marco', fixedSeat: null },
      { id: 'ds', name: 'De Sensi', fixedSeat: null },
      { id: 'pt', name: 'Pontarelli', fixedSeat: null }
    ],
    bookings: [
      { id: 'b1', personId: 'm', name: 'Marco', date: '2026-12-14', seat: 6, startHour: 9, endHour: 13, isGuest: false, guestName: null },
      { id: 'b2', personId: 'ds', name: 'De Sensi', date: '2026-12-14', seat: 7, startHour: 9, endHour: 13, isGuest: false, guestName: null },
      { id: 'b3', personId: 'm', name: 'Marco', date: '2026-12-14', seat: 8, startHour: 9, endHour: 13, isGuest: true, guestName: 'Pontarelli' }
    ],
    away: [
      { personId: 'pt', date: '2026-12-14', startHour: 9, endHour: 10 },
      { personId: 'm', date: '2026-12-15', startHour: 9, endHour: 10 }
    ]
  };
}

describe('withoutVisitors', () => {
  it('drops visitors from people, bookings (own and guest names) and away hours', () => {
    const clean = withoutVisitors(week());
    expect(clean.people.map((person) => person.name)).toEqual(['Marco']);
    expect(clean.bookings.map((entry) => entry.id)).toEqual(['b1']);
    expect(clean.away.map((entry) => entry.personId)).toEqual(['m']);
  });

  it('returns the same object when there is nothing to drop', () => {
    const data = week();
    data.people = data.people.slice(0, 1);
    data.bookings = data.bookings.slice(0, 1);
    data.away = data.away.slice(1);
    expect(withoutVisitors(data)).toBe(data);
  });
});
