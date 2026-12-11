import { describe, expect, it } from 'vitest';
import type { HistoryEntry } from '../../worker/insights';
import type { WeekData } from './api';
import { daylightAt } from './daylight';
import { freeSeatFor, monthStats, planSameAsLast, roomRhythm, slotText, suggestFor, usualFor } from './habits';
import { buildIcs, icsStamp, romeOffsetMinutes } from './ics';
import { colorSlot, initials, PERSON_COLOR_COUNT, PERSON_COLOR_SLOTS } from './people-colors';
import { commandFor } from './shortcuts';
import { PLAN_FIRST_HOUR, PLAN_HOURS, planAt } from './plan';
import { peopleOnDay, personDay, statusLine } from './presence';
import { parseView, viewQuery } from './url-state';

const people = [
  { id: 'lorenzo', name: 'Lorenzo', fixedSeat: 1 },
  { id: 'marco', name: 'Marco', fixedSeat: null },
  { id: 'matteo', name: 'Matteo', fixedSeat: null },
  { id: 'elia', name: 'Elia', fixedSeat: null }
];

// Week of Monday 14 December 2026.
const DAYS = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];

function week(bookings: WeekData['bookings'] = [], away: WeekData['away'] = []): WeekData {
  return {
    weekStart: DAYS[0],
    days: DAYS,
    today: '2026-12-14',
    nowHour: 8,
    windowEnd: '2027-01-03',
    me: people[1],
    people,
    bookings,
    away
  };
}

function book(id: string, personId: string, date: string, seat: number, startHour: number, endHour: number) {
  const name = people.find((person) => person.id === personId)?.name ?? '';
  return { id, personId, name, date, seat, startHour, endHour, isGuest: false, guestName: null };
}

function entry(date: string, seat: number, startHour: number, endHour: number): HistoryEntry {
  return { date, seat, startHour, endHour };
}

describe('people colours', () => {
  it('gives every roster name its own slot', () => {
    const names = ['Lorenzo', 'Andrea', 'Marco', 'Francesco', 'Vladimiro', 'Matteo', 'Elia', 'Chiara', 'Taha', 'Saverio'];
    const slots = names.map((name) => colorSlot(name));
    expect(new Set(slots).size).toBe(names.length);
    expect(slots.every((slot) => slot >= 0 && slot < PERSON_COLOR_COUNT)).toBe(true);
  });

  it('gives each visitor a slot of their own, not a hash that lands on a member', () => {
    const members = ['Lorenzo', 'Andrea', 'Marco', 'Francesco', 'Vladimiro', 'Matteo', 'Elia', 'Chiara', 'Taha', 'Saverio'];
    const memberSlots = members.map((name) => colorSlot(name));
    expect(colorSlot('De Sensi')).toBe(11);
    expect(colorSlot('Pontarelli')).toBe(12);
    expect(colorSlot('pontarelli')).toBe(12);
    expect(colorSlot('DeSensi')).toBe(11);
    expect(memberSlots).not.toContain(11);
    expect(memberSlots).not.toContain(12);
  });

  it('every known person has a colour of their own (members and visitors, aliases excepted)', () => {
    const known = ['Lorenzo', 'Andrea', 'Marco', 'Francesco', 'Vladimiro', 'Matteo', 'Elia', 'Chiara', 'Taha', 'Saverio', 'De Sensi', 'Pontarelli'];
    const slots = known.map((name) => colorSlot(name));
    expect(new Set(slots).size).toBe(known.length);
    expect(slots.every((slot) => Number.isInteger(slot) && slot >= 0 && slot < PERSON_COLOR_SLOTS)).toBe(true);
    // an alias is the same person
    expect(colorSlot('Ciz')).toBe(colorSlot('Francesco'));
  });

  it('an unknown name never hashes onto a visitor colour, and nobody can pick one', () => {
    for (let index = 0; index < 500; index += 1) {
      expect(colorSlot(`Guest number ${index}`)).toBeLessThan(PERSON_COLOR_COUNT);
    }
    expect(colorSlot('Lorenzo', new Map([['Lorenzo', 11]]))).toBe(colorSlot('Lorenzo'));
    expect(colorSlot('Lorenzo', new Map([['Lorenzo', 12]]))).toBe(colorSlot('Lorenzo'));
  });

  it('is stable, case-blind, and treats Ciz as Francesco', () => {
    expect(colorSlot('ELIA')).toBe(colorSlot('Elia'));
    expect(colorSlot('Ciz')).toBe(colorSlot('Francesco'));
    expect(colorSlot('Someone New')).toBe(colorSlot('someone new'));
  });

  it('makes initials', () => {
    expect(initials('Elia')).toBe('E');
    expect(initials('Taha Khan')).toBe('TK');
    expect(initials('  ')).toBe('?');
  });
});

describe('url state', () => {
  it('reads a full view', () => {
    expect(parseView('?d=2026-12-10&h=15&seat=9')).toEqual({ date: '2026-12-10', hour: 15, seat: 9 });
  });

  it('drops anything out of range', () => {
    expect(parseView('?d=2026-12-12&h=6&seat=11')).toEqual({ date: null, hour: null, seat: null });
    expect(parseView('?d=banana&h=19&seat=0')).toEqual({ date: null, hour: null, seat: null });
    expect(parseView('')).toEqual({ date: null, hour: null, seat: null });
  });

  it('writes the same thing back', () => {
    expect(viewQuery({ date: '2026-12-10', hour: 15, seat: 9 })).toBe('?d=2026-12-10&h=15&seat=9');
    expect(viewQuery({ date: '2026-12-10', hour: 7, seat: null })).toBe('?d=2026-12-10&h=7');
    expect(parseView(viewQuery({ date: '2026-12-11', hour: 18, seat: 10 }))).toEqual({ date: '2026-12-11', hour: 18, seat: 10 });
  });
});

describe('calendar file', () => {
  it('knows the Rome offset in winter and summer', () => {
    expect(romeOffsetMinutes('2026-12-10', 9)).toBe(60);
    expect(romeOffsetMinutes('2026-07-10', 9)).toBe(120);
  });

  it('writes UTC times', () => {
    expect(icsStamp('2026-12-10', 9)).toBe('20261210T080000Z');
    expect(icsStamp('2026-07-10', 9)).toBe('20260710T070000Z');
  });

  it('builds one event per booking with CRLF lines', () => {
    const text = buildIcs([{ date: '2026-12-10', seat: 7, startHour: 9, endHour: 17 }], new Date('2026-12-09T10:00:00Z'));
    expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(text).toContain('DTSTART:20261210T080000Z');
    expect(text).toContain('DTEND:20261210T160000Z');
    expect(text).toContain('SUMMARY:Room 310\\, seat 7');
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text.split('BEGIN:VEVENT')).toHaveLength(2);
  });
});

describe('daylight', () => {
  it('is warm and low in the morning, brightest at noon, amber in the evening', () => {
    const morning = daylightAt(8);
    const noon = daylightAt(13);
    const evening = daylightAt(19);
    expect(noon.beamScale).toBeGreaterThan(morning.beamScale);
    expect(noon.beamScale).toBeGreaterThan(evening.beamScale);
    expect(noon.tintOpacity).toBe(0);
    expect(morning.tintOpacity).toBeGreaterThan(0);
    expect(evening.tintOpacity).toBeGreaterThan(morning.tintOpacity);
    expect(morning.tint).not.toBe(evening.tint);
  });

  it('moves the beam from one side to the other and stays subtle', () => {
    expect(daylightAt(8).beamShift).toBeLessThan(0);
    expect(daylightAt(19).beamShift).toBeGreaterThan(0);
    for (const hour of PLAN_HOURS) expect(daylightAt(hour).tintOpacity).toBeLessThanOrEqual(0.16);
  });
});

describe('shortcuts', () => {
  it('maps the keys', () => {
    expect(commandFor({ key: 'ArrowRight' })).toEqual({ type: 'hour', delta: 1 });
    expect(commandFor({ key: ']' })).toEqual({ type: 'day', delta: 1 });
    expect(commandFor({ key: '0' })).toEqual({ type: 'seat', seat: 10 });
    expect(commandFor({ key: '7' })).toEqual({ type: 'seat', seat: 7 });
    expect(commandFor({ key: 'B' })).toEqual({ type: 'book' });
    expect(commandFor({ key: '?' })).toEqual({ type: 'help' });
    expect(commandFor({ key: '/' })).toEqual({ type: 'find' });
  });

  it('leaves browser shortcuts alone', () => {
    expect(commandFor({ key: 'b', ctrlKey: true })).toBeNull();
    expect(commandFor({ key: 'ArrowLeft', metaKey: true })).toBeNull();
    expect(commandFor({ key: 'x' })).toBeNull();
  });
});

describe('presence', () => {
  const data = week(
    [book('b1', 'marco', DAYS[3], 7, 9, 13), book('b2', 'marco', DAYS[3], 9, 15, 18), book('b3', 'matteo', DAYS[3], 2, 7, 19)],
    [{ personId: 'lorenzo', date: DAYS[3], startHour: 13, endHour: 19 }]
  );

  it('splits an owner around released hours and adds own bookings', () => {
    const day = personDay(data, 'lorenzo', DAYS[3]);
    expect(day.segments).toEqual([{ seat: 1, startHour: 7, endHour: 13 }]);
    expect(personDay(data, 'marco', DAYS[3]).segments).toHaveLength(2);
    expect(personDay(data, 'lorenzo', DAYS[0]).segments).toEqual([{ seat: 1, startHour: 7, endHour: 19 }]);
  });

  it('orders people in, later, earlier, out', () => {
    const list = peopleOnDay(data, DAYS[3], 14, 'marco');
    const states = Object.fromEntries(list.map((entry) => [entry.name, entry.state]));
    expect(states).toEqual({ Matteo: 'in', Marco: 'later', Lorenzo: 'earlier', Elia: 'out' });
    expect(list.map((entry) => entry.name)).toEqual(['Matteo', 'Marco', 'Lorenzo', 'Elia']);
  });

  it('says it in one line', () => {
    const list = peopleOnDay(data, DAYS[3], 14, 'marco');
    const by = (name: string) => statusLine(list.find((entry) => entry.name === name)!);
    expect(by('Matteo')).toBe('Seat 2 · 07–19');
    expect(by('Marco')).toBe('From 15 · seat 9');
    expect(by('Lorenzo')).toBe('Left at 13 · 07–13');
    expect(by('Elia')).toBe('Not in');
  });

  it('marks an owner who released the whole day', () => {
    const all = week([], [{ personId: 'lorenzo', date: DAYS[1], startHour: 7, endHour: 19 }]);
    const lorenzo = peopleOnDay(all, DAYS[1], 10, 'marco').find((entry) => entry.name === 'Lorenzo')!;
    expect(lorenzo.state).toBe('out');
    expect(statusLine(lorenzo)).toBe('Away today');
  });
});

describe('usual seat', () => {
  const history = [
    entry('2026-11-23', 7, 9, 17), // Mon
    entry('2026-11-30', 7, 9, 17), // Mon
    entry('2026-12-07', 6, 9, 17), // Mon
    entry('2026-11-25', 9, 10, 15) // Wed
  ];

  it('uses the same weekday when there are two or more samples', () => {
    expect(usualFor(history, '2026-12-14', '2026-12-14')).toMatchObject({ seat: 7, startHour: 9, endHour: 17, weekdaySpecific: true });
  });

  it('falls back to all days with three or more bookings, else nothing', () => {
    expect(usualFor(history, '2026-12-16', '2026-12-14')).toMatchObject({ seat: 7, weekdaySpecific: false });
    expect(usualFor(history.slice(0, 2), '2026-12-16', '2026-12-14')).toBeNull();
    expect(usualFor([], '2026-12-14', '2026-12-14')).toBeNull();
  });

  it('breaks ties towards the most recent booking', () => {
    const tie = [entry('2026-11-23', 7, 9, 17), entry('2026-11-30', 6, 9, 17)];
    expect(usualFor(tie, '2026-12-14', '2026-12-14')?.seat).toBe(6);
  });

  it('ignores today and later', () => {
    expect(usualFor([entry('2026-12-14', 7, 9, 17), entry('2026-12-21', 7, 9, 17)], '2026-12-14', '2026-12-14')).toBeNull();
  });
});

describe('one-tap suggestion', () => {
  const usual = { seat: 7, startHour: 9, endHour: 17, samples: 3, weekdaySpecific: true };
  const grid = (data: WeekData, date: string) => PLAN_HOURS.map((hour) => planAt(data, date, hour, 'marco'));
  const base = { usual, firstHour: PLAN_FIRST_HOUR, today: '2026-12-14', nowHour: 8, hasBooking: false, isOwner: false };

  it('suggests the usual seat when it is free', () => {
    const data = week();
    expect(suggestFor({ ...base, grid: grid(data, DAYS[1]), date: DAYS[1] })).toEqual({
      seat: 7, startHour: 9, endHour: 17, usualSeat: 7, moved: false
    });
  });

  it('suggests the nearest free seat when the usual one is taken', () => {
    const data = week([book('b1', 'matteo', DAYS[1], 7, 8, 20)]);
    const result = suggestFor({ ...base, grid: grid(data, DAYS[1]), date: DAYS[1] });
    expect(result).toMatchObject({ seat: 6, usualSeat: 7, moved: true });
  });

  it('says nothing for a booked day, an owner, a past day, or a full room', () => {
    const data = week();
    expect(suggestFor({ ...base, grid: grid(data, DAYS[1]), date: DAYS[1], hasBooking: true })).toBeNull();
    expect(suggestFor({ ...base, grid: grid(data, DAYS[1]), date: DAYS[1], isOwner: true })).toBeNull();
    expect(suggestFor({ ...base, grid: grid(data, DAYS[0]), date: DAYS[0], today: '2026-12-15' })).toBeNull();
    const full = week(Array.from({ length: 10 }, (_, index) => book(`f${index}`, 'matteo', DAYS[1], index + 1, 8, 20)));
    expect(suggestFor({ ...base, grid: grid(full, DAYS[1]), date: DAYS[1] })).toBeNull();
  });

  it('clips the start to now on today and gives up when the usual range is over', () => {
    const data = week();
    expect(suggestFor({ ...base, grid: grid(data, DAYS[0]), date: DAYS[0], nowHour: 11 })).toMatchObject({ startHour: 11, endHour: 17 });
    expect(suggestFor({ ...base, grid: grid(data, DAYS[0]), date: DAYS[0], nowHour: 17 })).toBeNull();
  });

  it('finds a free seat for a range', () => {
    const data = week([book('b1', 'matteo', DAYS[1], 3, 8, 12)]);
    expect(freeSeatFor(grid(data, DAYS[1]), 3, 9, 11, PLAN_FIRST_HOUR)).toBe(2);
    expect(freeSeatFor(grid(data, DAYS[1]), 3, 12, 14, PLAN_FIRST_HOUR)).toBe(3);
  });
});

describe('same as last week', () => {
  const history = [
    entry('2026-12-07', 7, 9, 17), // Mon
    entry('2026-12-08', 7, 9, 13), // Tue
    entry('2026-12-10', 9, 10, 18) // Thu
  ];
  const args = { viewerId: 'marco', today: '2026-12-14', nowHour: 8, firstHour: PLAN_FIRST_HOUR, hours: PLAN_HOURS };

  it('copies each day of last week onto this week', () => {
    const plan = planSameAsLast({ ...args, week: week(), history });
    expect(plan.items).toEqual([
      { date: DAYS[0], seat: 7, startHour: 9, endHour: 17, moved: false },
      { date: DAYS[1], seat: 7, startHour: 9, endHour: 13, moved: false },
      { date: DAYS[3], seat: 9, startHour: 10, endHour: 18, moved: false }
    ]);
    expect(plan.skipped).toEqual([]);
  });

  it('moves to a neighbouring seat when the old one is taken, and skips when none is free', () => {
    const data = week([
      book('b1', 'matteo', DAYS[0], 7, 8, 20),
      ...Array.from({ length: 10 }, (_, index) => book(`f${index}`, 'elia', DAYS[3], index + 1, 8, 20))
    ]);
    const plan = planSameAsLast({ ...args, week: data, history });
    expect(plan.items[0]).toMatchObject({ date: DAYS[0], seat: 6, moved: true });
    expect(plan.skipped).toEqual([{ date: DAYS[3], why: 'no free seat' }]);
  });

  it('leaves days that already have a booking, and past days', () => {
    const data = week([book('m1', 'marco', DAYS[1], 3, 9, 12)]);
    const plan = planSameAsLast({ ...args, week: data, history, today: '2026-12-16' });
    expect(plan.items.map((item) => item.date)).toEqual([DAYS[3]]);
  });

  it('clips a start that has passed today', () => {
    const plan = planSameAsLast({ ...args, week: week(), history, nowHour: 12 });
    expect(plan.items[0]).toMatchObject({ date: DAYS[0], startHour: 12, endHour: 17 });
  });
});

describe('stats', () => {
  it('adds up this month so far, today only up to now', () => {
    const history = [
      entry('2026-11-30', 7, 9, 17),
      entry('2026-12-01', 7, 9, 17),
      entry('2026-12-02', 7, 9, 13),
      entry('2026-12-10', 6, 9, 17),
      entry('2026-12-11', 6, 9, 17)
    ];
    expect(monthStats(history, '2026-12-10', 12)).toEqual({ hours: 8 + 4 + 3, days: 3, favouriteSeat: 7 });
  });

  const half = (morning: number, afternoon: number) => [...new Array(5).fill(morning), ...new Array(7).fill(afternoon)];

  it('names the quietest and the busiest half day from one table, in whole numbers', () => {
    // Thursday is the busiest morning; its afternoon (5.3) must not be called "calmest" next to it.
    const avg = [half(6, 6), half(7, 6), half(6, 5), [...new Array(5).fill(9), 6, 5, 5, 5, 5, 5, 6], half(5, 3)];
    const rhythm = roomRhythm(avg, [4, 4, 4, 4, 4]);
    expect(rhythm).not.toBeNull();
    expect(rhythm?.quietest).toEqual({ weekday: 4, part: 'afternoon', people: 3 });
    expect(rhythm?.busiest).toEqual({ weekday: 3, part: 'morning', people: 9 });
    expect(rhythm?.days).toHaveLength(5);
    expect(slotText(rhythm!.quietest)).toBe('Friday afternoons, about 3 people');
    expect(slotText(rhythm!.busiest)).toBe('Thursday mornings, about 9 people');
  });

  it('never says the same half day is both the quietest and the busiest', () => {
    const avg = [half(5, 5), half(5, 5), half(5, 5), half(5, 5), half(5, 5)];
    expect(roomRhythm(avg, [3, 3, 3, 3, 3])).toBeNull();
    // 4.2 and 4.4 both read as 4 people: not a real difference, so nothing is claimed.
    expect(roomRhythm([half(4.4, 4.4), half(4.2, 4.2), half(4.4, 4.4), half(4.4, 4.4), half(4.4, 4.4)], [3, 3, 3, 3, 3])).toBeNull();
  });

  it('needs two finished days for every weekday', () => {
    const avg = [half(6, 3), half(6, 3), half(6, 3), half(6, 3), half(6, 3)];
    expect(roomRhythm(avg, [2, 2, 2, 2, 1])).toBeNull();
    expect(roomRhythm(avg, [2, 2, 2, 2, 2])).not.toBeNull();
  });

  it('words an empty half day and a single person plainly', () => {
    expect(slotText({ weekday: 0, part: 'morning', people: 0 })).toBe('Monday mornings, almost nobody');
    expect(slotText({ weekday: 1, part: 'afternoon', people: 1 })).toBe('Tuesday afternoons, about 1 person');
  });
});
