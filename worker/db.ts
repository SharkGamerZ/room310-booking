import type { Booking, Person, RoomState } from './rules';
import type { D1Database, D1PreparedStatement } from './env';
import { closedDaysInRange, type ClosedDayRow } from './holidays';
import { capPayload } from '../src/lib/event-kinds';

export interface PersonRow {
  id: string;
  name: string;
  name_key: string;
  fixed_seat: number | null;
  created_at: string;
  /** 1 for De Sensi and Pontarelli (migration 0005): never listed, never book. */
  visitor?: number;
  /** Own colour slot 0..10 (migration 0006), null = automatic. */
  color?: number | null;
  /** Default-look marker ('berlusconi') of a character added before the editor, else null. */
  default_look?: string | null;
}

/** True for a person row that is a visitor, not an office member. */
export function isVisitorRow(row: Pick<PersonRow, 'visitor'>): boolean {
  return row.visitor === 1;
}

export interface DeviceRow {
  id: string;
  token_hash: string;
  person_id: string;
  created_at: string;
  last_seen_at: string | null;
}

export interface BookingRow {
  id: string;
  person_id: string;
  date: string;
  seat: number;
  start_hour: number;
  end_hour: number;
  is_guest: number;
  guest_name: string | null;
  created_at: string;
}

export interface ReleaseRow {
  person_id: string;
  date: string;
  hour: number;
  created_at: string;
}

export interface BookingWithNameRow extends BookingRow {
  person_name: string;
}

export function toPerson(row: PersonRow): Person {
  return { id: row.id, name: row.name, fixedSeat: row.fixed_seat, color: row.color ?? null };
}

export function toBooking(row: BookingRow): Booking {
  return {
    id: row.id,
    personId: row.person_id,
    date: row.date,
    seat: row.seat,
    startHour: row.start_hour,
    endHour: row.end_hour,
    isGuest: row.is_guest === 1,
    guestName: row.guest_name
  };
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function randomToken(bytes = 32): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(values, (value) => value.toString(16).padStart(2, '0')).join(
    ''
  );
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

/** Who did it, when it is not a person: the admin page, or the app itself. */
export const ACTOR_ADMIN = 'admin';
export const ACTOR_SYSTEM = 'system';

/**
 * One row of the history log (table `events`, append only: nothing ever deletes or edits one).
 *
 *   personId    the subject: whose booking, away hours or colour it is (null when nobody in particular)
 *   actor       who did it: a person id, 'admin' or 'system' (default: the subject, else 'system')
 *   personName  name of the subject now, so the row stays readable after a rename, merge or removal
 *   detail      a JSON object (before / after and the like), a plain string for old call sites, or null
 */
export interface EventInput {
  personId: string | null;
  action: string;
  actor?: string | null;
  personName?: string | null;
  seat?: number | null;
  date?: string | null;
  startHour?: number | null;
  endHour?: number | null;
  guest?: string | null;
  bookingId?: string | null;
  device?: string | null;
  /** History only: does not move the live version counter (display pairing, sign-out). */
  quiet?: boolean;
  detail?: string | Record<string, unknown> | null;
}

/**
 * An extra condition that must hold at write time. It makes "log it only if it happened" part of the
 * same batch: for example an event that only counts while a booking row exists.
 */
export interface EventGuard {
  sql: string;
  params: unknown[];
}

/** Event that is written only while the booking with this id exists. */
export function whenBookingExists(id: string): EventGuard {
  return { sql: 'EXISTS (SELECT 1 FROM bookings WHERE id = ?)', params: [id] };
}

/** Event that is written only if the statement just before it in the batch changed a row. */
export const WHEN_PREVIOUS_CHANGED: EventGuard = { sql: 'changes() > 0', params: [] };

/** The payload as stored: JSON, cut to EVENT_PAYLOAD_MAX_CHARS so one row can never grow the log by much. */
function detailText(detail: EventInput['detail']): string | null {
  return capPayload(detail);
}

export function eventStatement(
  db: D1Database,
  event: EventInput,
  guard?: EventGuard
): D1PreparedStatement {
  // person_name: the caller's name when it has one, else the name in the people table right now
  // (so call sites that only know the id still leave a readable row behind).
  const values = [
    newId('e'),
    nowIso(),
    event.personId,
    event.action,
    event.seat ?? null,
    event.date ?? null,
    event.startHour ?? null,
    event.endHour ?? null,
    event.guest ?? null,
    detailText(event.detail),
    event.actor ?? event.personId ?? ACTOR_SYSTEM,
    event.personName ?? null,
    event.personId,
    event.bookingId ?? null,
    event.device ?? null,
    event.quiet ? 1 : 0
  ];
  const columns = `id, at, person_id, action, seat, date, start_hour, end_hour, guest, detail,
         actor, person_name, booking_id, device, quiet`;
  const marks = values
    .map((_, index): string | null => {
      if (index === 11) return 'COALESCE(?, (SELECT name FROM people WHERE id = ?))';
      return index === 12 ? null : '?'; // 12 is the id for the lookup above, no mark of its own
    })
    .filter((mark): mark is string => mark !== null)
    .join(', ');
  if (!guard) {
    return db
      .prepare(`INSERT INTO events (${columns}) VALUES (${marks})`)
      .bind(...values);
  }
  return db
    .prepare(`INSERT INTO events (${columns}) SELECT ${marks} WHERE ${guard.sql}`)
    .bind(...values, ...guard.params);
}

export async function logEvent(
  db: D1Database,
  event: EventInput,
  guard?: EventGuard
): Promise<void> {
  await eventStatement(db, event, guard).run();
}

/**
 * A coarse device label from the User-Agent, for the history log: "iPhone, Safari", "Windows, Edge".
 * No version numbers, no addresses, nothing that identifies one browser. Null when there is no hint.
 */
export function deviceHint(userAgent: string | null | undefined): string | null {
  const ua = (userAgent ?? '').slice(0, 400);
  if (ua === '') return null;
  let os = '';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Linux|X11/i.test(ua)) os = 'Linux';
  let browser = '';
  if (/Edg(e|A|iOS)?\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\/|FxiOS/i.test(ua)) browser = 'Firefox';
  else if (/Chrome\/|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  else if (/curl|wget|python|node|undici|bot|spider/i.test(ua)) browser = 'script';
  const parts = [os, browser].filter((part) => part !== '');
  return parts.length > 0 ? parts.join(', ') : null;
}

export async function loadPeople(db: D1Database): Promise<PersonRow[]> {
  const result = await db
    .prepare(
      'SELECT id, name, name_key, fixed_seat, created_at, color, default_look FROM people WHERE visitor = 0 ORDER BY name_key'
    )
    .all<PersonRow>();
  return result.results;
}

export async function loadStateRange(
  db: D1Database,
  start: string,
  end: string
): Promise<RoomState> {
  const [peopleResult, bookingResult, releaseResult, closedResult] = await Promise.all([
    db
      .prepare(
        'SELECT id, name, name_key, fixed_seat, created_at, color, default_look FROM people WHERE visitor = 0 ORDER BY name_key'
      )
      .all<PersonRow>(),
    db
      .prepare(
        `SELECT id, person_id, date, seat, start_hour, end_hour, is_guest,
                guest_name, created_at
         FROM bookings WHERE date >= ? AND date <= ?
           AND person_id NOT IN (SELECT id FROM people WHERE visitor = 1)`
      )
      .bind(start, end)
      .all<BookingRow>(),
    db
      .prepare(
        `SELECT person_id, date, hour, created_at
         FROM releases WHERE date >= ? AND date <= ?
           AND person_id NOT IN (SELECT id FROM people WHERE visitor = 1)`
      )
      .bind(start, end)
      .all<ReleaseRow>(),
    db
      .prepare(
        'SELECT date, label, source FROM closed_days WHERE date >= ? AND date <= ?'
      )
      .bind(start, end)
      .all<ClosedDayRow>()
  ]);

  return {
    people: peopleResult.results.map(toPerson),
    bookings: bookingResult.results.map(toBooking),
    away: releaseResult.results.map((row) => ({
      personId: row.person_id,
      date: row.date,
      hour: row.hour
    })),
    closedDays: closedDaysInRange(start, end, closedResult.results).map(
      (day) => ({ date: day.date, label: day.label })
    )
  };
}

/** Rows of closed_days from a date on (admin list; includes 'open' overrides). */
export async function loadClosedDayRows(
  db: D1Database,
  from: string
): Promise<ClosedDayRow[]> {
  const result = await db
    .prepare(
      'SELECT date, label, source FROM closed_days WHERE date >= ? ORDER BY date'
    )
    .bind(from)
    .all<ClosedDayRow>();
  return result.results;
}

/** Current event counter: it grows with every change, so it works as a version. */
export async function currentVersion(db: D1Database): Promise<number> {
  const row = await db
    .prepare('SELECT rowid AS v FROM events WHERE quiet = 0 ORDER BY rowid DESC LIMIT 1')
    .first<{ v: number | null }>();
  return row?.v ?? 0;
}

export interface NewBooking {
  id: string;
  personId: string;
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
  isGuest: boolean;
  guestName: string | null;
  createdAt: string;
}

/**
 * One atomic statement: insert the booking only if every rule still holds at
 * write time. Two people racing for the same seat and hours cannot both win.
 */
export function insertBookingStatement(
  db: D1Database,
  booking: NewBooking
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO bookings
         (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM bookings b
         WHERE b.date = ? AND b.seat = ?
           AND b.start_hour < ? AND b.end_hour > ?
       )
       AND (
         ? = 1
         OR NOT EXISTS (
           SELECT 1 FROM bookings b
           WHERE b.person_id = ? AND b.date = ? AND b.is_guest = 0
             AND b.start_hour < ? AND b.end_hour > ?
         )
       )
       AND NOT EXISTS (
         SELECT 1 FROM people p
         WHERE p.id = ? AND p.fixed_seat IS NOT NULL AND p.fixed_seat <> ?
           AND (
             SELECT COUNT(DISTINCT r.hour) FROM releases r
             WHERE r.person_id = p.id AND r.date = ?
               AND r.hour >= ? AND r.hour < ?
           ) < ?
       )
       AND (
         NOT EXISTS (SELECT 1 FROM people o WHERE o.fixed_seat = ?)
         OR EXISTS (
           SELECT 1 FROM people o
           WHERE o.fixed_seat = ?
             AND (
               SELECT COUNT(DISTINCT r.hour) FROM releases r
               WHERE r.person_id = o.id AND r.date = ?
                 AND r.hour >= ? AND r.hour < ?
             ) = ?
         )
       )
       AND (
         ? = 0
         OR NOT EXISTS (
           SELECT 1 FROM bookings g1
           JOIN bookings g2 ON g2.id > g1.id
           WHERE g1.person_id = ? AND g1.date = ? AND g1.is_guest = 1
             AND g2.person_id = ? AND g2.date = ? AND g2.is_guest = 1
             AND MAX(g1.start_hour, g2.start_hour, ?)
                 < MIN(g1.end_hour, g2.end_hour, ?)
         )
       )`
    )
    .bind(
      booking.id,
      booking.personId,
      booking.date,
      booking.seat,
      booking.startHour,
      booking.endHour,
      booking.isGuest ? 1 : 0,
      booking.guestName,
      booking.createdAt,
      // seat overlap
      booking.date,
      booking.seat,
      booking.endHour,
      booking.startHour,
      // own booking overlap (only for the person's own seat, not a guest)
      booking.isGuest ? 1 : 0,
      booking.personId,
      booking.date,
      booking.endHour,
      booking.startHour,
      // own fixed-seat presence outside away hours
      booking.personId,
      booking.seat,
      booking.date,
      booking.startHour,
      booking.endHour,
      booking.endHour - booking.startHour,
      // fixed seat owner away coverage
      booking.seat,
      booking.seat,
      booking.date,
      booking.startHour,
      booking.endHour,
      booking.endHour - booking.startHour,
      // guest limit
      booking.isGuest ? 1 : 0,
      booking.personId,
      booking.date,
      booking.personId,
      booking.date,
      booking.startHour,
      booking.endHour
    );
}

export function changesOf(result: unknown): number {
  const meta =
    result !== null && typeof result === 'object'
      ? (result as { meta?: { changes?: number } }).meta
      : undefined;
  return typeof meta?.changes === 'number' ? meta.changes : 0;
}

export async function personByToken(
  db: D1Database,
  tokenHash: string
): Promise<PersonRow | null> {
  return db
    .prepare(
      `SELECT p.id, p.name, p.name_key, p.fixed_seat, p.created_at, p.visitor, p.color, p.default_look
       FROM devices d JOIN people p ON p.id = d.person_id
       WHERE d.token_hash = ?`
    )
    .bind(tokenHash)
    .first<PersonRow>();
}

export function isUniqueError(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return (
    text.includes('UNIQUE constraint') ||
    text.includes('constraint failed') ||
    text.includes('SQLITE_CONSTRAINT')
  );
}
