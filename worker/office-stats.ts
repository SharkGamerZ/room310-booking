/**
 * Office stats: how full room 310 is, by weekday, hour and seat, plus a short
 * forecast of free seats. Read only. Everything here is about the room, never
 * about a named person (see docs/specs/2026-12-11-office-stats.md).
 *
 * A seat-hour is taken when a booking covers it (guests too) or when the fixed
 * owner is in: not released that hour, and already a member that day. That is
 * the same rule the room view and worker/insights.ts use, so the numbers match
 * what people saw on the map.
 *
 * Rows with demo = 1 and visitors (people.visitor = 1, guest names that are
 * visitor names) are left out. Closed days (national holidays not opened by the
 * admin, admin closures) and weekends are not office days and are not counted
 * as empty days.
 *
 * Three layers:
 * - SQL (CELLS_SQL, SEATS_SQL, SUMMARY_SQL) does the counting inside D1 over a
 *   generated grid of office days x hours, and returns a few hundred small rows.
 * - buildHistory / buildForecast are pure: rows in, plain numbers out.
 * - registerOfficeStats adds GET /api/office-stats, with the history kept in
 *   the isolate per day (finished days cannot change).
 */
import type { Context, Hono } from 'hono';
import type { Bindings, D1Database } from './env';
import type { PersonRow } from './db';
import { isVisitorRow, loadClosedDayRows } from './db';
import { closedDaysInRange, type ClosedDayRow } from './holidays';
import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  HOURS_PER_DAY,
  SEAT_NUMBERS,
  VISITOR_KEYS,
  addDays,
  dayOfWeek,
  endOfWeek,
  isWeekday,
  startOfWeek,
  todayInRome
} from './rules';

/** Weeks the history looks at, counting the current one. */
export const OFFICE_STATS_WEEKS = 8;
/** Busiest days listed. */
export const BUSIEST_COUNT = 5;
export const SEAT_COUNT = SEAT_NUMBERS.length;

// --- SQL ---------------------------------------------------------------------

/** Quoted visitor guest names for an IN (...) list: constants of ours, never user input. */
const VISITOR_NAME_LIST = [...VISITOR_KEYS].map((key) => `'${key.replace(/'/g, "''")}'`).join(', ');

/** A booking row that counts: not demo, not a visitor, not a guest named like a visitor. */
const REAL_BOOKING = `b.demo = 0
  AND b.person_id NOT IN (SELECT id FROM people WHERE visitor = 1)
  AND NOT (b.is_guest = 1 AND lower(trim(COALESCE(b.guest_name, ''))) IN (${VISITOR_NAME_LIST}))`;

/**
 * Parameters, the same in every statement below:
 *   ?1 first date, ?2 last date (inclusive), ?3 JSON array of closed dates,
 *   ?4 first office hour, ?5 end of the last office hour.
 *
 * hrs        the office hours
 * span       every date from ?1 to ?2
 * open_days  Monday to Friday, not closed
 * seat_hours one row for each taken seat in each hour: bookings, plus every
 *            fixed owner who is in (not released, already a member that day)
 * occ        seat_hours without doubles (a booking on a fixed seat only exists
 *            while the owner is away, but a double must never count twice)
 */
const GRID = `WITH RECURSIVE
  hrs(hour) AS (SELECT ?4 UNION ALL SELECT hour + 1 FROM hrs WHERE hour + 1 < ?5),
  span(date) AS (SELECT ?1 WHERE ?1 <= ?2 UNION ALL SELECT date(date, '+1 day') FROM span WHERE date < ?2),
  open_days(date) AS (
    SELECT date FROM span
    WHERE strftime('%w', date) IN ('1', '2', '3', '4', '5')
      AND date NOT IN (SELECT value FROM json_each(?3))
  ),
  seat_hours(date, hour, seat, guest, fixed) AS (
    SELECT d.date, h.hour, b.seat, b.is_guest, 0
    FROM open_days d
    JOIN hrs h
    JOIN bookings b ON b.date = d.date AND b.start_hour <= h.hour AND h.hour < b.end_hour
    WHERE ${REAL_BOOKING}
    UNION ALL
    SELECT d.date, h.hour, p.fixed_seat, 0, 1
    FROM open_days d
    JOIN hrs h
    JOIN people p ON p.fixed_seat IS NOT NULL AND p.visitor = 0 AND substr(p.created_at, 1, 10) <= d.date
    WHERE NOT EXISTS (
      SELECT 1 FROM releases r
      WHERE r.person_id = p.id AND r.date = d.date AND r.hour = h.hour AND r.demo = 0
    )
  ),
  occ(date, hour, seat, guest, fixed) AS (
    SELECT date, hour, seat, MAX(guest), MAX(fixed) FROM seat_hours GROUP BY date, hour, seat
  )`;

/** One row per office day and hour, empty hours included: seats taken, of them guests and fixed owners. */
export const CELLS_SQL = `${GRID}
SELECT d.date AS date, h.hour AS hour,
       COUNT(o.seat) AS seats,
       COALESCE(SUM(o.guest), 0) AS guests,
       COALESCE(SUM(o.fixed), 0) AS fixed
FROM open_days d
JOIN hrs h
LEFT JOIN occ o ON o.date = d.date AND o.hour = h.hour
GROUP BY d.date, h.hour
ORDER BY d.date, h.hour`;

/** One row per seat that was taken at least once: hours taken, of them by the fixed owner and by guests. */
export const SEATS_SQL = `${GRID}
SELECT seat, COUNT(*) AS taken, COALESCE(SUM(fixed), 0) AS fixed_hours, COALESCE(SUM(guest), 0) AS guest_hours
FROM occ
GROUP BY seat
ORDER BY seat`;

/**
 * One row of totals over the office days: hours the fixed owners were away,
 * how many of those hours somebody booked that seat, all fixed-owner hours
 * (in or away), guest bookings and their seat-hours.
 */
export const SUMMARY_SQL = `${GRID}
SELECT
  (SELECT COUNT(*) FROM releases r
     JOIN people p ON p.id = r.person_id
     WHERE r.demo = 0 AND p.fixed_seat IS NOT NULL AND p.visitor = 0
       AND r.date IN (SELECT date FROM open_days)
       AND r.hour >= ?4 AND r.hour < ?5
       AND r.date >= substr(p.created_at, 1, 10)) AS away_hours,
  (SELECT COUNT(*) FROM releases r
     JOIN people p ON p.id = r.person_id
     JOIN bookings b ON b.date = r.date AND b.seat = p.fixed_seat
                    AND b.start_hour <= r.hour AND r.hour < b.end_hour
     WHERE r.demo = 0 AND p.fixed_seat IS NOT NULL AND p.visitor = 0
       AND r.date IN (SELECT date FROM open_days)
       AND r.hour >= ?4 AND r.hour < ?5
       AND r.date >= substr(p.created_at, 1, 10)
       AND ${REAL_BOOKING}) AS reused_hours,
  (SELECT COUNT(*) FROM open_days d
     JOIN hrs h
     JOIN people p ON p.fixed_seat IS NOT NULL AND p.visitor = 0 AND substr(p.created_at, 1, 10) <= d.date) AS owner_hours,
  (SELECT COUNT(*) FROM bookings b
     WHERE b.is_guest = 1 AND b.date IN (SELECT date FROM open_days) AND ${REAL_BOOKING}) AS guest_bookings,
  (SELECT COALESCE(SUM(b.end_hour - b.start_hour), 0) FROM bookings b
     WHERE b.is_guest = 1 AND b.date IN (SELECT date FROM open_days) AND ${REAL_BOOKING}) AS guest_hours`;

const FIRST_DAY_SQL = 'SELECT MIN(substr(created_at, 1, 10)) AS day FROM people WHERE visitor = 0';
const FIXED_SEATS_SQL = 'SELECT DISTINCT fixed_seat AS seat FROM people WHERE fixed_seat IS NOT NULL AND visitor = 0';

export interface CellRow {
  date: string;
  hour: number;
  seats: number;
  guests: number;
  fixed: number;
}

export interface SeatRow {
  seat: number;
  taken: number;
  fixed_hours: number;
  guest_hours: number;
}

export interface SummaryRow {
  away_hours: number;
  reused_hours: number;
  owner_hours: number;
  guest_bookings: number;
  guest_hours: number;
}

export interface GridResult {
  cells: CellRow[];
  seats: SeatRow[];
  summary: SummaryRow;
}

/** Run the three statements over [from, to]. closed is the list of closed dates inside it. */
export async function loadGrid(db: D1Database, from: string, to: string, closed: string[]): Promise<GridResult> {
  const bind = (sql: string) =>
    db.prepare(sql).bind(from, to, JSON.stringify(closed), DAY_START_HOUR, DAY_END_HOUR);
  const [cells, seats, summary] = await Promise.all([
    bind(CELLS_SQL).all<CellRow>(),
    bind(SEATS_SQL).all<SeatRow>(),
    bind(SUMMARY_SQL).first<SummaryRow>()
  ]);
  return {
    cells: cells.results,
    seats: seats.results,
    summary: summary ?? { away_hours: 0, reused_hours: 0, owner_hours: 0, guest_bookings: 0, guest_hours: 0 }
  };
}

// --- pure roll-ups -----------------------------------------------------------

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round3 = (value: number): number => Math.round(value * 1000) / 1000;

export interface OfficeHistory {
  /** Window actually looked at (from may be later than eight weeks back, on a young app). */
  from: string;
  to: string;
  /** Office days that went into the numbers. */
  days: number;
  /** Closed weekdays inside the window. */
  closedDays: number;
  hours: { start: number; end: number };
  seatCount: number;
  /** Taken seat-hours / all seat-hours, 0..1, null with no office day. */
  use: number | null;
  weekday: {
    /** Office days per weekday, Monday to Friday. */
    samples: number[];
    /** Average people in the room, [weekday][hour index]; null where the weekday has no sample. */
    avg: Array<Array<number | null>>;
    /** Average people over the office hours, per weekday. */
    dayAvg: Array<number | null>;
  };
  busiest: Array<{ date: string; avg: number; peak: number }>;
  /** Oldest first. use is 0..1. */
  weeks: Array<{ start: string; days: number; use: number }>;
  /** One entry per seat 1..10: use is 0..1 of all office hours. fixed = somebody owns the seat. */
  seats: Array<{ seat: number; use: number; fixed: boolean }>;
  away: { hours: number; reused: number; ownerHours: number };
  guests: { bookings: number; hours: number };
}

export interface HistoryInput {
  from: string;
  to: string;
  closedDays: number;
  grid: GridResult;
  fixedSeats: number[];
}

export function emptyHistory(from: string, to: string, closedDays = 0): OfficeHistory {
  return buildHistory({
    from,
    to,
    closedDays,
    grid: { cells: [], seats: [], summary: { away_hours: 0, reused_hours: 0, owner_hours: 0, guest_bookings: 0, guest_hours: 0 } },
    fixedSeats: []
  });
}

export function buildHistory(input: HistoryInput): OfficeHistory {
  const { cells, seats, summary } = input.grid;
  const dates = [...new Set(cells.map((cell) => cell.date))].sort();
  const days = dates.length;
  const hourIndex = (hour: number): number => hour - DAY_START_HOUR;

  const byDate = new Map<string, number[]>();
  for (const cell of cells) {
    let row = byDate.get(cell.date);
    if (!row) {
      row = new Array<number>(HOURS_PER_DAY).fill(0);
      byDate.set(cell.date, row);
    }
    row[hourIndex(cell.hour)] = cell.seats;
  }
  const sumOf = (row: number[]): number => row.reduce((total, value) => total + value, 0);

  // weekday x hour
  const samples = [0, 0, 0, 0, 0];
  const sums = Array.from({ length: 5 }, () => new Array<number>(HOURS_PER_DAY).fill(0));
  for (const [date, row] of byDate) {
    const column = dayOfWeek(date) - 1;
    samples[column] += 1;
    row.forEach((value, index) => {
      sums[column][index] += value;
    });
  }
  const avg = sums.map((row, column) => row.map((sum) => (samples[column] === 0 ? null : round1(sum / samples[column]))));
  const dayAvg = avg.map((row) => (row[0] === null ? null : round1(sumOf(row as number[]) / HOURS_PER_DAY)));

  // busiest days
  const perDate = dates.map((date) => {
    const row = byDate.get(date) ?? [];
    return { date, avg: round1(sumOf(row) / HOURS_PER_DAY), peak: Math.max(0, ...row) };
  });
  const busiest = [...perDate]
    .sort((a, b) => b.avg - a.avg || b.peak - a.peak || b.date.localeCompare(a.date))
    .slice(0, BUSIEST_COUNT);

  // weeks
  const weekSums = new Map<string, { days: number; taken: number }>();
  for (const date of dates) {
    const start = startOfWeek(date);
    const entry = weekSums.get(start) ?? { days: 0, taken: 0 };
    entry.days += 1;
    entry.taken += sumOf(byDate.get(date) ?? []);
    weekSums.set(start, entry);
  }
  const weeks = [...weekSums.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([start, entry]) => ({ start, days: entry.days, use: round3(entry.taken / (entry.days * HOURS_PER_DAY * SEAT_COUNT)) }));

  // seats
  const seatHoursTotal = days * HOURS_PER_DAY;
  const bySeat = new Map(seats.map((row) => [row.seat, row]));
  const fixed = new Set(input.fixedSeats);
  const seatList = SEAT_NUMBERS.map((seat) => ({
    seat,
    use: seatHoursTotal === 0 ? 0 : round3((bySeat.get(seat)?.taken ?? 0) / seatHoursTotal),
    fixed: fixed.has(seat)
  }));

  const taken = [...byDate.values()].reduce((total, row) => total + sumOf(row), 0);

  return {
    from: input.from,
    to: input.to,
    days,
    closedDays: input.closedDays,
    hours: { start: DAY_START_HOUR, end: DAY_END_HOUR },
    seatCount: SEAT_COUNT,
    use: days === 0 ? null : round3(taken / (seatHoursTotal * SEAT_COUNT)),
    weekday: { samples, avg, dayAvg },
    busiest,
    weeks,
    seats: seatList,
    away: { hours: summary.away_hours, reused: summary.reused_hours, ownerHours: summary.owner_hours },
    guests: { bookings: summary.guest_bookings, hours: summary.guest_hours }
  };
}

export interface ForecastDay {
  date: string;
  /** Label of the closure, or null on an office day. */
  closed: string | null;
  /** Free seats per office hour (empty on a closed day). */
  free: number[];
}

export interface Forecast {
  days: ForecastDay[];
  seatCount: number;
  hours: { start: number; end: number };
}

/** Office weekdays from first to last (inclusive), with the free seats per hour or the closure label. */
export function buildForecast(
  first: string,
  last: string,
  cells: CellRow[],
  closed: Array<{ date: string; label: string }>
): Forecast {
  const closedBy = new Map(closed.map((day) => [day.date, day.label]));
  const rows = new Map<string, number[]>();
  for (const cell of cells) {
    let row = rows.get(cell.date);
    if (!row) {
      row = new Array<number>(HOURS_PER_DAY).fill(SEAT_COUNT);
      rows.set(cell.date, row);
    }
    row[cell.hour - DAY_START_HOUR] = Math.max(0, SEAT_COUNT - cell.seats);
  }
  const days: ForecastDay[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) {
    if (!isWeekday(date)) continue;
    const label = closedBy.get(date);
    if (label !== undefined) days.push({ date, closed: label, free: [] });
    else days.push({ date, closed: null, free: rows.get(date) ?? new Array<number>(HOURS_PER_DAY).fill(SEAT_COUNT) });
  }
  return { days, seatCount: SEAT_COUNT, hours: { start: DAY_START_HOUR, end: DAY_END_HOUR } };
}

// --- loading -----------------------------------------------------------------

export interface OfficeStats {
  today: string;
  history: OfficeHistory;
  forecast: Forecast;
}

/** Window of the history: eight Mondays back, never before the first member, up to yesterday. */
export function historyWindow(today: string, firstDay: string | null, weeks = OFFICE_STATS_WEEKS): { from: string; to: string } {
  const back = addDays(startOfWeek(today), -7 * (weeks - 1));
  const from = firstDay !== null && firstDay > back ? firstDay : back;
  return { from, to: addDays(today, -1) };
}

/** Window of the forecast: tomorrow to the Sunday of next week. */
export function forecastWindow(today: string): { from: string; to: string } {
  return { from: addDays(today, 1), to: endOfWeek(addDays(today, 7)) };
}

const closedList = (days: Array<{ date: string }>): string[] => days.map((day) => day.date);

export async function loadHistory(db: D1Database, today: string, rows: ClosedDayRow[]): Promise<OfficeHistory> {
  const first = await db.prepare(FIRST_DAY_SQL).first<{ day: string | null }>();
  const { from, to } = historyWindow(today, first?.day ?? null);
  if (to < from) return emptyHistory(from, to);
  const closed = closedDaysInRange(from, to, rows).filter((day) => isWeekday(day.date));
  const [grid, fixed] = await Promise.all([
    loadGrid(db, from, to, closedList(closed)),
    db.prepare(FIXED_SEATS_SQL).all<{ seat: number }>()
  ]);
  return buildHistory({
    from,
    to,
    closedDays: closed.length,
    grid,
    fixedSeats: fixed.results.map((row) => row.seat)
  });
}

export async function loadForecast(db: D1Database, today: string, rows: ClosedDayRow[]): Promise<Forecast> {
  const { from, to } = forecastWindow(today);
  const closed = closedDaysInRange(from, to, rows).filter((day) => isWeekday(day.date));
  const grid = await loadGrid(db, from, to, closedList(closed));
  return buildForecast(from, to, grid.cells, closed);
}

// --- route -------------------------------------------------------------------

interface DayCache<T> {
  day: string;
  value: Promise<T>;
}

const historySlot: { current: DayCache<OfficeHistory> | null } = { current: null };

/** The history of finished days: computed once per day in the isolate. */
function historyForToday(db: D1Database, today: string): Promise<OfficeHistory> {
  if (historySlot.current?.day === today) return historySlot.current.value;
  const value = loadClosedDayRows(db, '0000-01-01').then((rows) => loadHistory(db, today, rows));
  historySlot.current = { day: today, value };
  value.catch(() => {
    if (historySlot.current?.value === value) historySlot.current = null;
  });
  return value;
}

/** Test hook: forget the per-day history. */
export function forgetOfficeHistory(): void {
  historySlot.current = null;
}

export function registerOfficeStats(
  app: Hono<{ Bindings: Bindings }>,
  currentPerson: (c: Context<{ Bindings: Bindings }>) => Promise<PersonRow | null>
): void {
  app.get('/api/office-stats', async (c) => {
    const person = await currentPerson(c);
    if (!person || isVisitorRow(person)) return c.json({ error: 'sign_in', message: 'Sign in to continue.' }, 401);
    const today = todayInRome();
    const [history, rows] = await Promise.all([
      historyForToday(c.env.DB, today),
      loadClosedDayRows(c.env.DB, addDays(today, 1))
    ]);
    const forecast = await loadForecast(c.env.DB, today, rows);
    c.header('Cache-Control', 'private, max-age=60');
    return c.json({ today, history, forecast } satisfies OfficeStats);
  });
}
