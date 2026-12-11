import { describe, expect, it } from 'vitest';
import {
  DEMO_UNTIL,
  ROSTER_NAMES,
  missingRosterNames,
  planDemoSeed,
  rosterPeople,
  seededRandom
} from '../worker/demo';
import {
  canBook,
  canMarkAway,
  isWeekday,
  type Person,
  type RoomState
} from '../worker/rules';

const people: Person[] = [
  { id: 'lorenzo', name: 'Lorenzo', fixedSeat: 1 },
  { id: 'francesco', name: 'Francesco', fixedSeat: 4 },
  { id: 'vladimiro', name: 'Vladimiro', fixedSeat: 5 },
  { id: 'taha', name: 'Taha', fixedSeat: 10 },
  { id: 'andrea', name: 'Andrea', fixedSeat: null },
  { id: 'marco', name: 'Marco', fixedSeat: null },
  { id: 'matteo', name: 'Matteo', fixedSeat: null },
  { id: 'elia', name: 'Elia', fixedSeat: null },
  { id: 'chiara', name: 'Chiara', fixedSeat: null },
  { id: 'saverio', name: 'Saverio', fixedSeat: null },
  { id: 'desensi', name: 'De Sensi', fixedSeat: null },
  { id: 'pontarelli', name: 'Pontarelli', fixedSeat: null },
  { id: 'stranger', name: 'Zed', fixedSeat: null }
];

const TODAY = '2026-12-10'; // Thursday
const closedDays = [
  { date: '2026-12-24', label: 'Christmas closure' },
  { date: '2026-12-25', label: 'Christmas' }
];

function state(): RoomState {
  return { people, bookings: [], away: [], closedDays };
}

function plan(seed: number, nowHour = 10, base: RoomState = state()) {
  return planDemoSeed(base, {
    today: TODAY,
    nowHour,
    until: DEMO_UNTIL,
    random: seededRandom(seed)
  });
}

describe('demo planner', () => {
  it('only uses roster people', () => {
    expect(rosterPeople(people).map((person) => person.name).sort()).toEqual(
      [...ROSTER_NAMES].sort()
    );
    const result = plan(1);
    const used = new Set([
      ...result.bookings.map((entry) => entry.personId),
      ...result.away.map((entry) => entry.personId)
    ]);
    expect(used.has('stranger')).toBe(false);
    expect(used.size).toBeGreaterThan(5);
  });

  it('never books or releases for visitors (De Sensi, Pontarelli)', () => {
    expect(rosterPeople(people).some((person) => /sensi|pontarelli/i.test(person.name))).toBe(false);
    expect(missingRosterNames([]).some((name) => /sensi|pontarelli/i.test(name))).toBe(false);
    for (let seed = 1; seed <= 25; seed += 1) {
      const result = plan(seed);
      const used = new Set([
        ...result.bookings.map((entry) => entry.personId),
        ...result.away.map((entry) => entry.personId)
      ]);
      expect(used.has('desensi')).toBe(false);
      expect(used.has('pontarelli')).toBe(false);
    }
  });

  it('fills this week and every week up to 23 December, on open weekdays only', () => {
    const result = plan(2);
    expect(result.bookings.length).toBeGreaterThan(40);
    const dates = new Set(result.bookings.map((entry) => entry.date));
    expect(dates.has('2026-12-10')).toBe(true);
    expect(dates.has('2026-12-11')).toBe(true);
    expect(dates.has('2026-12-14')).toBe(true);
    expect(dates.has('2026-12-21')).toBe(true);
    for (const entry of [...result.bookings, ...result.away]) {
      expect(isWeekday(entry.date)).toBe(true);
      expect(entry.date >= TODAY && entry.date <= DEMO_UNTIL).toBe(true);
      expect(closedDays.some((day) => day.date === entry.date)).toBe(false);
    }
  });

  it('skips past hours today', () => {
    const result = plan(3, 14);
    const today = result.bookings.filter((entry) => entry.date === TODAY);
    expect(today.length).toBeGreaterThan(0);
    expect(today.every((entry) => entry.startHour >= 14)).toBe(true);
    expect(
      result.away.filter((entry) => entry.date === TODAY).every((entry) => entry.hour >= 14)
    ).toBe(true);
    expect(plan(3, 19).bookings.filter((entry) => entry.date === TODAY)).toEqual([]);
  });

  it('mixes full days and partial ranges, guests, and owners away', () => {
    const result = plan(4);
    const lengths = result.bookings.map((entry) => entry.endHour - entry.startHour);
    expect(lengths.some((length) => length === 12 || length >= 10)).toBe(true);
    expect(lengths.some((length) => length <= 6)).toBe(true);
    expect(result.bookings.some((entry) => entry.isGuest)).toBe(true);
    expect(result.away.length).toBeGreaterThan(0);
    // Fixed owners are mostly in: most owner-days have no away hours.
    const ownerDays = 4 * result.days.length;
    const awayDays = new Set(result.away.map((entry) => `${entry.personId}|${entry.date}`)).size;
    expect(awayDays).toBeLessThan(ownerDays / 2);
  });

  it('obeys every rule when replayed in order, for many seeds', () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const result = plan(seed);
      const replay: RoomState = { ...state(), bookings: [], away: [] };
      for (const entry of result.away) replay.away.push(entry);
      // Away hours are valid on their own.
      const byDay = new Map<string, number[]>();
      for (const entry of result.away) {
        const key = `${entry.personId}|${entry.date}`;
        byDay.set(key, [...(byDay.get(key) ?? []), entry.hour]);
      }
      for (const [key, hours] of byDay) {
        const [personId, date] = key.split('|');
        expect(
          canMarkAway(replay, personId, date, Math.min(...hours), Math.max(...hours) + 1, TODAY, 10)
        ).toEqual({ ok: true });
      }
      result.bookings.forEach((entry, index) => {
        const verdict = canBook(
          replay,
          entry.personId,
          entry.date,
          entry.seat,
          entry.startHour,
          entry.endHour,
          TODAY,
          { nowHour: 10, guest: entry.isGuest, guestName: entry.guestName }
        );
        expect(verdict, `seed ${seed} booking ${index}`).toEqual({ ok: true });
        replay.bookings.push({ id: `r${index}`, ...entry });
      });
    }
  });

  it('works around real bookings that are already there', () => {
    const base = state();
    base.bookings.push({
      id: 'real',
      personId: 'zed-real',
      date: '2026-12-14',
      seat: 2,
      startHour: 7,
      endHour: 19,
      isGuest: false,
      guestName: null
    });
    const result = plan(5, 10, base);
    expect(
      result.bookings.some(
        (entry) => entry.date === '2026-12-14' && entry.seat === 2
      )
    ).toBe(false);
  });

  it('is deterministic for a seed', () => {
    expect(plan(9)).toEqual(plan(9));
    expect(plan(9)).not.toEqual(plan(10));
  });

  it('knows which roster names are missing', () => {
    expect(missingRosterNames(people)).toEqual([]);
    expect(missingRosterNames(people.filter((person) => person.name !== 'Elia'))).toEqual(['Elia']);
    expect(
      missingRosterNames([
        { id: 'c', name: 'Ciz', fixedSeat: 4 },
        ...people.filter((person) => person.name !== 'Francesco')
      ])
    ).toEqual([]);
  });
});
