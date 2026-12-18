/**
 * Admin: book, edit and cancel seats, and set or clear away hours, on behalf of any person.
 *
 * Every rule comes from rules.ts (canBook, planWeekBooking, canMarkAway, planWeekAway, planUndoAway), the same
 * functions the normal booking routes use, and the same atomic insert (insertBookingStatement) guards the write.
 * There is no admin override: a conflict is shown, never forced.
 *
 *   POST   /api/admin/bookings               one day   { personId, date, seat, startHour, endHour, guest?, guestName?, dryRun? }
 *   POST   /api/admin/bookings/week          a week    { personId, start, seat, startHour, endHour, guest?, guestName?, dryRun? }
 *   PATCH  /api/admin/bookings/:id           edit      { seat, startHour, endHour, dryRun? }  (same day, same person)
 *   POST   /api/admin/bookings/cancel-week   cancel    { personId, start, dryRun? }  (every booking of that person that week)
 *   POST   /api/admin/away                   one day   { personId, date, startHour, endHour, away, dryRun? }
 *   POST   /api/admin/away/week              a week    { personId, start, startHour, endHour, away, dryRun? }
 *
 * dryRun: true answers { dryRun, days: [{ date, ok, code?, reason? }] } and writes nothing, so the admin page can show
 * every conflict before saving. Without it a week is written in ONE batch together with its history rows and a
 * tripwire statement: if a race makes any day fail between the check and the write, the whole batch rolls back (no
 * half week, no orphan history rows) and the answer is 409. Days the rules already refuse (closed day, seat taken,
 * past) are skipped and reported, exactly like the normal "whole week" button.
 *
 * Every write logs with actor 'admin' and the affected person as the subject, so the history says "by admin".
 */
import type { Context, Hono } from 'hono';
import type { Bindings, D1Database, D1PreparedStatement } from './env';
import {
  ACTOR_ADMIN,
  changesOf,
  deviceHint,
  eventStatement,
  insertBookingStatement,
  isUniqueError,
  loadStateRange,
  newId,
  nowIso,
  toBooking,
  WHEN_PREVIOUS_CHANGED,
  whenBookingExists,
  type BookingRow,
  type EventInput
} from './db';
import {
  addDays,
  bookableWeeks,
  canBook,
  canMarkAway,
  DAY_END_HOUR,
  DAY_START_HOUR,
  findPerson,
  formatHour,
  formatHourRange,
  hourInRome,
  hoursInRange,
  isSeatNumber,
  isValidHourRange,
  isVisitorName,
  overlappingSeatBooking,
  planUndoAway,
  planWeekAway,
  planWeekBooking,
  startOfWeek,
  todayInRome,
  weekdaysOfWeek,
  type Booking,
  type HourRange,
  type Person,
  type RoomState,
  type RuleCode,
  type WeekPlan
} from './rules';

type AppContext = Context<{ Bindings: Bindings }>;
type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 500;

export interface AdminBookingDeps {
  isAdmin: (c: AppContext) => Promise<boolean>;
}

/** One day of a preview or of a write: allowed or not, and why. */
export interface DayVerdict {
  date: string;
  ok: boolean;
  code?: RuleCode | string;
  reason?: string;
  /** Away clearing: what would be cleared and what stays (booked). */
  remove?: HourRange[];
  keep?: HourRange[];
}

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
    return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const numeric = (value: unknown): number => (typeof value === 'number' ? value : Number.NaN);

function adminOnly(c: AppContext) {
  return fail(c, 401, 'admin_required', 'Enter the admin code.');
}

/** A log row for something the admin did to this person's bookings or away hours. */
function adminLog(c: AppContext, subject: Pick<Person, 'id' | 'name'>, fields: Omit<EventInput, 'personId' | 'actor' | 'personName' | 'device'>): EventInput {
  return {
    ...fields,
    personId: subject.id,
    actor: ACTOR_ADMIN,
    personName: subject.name,
    device: deviceHint(c.req.header('user-agent'))
  };
}

/**
 * A statement that aborts the whole batch (so D1 rolls everything back) unless all these bookings exist.
 * abs() of the smallest integer is an "integer overflow" error in SQLite: the only way a plain statement can fail on purpose.
 */
function everyBookingExists(db: D1Database, ids: string[]): D1PreparedStatement {
  const marks = ids.map(() => '?').join(', ');
  return db
    .prepare(
      `SELECT CASE WHEN (SELECT COUNT(*) FROM bookings WHERE id IN (${marks})) = ?
                   THEN 1 ELSE abs(-9223372036854775808) END AS ok`
    )
    .bind(...ids, ids.length);
}

function isTripwire(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /integer overflow/i.test(message);
}

/** The verdict of every weekday of a plan, in date order. */
function verdictsOf(plan: WeekPlan): DayVerdict[] {
  return [
    ...plan.dates.map((date): DayVerdict => ({ date, ok: true })),
    ...plan.skipped.map((entry): DayVerdict => ({ date: entry.date, ok: false, code: entry.code, reason: entry.reason }))
  ].sort((a, b) => a.date.localeCompare(b.date));
}

/** "Seat is taken": say by whom, so the admin can fix the conflict. */
function explainTaken(
  state: RoomState,
  verdict: DayVerdict,
  seat: number,
  startHour: number,
  endHour: number
): DayVerdict {
  if (verdict.ok || verdict.code !== 'taken') return verdict;
  const blocker = overlappingSeatBooking(state, verdict.date, seat, startHour, endHour);
  if (!blocker) return verdict;
  const holder = findPerson(state, blocker.personId)?.name ?? 'someone';
  const who = blocker.isGuest ? `a guest of ${holder}` : holder;
  return {
    ...verdict,
    reason: `Seat ${seat} is booked by ${who}, ${formatHourRange(blocker.startHour, blocker.endHour)}.`
  };
}

/** The day, or the Monday of the week, from the body; a Response when it is not allowed. */
function weekStartOf(c: AppContext, body: Record<string, unknown>, today: string): string | Response {
  const start = text(body.start);
  if (!bookableWeeks(today).includes(start) || startOfWeek(start) !== start) {
    return fail(c, 400, 'invalid_week', 'That week is not in the booking window.');
  }
  return start;
}

function hoursProblem(c: AppContext, startHour: number, endHour: number): Response | null {
  if (!Number.isFinite(startHour) || !Number.isFinite(endHour)) {
    return fail(c, 400, 'hours', 'Choose a start and end hour.');
  }
  if (!isValidHourRange(startHour, endHour)) {
    return fail(
      c,
      400,
      'hours',
      `Choose hours between ${formatHour(DAY_START_HOUR)} and ${formatHour(DAY_END_HOUR)}.`
    );
  }
  return null;
}

function raceMessage(): string {
  return 'Something changed while saving. Nothing was saved. Check the conflicts and try again.';
}

export function registerAdminBookings(app: Hono<{ Bindings: Bindings }>, deps: AdminBookingDeps): void {
  // ---------------------------------------------------------------------------------------------- book

  async function book(c: AppContext, mode: 'day' | 'week'): Promise<Response> {
    if (!(await deps.isAdmin(c))) return adminOnly(c);
    const body = await readBody(c);
    const personId = text(body.personId);
    const seat = numeric(body.seat);
    const startHour = numeric(body.startHour);
    const endHour = numeric(body.endHour);
    const guest = body.guest === true;
    const guestName = guest && typeof body.guestName === 'string' ? body.guestName : null;
    const dryRun = body.dryRun === true;
    const db = c.env.DB;
    const now = new Date();
    const today = todayInRome(now);
    const nowHour = hourInRome(now);

    if (guestName !== null && isVisitorName(guestName)) {
      return fail(c, 403, 'visitor', 'Visitors do not book seats.');
    }
    if (!isSeatNumber(seat)) return fail(c, 400, 'seat', 'Seat numbers are 1 to 10.');
    const badHours = hoursProblem(c, startHour, endHour);
    if (badHours) return badHours;

    let from: string;
    let to: string;
    let start = '';
    if (mode === 'week') {
      const checked = weekStartOf(c, body, today);
      if (typeof checked !== 'string') return checked;
      start = checked;
      from = start;
      to = addDays(start, 4);
    } else {
      from = to = text(body.date);
    }

    const state = await loadStateRange(db, from, to);
    const person = findPerson(state, personId);
    if (!person) return fail(c, 404, 'not_found', 'Person not found.');
    const options = { nowHour, guest, guestName };

    let plan: WeekPlan;
    if (mode === 'week') {
      plan = planWeekBooking(state, person.id, seat, startHour, endHour, start, today, options);
    } else {
      const check = canBook(state, person.id, from, seat, startHour, endHour, today, options);
      plan = check.ok
        ? { dates: [from], skipped: [] }
        : { dates: [], skipped: [{ date: from, code: check.code, reason: check.reason }] };
    }
    const days = verdictsOf(plan).map((verdict) => explainTaken(state, verdict, seat, startHour, endHour));

    if (dryRun) return c.json({ dryRun: true, days });
    if (plan.dates.length === 0) {
      if (mode === 'day') {
        const only = days[0];
        return fail(c, 400, String(only?.code ?? 'rule'), only?.reason ?? 'That booking is not allowed.', { days });
      }
      return fail(c, 400, 'nothing_to_book', 'There is no free day to book this seat this week.', { days });
    }

    const createdAt = nowIso();
    const ids = plan.dates.map(() => newId('b'));
    const statements: D1PreparedStatement[] = [
      ...plan.dates.map((date, index) =>
        insertBookingStatement(db, {
          id: ids[index],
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
      ...plan.dates.map((date, index) =>
        eventStatement(
          db,
          adminLog(c, person, {
            action: 'book',
            date,
            seat,
            startHour,
            endHour,
            guest: guest ? guestName ?? 'guest' : null,
            bookingId: ids[index],
            detail: {
              by: 'admin',
              mode: mode === 'week' ? 'week' : 'single',
              ...(mode === 'week' ? { weekStart: start } : {}),
              after: { seat, startHour, endHour }
            }
          }),
          whenBookingExists(ids[index])
        )
      ),
      everyBookingExists(db, ids)
    ];
    try {
      await db.batch(statements);
    } catch (error) {
      if (isUniqueError(error) || isTripwire(error)) {
        return fail(c, 409, 'taken', raceMessage(), { days });
      }
      throw error;
    }
    return c.json({
      booked: plan.dates,
      skipped: days.filter((day) => !day.ok),
      bookings: plan.dates.map((date, index) => ({ id: ids[index], date }))
    });
  }

  app.post('/api/admin/bookings', (c) => book(c, 'day'));
  app.post('/api/admin/bookings/week', (c) => book(c, 'week'));

  // ---------------------------------------------------------------------------------------------- edit

  app.patch('/api/admin/bookings/:id', async (c) => {
    if (!(await deps.isAdmin(c))) return adminOnly(c);
    const db = c.env.DB;
    const row = await db
      .prepare(
        `SELECT id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at
         FROM bookings WHERE id = ?`
      )
      .bind(c.req.param('id'))
      .first<BookingRow>();
    if (!row) return fail(c, 404, 'not_found', 'Booking not found.');

    const body = await readBody(c);
    const seat = numeric(body.seat);
    const startHour = numeric(body.startHour);
    const endHour = numeric(body.endHour);
    const dryRun = body.dryRun === true;
    const now = new Date();
    const today = todayInRome(now);
    const nowHour = hourInRome(now);
    if (!isSeatNumber(seat)) return fail(c, 400, 'seat', 'Seat numbers are 1 to 10.');
    const badHours = hoursProblem(c, startHour, endHour);
    if (badHours) return badHours;

    const old: Booking = toBooking(row);
    if (old.seat === seat && old.startHour === startHour && old.endHour === endHour) {
      return fail(c, 400, 'unchanged', 'Nothing to change: same seat and hours.');
    }

    const state = await loadStateRange(db, old.date, old.date);
    const person = findPerson(state, old.personId);
    if (!person) return fail(c, 404, 'not_found', 'Person not found.');
    // Checked as if the old booking were already gone: the same hours of the same seat stay available to it.
    const rest: RoomState = { ...state, bookings: state.bookings.filter((entry) => entry.id !== old.id) };
    const check = canBook(rest, person.id, old.date, seat, startHour, endHour, today, {
      nowHour,
      guest: old.isGuest,
      guestName: old.guestName
    });
    const verdict = explainTaken(
      rest,
      check.ok ? { date: old.date, ok: true } : { date: old.date, ok: false, code: check.code, reason: check.reason },
      seat,
      startHour,
      endHour
    );
    if (dryRun) return c.json({ dryRun: true, days: [verdict] });
    if (!verdict.ok) {
      return fail(c, 400, String(verdict.code), verdict.reason ?? 'That change is not allowed.', { days: [verdict] });
    }

    const id = newId('b');
    try {
      await db.batch([
        db.prepare('DELETE FROM bookings WHERE id = ?').bind(old.id),
        insertBookingStatement(db, {
          id,
          personId: old.personId,
          date: old.date,
          seat,
          startHour,
          endHour,
          isGuest: old.isGuest,
          guestName: old.guestName,
          createdAt: nowIso()
        }),
        eventStatement(
          db,
          adminLog(c, person, {
            action: 'move',
            date: old.date,
            seat,
            startHour,
            endHour,
            guest: old.isGuest ? old.guestName ?? 'guest' : null,
            bookingId: id,
            detail: {
              by: 'admin',
              before: { seat: old.seat, startHour: old.startHour, endHour: old.endHour, bookingId: old.id },
              after: { seat, startHour, endHour }
            }
          }),
          whenBookingExists(id)
        ),
        // The old booking comes back with the rollback if the new one could not go in.
        everyBookingExists(db, [id])
      ]);
    } catch (error) {
      if (isUniqueError(error) || isTripwire(error)) {
        return fail(c, 409, 'taken', `${raceMessage()} The old booking was kept.`);
      }
      throw error;
    }
    return c.json({ booking: { id, personId: old.personId, date: old.date, seat, startHour, endHour } });
  });

  // ---------------------------------------------------------------------------------------------- cancel a week

  app.post('/api/admin/bookings/cancel-week', async (c) => {
    if (!(await deps.isAdmin(c))) return adminOnly(c);
    const body = await readBody(c);
    const personId = text(body.personId);
    const dryRun = body.dryRun === true;
    const db = c.env.DB;
    const today = todayInRome();
    const checked = weekStartOf(c, body, today);
    if (typeof checked !== 'string') return checked;
    const start = checked;

    const state = await loadStateRange(db, start, addDays(start, 4));
    const person = findPerson(state, personId);
    if (!person) return fail(c, 404, 'not_found', 'Person not found.');
    // Past days stay as they were: the history is not rewritten.
    const mine = state.bookings
      .filter((booking) => booking.personId === person.id && booking.date >= today)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startHour - b.startHour);
    const days: DayVerdict[] = weekdaysOfWeek(start).map((date) =>
      mine.some((booking) => booking.date === date)
        ? { date, ok: true }
        : { date, ok: false, code: 'not-found', reason: 'No booking to cancel.' }
    );
    const listed = mine.map((booking) => ({
      id: booking.id,
      date: booking.date,
      seat: booking.seat,
      startHour: booking.startHour,
      endHour: booking.endHour,
      isGuest: booking.isGuest,
      guestName: booking.guestName
    }));
    if (dryRun) return c.json({ dryRun: true, days, bookings: listed });
    if (mine.length === 0) {
      return fail(c, 400, 'nothing_to_cancel', `${person.name} has no booking to cancel this week.`, { days });
    }

    await db.batch(
      mine.flatMap((booking) => [
        eventStatement(
          db,
          adminLog(c, person, {
            action: 'admin_cancel',
            date: booking.date,
            seat: booking.seat,
            startHour: booking.startHour,
            endHour: booking.endHour,
            guest: booking.isGuest ? booking.guestName ?? 'guest' : null,
            bookingId: booking.id,
            detail: {
              reason: 'admin',
              mode: 'week',
              weekStart: start,
              before: { seat: booking.seat, startHour: booking.startHour, endHour: booking.endHour },
              after: null
            }
          }),
          whenBookingExists(booking.id)
        ),
        db.prepare('DELETE FROM bookings WHERE id = ?').bind(booking.id)
      ])
    );
    return c.json({ cancelled: mine.map((booking) => booking.id), days });
  });

  // ---------------------------------------------------------------------------------------------- away

  async function away(c: AppContext, mode: 'day' | 'week'): Promise<Response> {
    if (!(await deps.isAdmin(c))) return adminOnly(c);
    const body = await readBody(c);
    const personId = text(body.personId);
    const startHour = numeric(body.startHour);
    const endHour = numeric(body.endHour);
    const marking = body.away !== false;
    const dryRun = body.dryRun === true;
    const db = c.env.DB;
    const now = new Date();
    const today = todayInRome(now);
    const nowHour = hourInRome(now);
    const badHours = hoursProblem(c, startHour, endHour);
    if (badHours) return badHours;

    let from: string;
    let to: string;
    let start = '';
    if (mode === 'week') {
      const checked = weekStartOf(c, body, today);
      if (typeof checked !== 'string') return checked;
      start = checked;
      from = start;
      to = addDays(start, 4);
    } else {
      from = to = text(body.date);
    }

    const state = await loadStateRange(db, from, to);
    const person = findPerson(state, personId);
    if (!person) return fail(c, 404, 'not_found', 'Person not found.');
    if (person.fixedSeat === null) {
      return fail(c, 400, 'no-fixed-seat', `${person.name} has no fixed seat, so there is nothing to mark away.`);
    }
    const dates = mode === 'week' ? weekdaysOfWeek(start) : [from];

    let days: DayVerdict[];
    if (marking) {
      const plan =
        mode === 'week'
          ? planWeekAway(state, person.id, startHour, endHour, start, today, nowHour)
          : (() => {
              const check = canMarkAway(state, person.id, from, startHour, endHour, today, nowHour);
              return check.ok
                ? { dates: [from], skipped: [] }
                : { dates: [], skipped: [{ date: from, code: check.code, reason: check.reason }] };
            })();
      days = verdictsOf(plan);
    } else {
      days = dates.map((date): DayVerdict => {
        const plan = planUndoAway(state, person.id, date, startHour, endHour, today, nowHour);
        return plan.ok
          ? { date, ok: true, remove: plan.remove, keep: plan.keep }
          : { date, ok: false, code: plan.code, reason: plan.reason };
      });
    }

    if (dryRun) return c.json({ dryRun: true, days });
    const todo = days.filter((day) => day.ok);
    if (todo.length === 0) {
      if (mode === 'day') {
        const only = days[0];
        return fail(c, 400, String(only?.code ?? 'rule'), only?.reason ?? 'That change is not allowed.', { days });
      }
      return fail(
        c,
        400,
        'nothing_to_book',
        marking ? 'There is no day to mark away this week.' : 'There are no away hours to clear this week.',
        { days }
      );
    }

    const seatOf = person.fixedSeat;
    const createdAt = nowIso();
    const statements: D1PreparedStatement[] = [];
    if (marking) {
      for (const day of todo) {
        for (const hour of hoursInRange(startHour, endHour)) {
          statements.push(
            db
              .prepare(
                `INSERT INTO releases (person_id, date, hour, created_at, demo)
                 VALUES (?, ?, ?, ?, 0)
                 ON CONFLICT (person_id, date, hour) DO UPDATE SET demo = 0`
              )
              .bind(person.id, day.date, hour, createdAt)
          );
        }
        statements.push(
          eventStatement(
            db,
            adminLog(c, person, {
              action: 'away',
              date: day.date,
              seat: seatOf,
              startHour,
              endHour,
              detail: {
                by: 'admin',
                mode: mode === 'week' ? 'week' : 'single',
                ...(mode === 'week' ? { weekStart: start } : {}),
                after: { startHour, endHour }
              }
            })
          )
        );
      }
      await db.batch(statements);
      return c.json({ dates: todo.map((day) => day.date), skipped: days.filter((day) => !day.ok) });
    }

    // Clearing: the same guarded delete as "I'm back", one history row per day that really changed.
    for (const day of todo) {
      const remove = day.remove ?? [];
      const spanStart = remove.length > 0 ? Math.min(...remove.map((range) => range.startHour)) : startHour;
      const spanEnd = remove.length > 0 ? Math.max(...remove.map((range) => range.endHour)) : endHour;
      statements.push(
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
          .bind(person.id, day.date, startHour, endHour, day.date, seatOf, person.id, day.date, seatOf),
        eventStatement(
          db,
          adminLog(c, person, {
            action: 'undo_away',
            date: day.date,
            seat: seatOf,
            startHour: spanStart,
            endHour: spanEnd,
            detail: {
              by: 'admin',
              mode: mode === 'week' ? 'week' : 'single',
              ...(mode === 'week' ? { weekStart: start } : {}),
              removed: day.remove ?? [],
              kept: day.keep ?? []
            }
          }),
          WHEN_PREVIOUS_CHANGED
        )
      );
    }
    const results = await db.batch(statements);
    const cleared = todo.filter((_, index) => changesOf(results[index * 2]) > 0).map((day) => day.date);
    if (cleared.length === 0) {
      return fail(c, 409, 'occupied', 'Those hours are booked; only free away hours can be cleared.', { days });
    }
    return c.json({ dates: cleared, skipped: days.filter((day) => !day.ok) });
  }

  app.post('/api/admin/away', (c) => away(c, 'day'));
  app.post('/api/admin/away/week', (c) => away(c, 'week'));
}
