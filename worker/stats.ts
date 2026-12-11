/**
 * Personal stats, levels and badges for the "You" tab. Pure: plain rows in,
 * plain numbers out, no database, no clock (today and the hour are passed in).
 *
 * "In the room" means the person was there: an own booking whose hours have
 * passed, or, for a fixed-seat owner, the typical day (OWNER_DAY_START to
 * OWNER_DAY_END, 8 h) on every past office weekday, minus the hours they
 * released. Same ceiling as anyone who books a normal day, so an owner does
 * not out-level the others just by having a desk. Guest bookings never count
 * as the booker's own hours. Weekends and closed days (holidays and admin
 * closures) are skipped by streaks. Office hours always come from rules.ts.
 */
import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  addDays,
  dayOfWeek,
  formatHour,
  isWeekday,
  startOfWeek
} from './rules';
import { nationalHolidayOn } from './holidays';

/** Weeks shown in the sparkline and used for the patterns. */
export const STATS_WEEKS = 8;

/** Total hours needed for each level, with its name. */
export const LEVELS: ReadonlyArray<{ min: number; name: string }> = [
  { min: 0, name: 'Newcomer' },
  { min: 20, name: 'Local' },
  { min: 60, name: 'Resident' },
  { min: 120, name: 'Old hand' },
  { min: 250, name: 'Fixture' },
  { min: 500, name: 'Pillar' },
  { min: 1000, name: 'Legend' }
];

export interface StatsBooking {
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
  isGuest: boolean;
  /** ISO timestamp the booking was made; absent for old data. */
  createdAt?: string | null;
}

export interface StatsInput {
  today: string;
  /** Current hour in Rome: hours before it are over. */
  nowHour: number;
  fixedSeat: number | null;
  /** Day the person joined: fixed-seat attendance counts from here. */
  since: string;
  /** Everything this person booked, guests included. */
  bookings: StatsBooking[];
  /** Hours this person released on their fixed seat. */
  releases: Array<{ date: string; hour: number }>;
  /**
   * Every closed date (holidays not hidden by the admin, plus admin closures)
   * between since and today. Absent: only the built-in holidays count.
   */
  closedDates?: string[];
}

/** The typical day of a fixed-seat owner: 09:00 to 17:00, 8 h (end exclusive). */
export const OWNER_DAY_START = 9;
export const OWNER_DAY_END = 17;

// ---------------------------------------------------------------------------
// Closed days
// ---------------------------------------------------------------------------

/** True on a built-in Italian holiday (hidden holidays and admin closures need closedFor). */
export function isClosedDay(date: string): boolean {
  return nationalHolidayOn(date) !== undefined;
}

/** The "is this day closed" test of one person's input: the table when given, else the built-ins. */
export function closedFor(input: Pick<StatsInput, 'closedDates'>): (date: string) => boolean {
  if (!input.closedDates) return isClosedDay;
  const set = new Set(input.closedDates);
  return (date) => set.has(date);
}

// ---------------------------------------------------------------------------
// Presence: the hours a person was in the room
// ---------------------------------------------------------------------------

/** True when the hour has already been (fully) lived through. */
function isOver(date: string, hour: number, today: string, nowHour: number): boolean {
  return date < today || (date === today && hour < nowHour);
}

/** Date to sorted in-hours for every day with at least one hour in the room. */
export function presenceByDate(input: StatsInput): Map<string, number[]> {
  const sets = new Map<string, Set<number>>();
  const add = (date: string, hour: number) => {
    let set = sets.get(date);
    if (!set) sets.set(date, (set = new Set()));
    set.add(hour);
  };
  for (const booking of input.bookings) {
    if (booking.isGuest) continue;
    for (let hour = booking.startHour; hour < booking.endHour; hour += 1) {
      if (isOver(booking.date, hour, input.today, input.nowHour)) add(booking.date, hour);
    }
  }
  if (input.fixedSeat !== null) {
    const released = new Set(input.releases.map((entry) => `${entry.date}|${entry.hour}`));
    const closed = closedFor(input);
    // Never before the day they joined, never in the future, never more than the typical day.
    for (let date = input.since; date <= input.today; date = addDays(date, 1)) {
      if (!isWeekday(date) || closed(date)) continue;
      for (let hour = Math.max(DAY_START_HOUR, OWNER_DAY_START); hour < Math.min(DAY_END_HOUR, OWNER_DAY_END); hour += 1) {
        if (isOver(date, hour, input.today, input.nowHour) && !released.has(`${date}|${hour}`)) {
          add(date, hour);
        }
      }
    }
  }
  const result = new Map<string, number[]>();
  for (const [date, set] of sets) result.set(date, [...set].sort((a, b) => a - b));
  return result;
}

// ---------------------------------------------------------------------------
// Streaks
// ---------------------------------------------------------------------------

export interface Streak {
  current: number;
  best: number;
}

/**
 * Consecutive office days in the room. Weekends and closed days are skipped
 * (they neither count nor break), and a today that has not happened yet does
 * not break a streak.
 */
export function streaks(
  present: ReadonlySet<string>,
  today: string,
  closed: (date: string) => boolean = isClosedDay
): Streak {
  if (present.size === 0) return { current: 0, best: 0 };
  const first = [...present].sort()[0];
  let current = 0;
  let date = today;
  while (date >= first) {
    if (isWeekday(date)) {
      if (present.has(date)) current += 1;
      else if (!closed(date) && date !== today) break;
    }
    date = addDays(date, -1);
  }
  let best = 0;
  let run = 0;
  for (let day = first; day <= today; day = addDays(day, 1)) {
    if (!isWeekday(day)) continue;
    if (present.has(day)) {
      run += 1;
      if (run > best) best = run;
    } else if (!closed(day)) {
      run = 0;
    }
  }
  return { current, best };
}

// ---------------------------------------------------------------------------
// Levels
// ---------------------------------------------------------------------------

export interface LevelInfo {
  /** 1-based. */
  level: number;
  name: string;
  hours: number;
  from: number;
  /** Hours for the next level, null at the top. */
  to: number | null;
  nextName: string | null;
  /** 0..100 progress inside this level; 100 at the top. */
  pct: number;
  hoursToNext: number | null;
}

export function levelFor(hours: number): LevelInfo {
  let index = 0;
  for (let i = 0; i < LEVELS.length; i += 1) if (hours >= LEVELS[i].min) index = i;
  const here = LEVELS[index];
  const next = LEVELS[index + 1] ?? null;
  return {
    level: index + 1,
    name: here.name,
    hours,
    from: here.min,
    to: next ? next.min : null,
    nextName: next ? next.name : null,
    pct: next ? Math.min(100, Math.round(((hours - here.min) / (next.min - here.min)) * 100)) : 100,
    hoursToNext: next ? next.min - hours : null
  };
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------

export const BADGE_KEYS = [
  'first_booking',
  'early_bird',
  'night_owl',
  'full_week',
  'regular',
  'seat_explorer',
  'planner',
  'team_player',
  'century'
] as const;
export type BadgeKey = (typeof BADGE_KEYS)[number];

export const CENTURY_HOURS = 100;
export const EXPLORER_SEATS = 5;
export const REGULAR_WEEKS = 4;
export const PLANNER_DAYS = 7;

/** Name and plain-words criterion of every badge, in display order. */
export const BADGES: ReadonlyArray<{ key: BadgeKey; name: string; how: string }> = [
  { key: 'first_booking', name: 'First booking', how: 'Book your first seat.' },
  { key: 'early_bird', name: 'Early bird', how: `Be in the room from ${formatHour(DAY_START_HOUR)}.` },
  { key: 'night_owl', name: 'Night owl', how: `Stay until ${formatHour(DAY_END_HOUR)}.` },
  { key: 'full_week', name: 'Full week', how: 'Be in every office day of one week, Monday to Friday.' },
  { key: 'regular', name: 'Regular', how: `Come in ${REGULAR_WEEKS} weeks in a row.` },
  { key: 'seat_explorer', name: 'Seat explorer', how: `Sit in ${EXPLORER_SEATS} different seats.` },
  { key: 'planner', name: 'Planner', how: `Book a seat at least ${PLANNER_DAYS} days ahead.` },
  { key: 'team_player', name: 'Team player', how: 'Book a seat for a guest.' },
  { key: 'century', name: 'Century', how: `Spend ${CENTURY_HOURS} hours in the room.` }
];

export interface BadgeState {
  key: BadgeKey;
  /** Day it was earned, null while locked. */
  earnedOn: string | null;
  /** Progress towards the badge: have of need (have = need once earned). */
  have: number;
  need: number;
}

const madeOn = (booking: StatsBooking): string => booking.createdAt?.slice(0, 10) || booking.date;
const earliest = (dates: string[]): string | null => (dates.length === 0 ? null : dates.sort()[0]);

/** Monday of a week to the sorted days present in it. */
function weeksOf(present: Iterable<string>): Map<string, string[]> {
  const weeks = new Map<string, string[]>();
  for (const date of present) {
    if (!isWeekday(date)) continue;
    const monday = startOfWeek(date);
    const list = weeks.get(monday);
    if (list) list.push(date);
    else weeks.set(monday, [date]);
  }
  for (const list of weeks.values()) list.sort();
  return weeks;
}

function fullWeek(present: Map<string, number[]>, closed: (date: string) => boolean): { earnedOn: string | null; have: number; need: number } {
  let best = { have: 0, need: 5 };
  let earned: string | null = null;
  for (const [monday, days] of weeksOf(present.keys())) {
    const open = Array.from({ length: 5 }, (_, index) => addDays(monday, index)).filter(
      (date) => !closed(date)
    );
    const have = open.filter((date) => days.includes(date)).length;
    // A holiday does not make the week easier than three days of presence.
    const need = Math.max(open.length, 3);
    const complete = have === open.length && open.length >= 3;
    if (complete) {
      const done = days[days.length - 1];
      if (earned === null || done < earned) earned = done;
    }
    if (have / need > best.have / best.need) best = { have, need };
  }
  return earned ? { earnedOn: earned, have: best.need, need: best.need } : { earnedOn: null, ...best };
}

function regularWeeks(present: Map<string, number[]>): { earnedOn: string | null; have: number } {
  const weeks = weeksOf(present.keys());
  const mondays = [...weeks.keys()].sort();
  let run = 0;
  let best = 0;
  let earned: string | null = null;
  for (let index = 0; index < mondays.length; index += 1) {
    run = index > 0 && mondays[index] === addDays(mondays[index - 1], 7) ? run + 1 : 1;
    if (run > best) best = run;
    if (run === REGULAR_WEEKS && earned === null) earned = weeks.get(mondays[index])![0];
  }
  return { earnedOn: earned, have: Math.min(best, REGULAR_WEEKS) };
}

/** Every badge with its earned day and progress, in display order. */
export function badgesFor(input: StatsInput, present: Map<string, number[]>): BadgeState[] {
  const own = input.bookings.filter((booking) => !booking.isGuest);
  const done = own
    .filter((booking) => isOver(booking.date, booking.startHour, input.today, input.nowHour))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour);
  const state = (key: BadgeKey, earnedOn: string | null, have: number, need: number): BadgeState => ({
    key,
    earnedOn,
    have: earnedOn ? need : Math.min(have, need),
    need
  });

  const first = earliest(own.map(madeOn));
  const early = earliest(done.filter((booking) => booking.startHour === DAY_START_HOUR).map((b) => b.date));
  const night = earliest(
    done
      .filter((booking) => booking.endHour === DAY_END_HOUR && isOver(booking.date, DAY_END_HOUR - 1, input.today, input.nowHour))
      .map((booking) => booking.date)
  );
  const week = fullWeek(present, closedFor(input));
  const regular = regularWeeks(present);

  const seen = new Set<number>();
  let explorerOn: string | null = null;
  for (const booking of done) {
    seen.add(booking.seat);
    if (seen.size === EXPLORER_SEATS && explorerOn === null) explorerOn = booking.date;
  }

  const planner = earliest(
    own
      .filter((booking) => madeOn(booking) <= addDays(booking.date, -PLANNER_DAYS) && booking.createdAt)
      .map(madeOn)
  );
  const team = earliest(input.bookings.filter((booking) => booking.isGuest).map(madeOn));

  let total = 0;
  let centuryOn: string | null = null;
  for (const date of [...present.keys()].sort()) {
    total += present.get(date)!.length;
    if (total >= CENTURY_HOURS && centuryOn === null) centuryOn = date;
  }

  return [
    state('first_booking', first, 0, 1),
    state('early_bird', early, 0, 1),
    state('night_owl', night, 0, 1),
    state('full_week', week.earnedOn, week.have, week.need),
    state('regular', regular.earnedOn, regular.have, REGULAR_WEEKS),
    state('seat_explorer', explorerOn, seen.size, EXPLORER_SEATS),
    state('planner', planner, 0, 1),
    state('team_player', team, 0, 1),
    state('century', centuryOn, total, CENTURY_HOURS)
  ];
}

/** The locked badge the person is closest to; ties go to the earlier badge. */
export function nextBadge(badges: BadgeState[]): BadgeKey | null {
  let best: BadgeState | null = null;
  for (const badge of badges) {
    if (badge.earnedOn) continue;
    if (best === null || badge.have / badge.need > best.have / best.need) best = badge;
  }
  return best ? best.key : null;
}

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------

export interface Patterns {
  /** Days in the room in the window (the last STATS_WEEKS weeks). */
  days: number;
  favouriteSeat: number | null;
  /** Days spent on the favourite seat. */
  seatDays: number;
  /** Usual first and last hour (leave = end of the last hour), the median day. */
  arrival: number | null;
  leave: number | null;
  /** 0 = Monday. */
  favouriteWeekday: number | null;
  /** Days in the room per weekday, Monday to Friday. */
  weekdayDays: number[];
}

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

export function patternsFor(input: StatsInput, present: Map<string, number[]>, from: string): Patterns {
  const dates = [...present.keys()].filter((date) => date >= from).sort();
  const weekdayDays = [0, 0, 0, 0, 0];
  const seatDays = new Map<number, { count: number; last: string }>();
  const tally = (seat: number, date: string) => {
    const entry = seatDays.get(seat);
    if (entry) {
      entry.count += 1;
      if (date > entry.last) entry.last = date;
    } else seatDays.set(seat, { count: 1, last: date });
  };
  for (const date of dates) {
    const column = dayOfWeek(date) - 1;
    if (column >= 0 && column < 5) weekdayDays[column] += 1;
    const seats = new Set(
      input.bookings
        .filter((booking) => !booking.isGuest && booking.date === date)
        .map((booking) => booking.seat)
    );
    // A fixed owner who did not release the seat sat on it.
    if (input.fixedSeat !== null && (present.get(date) ?? []).some((hour) => !ownBookedHour(input, date, hour))) {
      seats.add(input.fixedSeat);
    }
    for (const seat of seats) tally(seat, date);
  }
  let favourite: number | null = null;
  let best = { count: 0, last: '' };
  for (const [seat, entry] of seatDays) {
    if (entry.count > best.count || (entry.count === best.count && entry.last > best.last)) {
      favourite = seat;
      best = entry;
    }
  }
  const top = Math.max(...weekdayDays);
  return {
    days: dates.length,
    favouriteSeat: favourite,
    seatDays: best.count,
    arrival: median(dates.map((date) => present.get(date)![0])),
    leave: median(dates.map((date) => present.get(date)![present.get(date)!.length - 1] + 1)),
    favouriteWeekday: dates.length === 0 ? null : weekdayDays.indexOf(top),
    weekdayDays
  };
}

function ownBookedHour(input: StatsInput, date: string, hour: number): boolean {
  return input.bookings.some(
    (booking) => !booking.isGuest && booking.date === date && booking.startHour <= hour && hour < booking.endHour
  );
}

// ---------------------------------------------------------------------------
// Everything together
// ---------------------------------------------------------------------------

export interface WeekHours {
  start: string;
  hours: number;
}

export interface PersonStats {
  today: string;
  totalHours: number;
  totalDays: number;
  week: { hours: number; bookedAhead: number; days: number };
  month: { hours: number; days: number };
  /** The last STATS_WEEKS weeks, oldest first, the current one last. */
  weeks: WeekHours[];
  streak: Streak;
  level: LevelInfo;
  badges: BadgeState[];
  nextBadge: BadgeKey | null;
  patterns: Patterns;
}

const sum = (present: Map<string, number[]>, from: string, to: string): { hours: number; days: number } => {
  let hours = 0;
  let days = 0;
  for (const [date, list] of present) {
    if (date >= from && date <= to) {
      hours += list.length;
      days += 1;
    }
  }
  return { hours, days };
};

export function buildStats(input: StatsInput): PersonStats {
  const present = presenceByDate(input);
  const monday = startOfWeek(input.today);
  const total = sum(present, '0000-01-01', input.today);
  const weeks: WeekHours[] = Array.from({ length: STATS_WEEKS }, (_, index) => {
    const start = addDays(monday, -7 * (STATS_WEEKS - 1 - index));
    return { start, hours: sum(present, start, addDays(start, 6)).hours };
  });
  const thisWeek = sum(present, monday, addDays(monday, 6));
  const weekEnd = addDays(monday, 6);
  let bookedAhead = 0;
  for (const booking of input.bookings) {
    if (booking.isGuest || booking.date < monday || booking.date > weekEnd) continue;
    for (let hour = booking.startHour; hour < booking.endHour; hour += 1) {
      if (!isOver(booking.date, hour, input.today, input.nowHour)) bookedAhead += 1;
    }
  }
  const badges = badgesFor(input, present);
  return {
    today: input.today,
    totalHours: total.hours,
    totalDays: total.days,
    week: { hours: thisWeek.hours, bookedAhead, days: thisWeek.days },
    month: sum(present, `${input.today.slice(0, 7)}-01`, input.today),
    weeks,
    streak: streaks(new Set(present.keys()), input.today, closedFor(input)),
    level: levelFor(total.hours),
    badges,
    nextBadge: nextBadge(badges),
    patterns: patternsFor(input, present, weeks[0].start)
  };
}

/** What the People tab shows next to a name: the level and the badges earned. */
export interface BadgeSummary {
  level: number;
  levelName: string;
  badges: BadgeKey[];
}

export function badgeSummary(stats: PersonStats): BadgeSummary {
  return {
    level: stats.level.level,
    levelName: stats.level.name,
    badges: stats.badges.filter((badge) => badge.earnedOn).map((badge) => badge.key)
  };
}
