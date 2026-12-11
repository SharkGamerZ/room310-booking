/**
 * Routes behind the "You" tab, kept cheap on purpose (the old /api/insights
 * read 11 weeks of the whole room on every app open, about 90% of all D1 row
 * reads):
 *
 * - GET /api/insights  one person's own recent bookings only. Read on app open
 *   for "your usual" and "same as last week": a few dozen rows by index.
 * - GET /api/stats     the person's stats, read only when the You tab opens:
 *   their own rows (by index) plus the room's quiet and busy hours. The room
 *   part covers finished days only, so it cannot change during the day and is
 *   kept in the isolate per day (the Cache API does nothing on workers.dev).
 * - GET /api/badges    level and earned badge keys of every person, for the
 *   small icons in the People tab. Same per-day isolate cache.
 */
import type { Context, Hono } from 'hono';
import type { Bindings, D1Database } from './env';
import type { PersonRow } from './db';
import { loadClosedDayRows, loadStateRange } from './db';
import { closedDaysInRange, type ClosedDayRow } from './holidays';
import { insightsFrom, ownHistory, roomAverages, type HistoryEntry, type RoomAverages } from './insights';
import { addDays, hourInRome, todayInRome, type RoomState } from './rules';
import { badgeSummary, buildStats, type BadgeSummary, type StatsBooking, type StatsInput } from './stats';

interface BookingStatsRow {
  person_id: string;
  date: string;
  seat: number;
  start_hour: number;
  end_hour: number;
  is_guest: number;
  created_at: string;
}

interface ReleaseStatsRow {
  person_id: string;
  date: string;
  hour: number;
}

const BOOKING_COLUMNS = 'person_id, date, seat, start_hour, end_hour, is_guest, created_at';

const toStatsBooking = (row: BookingStatsRow): StatsBooking => ({
  date: row.date,
  seat: row.seat,
  startHour: row.start_hour,
  endHour: row.end_hour,
  isGuest: row.is_guest === 1,
  createdAt: row.created_at
});

const joinedOn = (person: PersonRow): string => person.created_at.slice(0, 10);

/** Closed dates (holidays not hidden, admin closures) from a day to today, for streaks and owner days. */
const closedDatesFor = (rows: ClosedDayRow[], since: string, today: string): string[] =>
  closedDaysInRange(since, today, rows).map((day) => day.date);

/** One person's stats input: two indexed queries, their own rows only. */
export async function loadPersonInput(
  db: D1Database,
  person: PersonRow,
  today: string,
  nowHour: number
): Promise<StatsInput> {
  const since = joinedOn(person);
  const [bookings, releases, closedRows] = await Promise.all([
    db.prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE person_id = ?`).bind(person.id).all<BookingStatsRow>(),
    person.fixed_seat === null
      ? Promise.resolve({ results: [] as ReleaseStatsRow[] })
      : db.prepare('SELECT person_id, date, hour FROM releases WHERE person_id = ?').bind(person.id).all<ReleaseStatsRow>(),
    loadClosedDayRows(db, since)
  ]);
  return {
    today,
    nowHour,
    fixedSeat: person.fixed_seat,
    since,
    bookings: bookings.results.map(toStatsBooking),
    releases: releases.results.map((row) => ({ date: row.date, hour: row.hour })),
    closedDates: closedDatesFor(closedRows, since, today)
  };
}

// --- per-day isolate cache ---------------------------------------------------

interface DayCache<T> {
  day: string;
  value: Promise<T>;
}

async function cached<T>(slot: { current: DayCache<T> | null }, day: string, load: () => Promise<T>): Promise<T> {
  if (slot.current?.day === day) return slot.current.value;
  const value = load();
  slot.current = { day, value };
  try {
    return await value;
  } catch (error) {
    if (slot.current?.value === value) slot.current = null;
    throw error;
  }
}

/** Visitors (De Sensi, Pontarelli) are never counted. */
const NOT_VISITOR = 'person_id NOT IN (SELECT id FROM people WHERE visitor = 1)';

const roomSlot: { current: DayCache<RoomAverages> | null } = { current: null };
const badgeSlot: { current: DayCache<Record<string, BadgeSummary>> | null } = { current: null };

export function roomForToday(db: D1Database, today: string): Promise<RoomAverages> {
  return cached(roomSlot, today, async () => {
    const from = insightsFrom(today);
    const state: RoomState = await loadStateRange(db, from, addDays(today, -1));
    return roomAverages(state, from, today);
  });
}

export function badgesForToday(db: D1Database, today: string, nowHour: number): Promise<Record<string, BadgeSummary>> {
  return cached(badgeSlot, today, async () => {
    const [people, bookings, releases, closedRows] = await Promise.all([
      db.prepare('SELECT id, name, name_key, fixed_seat, created_at FROM people WHERE visitor = 0').all<PersonRow>(),
      db.prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE ${NOT_VISITOR}`).all<BookingStatsRow>(),
      db.prepare(`SELECT person_id, date, hour FROM releases WHERE ${NOT_VISITOR}`).all<ReleaseStatsRow>(),
      loadClosedDayRows(db, '0000-01-01')
    ]);
    const bookingsOf = new Map<string, StatsBooking[]>();
    for (const row of bookings.results) {
      const list = bookingsOf.get(row.person_id);
      if (list) list.push(toStatsBooking(row));
      else bookingsOf.set(row.person_id, [toStatsBooking(row)]);
    }
    const releasesOf = new Map<string, Array<{ date: string; hour: number }>>();
    for (const row of releases.results) {
      const list = releasesOf.get(row.person_id);
      if (list) list.push({ date: row.date, hour: row.hour });
      else releasesOf.set(row.person_id, [{ date: row.date, hour: row.hour }]);
    }
    const result: Record<string, BadgeSummary> = {};
    for (const person of people.results) {
      result[person.id] = badgeSummary(
        buildStats({
          today,
          nowHour,
          fixedSeat: person.fixed_seat,
          since: joinedOn(person),
          bookings: bookingsOf.get(person.id) ?? [],
          releases: releasesOf.get(person.id) ?? [],
          closedDates: closedDatesFor(closedRows, joinedOn(person), today)
        })
      );
    }
    return result;
  });
}

// --- routes ------------------------------------------------------------------

export function registerStatsRoutes(
  app: Hono<{ Bindings: Bindings }>,
  currentPerson: (c: Context<{ Bindings: Bindings }>) => Promise<PersonRow | null>
): void {
  const unauthorized = { error: 'sign_in', message: 'Sign in to continue.' };

  app.get('/api/insights', async (c) => {
    const person = await currentPerson(c);
    if (!person) return c.json(unauthorized, 401);
    const today = todayInRome();
    const from = insightsFrom(today);
    const rows = await c.env.DB
      .prepare(`SELECT ${BOOKING_COLUMNS} FROM bookings WHERE person_id = ? AND is_guest = 0 AND date >= ?`)
      .bind(person.id, from)
      .all<BookingStatsRow>();
    const history: HistoryEntry[] = ownHistory(
      {
        people: [],
        away: [],
        bookings: rows.results.map((row) => ({
          id: '',
          personId: row.person_id,
          date: row.date,
          seat: row.seat,
          startHour: row.start_hour,
          endHour: row.end_hour,
          isGuest: false,
          guestName: null
        }))
      },
      person.id,
      from
    );
    c.header('Cache-Control', 'private, no-store');
    return c.json({ from, history });
  });

  app.get('/api/stats', async (c) => {
    const person = await currentPerson(c);
    if (!person) return c.json(unauthorized, 401);
    const now = new Date();
    const today = todayInRome(now);
    const nowHour = hourInRome(now);
    const [input, room] = await Promise.all([
      loadPersonInput(c.env.DB, person, today, nowHour),
      roomForToday(c.env.DB, today)
    ]);
    c.header('Cache-Control', 'private, no-store');
    return c.json({ stats: buildStats(input), room, fixedSeat: person.fixed_seat });
  });

  app.get('/api/badges', async (c) => {
    const person = await currentPerson(c);
    if (!person) return c.json(unauthorized, 401);
    const now = new Date();
    const people = await badgesForToday(c.env.DB, todayInRome(now), hourInRome(now));
    c.header('Cache-Control', 'private, max-age=300');
    return c.json({ people });
  });
}
