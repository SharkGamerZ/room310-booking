/**
 * Hour-aware seat states for the 2D floor plan, the week heatmap and the
 * "My day" card. Everything here is pure: it reads a WeekData snapshot and
 * answers "who sits where at day + hour" through occupantsAt, so the plan, the
 * heatmap and the seat card agree on one source of truth.
 */
import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  SEAT_NUMBERS,
  addDays,
  isWeekday
} from '../../worker/rules';
import type { BookingView, WeekData } from './api';
import { occupantsAt } from './occupancy';

/** First and last hour a plan can show (a slot covers hour..hour+1). */
export const PLAN_FIRST_HOUR = DAY_START_HOUR;
export const PLAN_LAST_HOUR = DAY_END_HOUR - 1;
export const PLAN_HOURS = Array.from(
  { length: PLAN_LAST_HOUR - PLAN_FIRST_HOUR + 1 },
  (_, index) => PLAN_FIRST_HOUR + index
);

/**
 * free   nobody, not a fixed seat
 * taken  someone else (or a guest) sits there
 * mine   the viewer sits there (own booking, or own fixed seat while in)
 * fixed  a fixed owner is in
 * away   a fixed owner is away and nobody booked the hour: free to book
 */
export type PlanKind = 'free' | 'taken' | 'mine' | 'fixed' | 'away';

export interface PlanSeat {
  seat: number;
  kind: PlanKind;
  /** Who sits there (taken, mine, fixed). */
  name?: string;
  /** Owner of a fixed seat, set for every fixed seat whatever the state. */
  owner?: string;
  /** The seat is somebody's fixed seat. */
  fixedSeat: boolean;
  isGuest: boolean;
}

export function clampHour(hour: number): number {
  if (!Number.isFinite(hour)) return PLAN_FIRST_HOUR;
  return Math.min(PLAN_LAST_HOUR, Math.max(PLAN_FIRST_HOUR, Math.round(hour)));
}

function ownersBySeat(week: WeekData): Map<number, { id: string; name: string }> {
  const owners = new Map<number, { id: string; name: string }>();
  for (const person of week.people) {
    if (person.fixedSeat !== null) {
      owners.set(person.fixedSeat, { id: person.id, name: person.name });
    }
  }
  return owners;
}

/** State of every seat (1..10) at one hour of one day, seen by viewerId. */
export function planAt(
  week: WeekData,
  date: string,
  hour: number,
  viewerId: string
): PlanSeat[] {
  const occupants = occupantsAt(week, date, hour);
  const owners = ownersBySeat(week);
  return SEAT_NUMBERS.map((seat) => {
    const owner = owners.get(seat);
    const base = {
      seat,
      owner: owner?.name,
      fixedSeat: owner !== undefined,
      isGuest: false
    };
    const occupant = occupants.get(seat);
    if (occupant) {
      const ownerIn = owner !== undefined && occupant.personId === owner.id && !occupant.isGuest;
      const viewerSits = occupant.personId === viewerId && !occupant.isGuest;
      let kind: PlanKind;
      if (viewerSits) kind = 'mine';
      else if (ownerIn) kind = 'fixed';
      else kind = 'taken';
      return { ...base, kind, name: occupant.name, isGuest: occupant.isGuest };
    }
    if (owner) return { ...base, kind: 'away' as const };
    return { ...base, kind: 'free' as const };
  });
}

export function seatAt(
  week: WeekData,
  date: string,
  hour: number,
  seat: number,
  viewerId: string
): PlanSeat {
  return (
    planAt(week, date, hour, viewerId).find((entry) => entry.seat === seat) ?? {
      seat,
      kind: 'free',
      fixedSeat: false,
      isGuest: false
    }
  );
}

export function isFreeKind(kind: PlanKind): boolean {
  return kind === 'free' || kind === 'away';
}

/** The 12 hourly states of one seat on one day. */
export function seatDay(
  week: WeekData,
  date: string,
  seat: number,
  viewerId: string
): PlanSeat[] {
  return PLAN_HOURS.map((hour) => seatAt(week, date, hour, seat, viewerId));
}

function sameState(a: PlanSeat, b: PlanSeat): boolean {
  return a.kind === b.kind && a.name === b.name && a.isGuest === b.isGuest;
}

/** [start, end) of the stretch around `hour` where the seat keeps the same state. */
export function runAt(
  week: WeekData,
  date: string,
  hour: number,
  seat: number,
  viewerId: string
): [number, number] {
  const day = seatDay(week, date, seat, viewerId);
  const index = clampHour(hour) - PLAN_FIRST_HOUR;
  const current = day[index];
  let low = index;
  let high = index;
  while (low > 0 && sameState(day[low - 1], current)) low -= 1;
  while (high < day.length - 1 && sameState(day[high + 1], current)) high += 1;
  return [PLAN_FIRST_HOUR + low, PLAN_FIRST_HOUR + high + 1];
}

/** First free stretch [start, end) at or after `from`, or null. */
export function freeRunFrom(
  week: WeekData,
  date: string,
  from: number,
  seat: number,
  viewerId: string
): [number, number] | null {
  if (from > PLAN_LAST_HOUR) return null;
  const day = seatDay(week, date, seat, viewerId);
  let index = Math.max(0, from - PLAN_FIRST_HOUR);
  while (index < day.length && !isFreeKind(day[index].kind)) index += 1;
  if (index >= day.length) return null;
  let end = index;
  while (end < day.length && isFreeKind(day[end].kind)) end += 1;
  return [PLAN_FIRST_HOUR + index, PLAN_FIRST_HOUR + end];
}

export interface WhoEntry {
  seat: number;
  name: string;
  me: boolean;
}

/** People in the room at day + hour, by seat. Fixed owners count unless away. */
export function whoAt(
  week: WeekData,
  date: string,
  hour: number,
  viewerId: string
): WhoEntry[] {
  return planAt(week, date, hour, viewerId)
    .filter((entry) => entry.name !== undefined && !isFreeKind(entry.kind))
    .map((entry) => ({
      seat: entry.seat,
      name: entry.name ?? '',
      me: entry.kind === 'mine'
    }));
}

/** Head count per day (rows) and hour (columns 07..18). */
export function weekHeat(week: WeekData): number[][] {
  return week.days.map((date) =>
    PLAN_HOURS.map((hour) => occupantsAt(week, date, hour).size)
  );
}

export type MyDay =
  | { kind: 'booked'; seat: number; ranges: Array<[number, number]>; bookings: BookingView[] }
  | { kind: 'owner'; seat: number; awayRanges: Array<[number, number]> }
  | { kind: 'none' };

/** The viewer's own seat for a day, for the "My day" card. */
export function myDay(week: WeekData, date: string, viewerId: string): MyDay {
  const me = week.people.find((person) => person.id === viewerId);
  if (me && me.fixedSeat !== null) {
    const awayRanges = week.away
      .filter((range) => range.personId === viewerId && range.date === date)
      .map((range) => [range.startHour, range.endHour] as [number, number])
      .sort((a, b) => a[0] - b[0]);
    return { kind: 'owner', seat: me.fixedSeat, awayRanges };
  }
  const mine = week.bookings
    .filter(
      (booking) =>
        booking.personId === viewerId && booking.date === date && !booking.isGuest
    )
    .sort((a, b) => a.startHour - b.startHour);
  if (mine.length === 0) return { kind: 'none' };
  return {
    kind: 'booked',
    seat: mine[0].seat,
    ranges: mine
      .filter((booking) => booking.seat === mine[0].seat)
      .map((booking) => [booking.startHour, booking.endHour]),
    bookings: mine.filter((booking) => booking.seat === mine[0].seat)
  };
}

export function pad2(hour: number): string {
  return String(hour).padStart(2, '0');
}

export function hourLabel(hour: number): string {
  return `${pad2(hour)}:00`;
}

export function rangeLabel(range: [number, number]): string {
  return `${hourLabel(range[0])}–${hourLabel(range[1])}`;
}

/** Short range for tight places: 07–19. */
export function shortRange(range: [number, number]): string {
  return `${pad2(range[0])}–${pad2(range[1])}`;
}

/** Truncate past 10 characters, as the tiles do; full name goes in titles. */
export function tileName(name: string): string {
  const first = name.trim();
  return first.length > 10 ? `${first.slice(0, 9)}…` : first;
}

/** True while the room is open: the current hour is a plan hour (07 to 18). */
export function isOpenHour(nowHour: number): boolean {
  return nowHour >= PLAN_FIRST_HOUR && nowHour <= PLAN_LAST_HOUR;
}

export interface NowChip {
  kind: 'static' | 'button';
  text: 'Now' | 'Today' | 'Closed now';
}

/**
 * The chip next to the hour. It always talks about the present, never about
 * the hour on screen: "Now" inside opening hours, "Closed now" outside them
 * (before 07:00 or after 19:00), and a way back ("Now" or "Today") when another
 * day or hour is on screen.
 */
export function nowChip(args: {
  canGoNow: boolean;
  selectedDate: string;
  today: string;
  nowHour: number;
  hour: number;
}): NowChip | null {
  const { canGoNow, selectedDate, today, nowHour, hour } = args;
  if (!canGoNow) return null;
  const open = isOpenHour(nowHour);
  if (selectedDate === today && !open) return { kind: 'static', text: 'Closed now' };
  if (selectedDate === today && open && hour === nowHour) return { kind: 'static', text: 'Now' };
  return { kind: 'button', text: open ? 'Now' : 'Today' };
}

/**
 * The day the app opens on: today while the room is open or about to open,
 * the next weekday once today's hours are over. A weekend stays as it is.
 */
export function startDay(today: string, nowHour: number): string {
  if (!isWeekday(today) || nowHour < DAY_END_HOUR) return today;
  let next = addDays(today, 1);
  while (!isWeekday(next)) next = addDays(next, 1);
  return next;
}
