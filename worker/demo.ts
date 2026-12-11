/**
 * Demo data planner: plausible random bookings for testing before launch.
 *
 * Pure: it reads a RoomState and returns what to insert. Every booking goes
 * through canBook / canMarkAway, so the demo data obeys all the rules (closed
 * days, fixed seats, one seat per person, guest limit). The Worker stores the
 * result with demo = 1 so "Delete demo bookings" can remove exactly these rows.
 */
import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  MORNING_END_HOUR,
  SEAT_NUMBERS,
  addDays,
  bookingWindow,
  canBook,
  canMarkAway,
  closedDayOn,
  hoursInRange,
  isWeekday,
  nameKey,
  type AwayHour,
  type Booking,
  type Person,
  type RoomState
} from './rules';

/** Last day the demo fills (inclusive), unless the booking window ends sooner. */
export const DEMO_UNTIL = '2026-12-23';

/**
 * The real roster. Francesco is also known as Ciz. De Sensi and Pontarelli are
 * visitors, not members: the demo never creates them nor books for them.
 */
export const ROSTER_NAMES = [
  'Lorenzo',
  'Andrea',
  'Marco',
  'Francesco',
  'Vladimiro',
  'Matteo',
  'Elia',
  'Chiara',
  'Taha',
  'Saverio'
] as const;

const ROSTER_KEYS: ReadonlySet<string> = new Set([
  ...ROSTER_NAMES.map((name) => nameKey(name)),
  'ciz'
]);

/** People of the roster, matched by name (case-insensitive). */
export function rosterPeople(people: Person[]): Person[] {
  return people.filter((person) => ROSTER_KEYS.has(nameKey(person.name)));
}

/** Roster names that do not exist yet in people (Francesco counts for Ciz). */
export function missingRosterNames(people: Person[]): string[] {
  const have = new Set(people.map((person) => nameKey(person.name)));
  return ROSTER_NAMES.filter((name) => !have.has(nameKey(name))).filter(
    (name) => !(name === 'Francesco' && have.has('ciz'))
  );
}

export interface DemoBooking {
  personId: string;
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
  isGuest: boolean;
  guestName: string | null;
}

export interface DemoPlan {
  bookings: DemoBooking[];
  away: AwayHour[];
  /** Days that were filled. */
  days: string[];
}

export interface DemoOptions {
  today: string;
  nowHour: number;
  /** Last date to fill, inclusive. Clamped to the booking window. */
  until: string;
  /** Random numbers in [0, 1). Math.random in production, seeded in tests. */
  random: () => number;
}

/** Small deterministic generator for tests. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)];
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

function between(min: number, max: number, random: () => number): number {
  return min + Math.floor(random() * (max - min + 1));
}

/** A day range: a full day, a morning, an afternoon, or a random stretch. */
function randomRange(
  minStart: number,
  random: () => number,
  fullChance: number
): [number, number] | null {
  const first = Math.max(DAY_START_HOUR, minStart);
  if (first >= DAY_END_HOUR) return null;
  const roll = random();
  if (roll < fullChance) return [first, DAY_END_HOUR];
  if (roll < fullChance + 0.15 && first < MORNING_END_HOUR) {
    return [first, MORNING_END_HOUR];
  }
  if (roll < fullChance + 0.3) {
    const start = Math.max(first, MORNING_END_HOUR);
    return start < DAY_END_HOUR ? [start, DAY_END_HOUR] : null;
  }
  const start = between(first, Math.max(first, DAY_END_HOUR - 3), random);
  const length = between(2, 8, random);
  const end = Math.min(DAY_END_HOUR, start + length);
  return end > start ? [start, end] : null;
}

export function planDemoSeed(state: RoomState, options: DemoOptions): DemoPlan {
  const { today, nowHour, random } = options;
  const window = bookingWindow(today);
  const last = options.until < window.end ? options.until : window.end;

  const working: RoomState = {
    people: state.people,
    bookings: [...state.bookings],
    away: [...state.away],
    closedDays: state.closedDays
  };
  const plan: DemoPlan = { bookings: [], away: [], days: [] };

  const roster = rosterPeople(state.people);
  const owners = roster.filter((person) => person.fixedSeat !== null);
  const others = roster.filter((person) => person.fixedSeat === null);
  const ownedSeats = new Set(
    state.people
      .filter((person) => person.fixedSeat !== null)
      .map((person) => person.fixedSeat as number)
  );
  let counter = 0;

  const book = (
    person: Person,
    date: string,
    startHour: number,
    endHour: number,
    guest: boolean
  ): boolean => {
    const free = SEAT_NUMBERS.filter((seat) => !ownedSeats.has(seat));
    const taken = SEAT_NUMBERS.filter((seat) => ownedSeats.has(seat));
    const order = [...shuffle(free, random), ...shuffle(taken, random)];
    for (const seat of order) {
      const check = canBook(
        working,
        person.id,
        date,
        seat,
        startHour,
        endHour,
        today,
        { nowHour, guest, guestName: null }
      );
      if (!check.ok) continue;
      counter += 1;
      const entry: DemoBooking = {
        personId: person.id,
        date,
        seat,
        startHour,
        endHour,
        isGuest: guest,
        guestName: null
      };
      plan.bookings.push(entry);
      working.bookings.push({
        id: `demo-${counter}`,
        ...entry
      } as Booking);
      return true;
    }
    return false;
  };

  for (let date = today; date <= last; date = addDays(date, 1)) {
    if (!isWeekday(date) || closedDayOn(working, date)) continue;
    const minStart = date === today ? nowHour : DAY_START_HOUR;
    if (minStart >= DAY_END_HOUR) continue;
    let touched = false;

    // Fixed owners are mostly in; some days they are away for a while.
    for (const owner of owners) {
      if (random() < 0.78) continue;
      const range = randomRange(minStart, random, 0.45);
      if (!range) continue;
      const [startHour, endHour] = range;
      const check = canMarkAway(
        working,
        owner.id,
        date,
        startHour,
        endHour,
        today,
        nowHour
      );
      if (!check.ok) continue;
      for (const hour of hoursInRange(startHour, endHour)) {
        const entry: AwayHour = { personId: owner.id, date, hour };
        plan.away.push(entry);
        working.away.push(entry);
      }
      touched = true;
    }

    // People without a fixed seat come in about 6 days out of 10.
    for (const person of shuffle(others, random)) {
      if (random() > 0.6) continue;
      const range = randomRange(minStart, random, 0.45);
      if (!range) continue;
      if (book(person, date, range[0], range[1], false)) touched = true;
    }

    // Now and then somebody brings a guest.
    if (random() < 0.3 && roster.length > 0) {
      const host = pick(roster, random);
      const range = randomRange(minStart, random, 0.2);
      if (range && book(host, date, range[0], range[1], true)) touched = true;
    }

    if (touched) plan.days.push(date);
  }

  return plan;
}
