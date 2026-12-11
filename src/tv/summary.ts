/**
 * What the wall display shows, worked out from /api/tv/data and the time.
 * Pure functions: no DOM, no fetch.
 */
import { DAY_END_HOUR, DAY_START_HOUR, SEAT_NUMBERS, addDays, isWeekday } from '../../worker/rules';
import type { WeekData } from '../lib/api';
import { occupantsAt, type Occupant } from '../lib/occupancy';

/** The body of GET /api/tv/data. */
export interface TvData {
  serverTime: string;
  today: string;
  nowHour: number;
  rangeStart: string;
  rangeEnd: string;
  people: WeekData['people'];
  bookings: WeekData['bookings'];
  away: WeekData['away'];
  closed: Array<{ date: string; label: string }>;
}

/** occupantsAt wants a WeekData; the display has no "me". */
export function asWeek(data: TvData): WeekData {
  return {
    weekStart: data.rangeStart,
    days: [],
    today: data.today,
    nowHour: data.nowHour,
    windowEnd: data.rangeEnd,
    me: { id: '', name: '', fixedSeat: null },
    people: data.people,
    bookings: data.bookings,
    away: data.away,
    closed: data.closed
  };
}

export function closedLabel(data: Pick<TvData, 'closed'>, date: string): string | null {
  return data.closed.find((day) => day.date === date)?.label ?? null;
}

export function isOpenDay(data: Pick<TvData, 'closed'>, date: string): boolean {
  return isWeekday(date) && closedLabel(data, date) === null;
}

export type Phase = 'open' | 'before' | 'after' | 'closed';

/**
 * 'open' during the office hours of an open day; 'before' and 'after' on an
 * open day outside them; 'closed' for weekends and closed days.
 */
export function phaseAt(data: Pick<TvData, 'closed'>, date: string, hour: number): Phase {
  if (!isOpenDay(data, date)) return 'closed';
  if (hour < DAY_START_HOUR) return 'before';
  if (hour >= DAY_END_HOUR) return 'after';
  return 'open';
}

/** The day the night screen lists: today before opening time, else the next open day. */
export function nextOpenDay(
  data: Pick<TvData, 'closed'>,
  date: string,
  hour: number,
  horizon = 14
): string | null {
  if (isOpenDay(data, date) && hour < DAY_START_HOUR) return date;
  for (let step = 1; step <= horizon; step += 1) {
    const day = addDays(date, step);
    if (isOpenDay(data, day)) return day;
  }
  return null;
}

export interface PersonIn {
  seat: number;
  name: string;
  isGuest: boolean;
}

function labelOf(occupant: Occupant): string {
  return occupant.name;
}

/** Who sits where at a whole hour, by seat number. */
export function whoIsIn(week: WeekData, date: string, hour: number): PersonIn[] {
  const taken = occupantsAt(week, date, hour);
  return [...taken.entries()]
    .sort(([a], [b]) => a - b)
    .map(([seat, occupant]) => ({ seat, name: labelOf(occupant), isGuest: occupant.isGuest }));
}

export function freeSeatCount(week: WeekData, date: string, hour: number): number {
  return SEAT_NUMBERS.length - occupantsAt(week, date, hour).size;
}

export interface DayEvent {
  /** Whole hour the change happens at. */
  hour: number;
  kind: 'arrives' | 'leaves';
  name: string;
  seat: number;
}

/**
 * Arrivals and departures later today: everything that changes at a whole hour
 * after `hour`, earliest first. A person who moves seat shows as a leave and an
 * arrival. People leaving at closing time are not listed (everybody does).
 */
export function dayEvents(week: WeekData, date: string, hour: number): DayEvent[] {
  const events: DayEvent[] = [];
  let before = occupantsAt(week, date, Math.max(DAY_START_HOUR, hour));
  for (let h = Math.max(DAY_START_HOUR, hour) + 1; h < DAY_END_HOUR; h += 1) {
    const after = occupantsAt(week, date, h);
    const seats = new Set([...before.keys(), ...after.keys()]);
    for (const seat of [...seats].sort((a, b) => a - b)) {
      const was = before.get(seat);
      const now = after.get(seat);
      const same = was && now && was.name === now.name && was.isGuest === now.isGuest;
      if (same) continue;
      if (was) events.push({ hour: h, kind: 'leaves', name: was.name, seat });
      if (now) events.push({ hour: h, kind: 'arrives', name: now.name, seat });
    }
    before = after;
  }
  // Arrivals first within an hour: it reads better ("Marco arrives, Elia leaves").
  return events.sort((a, b) => a.hour - b.hour || (a.kind === b.kind ? a.seat - b.seat : a.kind === 'arrives' ? -1 : 1));
}

export interface RosterEntry {
  name: string;
  seat: number;
  startHour: number;
  endHour: number;
}

/** One line per person and stretch of the day: who sits where, from when to when. */
export function dayRoster(week: WeekData, date: string): RosterEntry[] {
  const open = new Map<string, RosterEntry>();
  const out: RosterEntry[] = [];
  for (let h = DAY_START_HOUR; h < DAY_END_HOUR; h += 1) {
    const taken = occupantsAt(week, date, h);
    const keysNow = new Set<string>();
    for (const [seat, occupant] of taken) {
      const key = `${seat}|${occupant.name}`;
      keysNow.add(key);
      const entry = open.get(key);
      if (entry) {
        entry.endHour = h + 1;
      } else {
        const fresh = { name: occupant.name, seat, startHour: h, endHour: h + 1 };
        open.set(key, fresh);
        out.push(fresh);
      }
    }
    for (const key of [...open.keys()]) {
      if (!keysNow.has(key)) open.delete(key);
    }
  }
  return out.sort((a, b) => a.startHour - b.startHour || a.seat - b.seat);
}

/** "09–17" */
export function hoursText(startHour: number, endHour: number): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(startHour)}–${pad(endHour)}`;
}
