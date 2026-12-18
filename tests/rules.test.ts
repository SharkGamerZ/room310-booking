import { describe, expect, it } from 'vitest';
import {
  MAX_GUEST_SEATS_PER_HOUR,
  addDays,
  awayCovers,
  bookingWindow,
  bookableWeeks,
  canBook,
  canCancelBooking,
  canMarkAway,
  canUndoAway,
  findPersonByName,
  hourInRome,
  isValidHourRange,
  nameKey,
  planCancelBooking,
  planMoveBooking,
  planUndoAway,
  planWeekAway,
  planWeekBooking,
  seatStatus,
  todayInRome,
  validateName,
  type AwayHour,
  type Booking,
  type Person,
  type RoomState
} from '../worker/rules';

const TODAY = '2026-12-07'; // Monday, 7 December 2026

const people: Person[] = [
  { id: 'lorenzo', name: 'Lorenzo', fixedSeat: 1 },
  { id: 'francesco', name: 'Francesco', fixedSeat: 4 },
  { id: 'taha', name: 'Taha', fixedSeat: 10 },
  { id: 'anna', name: 'Anna', fixedSeat: null },
  { id: 'bruno', name: 'Bruno', fixedSeat: null },
  { id: 'marco', name: 'Marco', fixedSeat: null },
  { id: 'matteo', name: 'Matteo', fixedSeat: null }
];

function state(bookings: Booking[] = [], away: AwayHour[] = []): RoomState {
  return { people, bookings, away };
}

function booking(
  id: string,
  personId: string,
  date: string,
  seat: number,
  startHour = 7,
  endHour = 19,
  isGuest = false,
  guestName: string | null = null
): Booking {
  return {
    id,
    personId,
    date,
    seat,
    startHour,
    endHour,
    isGuest,
    guestName
  };
}

function away(
  personId: string,
  date: string,
  startHour = 7,
  endHour = 19
): AwayHour[] {
  const hours: AwayHour[] = [];
  for (let hour = startHour; hour < endHour; hour += 1) {
    hours.push({ personId, date, hour });
  }
  return hours;
}

describe('booking window and calendar rules', () => {
  it('rejects weekends', () => {
    const result = canBook(state(), 'anna', '2026-12-12', 2, 7, 19, TODAY);
    expect(result).toMatchObject({ ok: false, code: 'weekend' });
  });

  it('rejects days in the past', () => {
    const result = canBook(state(), 'anna', '2026-12-04', 2, 7, 19, TODAY);
    expect(result).toMatchObject({ ok: false, code: 'past' });
  });

  it('rejects days beyond the end of week 3 after the current week', () => {
    expect(bookingWindow(TODAY)).toEqual({
      start: '2026-12-07',
      end: '2027-01-03'
    });
    expect(
      canBook(state(), 'anna', '2027-01-04', 2, 7, 19, TODAY)
    ).toMatchObject({
      ok: false,
      code: 'window'
    });
    // Friday of week 3 is the last weekday, still bookable.
    expect(
      canBook(state(), 'anna', '2027-01-01', 2, 7, 19, TODAY)
    ).toEqual({
      ok: true
    });
  });

  it('lists four weeks starting with the current one', () => {
    expect(bookableWeeks(TODAY)).toEqual([
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28'
    ]);
    expect(addDays('2026-12-07', 5)).toBe('2026-12-12');
  });
});

describe('hour ranges and overlaps', () => {
  it('accepts office hours and rejects ranges outside 07-19 or start >= end', () => {
    expect(isValidHourRange(7, 19)).toBe(true);
    expect(isValidHourRange(7, 13)).toBe(true);
    expect(isValidHourRange(6, 13)).toBe(false);
    expect(isValidHourRange(13, 20)).toBe(false);
    expect(isValidHourRange(13, 13)).toBe(false);
    expect(isValidHourRange(14, 13)).toBe(false);
    expect(isValidHourRange(8.5, 13)).toBe(false);

    expect(canBook(state(), 'anna', '2026-12-08', 2, 6, 13, TODAY)).toMatchObject(
      { ok: false, code: 'hours' }
    );
    expect(canBook(state(), 'anna', '2026-12-08', 2, 13, 20, TODAY)).toMatchObject(
      { ok: false, code: 'hours' }
    );
    expect(canBook(state(), 'anna', '2026-12-08', 2, 13, 13, TODAY)).toMatchObject(
      { ok: false, code: 'hours' }
    );
  });

  it('rejects overlapping hours on the same seat', () => {
    const existing = [booking('b1', 'bruno', '2026-12-08', 2, 7, 13)];
    expect(
      canBook(state(existing), 'anna', '2026-12-08', 2, 12, 19, TODAY)
    ).toMatchObject({ ok: false, code: 'taken' });
  });

  it('allows adjacent ranges 07-13 and 13-19 on the same seat', () => {
    const existing = [booking('b1', 'bruno', '2026-12-08', 2, 7, 13)];
    expect(
      canBook(state(existing), 'anna', '2026-12-08', 2, 13, 19, TODAY)
    ).toEqual({ ok: true });
  });

  it('rejects the same person overlapping in two seats', () => {
    const existing = [booking('b1', 'anna', '2026-12-08', 2, 7, 13)];
    expect(
      canBook(state(existing), 'anna', '2026-12-08', 3, 12, 19, TODAY)
    ).toMatchObject({ ok: false, code: 'already-seated' });
  });

  it('allows the same person in two seats at adjacent hours', () => {
    const existing = [booking('b1', 'anna', '2026-12-08', 2, 7, 13)];
    expect(
      canBook(state(existing), 'anna', '2026-12-08', 3, 13, 19, TODAY)
    ).toEqual({ ok: true });
  });

  it('accepts a free seat and free hours', () => {
    expect(canBook(state(), 'anna', '2026-12-08', 2, 7, 19, TODAY)).toEqual({
      ok: true
    });
  });

  it('rejects today hours that already passed', () => {
    expect(
      canBook(state(), 'anna', TODAY, 2, 7, 13, TODAY, { nowHour: 10 })
    ).toMatchObject({ ok: false, code: 'past' });
    expect(
      canBook(state(), 'anna', TODAY, 2, 10, 13, TODAY, { nowHour: 10 })
    ).toEqual({ ok: true });
    expect(
      canBook(state(), 'anna', TODAY, 2, 11, 13, TODAY, { nowHour: 10 })
    ).toEqual({ ok: true });
  });
});

describe('fixed seats and away hours', () => {
  it('rejects a fixed seat unless its owner marked those hours away', () => {
    expect(
      canBook(state(), 'anna', '2026-12-08', 1, 7, 13, TODAY)
    ).toMatchObject({ ok: false, code: 'fixed' });

    const partial = away('lorenzo', '2026-12-08', 7, 12);
    expect(
      canBook(state([], partial), 'anna', '2026-12-08', 1, 7, 13, TODAY)
    ).toMatchObject({ ok: false, code: 'fixed' });

    const released = away('lorenzo', '2026-12-08', 7, 13);
    expect(
      canBook(state([], released), 'anna', '2026-12-08', 1, 7, 13, TODAY)
    ).toEqual({ ok: true });
  });

  it('lets two people share a released fixed seat at adjacent hours', () => {
    const released = away('lorenzo', '2026-12-08');
    const existing = [booking('b1', 'anna', '2026-12-08', 1, 7, 13)];
    expect(
      canBook(state(existing, released), 'bruno', '2026-12-08', 1, 13, 19, TODAY)
    ).toEqual({ ok: true });
  });

  it('undoes away only for hours nobody booked', () => {
    const current = state(
      [booking('b1', 'anna', '2026-12-09', 1, 7, 13)],
      away('lorenzo', '2026-12-09')
    );
    const plan = planUndoAway(
      current,
      'lorenzo',
      '2026-12-09',
      7,
      19,
      TODAY
    );
    expect(plan).toEqual({
      ok: true,
      remove: [{ startHour: 13, endHour: 19 }],
      keep: [{ startHour: 7, endHour: 13 }]
    });

    expect(
      planUndoAway(current, 'lorenzo', '2026-12-09', 7, 13, TODAY)
    ).toMatchObject({ ok: false, code: 'occupied' });
    expect(
      planUndoAway(current, 'lorenzo', '2026-12-09', 13, 19, TODAY)
    ).toMatchObject({ ok: true });
  });

  it('undoes only the hours still ahead today unless the whole day is asked for', () => {
    // Monday 7 Dec, 10:00: the away day 07 to 19 is half gone.
    const current = state([], away('francesco', TODAY));
    expect(planUndoAway(current, 'francesco', TODAY, 7, 19, TODAY, 10)).toMatchObject({ ok: false, code: 'past' });
    expect(planUndoAway(current, 'francesco', TODAY, 10, 19, TODAY, 10)).toEqual({
      ok: true,
      remove: [{ startHour: 10, endHour: 19 }],
      keep: []
    });
    // whole day (includePast): the hours already gone come back too
    expect(planUndoAway(current, 'francesco', TODAY, 7, 19, TODAY, 10, true)).toEqual({
      ok: true,
      remove: [{ startHour: 7, endHour: 19 }],
      keep: []
    });
  });

  it('whole-day undo still keeps hours somebody booked, and refuses past days', () => {
    const current = state([booking('b1', 'anna', TODAY, 4, 12, 14)], away('francesco', TODAY));
    expect(planUndoAway(current, 'francesco', TODAY, 7, 19, TODAY, 10, true)).toEqual({
      ok: true,
      remove: [
        { startHour: 7, endHour: 12 },
        { startHour: 14, endHour: 19 }
      ],
      keep: [{ startHour: 12, endHour: 14 }]
    });
    const yesterday = '2026-12-04';
    expect(
      planUndoAway(state([], away('francesco', yesterday)), 'francesco', yesterday, 7, 19, TODAY, 10, true)
    ).toMatchObject({ ok: false });
  });

  it('keeps away hours that overlap the owner own booking', () => {
    const current = state(
      [booking('b1', 'lorenzo', '2026-12-09', 2, 7, 13)],
      away('lorenzo', '2026-12-09')
    );
    expect(
      planUndoAway(current, 'lorenzo', '2026-12-09', 7, 13, TODAY)
    ).toMatchObject({ ok: false, code: 'already-seated' });
    expect(
      planUndoAway(current, 'lorenzo', '2026-12-09', 7, 19, TODAY)
    ).toEqual({
      ok: true,
      remove: [{ startHour: 13, endHour: 19 }],
      keep: [{ startHour: 7, endHour: 13 }]
    });
  });

  it('does not let a fixed owner book another seat while present', () => {
    expect(
      canBook(state(), 'lorenzo', '2026-12-08', 2, 7, 13, TODAY)
    ).toMatchObject({ ok: false, code: 'already-seated' });
  });

  it('lets a fixed owner book another seat while away', () => {
    const released = away('lorenzo', '2026-12-08', 7, 13);
    expect(
      canBook(state([], released), 'lorenzo', '2026-12-08', 2, 7, 13, TODAY)
    ).toEqual({ ok: true });
  });

  it('only fixed-seat owners can mark hours away', () => {
    expect(
      canMarkAway(state(), 'anna', '2026-12-08', 7, 13, TODAY)
    ).toMatchObject({ ok: false, code: 'no-fixed-seat' });
    expect(canMarkAway(state(), 'lorenzo', '2026-12-08', 7, 13, TODAY)).toEqual({
      ok: true
    });
    expect(
      canMarkAway(state(), 'lorenzo', '2026-12-12', 7, 13, TODAY)
    ).toMatchObject({ ok: false, code: 'weekend' });
    expect(
      canMarkAway(state(), 'lorenzo', TODAY, 7, 13, TODAY, 10)
    ).toMatchObject({ ok: false, code: 'past' });
  });

  it('reports each seat display state', () => {
    const current = state(
      [booking('b1', 'anna', '2026-12-08', 2)],
      away('francesco', '2026-12-08')
    );
    expect(seatStatus(current, 3, '2026-12-08', 'anna').state).toBe('free');
    expect(seatStatus(current, 2, '2026-12-08', 'anna').state).toBe('mine');
    expect(seatStatus(current, 2, '2026-12-08', 'bruno').state).toBe('taken');
    expect(seatStatus(current, 1, '2026-12-08', 'anna').state).toBe('fixed');
    expect(seatStatus(current, 1, '2026-12-08', 'lorenzo').state).toBe(
      'mine-fixed'
    );
    expect(seatStatus(current, 4, '2026-12-08', 'anna').state).toBe(
      'released'
    );
    expect(seatStatus(current, 10, '2026-12-08', 'anna').owner?.name).toBe(
      'Taha'
    );
  });

  it('marks a partly free seat as partial with its free ranges', () => {
    const current = state([booking('b1', 'anna', '2026-12-08', 2, 7, 13)]);
    const status = seatStatus(current, 2, '2026-12-08', 'bruno');
    expect(status.state).toBe('partial');
    expect(status.freeRanges).toEqual([{ startHour: 13, endHour: 19 }]);
    expect(status.label).toContain('free');
  });

  it('checks away coverage per hour', () => {
    const current = state([], away('lorenzo', '2026-12-08', 7, 13));
    expect(awayCovers(current, 'lorenzo', '2026-12-08', 7, 13)).toBe(true);
    expect(awayCovers(current, 'lorenzo', '2026-12-08', 7, 14)).toBe(false);
  });
});

describe('guest bookings', () => {
  it('allows up to two guest seats at the same hour', () => {
    const existing = [
      booking('g1', 'anna', '2026-12-08', 2, 7, 13, true),
      booking('g2', 'anna', '2026-12-08', 3, 7, 13, true)
    ];
    expect(
      canBook(state(existing), 'anna', '2026-12-08', 5, 7, 13, TODAY, {
        guest: true
      })
    ).toMatchObject({ ok: false, code: 'guest-limit' });
    expect(MAX_GUEST_SEATS_PER_HOUR).toBe(2);
  });

  it('allows a third guest seat at non-overlapping hours', () => {
    const existing = [
      booking('g1', 'anna', '2026-12-08', 2, 7, 13, true),
      booking('g2', 'anna', '2026-12-08', 3, 7, 13, true)
    ];
    expect(
      canBook(state(existing), 'anna', '2026-12-08', 5, 13, 19, TODAY, {
        guest: true
      })
    ).toEqual({ ok: true });
  });

  it('does not count guest seats as the person own seat', () => {
    const existing = [booking('g1', 'anna', '2026-12-08', 3, 7, 13, true)];
    expect(
      canBook(state(existing), 'anna', '2026-12-08', 2, 7, 13, TODAY)
    ).toEqual({ ok: true });
  });

  it('keeps the guest name optional and validates it when present', () => {
    expect(
      canBook(state(), 'anna', '2026-12-08', 2, 7, 13, TODAY, { guest: true })
    ).toEqual({ ok: true });
    expect(
      canBook(state(), 'anna', '2026-12-08', 2, 7, 13, TODAY, {
        guest: true,
        guestName: '  Chiara  '
      })
    ).toEqual({ ok: true });
    expect(
      canBook(state(), 'anna', '2026-12-08', 2, 7, 13, TODAY, {
        guest: true,
        guestName: 'x'.repeat(25)
      })
    ).toMatchObject({ ok: false, code: 'invalid-guest' });
    expect(
      canBook(state(), 'anna', '2026-12-08', 2, 7, 13, TODAY, {
        guest: true,
        guestName: 'Chi\nara'
      })
    ).toMatchObject({ ok: false, code: 'invalid-guest' });
  });

  it('labels a guest seat as Guest of the owner', () => {
    const current = state([
      booking('g1', 'anna', '2026-12-08', 2, 7, 19, true, 'Chiara')
    ]);
    expect(seatStatus(current, 2, '2026-12-08', 'anna').label).toBe(
      'Guest of Anna'
    );
    expect(seatStatus(current, 2, '2026-12-08', 'bruno').state).toBe('taken');
  });
});

describe('whole week booking', () => {
  it('books only free days and reports skipped days with a reason', () => {
    const current = state([
      booking('b1', 'anna', '2026-12-09', 3, 7, 13),
      booking('b2', 'bruno', '2026-12-10', 2, 7, 19)
    ]);

    const plan = planWeekBooking(
      current,
      'anna',
      2,
      8,
      13,
      '2026-12-07',
      TODAY
    );
    expect(plan.dates).toEqual(['2026-12-07', '2026-12-08', '2026-12-11']);
    expect(plan.skipped.map((entry) => entry.date)).toEqual([
      '2026-12-09',
      '2026-12-10'
    ]);
    expect(plan.skipped.map((entry) => entry.code)).toEqual([
      'already-seated',
      'taken'
    ]);
    expect(plan.skipped.every((entry) => entry.reason.length > 0)).toBe(true);
  });

  it('books nothing for a fixed owner while their own seat is present', () => {
    const plan = planWeekBooking(state(), 'lorenzo', 2, 7, 13, '2026-12-07', TODAY);
    expect(plan.dates).toEqual([]);
    expect(plan.skipped.every((entry) => entry.code === 'already-seated')).toBe(
      true
    );
  });

  it('does not book days that are already past', () => {
    const thursday = '2026-12-10';
    const current = state();
    const plan = planWeekBooking(
      current,
      'anna',
      2,
      8,
      13,
      '2026-12-07',
      thursday
    );
    expect(plan.dates).toEqual(['2026-12-10', '2026-12-11']);
    expect(plan.skipped.slice(0, 3).every((entry) => entry.code === 'past')).toBe(
      true
    );
  });

  it('marks a whole week away and reports past days', () => {
    const thursday = '2026-12-10';
    const plan = planWeekAway(
      state(),
      'lorenzo',
      8,
      13,
      '2026-12-07',
      thursday
    );
    expect(plan.dates).toEqual(['2026-12-10', '2026-12-11']);
    expect(plan.skipped.slice(0, 3).every((entry) => entry.code === 'past')).toBe(
      true
    );
  });
});

describe('names', () => {
  it('normalises surrounding whitespace and ignores case for uniqueness', () => {
    const result = validateName('  Alice  ');
    expect(result).toEqual({ ok: true, name: 'Alice', key: 'alice' });
    expect(nameKey(' ALICE ')).toBe('alice');
    expect(findPersonByName(people, '  ANNA ')?.id).toBe('anna');
  });

  it('enforces 1-24 characters after trimming', () => {
    expect(validateName('')).toMatchObject({ ok: false, code: 'name-too-short' });
    expect(validateName('   ')).toMatchObject({
      ok: false,
      code: 'name-too-short'
    });
    expect(validateName('x'.repeat(24)).ok).toBe(true);
    expect(validateName(`  ${'x'.repeat(24)}  `).ok).toBe(true);
    expect(validateName('x'.repeat(25))).toMatchObject({
      ok: false,
      code: 'name-too-long'
    });
  });

  it('rejects control characters', () => {
    expect(validateName('An\nna')).toMatchObject({
      ok: false,
      code: 'invalid-name'
    });
  });
});

describe('cancelling', () => {
  const existing = booking('b1', 'anna', '2026-12-08', 2);

  it('rejects cancelling someone else booking', () => {
    expect(canCancelBooking(existing, 'bruno', TODAY)).toMatchObject({
      ok: false,
      code: 'not-yours'
    });
  });

  it('rejects cancelling a past booking', () => {
    const old = booking('b2', 'anna', '2026-12-04', 2);
    expect(canCancelBooking(old, 'anna', TODAY)).toMatchObject({
      ok: false,
      code: 'past'
    });
  });

  it('accepts cancelling your own booking today or later', () => {
    expect(canCancelBooking(existing, 'anna', TODAY)).toEqual({ ok: true });
    expect(planCancelBooking(existing, 'anna', TODAY, 0)).toEqual({
      ok: true,
      action: 'delete'
    });
    expect(
      planCancelBooking(booking('b3', 'anna', TODAY, 2), 'anna', TODAY, 0)
    ).toEqual({ ok: true, action: 'delete' });
  });

  it('cuts a started booking at the current hour', () => {
    const started = booking('b4', 'anna', TODAY, 2, 7, 13);
    expect(planCancelBooking(started, 'anna', TODAY, 10)).toEqual({
      ok: true,
      action: 'cut',
      newEndHour: 10
    });
    expect(planCancelBooking(started, 'anna', TODAY, 13)).toMatchObject({
      ok: false,
      code: 'past'
    });
  });

  it('lets the owner cancel their guest booking', () => {
    const guest = booking('b5', 'anna', TODAY, 3, 7, 13, true, 'Chiara');
    expect(planCancelBooking(guest, 'anna', TODAY, 9)).toEqual({
      ok: true,
      action: 'cut',
      newEndHour: 9
    });
  });
});

describe('Europe/Rome date and time', () => {
  it('uses the Rome calendar day around UTC midnight', () => {
    expect(todayInRome(new Date('2026-12-07T23:30:00Z'))).toBe('2026-12-08');
    expect(todayInRome(new Date('2026-07-10T22:30:00Z'))).toBe('2026-07-11');
    expect(todayInRome(new Date('2026-07-10T21:30:00Z'))).toBe('2026-07-10');
  });

  it('uses the Rome hour for current-hour rules', () => {
    expect(hourInRome(new Date('2026-12-07T23:30:00Z'))).toBe(0);
    expect(hourInRome(new Date('2026-07-10T10:15:00Z'))).toBe(12);
  });
});

describe('planMoveBooking', () => {
  const NOW = 9;
  const mine = booking('m1', 'marco', '2026-12-10', 3, 9, 13);

  it('moves a future booking: old one is deleted, new range checked without it', () => {
    const plan = planMoveBooking(state([mine]), 'marco', 'm1', '2026-12-10', 6, 9, 13, TODAY, NOW);
    expect(plan).toEqual({ ok: true, cancel: { ok: true, action: 'delete' } });
  });

  it('allows moving onto hours that overlap the old booking (they are freed first)', () => {
    const plan = planMoveBooking(state([mine]), 'marco', 'm1', '2026-12-10', 6, 11, 15, TODAY, NOW);
    expect(plan.ok).toBe(true);
  });

  it('refuses when the new seat is taken at those hours', () => {
    const other = booking('o1', 'matteo', '2026-12-10', 6, 10, 12);
    const plan = planMoveBooking(state([mine, other]), 'marco', 'm1', '2026-12-10', 6, 9, 13, TODAY, NOW);
    expect(plan).toMatchObject({ ok: false, code: 'taken' });
  });

  it('refuses a fixed seat whose owner is in', () => {
    const plan = planMoveBooking(state([mine]), 'marco', 'm1', '2026-12-10', 4, 9, 13, TODAY, NOW);
    expect(plan).toMatchObject({ ok: false, code: 'fixed' });
  });

  it('only moves your own, non-guest bookings', () => {
    const guest = booking('g1', 'marco', '2026-12-10', 3, 9, 13, true, 'Guest');
    expect(planMoveBooking(state([mine]), 'matteo', 'm1', '2026-12-10', 6, 9, 13, TODAY, NOW)).toMatchObject({
      ok: false,
      code: 'not-yours'
    });
    expect(planMoveBooking(state([guest]), 'marco', 'g1', '2026-12-10', 6, 9, 13, TODAY, NOW)).toMatchObject({
      ok: false,
      code: 'not-yours'
    });
  });

  it('refuses a missing booking, another day and the same seat', () => {
    expect(planMoveBooking(state([mine]), 'marco', 'nope', '2026-12-10', 6, 9, 13, TODAY, NOW)).toMatchObject({
      ok: false,
      code: 'not-found'
    });
    expect(planMoveBooking(state([mine]), 'marco', 'm1', '2026-12-11', 6, 9, 13, TODAY, NOW)).toMatchObject({
      ok: false,
      code: 'invalid-date'
    });
    expect(planMoveBooking(state([mine]), 'marco', 'm1', '2026-12-10', 3, 9, 13, TODAY, NOW)).toMatchObject({
      ok: false,
      code: 'seat'
    });
  });

  it('cuts a booking that already started instead of deleting it', () => {
    const started = booking('s1', 'marco', TODAY, 3, 7, 14);
    const plan = planMoveBooking(state([started]), 'marco', 's1', TODAY, 6, 11, 14, TODAY, 11);
    expect(plan).toEqual({ ok: true, cancel: { ok: true, action: 'cut', newEndHour: 11 } });
  });

  it('refuses a move into hours that already passed', () => {
    const started = booking('s1', 'marco', TODAY, 3, 7, 14);
    const plan = planMoveBooking(state([started]), 'marco', 's1', TODAY, 6, 9, 14, TODAY, 11);
    expect(plan).toMatchObject({ ok: false, code: 'past' });
  });
});
