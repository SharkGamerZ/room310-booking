/**
 * Who is in, and when, from one WeekData. A person is in at an hour when
 * they sit on a booking (guests never count as people) or on their fixed seat
 * and have not released the hour. Pure.
 */
import { DAY_END_HOUR, DAY_START_HOUR } from '../../worker/rules';
import type { WeekData } from './api';

export interface Segment {
  seat: number;
  startHour: number;
  endHour: number;
}

export interface PersonDay {
  date: string;
  segments: Segment[];
}

function mergeRanges(hours: number[]): Array<[number, number]> {
  const sorted = [...hours].sort((a, b) => a - b);
  const out: Array<[number, number]> = [];
  for (const hour of sorted) {
    const last = out[out.length - 1];
    if (last && last[1] === hour) last[1] = hour + 1;
    else out.push([hour, hour + 1]);
  }
  return out;
}

/** The segments of one person on one day, in time order. */
export function personDay(week: WeekData, personId: string, date: string): PersonDay {
  const person = week.people.find((entry) => entry.id === personId);
  const segments: Segment[] = [];
  if (person && person.fixedSeat !== null) {
    const released = new Set<number>();
    for (const range of week.away) {
      if (range.personId !== personId || range.date !== date) continue;
      for (let hour = range.startHour; hour < range.endHour; hour += 1) released.add(hour);
    }
    const present: number[] = [];
    for (let hour = DAY_START_HOUR; hour < DAY_END_HOUR; hour += 1) {
      if (!released.has(hour)) present.push(hour);
    }
    for (const [startHour, endHour] of mergeRanges(present)) {
      segments.push({ seat: person.fixedSeat, startHour, endHour });
    }
  }
  for (const booking of week.bookings) {
    if (booking.personId === personId && booking.date === date && !booking.isGuest) {
      segments.push({ seat: booking.seat, startHour: booking.startHour, endHour: booking.endHour });
    }
  }
  segments.sort((a, b) => a.startHour - b.startHour);
  return { date, segments };
}

/** The whole week of one person. */
export function personWeek(week: WeekData, personId: string): PersonDay[] {
  return week.days.map((date) => personDay(week, personId, date));
}

export type PresenceState = 'in' | 'later' | 'earlier' | 'out';

export interface PersonStatus {
  personId: string;
  name: string;
  state: PresenceState;
  me: boolean;
  /** The seat they are on at the hour (in), or will be on next (later), or were last on. */
  seat: number | null;
  segments: Segment[];
  /** Owner who released the whole day. */
  awayAllDay: boolean;
}

const ORDER: Record<PresenceState, number> = { in: 0, later: 1, earlier: 2, out: 3 };

/** Everybody, with their state at day + hour: in first, then later, earlier, out. */
export function peopleOnDay(week: WeekData, date: string, hour: number, viewerId: string): PersonStatus[] {
  const list = week.people.map((person): PersonStatus => {
    const { segments } = personDay(week, person.id, date);
    const now = segments.find((segment) => segment.startHour <= hour && hour < segment.endHour);
    const next = segments.find((segment) => segment.startHour > hour);
    const last = [...segments].reverse().find((segment) => segment.endHour <= hour);
    let state: PresenceState = 'out';
    let seat: number | null = null;
    if (now) {
      state = 'in';
      seat = now.seat;
    } else if (next) {
      state = 'later';
      seat = next.seat;
    } else if (last) {
      state = 'earlier';
      seat = last.seat;
    }
    return {
      personId: person.id,
      name: person.name,
      state,
      me: person.id === viewerId,
      seat,
      segments,
      awayAllDay: person.fixedSeat !== null && segments.length === 0
    };
  });
  return list.sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.name.localeCompare(b.name));
}

function two(hour: number): string {
  return String(hour).padStart(2, '0');
}

/** One line for a person row: "Seat 7 · 08–13", "From 14 · seat 7", "Left at 13", "Away", "Not in". */
export function statusLine(status: PersonStatus): string {
  const range = (segment: Segment) => `${two(segment.startHour)}–${two(segment.endHour)}`;
  const joined = (segments: Segment[]) => segments.map(range).join(', ');
  switch (status.state) {
    case 'in': {
      const current = status.segments.find((segment) => segment.seat === status.seat) ?? status.segments[0];
      return `Seat ${status.seat} · ${range(current)}`;
    }
    case 'later': {
      const next = status.segments.find((segment) => segment.seat === status.seat) ?? status.segments[0];
      return `From ${two(next.startHour)} · seat ${status.seat}`;
    }
    case 'earlier': {
      const last = status.segments[status.segments.length - 1];
      return `Left at ${two(last.endHour)} · ${joined(status.segments)}`;
    }
    case 'out':
      return status.awayAllDay ? 'Away today' : 'Not in';
  }
}
