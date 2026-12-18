/** Who sits where, worked out from the roster of /api/tv/pi and a whole hour (tv-pi/tvpi/summary.py). */

import type { Stretch } from './schedule';

export const SEAT_COUNT = 10;

export function presentAt(roster: readonly Stretch[], hour: number): Map<number, Stretch> {
  return new Map(roster.filter((entry) => entry.from <= hour && hour < entry.to).map((entry) => [entry.seat, entry]));
}

export function whoIsIn(roster: readonly Stretch[], hour: number): Stretch[] {
  const present = presentAt(roster, hour);
  return [...present.keys()].sort((a, b) => a - b).map((seat) => present.get(seat)!);
}

export function freeSeatCount(roster: readonly Stretch[], hour: number): number {
  return SEAT_COUNT - presentAt(roster, hour).size;
}

/** Booked people who are in the office (their names), and people in the office with no stretch today. */
export function presenceMarks(
  roster: readonly Stretch[],
  present: ReadonlyArray<{ name: string }> | undefined
): { inOffice: ReadonlySet<string>; alsoIn: string[] } {
  const booked = new Set(roster.map((entry) => entry.name));
  const names = (present ?? []).map((entry) => entry.name);
  return { inOffice: new Set(names.filter((name) => booked.has(name))), alsoIn: names.filter((name) => !booked.has(name)) };
}

export interface DayEvent {
  hour: number;
  kind: 'arrives' | 'leaves';
  name: string;
  seat: number;
}

/** Arrivals and departures later today, earliest first; leaving at closing time is not listed. */
export function dayEvents(roster: readonly Stretch[], hour: number, start: number, end: number): DayEvent[] {
  const events: DayEvent[] = [];
  const first = Math.max(start, hour);
  let before = presentAt(roster, first);
  for (let h = first + 1; h < end; h += 1) {
    const after = presentAt(roster, h);
    const seats = [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b);
    for (const seat of seats) {
      const was = before.get(seat);
      const now = after.get(seat);
      if (was && now && was.name === now.name) continue;
      if (was) events.push({ hour: h, kind: 'leaves', name: was.name, seat });
      if (now) events.push({ hour: h, kind: 'arrives', name: now.name, seat });
    }
    before = after;
  }
  events.sort((a, b) => a.hour - b.hour || (a.kind === b.kind ? a.seat - b.seat : a.kind === 'arrives' ? -1 : 1));
  return events;
}
