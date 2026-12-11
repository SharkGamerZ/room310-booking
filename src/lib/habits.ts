/**
 * "Your usual" and "same as last week", worked out from the person's own
 * booking history (worker/insights.ts) and the week on screen. Pure.
 */
import { DAY_START_HOUR, MORNING_END_HOUR, dayOfWeek, hoursInRange, addDays } from '../../worker/rules';
import type { HistoryEntry } from '../../worker/insights';
import type { WeekData } from './api';
import { isFreeKind, planAt, type PlanSeat } from './plan';

export interface Usual {
  seat: number;
  startHour: number;
  endHour: number;
  samples: number;
  /** True when it comes from the same weekday, false when from all days. */
  weekdaySpecific: boolean;
}

function mode<T>(items: Array<{ key: T; date: string }>): T | null {
  const tally = new Map<T, { count: number; last: string }>();
  for (const item of items) {
    const entry = tally.get(item.key);
    if (entry) {
      entry.count += 1;
      if (item.date > entry.last) entry.last = item.date;
    } else {
      tally.set(item.key, { count: 1, last: item.date });
    }
  }
  let best: T | null = null;
  let bestCount = 0;
  let bestLast = '';
  for (const [key, entry] of tally) {
    if (entry.count > bestCount || (entry.count === bestCount && entry.last > bestLast)) {
      best = key;
      bestCount = entry.count;
      bestLast = entry.last;
    }
  }
  return best;
}

function usualOf(entries: HistoryEntry[]): Pick<Usual, 'seat' | 'startHour' | 'endHour'> | null {
  const seat = mode(entries.map((entry) => ({ key: entry.seat, date: entry.date })));
  if (seat === null) return null;
  const onSeat = entries.filter((entry) => entry.seat === seat);
  const hours = mode(onSeat.map((entry) => ({ key: `${entry.startHour}-${entry.endHour}`, date: entry.date })));
  if (hours === null) return null;
  const [startHour, endHour] = hours.split('-').map(Number);
  return { seat, startHour, endHour };
}

/** The seat and hours the person usually takes on that weekday (or on any day). */
export function usualFor(history: HistoryEntry[], date: string, today: string): Usual | null {
  const past = history.filter((entry) => entry.date < today);
  const weekday = dayOfWeek(date);
  const same = past.filter((entry) => dayOfWeek(entry.date) === weekday);
  if (same.length >= 2) {
    const usual = usualOf(same);
    if (usual) return { ...usual, samples: same.length, weekdaySpecific: true };
  }
  if (past.length >= 3) {
    const usual = usualOf(past);
    if (usual) return { ...usual, samples: past.length, weekdaySpecific: false };
  }
  return null;
}

export interface Suggestion {
  seat: number;
  startHour: number;
  endHour: number;
  /** The usual seat, when a neighbour was suggested because it is taken. */
  usualSeat: number;
  moved: boolean;
}

function seatFreeFor(grid: PlanSeat[][], seat: number, startHour: number, endHour: number, firstHour: number): boolean {
  for (const hour of hoursInRange(startHour, endHour)) {
    const spot = grid[hour - firstHour]?.[seat - 1];
    if (!spot || !isFreeKind(spot.kind)) return false;
  }
  return true;
}

/** The nearest seat (by number) that is free for the whole range, the wanted one first. */
export function freeSeatFor(
  grid: PlanSeat[][],
  wanted: number,
  startHour: number,
  endHour: number,
  firstHour: number
): number | null {
  if (seatFreeFor(grid, wanted, startHour, endHour, firstHour)) return wanted;
  const order = Array.from({ length: 10 }, (_, index) => index + 1)
    .filter((seat) => seat !== wanted)
    .sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted) || a - b);
  for (const seat of order) {
    if (seatFreeFor(grid, seat, startHour, endHour, firstHour)) return seat;
  }
  return null;
}

/**
 * One-tap suggestion for the day on screen: the usual seat and hours when they
 * are free, a neighbour when the usual seat is taken, nothing when the day is
 * booked, past, or has no room for the usual hours.
 */
export function suggestFor(args: {
  usual: Usual | null;
  /** planAt for every opening hour (07..18) of the day: [hourIndex][seatIndex]. */
  grid: PlanSeat[][];
  firstHour: number;
  date: string;
  today: string;
  nowHour: number;
  hasBooking: boolean;
  isOwner: boolean;
}): Suggestion | null {
  const { usual, grid, firstHour, date, today, nowHour, hasBooking, isOwner } = args;
  if (!usual || hasBooking || isOwner || date < today || grid.length === 0) return null;
  const startHour = date === today ? Math.max(usual.startHour, nowHour) : usual.startHour;
  if (startHour >= usual.endHour) return null;
  const seat = freeSeatFor(grid, usual.seat, startHour, usual.endHour, firstHour);
  if (seat === null) return null;
  return { seat, startHour, endHour: usual.endHour, usualSeat: usual.seat, moved: seat !== usual.seat };
}

export interface RepeatItem {
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
  moved: boolean;
}

export interface RepeatPlan {
  items: RepeatItem[];
  skipped: Array<{ date: string; why: string }>;
}

/**
 * "Same as last week": for each day of the shown week without a booking of
 * the viewer, copy the bookings of the day seven days earlier (same seat and
 * hours, a neighbouring seat when taken, skipped when nothing is free).
 */
export function planSameAsLast(args: {
  week: WeekData;
  history: HistoryEntry[];
  viewerId: string;
  today: string;
  nowHour: number;
  firstHour: number;
  hours: number[];
}): RepeatPlan {
  const { week, history, viewerId, today, nowHour, firstHour, hours } = args;
  const plan: RepeatPlan = { items: [], skipped: [] };
  for (const date of week.days) {
    if (date < today) continue;
    const source = history.filter((entry) => entry.date === addDays(date, -7));
    if (source.length === 0) continue;
    const mine = week.bookings.some(
      (booking) => booking.personId === viewerId && booking.date === date && !booking.isGuest
    );
    if (mine) continue;
    const grid = hours.map((hour) => planAt(week, date, hour, viewerId));
    for (const entry of source) {
      const startHour = date === today ? Math.max(entry.startHour, nowHour) : entry.startHour;
      if (startHour >= entry.endHour) {
        plan.skipped.push({ date, why: 'already over' });
        continue;
      }
      const seat = freeSeatFor(grid, entry.seat, startHour, entry.endHour, firstHour);
      if (seat === null) {
        plan.skipped.push({ date, why: 'no free seat' });
        continue;
      }
      plan.items.push({ date, seat, startHour, endHour: entry.endHour, moved: seat !== entry.seat });
    }
  }
  return plan;
}

export interface MonthStats {
  hours: number;
  days: number;
  favouriteSeat: number | null;
}

/** Hours and days the person was in this calendar month so far, and their favourite seat. */
export function monthStats(history: HistoryEntry[], today: string, nowHour: number): MonthStats {
  const month = today.slice(0, 7);
  let hours = 0;
  const days = new Set<string>();
  for (const entry of history) {
    if (!entry.date.startsWith(month) || entry.date > today) continue;
    const end = entry.date === today ? Math.min(entry.endHour, nowHour) : entry.endHour;
    const spent = end - entry.startHour;
    if (spent <= 0) continue;
    hours += spent;
    days.add(entry.date);
  }
  const favourite = mode(history.filter((entry) => entry.date <= today).map((entry) => ({ key: entry.seat, date: entry.date })));
  return { hours, days: days.size, favouriteSeat: favourite };
}

export type DayPart = 'morning' | 'afternoon';

export interface RoomSlot {
  /** 0 = Monday. */
  weekday: number;
  part: DayPart;
  /** Average people in the room, rounded to a whole number. */
  people: number;
}

export interface RoomRhythm {
  quietest: RoomSlot;
  busiest: RoomSlot;
  /** Average people per weekday over the whole opening day, rounded to a whole number. */
  days: number[];
}

/** Hours in the morning half: office start to MORNING_END_HOUR; the afternoon is the rest. */
export const MORNING_HOURS = MORNING_END_HOUR - DAY_START_HOUR;

/**
 * When the room is quiet or busy: the average head count of every weekday
 * morning and afternoon, so the quietest and the busiest half day always come
 * from the same table and cannot contradict each other. Whole numbers only.
 * Null until every weekday has two finished days of history, or when every
 * half day looks the same.
 */
export function roomRhythm(avg: number[][], samples: number[]): RoomRhythm | null {
  if (avg.length < 5 || samples.length < 5 || samples.some((count) => count < 2)) return null;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
  const slots: RoomSlot[] = [];
  for (let weekday = 0; weekday < 5; weekday += 1) {
    const row = avg[weekday] ?? [];
    slots.push({ weekday, part: 'morning', people: mean(row.slice(0, MORNING_HOURS)) });
    slots.push({ weekday, part: 'afternoon', people: mean(row.slice(MORNING_HOURS)) });
  }
  // Ties go to the earlier weekday, the morning first, so the answer is stable.
  const quietest = slots.reduce((best, slot) => (slot.people < best.people - 1e-9 ? slot : best));
  const busiest = slots.reduce((best, slot) => (slot.people > best.people + 1e-9 ? slot : best));
  const round = (slot: RoomSlot): RoomSlot => ({ ...slot, people: Math.round(slot.people) });
  const low = round(quietest);
  const high = round(busiest);
  if (low.people >= high.people) return null;
  return {
    quietest: low,
    busiest: high,
    days: avg.map((row) => Math.round(mean(row)))
  };
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

/** "Friday afternoons, about 3 people". */
export function slotText(slot: RoomSlot): string {
  const count = slot.people === 0 ? 'almost nobody' : `about ${slot.people} ${slot.people === 1 ? 'person' : 'people'}`;
  return `${WEEKDAYS[slot.weekday]} ${slot.part === 'morning' ? 'mornings' : 'afternoons'}, ${count}`;
}
