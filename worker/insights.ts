/**
 * Insights: what the app can say about habits and busy hours, derived only
 * from the bookings and released hours that already exist (no new tables).
 *
 * - `history` is one person's own (non-guest) bookings, so the front end can
 *   offer "your usual" seat and "same as last week".
 * - `room` is the average head count per weekday and hour over the weeks
 *   that are over, so the front end can say when the room is quiet.
 *
 * Everything here is pure: a RoomState in, plain numbers out.
 */
import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  addDays,
  dayOfWeek,
  isWeekday,
  startOfWeek,
  type RoomState
} from './rules';

/** How many weeks back the insights look, counting the current one. */
export const INSIGHT_WEEKS = 8;

export interface HistoryEntry {
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
}

export interface RoomAverages {
  /** Finished weekdays that went into each column, Monday to Friday. */
  samples: number[];
  /** Average people in the room, [weekday 0..4][hour index 0..11], one decimal. */
  avg: number[][];
}

export interface Insights {
  /** First day looked at. */
  from: string;
  history: HistoryEntry[];
  room: RoomAverages;
}

const HOURS = DAY_END_HOUR - DAY_START_HOUR;

/** First day the insights read: Monday INSIGHT_WEEKS - 1 weeks before this week. */
export function insightsFrom(today: string, weeks: number = INSIGHT_WEEKS): string {
  return addDays(startOfWeek(today), -7 * (weeks - 1));
}

/** The person's own bookings (never guests), oldest first. */
export function ownHistory(state: RoomState, personId: string, from: string): HistoryEntry[] {
  return state.bookings
    .filter((booking) => booking.personId === personId && !booking.isGuest && booking.date >= from)
    .map((booking) => ({
      date: booking.date,
      seat: booking.seat,
      startHour: booking.startHour,
      endHour: booking.endHour
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour);
}

/**
 * People in the room at each hour of one day: a seat counts when somebody
 * booked it (guests too) or when its fixed owner is in, that is, has not
 * released the hour.
 */
export function headCounts(state: RoomState, date: string): number[] {
  const counts = new Array<number>(HOURS).fill(0);
  const released = new Set(
    state.away.filter((entry) => entry.date === date).map((entry) => `${entry.personId}|${entry.hour}`)
  );
  const dayBookings = state.bookings.filter((booking) => booking.date === date);
  for (let index = 0; index < HOURS; index += 1) {
    const hour = DAY_START_HOUR + index;
    const seats = new Set<number>();
    for (const booking of dayBookings) {
      if (booking.startHour <= hour && hour < booking.endHour) seats.add(booking.seat);
    }
    for (const person of state.people) {
      if (person.fixedSeat !== null && !released.has(`${person.id}|${hour}`)) {
        seats.add(person.fixedSeat);
      }
    }
    counts[index] = seats.size;
  }
  return counts;
}

/** Average head count per weekday and hour over the finished weekdays in [from, today). */
export function roomAverages(state: RoomState, from: string, today: string): RoomAverages {
  const sums = Array.from({ length: 5 }, () => new Array<number>(HOURS).fill(0));
  const samples = new Array<number>(5).fill(0);
  for (let date = from; date < today; date = addDays(date, 1)) {
    if (!isWeekday(date)) continue;
    const column = dayOfWeek(date) - 1;
    const counts = headCounts(state, date);
    samples[column] += 1;
    for (let index = 0; index < HOURS; index += 1) sums[column][index] += counts[index];
  }
  const avg = sums.map((row, column) =>
    row.map((sum) => (samples[column] === 0 ? 0 : Math.round((sum / samples[column]) * 10) / 10))
  );
  return { samples, avg };
}

export function buildInsights(
  state: RoomState,
  personId: string,
  today: string,
  weeks: number = INSIGHT_WEEKS
): Insights {
  const from = insightsFrom(today, weeks);
  return {
    from,
    history: ownHistory(state, personId, from),
    room: roomAverages(state, from, today)
  };
}
