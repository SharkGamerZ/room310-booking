import { Hono } from 'hono';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Bindings } from './env';
import {
  addDays,
  bookingWindow,
  bookableWeeks,
  canBook,
  DAY_END_HOUR,
  DAY_START_HOUR,
  canMarkAway,
  formatHour,
  groupHours,
  hourInRome,
  hoursInRange,
  isSeatNumber,
  isValidHourRange,
  isVisitorName,
  parseDate,
  planCancelBooking,
  planMoveBooking,
  planUndoAway,
  planWeekAway,
  planWeekBooking,
  startOfWeek,
  todayInRome,
  validateName,
  weekdaysOfWeek,
  type Booking,
  type RoomState,
  type RuleCode
} from './rules';
import { registerStatsRoutes } from './stats-routes';
import { registerOfficeStats } from './office-stats';
import { displayAllowed, registerDisplayRoutes } from './display';
import {
  forgetDeviceStatements,
  mergeNoticeStatements,
  noticeStatements,
  openNotices,
  registerDeviceNotices,
  takeSignin,
} from './device-notices';
import { registerAdminBookings } from './admin-bookings';
import { registerTvSprites } from './tv-sprites';
import { lockedResponse, openAttempt } from './attempt-limit';
import { clearAdminCookie, endAdminSession, isAdmin, startAdminSession } from './admin-session';
import { FRAME_POLICY } from './frame-policy';
import { movePresence, registerPresence } from './presence';
import { recordAdminSession, recordWrongCode } from './events';
import {
  closedDaysInRange,
  nationalHolidayOn,
  type ClosedDayRow
} from './holidays';
import {
  DEMO_UNTIL,
  missingRosterNames,
  planDemoSeed
} from './demo';
import {
  ACTOR_ADMIN,
  changesOf,
  currentVersion,
  deviceHint,
  eventStatement,
  insertBookingStatement,
  isUniqueError,
  isVisitorRow,
  loadClosedDayRows,
  loadStateRange,
  newId,
  nowIso,
  personByToken,
  randomToken,
  sha256Hex,
  toBooking,
  toPerson,
  WHEN_PREVIOUS_CHANGED,
  whenBookingExists,
  type BookingRow,
  type DeviceRow,
  type EventInput,
  type PersonRow,
  type ReleaseRow
} from './db';
import type { D1Database, D1PreparedStatement } from './env';
import { registerHistoryRoutes } from './history';
import {
  BOARD_HISTORY,
  BOARD_MAX_BYTES,
  BOARD_VERSION_HEADER,
  base64ToBytes,
  bytesToBase64,
  inspectBoardImage,
  latestBoardVersion,
  parseBaseVersion
} from './whiteboard';

import { versionBody, type VersionVars } from './version';
import { currentLooksRev, newCharacterLookStatements, registerLooks } from './looks'; // CUSTOM-E4 (7/22)
import { isColorSlot, registerFighter } from './fighter';
import { LOOKS_DEFAULTS, LOOKS_INDEX } from './looks-data';

const app = new Hono<{ Bindings: Bindings }>();

// Security headers on every worker response (static files get the same ones from public/_headers).
// The only content policy is who may show the site in a frame: see worker/frame-policy.ts.
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Content-Security-Policy', FRAME_POLICY);
});

const SESSION_COOKIE = 'room310_session';
const SESSION_MAX_AGE = 400 * 24 * 60 * 60;
/** The admin "Closed days" list looks this many days ahead. */
const CLOSED_DAYS_HORIZON = 400;
const CLOSED_LABEL_MAX = 60;

type AppContext = Context<{ Bindings: Bindings }>;
type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 500;

function fail(
  c: AppContext,
  status: ErrorStatus,
  code: string,
  message: string,
  extra: Record<string, unknown> = {}
) {
  return c.json({ error: code, message, ...extra }, status);
}

async function readBody(c: AppContext): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await c.req.json();
    return value !== null && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function setSessionCookie(c: AppContext, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_MAX_AGE
  });
}

async function currentPerson(c: AppContext): Promise<PersonRow | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const hash = await sha256Hex(token);
  const person = await personByToken(c.env.DB, hash);
  // Sliding session: every signed-in request pushes the expiry forward, so
  // people who use the app never get signed out.
  if (person) setSessionCookie(c, token);
  return person;
}

/** Built-in holidays the admin has hidden (the office is open those days). */
function hiddenHolidays(
  start: string,
  end: string,
  rows: ClosedDayRow[]
): Array<{ date: string; label: string }> {
  const out: Array<{ date: string; label: string }> = [];
  for (const row of rows) {
    if (row.source !== 'open' || row.date < start || row.date > end) continue;
    const holiday = nationalHolidayOn(row.date);
    if (holiday) out.push({ date: row.date, label: holiday.label });
  }
  return out;
}

function parseClosedLabel(raw: unknown): string | null {
  const label = typeof raw === 'string' ? raw.trim() : '';
  if (label.length > CLOSED_LABEL_MAX) return null;
  if (/[\u0000-\u001f\u007f]/.test(label)) return null;
  return label === '' ? 'Office closed' : label;
}

function bookingView(booking: Booking, name: string) {
  return {
    id: booking.id,
    personId: booking.personId,
    date: booking.date,
    seat: booking.seat,
    startHour: booking.startHour,
    endHour: booking.endHour,
    isGuest: booking.isGuest,
    guestName: booking.guestName,
    name
  };
}

function awayViews(state: RoomState) {
  const groups = new Map<
    string,
    { personId: string; date: string; hours: number[] }
  >();
  for (const entry of state.away) {
    const key = `${entry.personId}|${entry.date}`;
    const group = groups.get(key);
    if (group) {
      group.hours.push(entry.hour);
    } else {
      groups.set(key, {
        personId: entry.personId,
        date: entry.date,
        hours: [entry.hour]
      });
    }
  }
  return [...groups.values()]
    .sort((a, b) => a.date.localeCompare(b.date) || a.personId.localeCompare(b.personId))
    .flatMap((group) =>
      groupHours(group.hours).map((range) => ({
        personId: group.personId,
        date: group.date,
        startHour: range.startHour,
        endHour: range.endHour
      }))
    );
}

function stateWithNames(state: RoomState) {
  const names = new Map(state.people.map((person) => [person.id, person.name]));
  return state.bookings
    .map((booking) => bookingView(booking, names.get(booking.personId) ?? ''))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.seat - b.seat ||
        a.startHour - b.startHour
    );
}

/** Visitors (De Sensi, Pontarelli) are easter eggs, not office members: they never book. */
function visitorRefused(c: AppContext): Response {
  return fail(c, 403, 'visitor', 'Visitors do not book seats.');
}

function parseHour(value: unknown): number {
  return typeof value === 'number' ? value : Number.NaN;
}

function parseGuest(body: Record<string, unknown>): {
  guest: boolean;
  guestName: string | null;
} {
  const guest = body.guest === true;
  const guestName =
    guest && typeof body.guestName === 'string' ? body.guestName : null;
  return { guest, guestName };
}

function isHourRange(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

const PERSON_COLUMNS =
  'id, name, name_key, fixed_seat, created_at, visitor, color, default_look';

/** The history log's device column for this request (a coarse label, never an address). */
function deviceOf(c: AppContext): string | null {
  return deviceHint(c.req.header('user-agent'));
}

type EventFields = Omit<EventInput, 'personId' | 'actor' | 'personName' | 'device'>;

/** A log row for something a signed-in person did about themselves. */
function personEvent(c: AppContext, person: PersonRow, fields: EventFields): EventInput {
  return {
    ...fields,
    personId: person.id,
    actor: person.id,
    personName: person.name,
    device: deviceOf(c)
  };
}

/** A log row for something the admin did. `subject` is the person it is about, if any. */
function adminEvent(
  c: AppContext,
  fields: EventFields,
  subject: { id: string; name?: string } | null = null
): EventInput {
  return {
    ...fields,
    personId: subject?.id ?? null,
    actor: ACTOR_ADMIN,
    // No name: the log looks it up in the people table when the row is written.
    personName: subject?.name || null,
    device: deviceOf(c)
  };
}

/**
 * The statement that links this browser to a person (a new device row) and the session token for
 * it. `notices` tells the person's other devices (worker/device-notices.ts): put them in the same batch. The cookie is set by the caller once the batch that holds the statement has gone through.
 */
async function deviceStatement(
  c: AppContext,
  person: Pick<PersonRow, 'id'>
): Promise<{ id: string; at: string; statement: D1PreparedStatement; notices: D1PreparedStatement[]; token: string }> {
  const token = randomToken(32);
  const tokenHash = await sha256Hex(token);
  const now = nowIso();
  const id = newId('d');
  const statement = c.env.DB
    .prepare(
      `INSERT INTO devices (id, token_hash, person_id, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .bind(id, tokenHash, person.id, now, now);
  const notices = noticeStatements(c.env.DB, { personId: person.id, deviceId: id, at: now, hint: deviceOf(c) });
  return { id, at: now, statement, notices, token };
}

/** 429 for one more device of a member from a network that signed in too many in the last hour. */
function tooManyDevices(c: AppContext, name: string): Response {
  c.header('Retry-After', '3600');
  c.header('Cache-Control', 'no-store');
  return c.json(
    {
      error: 'too_many_devices',
      message: `Too many new devices signed in as ${name} from this connection in the last hour. Use another connection, for example mobile data, or ask the admin.`
    },
    429 as 400
  );
}

/**
 * Sign-in. Every shape needs the office code. The "choose your fighter" screen uses two:
 *   { code, personId }            this device becomes a device of an existing character (any
 *                                 number of devices per character; visitors are refused)
 *   { code, name, create: true }  Add character: a new person who starts with the new-character look
 *                                 (characters/default-new.json) as their saved look; 409 name_exists
 *                                 when the name is taken, never a silent link
 * The older { code, name, confirm } still works: it links an existing name once confirmed.
 */
app.post('/api/join', async (c) => {
  if (!c.env.OFFICE_CODE) {
    return fail(c, 500, 'config', 'OFFICE_CODE is not configured.');
  }

  // Another website can post a form or plain text here, but not JSON: it must not replace the session of a visitor.
  const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return c.json({ error: 'json', message: 'Send JSON.' }, 415);

  const attempt = await openAttempt(c, 'join');
  if (attempt.locked > 0) return lockedResponse(c, attempt);

  const body = await readBody(c);
  const code = typeof body.code === 'string' ? body.code : '';
  if (code !== c.env.OFFICE_CODE) {
    await recordWrongCode(c, 'join', attempt);
    return fail(c, 401, 'office_code', 'That office code is not correct.');
  }
  await attempt.right();

  const db = c.env.DB;

  if (body.personId !== undefined) {
    const personId = typeof body.personId === 'string' ? body.personId : '';
    const chosen = personId
      ? await db
          .prepare(`SELECT ${PERSON_COLUMNS} FROM people WHERE id = ?`)
          .bind(personId)
          .first<PersonRow>()
      : null;
    if (!chosen) return fail(c, 404, 'not_found', 'That character does not exist any more.');
    if (isVisitorRow(chosen)) {
      return fail(c, 403, 'visitor', 'That character is not available.');
    }
    const device = await deviceStatement(c, chosen);
    if (!(await takeSignin(c, chosen.id, device.id, device.at))) return tooManyDevices(c, chosen.name);
    await db.batch([
      ...device.notices, // before the log row: it tells a first sign-in from the log
      eventStatement(
        db,
        { personId: chosen.id, actor: chosen.id, personName: chosen.name, action: 'link', device: deviceOf(c), detail: { via: 'character_list' } }
      ),
      device.statement
    ]);
    setSessionCookie(c, device.token);
    return c.json({ person: toPerson(chosen), linked: true });
  }

  const nameResult = validateName(
    typeof body.name === 'string' ? body.name : ''
  );
  if (!nameResult.ok) {
    return fail(c, 400, nameResult.code, nameResult.reason);
  }
  // De Sensi and Pontarelli are visitors, not members: nobody signs in as them.
  if (isVisitorName(nameResult.name)) {
    return fail(c, 403, 'visitor', 'That name is not available.');
  }

  const create = body.create === true;
  const confirm = body.confirm === true;
  let person = await db
    .prepare(`SELECT ${PERSON_COLUMNS} FROM people WHERE name_key = ?`)
    .bind(nameResult.key)
    .first<PersonRow>();
  if (person && isVisitorRow(person)) {
    return fail(c, 403, 'visitor', 'That name is not available.');
  }

  if (person && (create || !confirm)) {
    return fail(
      c,
      409,
      'name_exists',
      create
        ? 'There is already a character with that name. Pick it from the list.'
        : 'This name is already used on another device. Is it you?'
    );
  }

  let linked = false;
  if (!person) {
    const created = nowIso();
    const row: PersonRow = {
      id: newId('p'),
      name: nameResult.name,
      name_key: nameResult.key,
      fixed_seat: null,
      created_at: created,
      color: null,
      default_look: null
    };
    const device = await deviceStatement(c, row);
    try {
      await db.batch([
        db
          .prepare(
            `INSERT INTO people (id, name, name_key, fixed_seat, created_at)
             VALUES (?, ?, ?, NULL, ?)`
          )
          .bind(row.id, row.name, row.name_key, created),
        ...device.notices, // before the log row: the first device of a new character is trusted
        eventStatement(db, {
          personId: row.id,
          actor: row.id,
          personName: row.name,
          action: 'join',
          device: deviceOf(c),
          detail: { via: create ? 'new_character' : 'name' }
        }),
        device.statement
      ]);
    } catch (error) {
      if (isUniqueError(error)) {
        return fail(
          c,
          409,
          'name_exists',
          'This name is already used on another device. Is it you?'
        );
      }
      throw error;
    }
    person = row;
    setSessionCookie(c, device.token);
    // T20: the new person starts with the suit look as their saved look (replaces the old
    // default_look marker). A failure here must not stop the sign-in: the room draws a guest
    // until the first save, and the next read of /api/looks backfills nothing for unmarked people,
    // so the editor's "starting look" covers it.
    try {
      const seed = newCharacterLookStatements(db, { index: LOOKS_INDEX, defaults: LOOKS_DEFAULTS }, person);
      if (seed) await db.batch(seed);
    } catch (error) {
      console.error('new character look not saved', error);
    }
  } else {
    linked = true;
    const device = await deviceStatement(c, person);
    if (!(await takeSignin(c, person.id, device.id, device.at))) return tooManyDevices(c, person.name);
    await db.batch([
      ...device.notices,
      eventStatement(db, {
        personId: person.id,
        actor: person.id,
        personName: person.name,
        action: 'link',
        device: deviceOf(c),
        detail: { via: 'name_confirm' }
      }),
      device.statement
    ]);
    setSessionCookie(c, device.token);
  }

  return c.json({ person: toPerson(person), linked });
});

app.post('/api/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const db = c.env.DB;
    const hash = await sha256Hex(token);
    const person = await personByToken(db, hash);
    const statements = [
      // Its place in the limit of new devices per hour is free again.
      db.prepare('DELETE FROM device_signins WHERE device_id IN (SELECT id FROM devices WHERE token_hash = ?)').bind(hash),
      db.prepare('DELETE FROM devices WHERE token_hash = ?').bind(hash)
    ];
    // The event goes first and only counts while the device row is still there.
    if (person) {
      statements.unshift(
        eventStatement(
          db,
          personEvent(c, person, { action: 'logout', quiet: true }),
          { sql: 'EXISTS (SELECT 1 FROM devices WHERE token_hash = ?)', params: [hash] }
        )
      );
    }
    await db.batch(statements);
  }
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
  // Whiteboard pictures used to be cached for a year: drop those copies from a browser that signs out.
  c.header('Clear-Site-Data', '"cache"');
  return c.json({ ok: true });
});

app.get('/api/me', async (c) => {
  const person = await currentPerson(c);
  if (!person) return fail(c, 401, 'sign_in', 'Sign in to continue.');

  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    const hash = await sha256Hex(token);
    await c.env.DB.prepare('UPDATE devices SET last_seen_at = ? WHERE token_hash = ?')
      .bind(nowIso(), hash)
      .run();
  }

  const now = new Date();
  const today = todayInRome(now);
  return c.json({
    person: toPerson(person),
    today,
    nowHour: hourInRome(now),
    weeks: bookableWeeks(today),
    windowEnd: bookingWindow(today).end
  });
});

// ---------------------------------------------------------------------------
// Week data
// ---------------------------------------------------------------------------

app.get('/api/week', async (c) => {
  const person = await currentPerson(c);
  if (!person) return fail(c, 401, 'sign_in', 'Sign in to continue.');

  const db = c.env.DB;
  const now = new Date();
  const today = todayInRome(now);
  const weeks = bookableWeeks(today);
  const start = c.req.query('start') ?? weeks[0];
  if (!weeks.includes(start) || startOfWeek(start) !== start) {
    return fail(c, 400, 'invalid_week', 'That week is not in the booking window.');
  }

  const end = addDays(start, 4);
  const state = await loadStateRange(db, start, end);

  c.header('Cache-Control', 'private, no-store');
  return c.json({
    weekStart: start,
    days: weekdaysOfWeek(start),
    today,
    nowHour: hourInRome(now),
    windowEnd: bookingWindow(today).end,
    me: toPerson(person),
    people: state.people,
    bookings: stateWithNames(state),
    away: awayViews(state),
    closed: state.closedDays ?? [],
    looksRev: await currentLooksRev(db), // CUSTOM-E4 (8/22): the room refetches /api/looks when this moves
    newDevices: await openNotices(db, getCookie(c, SESSION_COOKIE)) // sign-ins this device has not answered yet
  });
});

// ---------------------------------------------------------------------------
// Version (live updates): one row read, no auth, never cached
// ---------------------------------------------------------------------------

app.get('/api/version', async (c) => {
  // v: data change counter for live updates; the rest: which build is live (worker/version.ts).
  const v = await currentVersion(c.env.DB);
  c.header('Cache-Control', 'no-store');
  return c.json({ v, ...versionBody(c.env as unknown as VersionVars) });
});

// The office dashboard at /tv: pairing with a display code, read-only data, admin side
// (own file: worker/display.ts).
const rangeView = async (db: D1Database, start: string, end: string) => {
  const state = await loadStateRange(db, start, end);
  return {
    people: state.people,
    bookings: stateWithNames(state),
    away: awayViews(state),
    closed: state.closedDays ?? []
  };
};
registerDisplayRoutes(app, { isAdmin, version: currentVersion, rangeView });

// Office presence, opt-in (own file: worker/presence.ts, docs/presence.md).
registerPresence(app, { currentPerson, isAdmin, rangeView });

// "A new device signed in as you" (own file: worker/device-notices.ts).
registerDeviceNotices(app, { currentPerson, isAdmin, sessionCookie: SESSION_COOKIE });

// Baked sprites of the office screen (own file: worker/tv-sprites.ts).
registerTvSprites(app, { currentPerson, isAdmin });

// Insights, stats and badges (own file: worker/stats-routes.ts)
registerStatsRoutes(app, async (c) => {
  const person = await currentPerson(c);
  return person && !isVisitorRow(person) ? person : null;
});
registerOfficeStats(app, currentPerson); // office stats (own file: worker/office-stats.ts)

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

app.post('/api/bookings', async (c) => {
  const person = await currentPerson(c);
  if (!person) return fail(c, 401, 'sign_in', 'Sign in to continue.');
  if (isVisitorRow(person)) return visitorRefused(c);

  const body = await readBody(c);
  const date = typeof body.date === 'string' ? body.date : '';
  const seat = typeof body.seat === 'number' ? body.seat : Number.NaN;
  const startHour = parseHour(body.startHour);
  const endHour = parseHour(body.endHour);
  const { guest, guestName } = parseGuest(body);
  if (guestName !== null && isVisitorName(guestName)) return visitorRefused(c);
  const db = c.env.DB;
  const now = new Date();
  const today = todayInRome(now);
  const nowHour = hourInRome(now);

  if (!isSeatNumber(seat)) {
    return fail(c, 400, 'seat', 'Seat numbers are 1 to 10.');
  }
  if (!isHourRange(startHour) || !isHourRange(endHour)) {
    return fail(c, 400, 'hours', 'Choose a start and end hour.');
  }

  const state = await loadStateRange(db, date, date);
  const check = canBook(state, person.id, date, seat, startHour, endHour, today, {
    nowHour,
    guest,
    guestName
  });
  if (!check.ok) {
    return fail(c, 400, check.code, check.reason);
  }

  const id = newId('b');
  const createdAt = nowIso();
  try {
    const results = await db.batch([
      insertBookingStatement(db, {
        id,
        personId: person.id,
        date,
        seat,
        startHour,
        endHour,
        isGuest: guest,
        guestName,
        createdAt
      }),
      // The log row counts only while the booking exists, in the same batch as the insert.
      eventStatement(
        db,
        personEvent(c, person, {
          action: 'book',
          date,
          seat,
          startHour,
          endHour,
          guest: guest ? guestName ?? 'guest' : null,
          bookingId: id,
          detail: { mode: 'single', after: { seat, startHour, endHour } }
        }),
        whenBookingExists(id)
      )
    ]);
    if (changesOf(results[0]) === 0) {
      const fresh = await loadStateRange(db, date, date);
      const recheck = canBook(
        fresh,
        person.id,
        date,
        seat,
        startHour,
        endHour,
        today,
        { nowHour, guest, guestName }
      );
      if (!recheck.ok && recheck.code !== 'taken') {
        return fail(
          c,
          409,
          recheck.code,
          `${recheck.reason} The week has been refreshed.`,
          { fresh: true }
        );
      }
      return fail(
        c,
        409,
        'taken',
        'Just taken by someone else. The week has been refreshed.',
        { fresh: true }
      );
    }
  } catch (error) {
    if (isUniqueError(error)) {
      return fail(
        c,
        409,
        'taken',
        'Just taken by someone else. The week has been refreshed.',
        { fresh: true }
      );
    }
    throw error;
  }

  return c.json({
    booking: {
      id,
      personId: person.id,
      date,
      seat,
      startHour,
      endHour,
      isGuest: guest,
      guestName,
      name: person.name
    }
  });
});

app.post('/api/bookings/move', async (c) => {
  const person = await currentPerson(c);
  if (!person) return fail(c, 401, 'sign_in', 'Sign in to continue.');
  if (isVisitorRow(person)) return visitorRefused(c);

  const body = await readBody(c);
  const fromId = typeof body.fromId === 'string' ? body.fromId : '';
  const date = typeof body.date === 'string' ? body.date : '';
  const seat = typeof body.seat === 'number' ? body.seat : Number.NaN;
  const startHour = parseHour(body.startHour);
  const endHour = parseHour(body.endHour);
  const db = c.env.DB;
  const now = new Date();
  const today = todayInRome(now);
  const nowHour = hourInRome(now);

  if (!isSeatNumber(seat)) {
    return fail(c, 400, 'seat', 'Seat numbers are 1 to 10.');
  }
  if (!isHourRange(startHour) || !isHourRange(endHour)) {
    return fail(c, 400, 'hours', 'Choose a start and end hour.');
  }

  const row = await db
    .prepare(
      `SELECT id, person_id, date, seat, start_hour, end_hour, is_guest,
              guest_name, created_at
       FROM bookings WHERE id = ?`
    )
    .bind(fromId)
    .first<BookingRow>();
  if (!row) return fail(c, 404, 'not_found', 'Booking not found.');

  const state = await loadStateRange(db, date, date);
  const plan = planMoveBooking(
    state,
    person.id,
    fromId,
    date,
    seat,
    startHour,
    endHour,
    today,
    nowHour
  );
  if (!plan.ok) {
    const status = plan.code === 'not-yours' ? 403 : plan.code === 'not-found' ? 404 : 400;
    return fail(c, status, plan.code, plan.reason);
  }

  const id = newId('b');
  const cutTo = plan.cancel.action === 'cut' ? plan.cancel.newEndHour : null;
  const cancelStatement =
    plan.cancel.action === 'cut'
      ? db
          .prepare('UPDATE bookings SET end_hour = ? WHERE id = ? AND end_hour > ?')
          .bind(plan.cancel.newEndHour, row.id, plan.cancel.newEndHour)
      : db.prepare('DELETE FROM bookings WHERE id = ?').bind(row.id);
  let result;
  try {
    result = await db.batch([
      cancelStatement,
      insertBookingStatement(db, {
        id,
        personId: person.id,
        date,
        seat,
        startHour,
        endHour,
        isGuest: false,
        guestName: null,
        createdAt: nowIso()
      }),
      // One log row for the whole move, only if the new booking went in.
      eventStatement(
        db,
        personEvent(c, person, {
          action: 'move',
          date,
          seat,
          startHour,
          endHour,
          bookingId: id,
          detail: {
            before: { seat: row.seat, startHour: row.start_hour, endHour: row.end_hour, bookingId: row.id },
            after: { seat, startHour, endHour },
            oldBookingCutAt: cutTo
          }
        }),
        whenBookingExists(id)
      )
    ]);
  } catch (error) {
    if (!isUniqueError(error)) throw error;
    result = null;
  }

  if (result === null || changesOf(result[1]) === 0) {
    // The new seat was taken in the meantime: put the old booking back.
    if (plan.cancel.action === 'cut') {
      await db
        .prepare('UPDATE bookings SET end_hour = ? WHERE id = ?')
        .bind(row.end_hour, row.id)
        .run();
    } else {
      await db
        .prepare(
          `INSERT OR IGNORE INTO bookings
             (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          row.id,
          row.person_id,
          row.date,
          row.seat,
          row.start_hour,
          row.end_hour,
          row.is_guest,
          row.guest_name,
          row.created_at
        )
        .run();
    }
    return fail(
      c,
      409,
      'taken',
      'Just taken by someone else. Your old seat was kept. The week has been refreshed.',
      { fresh: true }
    );
  }

  return c.json({
    booking: {
      id,
      personId: person.id,
      date,
      seat,
      startHour,
      endHour,
      isGuest: false,
      guestName: null,
      name: person.name
    },
    from: { id: row.id, seat: row.seat }
  });
});

app.post('/api/bookings/week', async (c) => {
  const person = await currentPerson(c);
  if (!person) return fail(c, 401, 'sign_in', 'Sign in to continue.');
  if (isVisitorRow(person)) return visitorRefused(c);

  const body = await readBody(c);
  const start = typeof body.start === 'string' ? body.start : '';
  const seat = typeof body.seat === 'number' ? body.seat : Number.NaN;
  const startHour = parseHour(body.startHour);
  const endHour = parseHour(body.endHour);
  const { guest, guestName } = parseGuest(body);
  if (guestName !== null && isVisitorName(guestName)) return visitorRefused(c);
  const db = c.env.DB;
  const now = new Date();
  const today = todayInRome(now);
  const nowHour = hourInRome(now);
  const weeks = bookableWeeks(today);
  if (!weeks.includes(start) || startOfWeek(start) !== start) {
    return fail(c, 400, 'invalid_week', 'That week is not in the booking window.');
  }
  if (!isSeatNumber(seat)) {
    return fail(c, 400, 'seat', 'Seat numbers are 1 to 10.');
  }
  if (!isHourRange(startHour) || !isHourRange(endHour)) {
    return fail(c, 400, 'hours', 'Choose a start and end hour.');
  }
  if (!isValidHourRange(startHour, endHour)) {
    return fail(c, 400, 'hours', `Choose hours between ${formatHour(DAY_START_HOUR)} and ${formatHour(DAY_END_HOUR)}.`);
  }

  const state = await loadStateRange(db, start, addDays(start, 4));
  const plan = planWeekBooking(
    state,
    person.id,
    seat,
    startHour,
    endHour,
    start,
    today,
    { nowHour, guest, guestName }
  );
  if (plan.dates.length === 0) {
    return fail(
      c,
      400,
      'nothing_to_book',
      'There is no free day to book this seat this week.',
      { skipped: plan.skipped }
    );
  }

  const createdAt = nowIso();
  const bookingIds = plan.dates.map(() => newId('b'));
  const statements = [
    ...plan.dates.map((date, index) =>
      insertBookingStatement(db, {
        id: bookingIds[index],
        personId: person.id,
        date,
        seat,
        startHour,
        endHour,
        isGuest: guest,
        guestName,
        createdAt
      })
    ),
    // One log row per booked day, in the same batch; a day that was lost to a race logs nothing.
    ...plan.dates.map((date, index) =>
      eventStatement(
        db,
        personEvent(c, person, {
          action: 'book',
          date,
          seat,
          startHour,
          endHour,
          guest: guest ? guestName ?? 'guest' : null,
          bookingId: bookingIds[index],
          detail: { mode: 'week', weekStart: start, after: { seat, startHour, endHour } }
        }),
        whenBookingExists(bookingIds[index])
      )
    )
  ];

  let results: unknown[];
  try {
    results = await db.batch(statements);
  } catch (error) {
    if (isUniqueError(error)) {
      return fail(
        c,
        409,
        'taken',
        'One of those days was just taken. The week has been refreshed.',
        { fresh: true, skipped: plan.skipped }
      );
    }
    throw error;
  }

  const booked: string[] = [];
  const skipped = [...plan.skipped];
  plan.dates.forEach((date, index) => {
    if (changesOf(results[index]) > 0) {
      booked.push(date);
    } else {
      skipped.push({
        date,
        code: 'taken' as RuleCode,
        reason: 'Just taken by someone else.'
      });
    }
  });

  if (booked.length === 0) {
    return fail(
      c,
      409,
      'taken',
      'Those days were just taken. The week has been refreshed.',
      { fresh: true, skipped }
    );
  }

  return c.json({ booked, skipped });
});

app.delete('/api/bookings/:id', async (c) => {
  const person = await currentPerson(c);
  if (!person) return fail(c, 401, 'sign_in', 'Sign in to continue.');
  if (isVisitorRow(person)) return visitorRefused(c);

  const db = c.env.DB;
  const booking = await db
    .prepare(
      `SELECT id, person_id, date, seat, start_hour, end_hour, is_guest,
              guest_name, created_at
       FROM bookings WHERE id = ?`
    )
    .bind(c.req.param('id'))
    .first<BookingRow>();
  if (!booking) return fail(c, 404, 'not_found', 'Booking not found.');

  const now = new Date();
  const plan = planCancelBooking(
    toBooking(booking),
    person.id,
    todayInRome(now),
    hourInRome(now)
  );
  if (!plan.ok) {
    return fail(c, plan.code === 'not-yours' ? 403 : 400, plan.code, plan.reason);
  }

  const guest = booking.is_guest === 1 ? booking.guest_name ?? 'guest' : null;
  // The columns describe the booking as it was; detail.after says what is left of it.
  const cancelled = {
    action: 'cancel',
    date: booking.date,
    seat: booking.seat,
    startHour: booking.start_hour,
    endHour: booking.end_hour,
    guest,
    bookingId: booking.id
  };
  const before = {
    seat: booking.seat,
    startHour: booking.start_hour,
    endHour: booking.end_hour
  };
  if (plan.action === 'cut') {
    const result = await db.batch([
      // The log row counts only if the booking still runs past the cut, as the update does.
      eventStatement(
        db,
        personEvent(c, person, {
          ...cancelled,
          detail: {
            mode: 'cut',
            before,
            after: { seat: booking.seat, startHour: booking.start_hour, endHour: plan.newEndHour }
          }
        }),
        {
          sql: 'EXISTS (SELECT 1 FROM bookings WHERE id = ? AND end_hour > ?)',
          params: [booking.id, plan.newEndHour]
        }
      ),
      db
        .prepare(
          'UPDATE bookings SET end_hour = ? WHERE id = ? AND end_hour > ?'
        )
        .bind(plan.newEndHour, booking.id, plan.newEndHour)
    ]);
    if (changesOf(result[1]) === 0) {
      return fail(c, 409, 'past', 'This booking has already ended.');
    }
    return c.json({ ok: true, cutAtHour: plan.newEndHour });
  }

  await db.batch([
    eventStatement(
      db,
      personEvent(c, person, { ...cancelled, detail: { mode: 'cancel', before, after: null } }),
      whenBookingExists(booking.id)
    ),
    db.prepare('DELETE FROM bookings WHERE id = ?').bind(booking.id)
  ]);

  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Fixed-seat owners: away hours
// ---------------------------------------------------------------------------

app.post('/api/away', async (c) => {
  const person = await currentPerson(c);
  if (!person) return fail(c, 401, 'sign_in', 'Sign in to continue.');
  if (isVisitorRow(person)) return visitorRefused(c);

  const body = await readBody(c);
  const date = typeof body.date === 'string' ? body.date : '';
  const away = body.away === true;
  // "I'm back, whole day": every away hour of the day goes, the ones that have already passed too.
  const wholeDay = !away && body.wholeDay === true;
  const startHour = wholeDay ? DAY_START_HOUR : parseHour(body.startHour);
  const endHour = wholeDay ? DAY_END_HOUR : parseHour(body.endHour);
  const now = new Date();
  const today = todayInRome(now);
  const nowHour = hourInRome(now);
  const db = c.env.DB;

  if (!isHourRange(startHour) || !isHourRange(endHour)) {
    return fail(c, 400, 'hours', 'Choose a start and end hour.');
  }

  const state = await loadStateRange(db, date, date);

  if (away) {
    const check = canMarkAway(
      state,
      person.id,
      date,
      startHour,
      endHour,
      today,
      nowHour
    );
    if (!check.ok) {
      return fail(c, check.code === 'no-fixed-seat' ? 403 : 400, check.code, check.reason);
    }

    await db.batch([
      ...hoursInRange(startHour, endHour).map((hour) =>
        db
          .prepare(
            `INSERT INTO releases (person_id, date, hour, created_at, demo)
             VALUES (?, ?, ?, ?, 0)
             ON CONFLICT (person_id, date, hour) DO UPDATE SET demo = 0`
          )
          .bind(person.id, date, hour, nowIso())
      ),
      eventStatement(
        db,
        personEvent(c, person, {
          action: 'away',
          date,
          seat: person.fixed_seat,
          startHour,
          endHour,
          detail: { mode: 'single', after: { startHour, endHour } }
        })
      )
    ]);
    return c.json({ ok: true });
  }

  const plan = planUndoAway(
    state,
    person.id,
    date,
    startHour,
    endHour,
    today,
    nowHour,
    wholeDay
  );
  if (!plan.ok) {
    return fail(c, plan.code === 'no-fixed-seat' ? 403 : 400, plan.code, plan.reason);
  }

  // A whole-day undo asks for the whole day but logs only the hours it really took back.
  const removedStart = Math.min(wholeDay ? DAY_END_HOUR : startHour, ...plan.remove.map((range) => range.startHour));
  const removedEnd = Math.max(wholeDay ? DAY_START_HOUR : endHour, ...plan.remove.map((range) => range.endHour));
  const spanStart = plan.remove.length > 0 ? removedStart : startHour;
  const spanEnd = plan.remove.length > 0 ? removedEnd : endHour;
  const results = await db.batch([
    db
      .prepare(
        `DELETE FROM releases
         WHERE person_id = ? AND date = ? AND hour >= ? AND hour < ?
           AND NOT EXISTS (
             SELECT 1 FROM bookings b
             WHERE b.date = ? AND b.seat = ?
               AND b.start_hour <= releases.hour AND b.end_hour > releases.hour
           )
           AND NOT EXISTS (
             SELECT 1 FROM bookings b
             WHERE b.person_id = ? AND b.date = ? AND b.is_guest = 0
               AND b.seat <> ?
               AND b.start_hour <= releases.hour AND b.end_hour > releases.hour
           )`
      )
      .bind(
        person.id,
        date,
        startHour,
        endHour,
        date,
        person.fixed_seat,
        person.id,
        date,
        person.fixed_seat
      ),
    // One log row for the request, only if the delete just before it removed something.
    eventStatement(
      db,
      personEvent(c, person, {
        action: 'undo_away',
        date,
        seat: person.fixed_seat,
        startHour: spanStart,
        endHour: spanEnd,
        detail: { mode: 'single', removed: plan.remove, kept: plan.keep, ...(wholeDay ? { wholeDay: true } : {}) }
      }),
      WHEN_PREVIOUS_CHANGED
    )
  ]);

  if (changesOf(results[0]) === 0) {
    return fail(
      c,
      409,
      'occupied',
      'Those hours are booked; only free away hours can be undone.'
    );
  }

  return c.json({ ok: true, removed: plan.remove, kept: plan.keep });
});

app.post('/api/away/week', async (c) => {
  const person = await currentPerson(c);
  if (!person) return fail(c, 401, 'sign_in', 'Sign in to continue.');
  if (isVisitorRow(person)) return visitorRefused(c);

  const body = await readBody(c);
  const start = typeof body.start === 'string' ? body.start : '';
  const startHour = parseHour(body.startHour);
  const endHour = parseHour(body.endHour);
  const db = c.env.DB;
  const now = new Date();
  const today = todayInRome(now);
  const nowHour = hourInRome(now);
  const weeks = bookableWeeks(today);
  if (!weeks.includes(start) || startOfWeek(start) !== start) {
    return fail(c, 400, 'invalid_week', 'That week is not in the booking window.');
  }
  if (!isHourRange(startHour) || !isHourRange(endHour)) {
    return fail(c, 400, 'hours', 'Choose a start and end hour.');
  }
  if (!isValidHourRange(startHour, endHour)) {
    return fail(c, 400, 'hours', `Choose hours between ${formatHour(DAY_START_HOUR)} and ${formatHour(DAY_END_HOUR)}.`);
  }

  const state = await loadStateRange(db, start, addDays(start, 4));
  const plan = planWeekAway(
    state,
    person.id,
    startHour,
    endHour,
    start,
    today,
    nowHour
  );
  if (plan.dates.length === 0) {
    return fail(
      c,
      400,
      'nothing_to_book',
      'There is no day to mark away this week.',
      { skipped: plan.skipped }
    );
  }

  const createdAt = nowIso();
  const statements = plan.dates.flatMap((date) =>
    hoursInRange(startHour, endHour).map((hour) =>
      db
        .prepare(
          `INSERT INTO releases (person_id, date, hour, created_at, demo)
           VALUES (?, ?, ?, ?, 0)
           ON CONFLICT (person_id, date, hour) DO UPDATE SET demo = 0`
        )
        .bind(person.id, date, hour, createdAt)
    )
  );
  statements.push(
    ...plan.dates.map((date) =>
      eventStatement(
        db,
        personEvent(c, person, {
          action: 'away',
          date,
          seat: person.fixed_seat,
          startHour,
          endHour,
          detail: { mode: 'week', weekStart: start, after: { startHour, endHour } }
        })
      )
    )
  );
  await db.batch(statements);

  return c.json({ booked: plan.dates, skipped: plan.skipped });
});

// ---------------------------------------------------------------------------
// Shared whiteboard
// ---------------------------------------------------------------------------

interface BoardRow {
  id: number;
  person_id: string | null;
  saved_at: string;
  mime: string;
  bytes: number;
  restored_from: number | null;
  person_name: string | null;
}

const BOARD_LIST = `SELECT s.id, s.person_id, s.saved_at, s.mime, s.bytes, s.restored_from,
                           p.name AS person_name
                    FROM whiteboard_saves s LEFT JOIN people p ON p.id = s.person_id`;

function boardView(row: BoardRow | null) {
  if (!row) return { version: null, drawn: false, savedAt: null, by: null };
  return {
    version: row.id,
    drawn: true,
    savedAt: row.saved_at,
    by: row.person_name
  };
}

async function pruneBoard(db: Bindings['DB']): Promise<void> {
  await db
    .prepare(
      `DELETE FROM whiteboard_saves WHERE id NOT IN
         (SELECT id FROM whiteboard_saves ORDER BY id DESC LIMIT ?)`
    )
    .bind(BOARD_HISTORY)
    .run();
}

const BOARD_PRIVATE = 'The whiteboard is only for people signed in to Room 310.';

/**
 * Who may read a drawing: a signed-in person, the admin page (its list of saves), and the paired office screen,
 * which gets only the drawing that is on the wall now.
 */
async function mayReadBoard(c: AppContext, version: number): Promise<boolean> {
  if (await currentPerson(c)) return true;
  if (await isAdmin(c)) return true;
  return (await displayAllowed(c)) && (await latestBoardVersion(c.env.DB)) === version;
}

app.get('/api/whiteboard', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  if (!(await currentPerson(c))) return fail(c, 401, 'sign_in', BOARD_PRIVATE);
  const row = await c.env.DB
    .prepare(`${BOARD_LIST} ORDER BY s.id DESC LIMIT 1`)
    .first<BoardRow>();
  return c.json(boardView(row));
});

// Never stored by a browser or a proxy: a copy would stay readable after signing out.
app.get('/api/whiteboard/image/:version', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const version = Number.parseInt(c.req.param('version'), 10);
  if (!Number.isInteger(version) || version < 1) {
    return fail(c, 404, 'not_found', 'Not found.');
  }
  // Before the lookup: an outsider learns nothing about which versions exist.
  if (!(await mayReadBoard(c, version))) return fail(c, 401, 'sign_in', BOARD_PRIVATE);
  const row = await c.env.DB
    .prepare('SELECT mime, image_base64 FROM whiteboard_saves WHERE id = ?')
    .bind(version)
    .first<{ mime: string; image_base64: string }>();
  if (!row) {
    return fail(c, 404, 'not_found', 'Not found.');
  }
  return c.body(base64ToBytes(row.image_base64), 200, { 'Content-Type': row.mime });
});

app.put('/api/whiteboard', async (c) => {
  const person = await currentPerson(c);
  if (!person) return fail(c, 401, 'sign_in', 'Sign in to continue.');

  const declared = Number.parseInt(c.req.header('Content-Length') ?? '', 10);
  if (Number.isFinite(declared) && declared > BOARD_MAX_BYTES) {
    return fail(c, 400, 'too_big', 'The drawing is too big.');
  }
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  const check = inspectBoardImage(bytes);
  if (!check.ok) return fail(c, 400, check.code, check.reason);

  // Optimistic concurrency: the client names the version it edited (0 = an empty board). If someone saved in
  // between, nothing is written and the answer is 409 with the current board, so the client can reload it.
  const base = parseBaseVersion(c.req.header(BOARD_VERSION_HEADER));
  if (base === null) {
    return fail(c, 400, 'bad_version', 'The board version is not a number.');
  }
  const db = c.env.DB;
  const changed = async () => {
    const current = await db
      .prepare(`${BOARD_LIST} ORDER BY s.id DESC LIMIT 1`)
      .first<BoardRow>();
    return fail(
      c,
      409,
      'board_changed',
      'Someone saved the board while you were drawing. The newest board is loaded again.',
      { board: boardView(current) }
    );
  };

  const savedAt = nowIso();
  // The insert itself checks the version (one statement, so two saves cannot both pass); the event row
  // is only written when the insert went through.
  const insert =
    base === undefined
      ? db
          .prepare(
            `INSERT INTO whiteboard_saves (person_id, saved_at, mime, bytes, image_base64)
             VALUES (?, ?, ?, ?, ?)`
          )
          .bind(person.id, savedAt, check.mime, bytes.length, bytesToBase64(bytes))
      : db
          .prepare(
            `INSERT INTO whiteboard_saves (person_id, saved_at, mime, bytes, image_base64)
             SELECT ?, ?, ?, ?, ?
             WHERE (SELECT COALESCE(MAX(id), 0) FROM whiteboard_saves) = ?`
          )
          .bind(person.id, savedAt, check.mime, bytes.length, bytesToBase64(bytes), base);
  const results = await db.batch([
    insert,
    eventStatement(
      db,
      personEvent(c, person, {
        action: 'whiteboard_save',
        detail: { mime: check.mime, bytes: bytes.length }
      }),
      WHEN_PREVIOUS_CHANGED
    )
  ]);
  if (base !== undefined && changesOf(results[0]) === 0) return changed();
  const row = await db
    .prepare(
      `SELECT id FROM whiteboard_saves WHERE person_id = ? AND saved_at = ?
       ORDER BY id DESC LIMIT 1`
    )
    .bind(person.id, savedAt)
    .first<{ id: number }>();
  await pruneBoard(db);
  return c.json({ version: row?.id ?? null, drawn: true, by: person.name });
});

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

app.post('/api/admin/login', async (c) => {
  if (!c.env.ADMIN_CODE) {
    return fail(c, 500, 'config', 'ADMIN_CODE is not configured.');
  }
  const attempt = await openAttempt(c, 'admin', (await currentPerson(c)) !== null);
  if (attempt.locked > 0) return lockedResponse(c, attempt);
  const body = await readBody(c);
  const code = typeof body.code === 'string' ? body.code : '';
  if (code !== c.env.ADMIN_CODE) {
    await recordWrongCode(c, 'admin', attempt);
    return fail(c, 401, 'admin_code', 'That admin code is not correct.');
  }
  await attempt.right();
  await startAdminSession(c);
  await recordAdminSession(c, 'auth.admin_login');
  return c.json({ ok: true });
});

/** Ends this session on the server; body { everywhere: true } ends every admin session. */
app.post('/api/admin/logout', async (c) => {
  const everywhere = (await readBody(c)).everywhere === true;
  // Only a real admin session counts: a stray POST without one writes nothing and ends nothing.
  if (await isAdmin(c)) {
    await endAdminSession(c, everywhere);
    await recordAdminSession(c, 'auth.admin_logout');
  } else if (everywhere) {
    return fail(c, 401, 'admin_required', 'Nothing was locked: this session was already over. Enter the admin code, then lock everywhere again.');
  }
  clearAdminCookie(c);
  return c.json({ ok: true });
});

app.get('/api/admin/data', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }

  const db = c.env.DB;
  const today = todayInRome();
  const windowEnd = bookingWindow(today).end;
  const [state, devices, closedRows, extras] = await Promise.all([
    loadStateRange(db, today, windowEnd),
    db
      .prepare(
        `SELECT d.id, d.person_id, d.created_at, d.last_seen_at, p.name AS person_name,
                (SELECT n.hint FROM device_notices n WHERE n.device_id = d.id LIMIT 1) AS hint,
                EXISTS (SELECT 1 FROM device_trust t WHERE t.device_id = d.id AND t.person_id = d.person_id) AS trusted
         FROM devices d JOIN people p ON p.id = d.person_id
         WHERE p.visitor = 0
         ORDER BY d.created_at DESC`
      )
      .all<{
        id: string;
        person_id: string;
        created_at: string;
        last_seen_at: string | null;
        person_name: string;
        hint: string | null;
        trusted: number;
      }>(),
    loadClosedDayRows(db, today),
    db
      .prepare(
        `SELECT p.id, p.default_look,
                (SELECT COUNT(*) FROM bookings b WHERE b.person_id = p.id) AS booking_count
         FROM people p WHERE p.visitor = 0`
      )
      .all<{ id: string; default_look: string | null; booking_count: number }>()
  ]);

  const names = new Map(state.people.map((person) => [person.id, person.name]));
  const extraById = new Map(extras.results.map((row) => [row.id, row]));
  const closedEnd = addDays(today, CLOSED_DAYS_HORIZON);

  return c.json({
    today,
    windowEnd,
    // bookingCount is all-time: a character can only be removed when it is 0.
    people: state.people.map((person) => ({
      ...person,
      defaultLook: extraById.get(person.id)?.default_look ?? null,
      bookingCount: extraById.get(person.id)?.booking_count ?? 0
    })),
    devices: devices.results.map((row) => ({
      id: row.id,
      personId: row.person_id,
      personName: row.person_name,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
      device: row.hint, // null for sign-ins from before the notices
      trusted: row.trusted === 1 // may confirm and sign out this person's other devices
    })),
    bookings: stateWithNames(state),
    releases: awayViews(state).map((range) => ({
      ...range,
      personName: names.get(range.personId) ?? ''
    })),
    closedDays: closedDaysInRange(today, closedEnd, closedRows),
    hiddenHolidays: hiddenHolidays(today, closedEnd, closedRows)
  });
});

app.patch('/api/admin/people/:id', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }

  const db = c.env.DB;
  const person = await db
    .prepare(
      'SELECT id, name, name_key, fixed_seat, created_at, color FROM people WHERE id = ?'
    )
    .bind(c.req.param('id'))
    .first<PersonRow>();
  if (!person) return fail(c, 404, 'not_found', 'Person not found.');

  const body = await readBody(c);
  const today = todayInRome();
  const windowEnd = bookingWindow(today).end;
  const statements = [];
  let nextName = person.name;
  let nextSeat = person.fixed_seat;

  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const result = validateName(
      typeof body.name === 'string' ? body.name : ''
    );
    if (!result.ok) return fail(c, 400, result.code, result.reason);
    if (result.key !== person.name_key) {
      const clash = await db
        .prepare('SELECT id FROM people WHERE name_key = ? AND id <> ?')
        .bind(result.key, person.id)
        .first<{ id: string }>();
      if (clash) {
        return fail(c, 409, 'name_exists', 'That name is already used by someone else.');
      }
      statements.push(
        db
          .prepare('UPDATE people SET name = ?, name_key = ? WHERE id = ?')
          .bind(result.name, result.key, person.id),
        eventStatement(
          db,
          adminEvent(
            c,
            {
              action: 'admin_rename',
              detail: { before: { name: person.name }, after: { name: result.name } }
            },
            { id: person.id, name: result.name }
          )
        )
      );
      nextName = result.name;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'fixedSeat')) {
    const raw = body.fixedSeat;
    let seat: number | null;
    if (raw === null) {
      seat = null;
    } else if (typeof raw === 'number' && isSeatNumber(raw)) {
      seat = raw;
    } else {
      return fail(c, 400, 'seat', 'Seat numbers are 1 to 10, or null.');
    }

    if (seat !== person.fixed_seat) {
      if (seat !== null) {
        const owner = await db
          .prepare(
            'SELECT id, name FROM people WHERE fixed_seat = ? AND id <> ?'
          )
          .bind(seat, person.id)
          .first<{ id: string; name: string }>();
        if (owner) {
          return fail(
            c,
            409,
            'seat_owned',
            `Seat ${seat} is already the fixed seat of ${owner.name}.`
          );
        }
        const upcoming = await db
          .prepare(
            `SELECT COUNT(*) AS count FROM bookings
             WHERE seat = ? AND date >= ? AND date <= ? AND person_id <> ?`
          )
          .bind(seat, today, windowEnd, person.id)
          .first<{ count: number }>();
        if (upcoming && upcoming.count > 0) {
          return fail(
            c,
            409,
            'seat_booked',
            `Seat ${seat} has ${upcoming.count} upcoming booking(s) by other people. Cancel them first.`
          );
        }
      }
      statements.push(
        db
          .prepare('UPDATE people SET fixed_seat = ? WHERE id = ?')
          .bind(seat, person.id),
        eventStatement(
          db,
          adminEvent(
            c,
            {
              action: 'admin_fixed_seat',
              seat,
              detail: { before: { fixedSeat: person.fixed_seat }, after: { fixedSeat: seat } }
            },
            { id: person.id, name: nextName }
          )
        )
      );
      nextSeat = seat;
    }
  }

  let nextColor = person.color ?? null;
  if (Object.prototype.hasOwnProperty.call(body, 'color')) {
    const raw = body.color;
    if (raw !== null && !isColorSlot(raw)) {
      return fail(c, 400, 'color', 'Colours are 0 to 10, or null for the automatic one.');
    }
    if (raw !== nextColor) {
      statements.push(
        db.prepare('UPDATE people SET color = ? WHERE id = ?').bind(raw, person.id),
        eventStatement(
          db,
          adminEvent(
            c,
            {
              action: 'admin_color',
              detail: { before: { color: nextColor }, after: { color: raw } }
            },
            { id: person.id, name: nextName }
          )
        )
      );
      nextColor = raw;
    }
  }

  if (statements.length > 0) {
    await db.batch(statements);
  }

  return c.json({
    person: { id: person.id, name: nextName, fixedSeat: nextSeat, color: nextColor }
  });
});

app.get('/api/admin/whiteboard', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }
  const result = await c.env.DB
    .prepare(`${BOARD_LIST} ORDER BY s.id DESC`)
    .all<BoardRow>();
  return c.json({
    saves: result.results.map((row) => ({
      id: row.id,
      savedAt: row.saved_at,
      by: row.person_name,
      bytes: row.bytes,
      restoredFrom: row.restored_from
    }))
  });
});

// Restoring copies an old save to the top, so the history stays a clean log.
app.post('/api/admin/whiteboard/:id/restore', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }
  const id = Number.parseInt(c.req.param('id'), 10);
  if (!Number.isInteger(id) || id < 1) {
    return fail(c, 404, 'not_found', 'Save not found.');
  }
  const db = c.env.DB;
  const source = await db
    .prepare('SELECT id, person_id, mime, bytes, image_base64 FROM whiteboard_saves WHERE id = ?')
    .bind(id)
    .first<{
      id: number;
      person_id: string | null;
      mime: string;
      bytes: number;
      image_base64: string;
    }>();
  if (!source) return fail(c, 404, 'not_found', 'Save not found.');

  const savedAt = nowIso();
  await db.batch([
    db
      .prepare(
        `INSERT INTO whiteboard_saves
           (person_id, saved_at, mime, bytes, image_base64, restored_from)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(source.person_id, savedAt, source.mime, source.bytes, source.image_base64, source.id),
    eventStatement(
      db,
      adminEvent(c, {
        action: 'admin_whiteboard_restore',
        detail: { restoredFrom: source.id, drawnBy: source.person_id, bytes: source.bytes }
      })
    )
  ]);
  const row = await db
    .prepare(
      `SELECT id FROM whiteboard_saves WHERE saved_at = ? AND restored_from = ?
       ORDER BY id DESC LIMIT 1`
    )
    .bind(savedAt, source.id)
    .first<{ id: number }>();
  await pruneBoard(db);
  return c.json({ ok: true, version: row?.id ?? null });
});

app.post('/api/admin/merge', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }

  const db = c.env.DB;
  const body = await readBody(c);
  const fromId = typeof body.fromId === 'string' ? body.fromId : '';
  const toId = typeof body.toId === 'string' ? body.toId : '';
  if (!fromId || !toId || fromId === toId) {
    return fail(c, 400, 'merge', 'Choose two different people to merge.');
  }

  const [from, to] = await Promise.all([
    db
      .prepare(
        'SELECT id, name, name_key, fixed_seat, created_at FROM people WHERE id = ?'
      )
      .bind(fromId)
      .first<PersonRow>(),
    db
      .prepare(
        'SELECT id, name, name_key, fixed_seat, created_at FROM people WHERE id = ?'
      )
      .bind(toId)
      .first<PersonRow>()
  ]);
  if (!from || !to) return fail(c, 404, 'not_found', 'Person not found.');

  const bookingSelect = `SELECT id, person_id, date, seat, start_hour, end_hour,
                                is_guest, guest_name, created_at
                         FROM bookings WHERE person_id = ?`;
  const [fromBookingRows, toBookingRows, fromReleaseRows, toReleaseRows] =
    await Promise.all([
      db.prepare(bookingSelect).bind(from.id).all<BookingRow>(),
      db.prepare(bookingSelect).bind(to.id).all<BookingRow>(),
      db
        .prepare('SELECT person_id, date, hour, created_at FROM releases WHERE person_id = ?')
        .bind(from.id)
        .all<ReleaseRow>(),
      db
        .prepare('SELECT person_id, date, hour, created_at FROM releases WHERE person_id = ?')
        .bind(to.id)
        .all<ReleaseRow>()
    ]);

  const toBookings = toBookingRows.results.map(toBooking);
  const toAway = new Map<string, Set<number>>();
  for (const release of toReleaseRows.results) {
    const key = release.date;
    const hours = toAway.get(key) ?? new Set<number>();
    hours.add(release.hour);
    toAway.set(key, hours);
  }

  const statements = [];
  let movedBookings = 0;
  let cancelledBookings = 0;
  let fixedSeatMoved: number | null = null;
  for (const row of fromBookingRows.results) {
    const booking = toBooking(row);
    const targetOwn = toBookings.filter(
      (entry) => !entry.isGuest && entry.date === booking.date
    );
    const overlapsOwn =
      !booking.isGuest &&
      targetOwn.some(
        (entry) =>
          entry.startHour < booking.endHour && booking.startHour < entry.endHour
      );
    let fixedConflict = false;
    if (!booking.isGuest && to.fixed_seat != null) {
      const released = toAway.get(booking.date) ?? new Set<number>();
      fixedConflict = hoursInRange(booking.startHour, booking.endHour).some(
        (hour) => !released.has(hour)
      );
    }
    let guestConflict = false;
    if (booking.isGuest) {
      for (const hour of hoursInRange(booking.startHour, booking.endHour)) {
        const seats = new Set(
          toBookings
            .filter(
              (entry) =>
                entry.isGuest &&
                entry.date === booking.date &&
                entry.startHour <= hour &&
                entry.endHour > hour
            )
            .map((entry) => entry.seat)
        );
        if (seats.size >= 2) {
          guestConflict = true;
          break;
        }
      }
    }

    if (overlapsOwn || fixedConflict || guestConflict) {
      cancelledBookings += 1;
      statements.push(
        db.prepare('DELETE FROM bookings WHERE id = ?').bind(booking.id),
        eventStatement(
          db,
          adminEvent(
            c,
            {
              action: 'admin_cancel',
              date: booking.date,
              seat: booking.seat,
              startHour: booking.startHour,
              endHour: booking.endHour,
              guest: booking.isGuest ? booking.guestName ?? 'guest' : null,
              bookingId: booking.id,
              detail: {
                reason: 'merge',
                mergedInto: { id: to.id, name: to.name },
                before: { seat: booking.seat, startHour: booking.startHour, endHour: booking.endHour },
                after: null
              }
            },
            { id: from.id, name: from.name }
          )
        )
      );
    } else {
      statements.push(
        db
          .prepare('UPDATE bookings SET person_id = ? WHERE id = ?')
          .bind(to.id, booking.id)
      );
      toBookings.push({ ...booking, personId: to.id });
      movedBookings += 1;
    }
  }

  for (const release of fromReleaseRows.results) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO releases (person_id, date, hour, created_at)
           VALUES (?, ?, ?, ?)`
        )
        .bind(to.id, release.date, release.hour, release.created_at)
    );
  }
  statements.push(
    db.prepare('DELETE FROM releases WHERE person_id = ?').bind(from.id),
    ...mergeNoticeStatements(db, from.id, to.id), // before the devices move and the person is deleted
    db.prepare('UPDATE devices SET person_id = ? WHERE person_id = ?').bind(to.id, from.id)
  );

  if (to.fixed_seat == null && from.fixed_seat != null) {
    const owner = await db
      .prepare('SELECT id FROM people WHERE fixed_seat = ? AND id NOT IN (?, ?)')
      .bind(from.fixed_seat, from.id, to.id)
      .first<{ id: string }>();
    if (!owner) {
      fixedSeatMoved = from.fixed_seat;
      statements.push(
        db
          .prepare('UPDATE people SET fixed_seat = ? WHERE id = ?')
          .bind(from.fixed_seat, to.id)
      );
    }
  }

  statements.push(
    db.prepare('DELETE FROM people WHERE id = ?').bind(from.id),
    eventStatement(
      db,
      adminEvent(
        c,
        {
          action: 'admin_merge',
          detail: {
            from: { id: from.id, name: from.name, fixedSeat: from.fixed_seat },
            into: { id: to.id, name: to.name, fixedSeat: to.fixed_seat },
            movedBookings,
            cancelledBookings,
            awayHoursMoved: fromReleaseRows.results.length,
            fixedSeatMoved
          }
        },
        { id: to.id, name: to.name }
      )
    )
  );

  await db.batch(statements);
  await movePresence(db, from.id, to.id); // laptops follow the merge (docs/presence.md), best effort
  return c.json({ ok: true });
});

app.delete('/api/admin/bookings/:id', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }

  const db = c.env.DB;
  const booking = await db
    .prepare(
      `SELECT id, person_id, date, seat, start_hour, end_hour, is_guest,
              guest_name, created_at
       FROM bookings WHERE id = ?`
    )
    .bind(c.req.param('id'))
    .first<BookingRow>();
  if (!booking) return fail(c, 404, 'not_found', 'Booking not found.');

  await db.batch([
    eventStatement(
      db,
      adminEvent(
        c,
        {
          action: 'admin_cancel',
          date: booking.date,
          seat: booking.seat,
          startHour: booking.start_hour,
          endHour: booking.end_hour,
          guest: booking.is_guest === 1 ? booking.guest_name ?? 'guest' : null,
          bookingId: booking.id,
          detail: {
            reason: 'admin',
            before: { seat: booking.seat, startHour: booking.start_hour, endHour: booking.end_hour },
            after: null
          }
        },
        { id: booking.person_id }
      ),
      whenBookingExists(booking.id)
    ),
    db.prepare('DELETE FROM bookings WHERE id = ?').bind(booking.id)
  ]);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Admin: closed days (holidays and closures)
// ---------------------------------------------------------------------------

app.post('/api/admin/closed-days', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }
  const db = c.env.DB;
  const body = await readBody(c);
  const date = typeof body.date === 'string' ? body.date : '';
  if (!parseDate(date)) {
    return fail(c, 400, 'invalid-date', 'Choose a valid date.');
  }
  const label = parseClosedLabel(body.label);
  if (label === null) {
    return fail(
      c,
      400,
      'label',
      `The label can be at most ${CLOSED_LABEL_MAX} characters, without control characters.`
    );
  }

  const currentRows = await db
    .prepare('SELECT date, label, source FROM closed_days WHERE date = ?')
    .bind(date)
    .all<ClosedDayRow>();
  const was = closedDaysInRange(date, date, currentRows.results)[0] ?? null;

  // One row per date: an 'open' override is replaced, a label is updated.
  await db.batch([
    db
      .prepare(
        `INSERT INTO closed_days (date, label, source) VALUES (?, ?, 'admin')
         ON CONFLICT (date) DO UPDATE SET label = excluded.label, source = 'admin'`
      )
      .bind(date, label),
    eventStatement(
      db,
      adminEvent(c, {
        action: 'admin_closed_add',
        date,
        detail: {
          before: was ? { closed: true, label: was.label, source: was.source } : { closed: false },
          after: { closed: true, label, source: 'admin' }
        }
      })
    )
  ]);
  const existing = await db
    .prepare('SELECT COUNT(*) AS count FROM bookings WHERE date = ?')
    .bind(date)
    .first<{ count: number }>();
  return c.json({
    ok: true,
    closed: { date, label, source: 'admin' },
    existingBookings: existing?.count ?? 0
  });
});

app.delete('/api/admin/closed-days/:date', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }
  const db = c.env.DB;
  const date = c.req.param('date');
  if (!parseDate(date)) {
    return fail(c, 400, 'invalid-date', 'Choose a valid date.');
  }
  const rows = await db
    .prepare('SELECT date, label, source FROM closed_days WHERE date = ?')
    .bind(date)
    .all<ClosedDayRow>();
  const closed = closedDaysInRange(date, date, rows.results)[0];
  if (!closed) {
    return fail(c, 404, 'not_found', 'The office is not closed on that day.');
  }

  // A built-in holiday cannot be deleted, it is hidden with an override.
  const statements = nationalHolidayOn(date)
    ? [
        db
          .prepare(
            `INSERT INTO closed_days (date, label, source) VALUES (?, ?, 'open')
             ON CONFLICT (date) DO UPDATE SET label = excluded.label, source = 'open'`
          )
          .bind(date, closed.label)
      ]
    : [db.prepare('DELETE FROM closed_days WHERE date = ?').bind(date)];
  statements.push(
    eventStatement(
      db,
      adminEvent(c, {
        action: 'admin_closed_remove',
        date,
        detail: {
          before: { closed: true, label: closed.label, source: closed.source },
          after: { closed: false }
        }
      })
    )
  );
  await db.batch(statements);
  return c.json({ ok: true });
});

app.post('/api/admin/closed-days/:date/restore', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }
  const db = c.env.DB;
  const date = c.req.param('date');
  const holiday = parseDate(date) ? nationalHolidayOn(date) : undefined;
  if (!holiday) {
    return fail(c, 404, 'not_found', 'That day is not a built-in holiday.');
  }
  await db.batch([
    db
      .prepare("DELETE FROM closed_days WHERE date = ? AND source = 'open'")
      .bind(date),
    eventStatement(
      db,
      adminEvent(c, {
        action: 'admin_closed_restore',
        date,
        detail: {
          before: { closed: false, label: holiday.label, source: 'national' },
          after: { closed: true, label: holiday.label, source: 'national' }
        }
      })
    )
  ]);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Admin: demo data (rows flagged demo = 1, so "clear" can never touch real data)
// ---------------------------------------------------------------------------

const DEMO_BATCH = 40;

app.post('/api/admin/demo/seed', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }
  const db = c.env.DB;
  const body = await readBody(c);
  const now = new Date();
  const today = todayInRome(now);
  const nowHour = hourInRome(now);
  const requested = typeof body.until === 'string' ? body.until : DEMO_UNTIL;
  const until = parseDate(requested) ? requested : DEMO_UNTIL;
  const windowEnd = bookingWindow(today).end;
  const last = until < windowEnd ? until : windowEnd;

  // Start from a clean demo: seeding twice never piles up.
  await db.batch([
    db.prepare('DELETE FROM bookings WHERE demo = 1'),
    db.prepare('DELETE FROM releases WHERE demo = 1')
  ]);

  // The roster must exist as people. Missing names are added the same way the
  // migration adds the fixed owners (no device yet; they link on first sign-in).
  const known = await db
    .prepare('SELECT id, name, name_key, fixed_seat, created_at FROM people WHERE visitor = 0')
    .all<PersonRow>();
  const missing = missingRosterNames(known.results.map(toPerson));
  if (missing.length > 0) {
    const created = nowIso();
    await db.batch(
      missing.map((name) =>
        db
          .prepare(
            `INSERT OR IGNORE INTO people (id, name, name_key, fixed_seat, created_at)
             VALUES (?, ?, ?, NULL, ?)`
          )
          .bind(newId('p'), name, name.toLowerCase(), created)
      )
    );
  }

  const state = await loadStateRange(db, today, last);
  const plan = planDemoSeed(state, { today, nowHour, until: last, random: Math.random });

  const createdAt = nowIso();
  const statements: D1PreparedStatement[] = [
    ...plan.bookings.map((entry) =>
      db
        .prepare(
          `INSERT INTO bookings
             (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at, demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        )
        .bind(
          newId('b'),
          entry.personId,
          entry.date,
          entry.seat,
          entry.startHour,
          entry.endHour,
          entry.isGuest ? 1 : 0,
          entry.guestName,
          createdAt
        )
    ),
    ...plan.away.map((entry) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO releases (person_id, date, hour, created_at, demo)
           VALUES (?, ?, ?, ?, 1)`
        )
        .bind(entry.personId, entry.date, entry.hour, createdAt)
    )
  ];
  // The log row goes last, in the final batch: it is what bumps /api/version.
  statements.push(
    eventStatement(
      db,
      adminEvent(c, {
        action: 'admin_demo_seed',
        detail: {
          bookings: plan.bookings.length,
          awayHours: plan.away.length,
          until: last,
          addedPeople: missing
        }
      })
    )
  );
  for (let index = 0; index < statements.length; index += DEMO_BATCH) {
    await db.batch(statements.slice(index, index + DEMO_BATCH));
  }

  return c.json({
    ok: true,
    bookings: plan.bookings.length,
    awayHours: plan.away.length,
    days: plan.days.length,
    until: last,
    addedPeople: missing
  });
});

app.post('/api/admin/demo/clear', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }
  const db = c.env.DB;
  const [bookingCount, awayCount] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE demo = 1').first<{ n: number }>(),
    db.prepare('SELECT COUNT(*) AS n FROM releases WHERE demo = 1').first<{ n: number }>()
  ]);
  const results = await db.batch([
    db.prepare('DELETE FROM bookings WHERE demo = 1'),
    db.prepare('DELETE FROM releases WHERE demo = 1'),
    // Counted just before, in the same request; the log row is part of the delete batch.
    eventStatement(
      db,
      adminEvent(c, {
        action: 'admin_demo_clear',
        detail: { bookings: bookingCount?.n ?? 0, awayHours: awayCount?.n ?? 0 }
      })
    )
  ]);
  const bookings = changesOf(results[0]);
  const awayHours = changesOf(results[1]);
  return c.json({ ok: true, bookings, awayHours });
});

app.delete('/api/admin/devices/:id', async (c) => {
  if (!(await isAdmin(c))) {
    return fail(c, 401, 'admin_required', 'Enter the admin code.');
  }

  const db = c.env.DB;
  const device = await db
    .prepare('SELECT id, token_hash, person_id, created_at, last_seen_at FROM devices WHERE id = ?')
    .bind(c.req.param('id'))
    .first<DeviceRow>();
  if (!device) return fail(c, 404, 'not_found', 'Device not found.');

  await db.batch([
    eventStatement(
      db,
      adminEvent(
        c,
        {
          action: 'admin_unlink_device',
          detail: {
            deviceId: device.id,
            linkedAt: device.created_at,
            lastSeenAt: device.last_seen_at
          }
        },
        { id: device.person_id }
      ),
      { sql: 'EXISTS (SELECT 1 FROM devices WHERE id = ?)', params: [device.id] }
    ),
    ...forgetDeviceStatements(db, device.id),
    db.prepare('DELETE FROM devices WHERE id = ?').bind(device.id)
  ]);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Unknown API routes and static assets
// ---------------------------------------------------------------------------

registerHistoryRoutes(app, { isAdmin });

registerFighter(app, { currentPerson, isAdmin });

registerLooks(app, { currentPerson, isAdmin, index: LOOKS_INDEX, defaults: LOOKS_DEFAULTS });

// Admin: book, edit, cancel and away hours on behalf of anyone (own file: worker/admin-bookings.ts).
registerAdminBookings(app, { isAdmin });

app.all('/api/*', (c) => fail(c, 404, 'not_found', 'Not found.'));

app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

app.onError((error, c) => {
  console.error(error);
  return fail(c, 500, 'server_error', 'Something went wrong.');
});

export default app;
