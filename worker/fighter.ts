/**
 * "Choose your fighter" sign-in and character housekeeping.
 *
 * Routes added here (the join itself stays in index.ts next to the cookie helpers):
 *   POST   /api/characters            office code in, every character out (visitors never)
 *   PUT    /api/me/color              set or clear my own colour (slot 0..10)
 *   DELETE /api/admin/people/:id      remove a character made by mistake (no bookings only)
 *
 * Rules that matter:
 *  - The character list is behind the office code, like the join. A wrong code gets 401 and
 *    nothing else; the list never carries bookings, seats or devices.
 *  - Visitors (people.visitor = 1: De Sensi, Pontarelli) are never in the list.
 *  - A colour is a slot of the 11-hue palette (src/lib/people-colors.ts). `null` puts the
 *    automatic colour back. Two people may share a slot.
 *  - Only a character with no bookings and no fixed seat can be removed, and never a visitor.
 *    Its devices and away hours go with it; the event log keeps the name.
 */

import type { Context, Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { ACTOR_ADMIN, deviceHint, eventStatement, isVisitorRow, type PersonRow } from './db';
import type { Bindings } from './env';
import { lockedResponse, openAttempt } from './attempt-limit';
import { recordWrongCode } from './events';
import { forgetPerson } from './presence';

type AppContext = Context<{ Bindings: Bindings }>;

export interface FighterDeps {
  currentPerson: (c: AppContext) => Promise<PersonRow | null>;
  isAdmin: (c: AppContext) => Promise<boolean>;
}

/** Slots of the person palette (PERSON_COLOR_COUNT in src/lib/people-colors.ts). */
export const COLOR_SLOTS = 11;

/**
 * The marker characters added through the app carried before T20 (people.default_look, migration 0006).
 * Nothing sets or reads it any more: new people get a saved look (worker/looks.ts), and people who still
 * have the marker are backfilled with one there. The column stays so a rollback finds it.
 */
export const DEFAULT_LOOK_MARKER = 'berlusconi';

export interface CharacterView {
  id: string;
  name: string;
  /** Own colour slot, null = automatic. */
  color: number | null;
  /** 'berlusconi' for a character added in the app that has no look yet, else null. */
  defaultLook: string | null;
}

export function isColorSlot(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < COLOR_SLOTS;
}

function err(
  c: AppContext,
  status: ContentfulStatusCode,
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

export function registerFighter(app: Hono<{ Bindings: Bindings }>, deps: FighterDeps): void {
  app.post('/api/characters', async (c) => {
    if (!c.env.OFFICE_CODE) {
      return err(c, 500, 'config', 'OFFICE_CODE is not configured.');
    }
    // The same counter as /api/join: this route also answers to the office code.
    const attempt = await openAttempt(c, 'join');
    if (attempt.locked > 0) return lockedResponse(c, attempt);
    const body = await readBody(c);
    const code = typeof body.code === 'string' ? body.code : '';
    if (code !== c.env.OFFICE_CODE) {
      await recordWrongCode(c, 'join', attempt);
      return err(c, 401, 'office_code', 'That office code is not correct.');
    }
    await attempt.right();
    const rows = await c.env.DB.prepare(
      `SELECT id, name, name_key, color, default_look FROM people
       WHERE visitor = 0 ORDER BY name_key`
    ).all<Pick<PersonRow, 'id' | 'name' | 'name_key' | 'color' | 'default_look'>>();
    const characters: CharacterView[] = rows.results.map((row) => ({
      id: row.id,
      name: row.name,
      color: row.color ?? null,
      defaultLook: row.default_look ?? null
    }));
    c.header('Cache-Control', 'no-store');
    return c.json({ characters });
  });

  app.put('/api/me/color', async (c) => {
    const person = await deps.currentPerson(c);
    if (!person || isVisitorRow(person)) {
      return err(c, 401, 'sign_in', 'Sign in to continue.');
    }
    const body = await readBody(c);
    const color = body.color;
    if (color !== null && !isColorSlot(color)) {
      return err(c, 400, 'color', 'Pick one of the 11 colours, or null for the automatic one.');
    }
    const db = c.env.DB;
    await db.batch([
      db.prepare('UPDATE people SET color = ? WHERE id = ?').bind(color, person.id),
      eventStatement(db, {
        personId: person.id,
        actor: person.id,
        personName: person.name,
        action: 'color',
        device: deviceHint(c.req.header('user-agent')),
        detail: { before: { color: person.color ?? null }, after: { color } }
      })
    ]);
    return c.json({ color });
  });

  app.delete('/api/admin/people/:id', async (c) => {
    if (!(await deps.isAdmin(c))) {
      return err(c, 401, 'admin_required', 'Enter the admin code.');
    }
    const db = c.env.DB;
    const person = await db
      .prepare(
        'SELECT id, name, name_key, fixed_seat, created_at, visitor FROM people WHERE id = ?'
      )
      .bind(c.req.param('id'))
      .first<PersonRow>();
    if (!person || isVisitorRow(person)) {
      return err(c, 404, 'not_found', 'Person not found.');
    }
    if (person.fixed_seat !== null) {
      return err(
        c,
        409,
        'has_fixed_seat',
        `${person.name} has a fixed seat (${person.fixed_seat}). Clear it first.`
      );
    }
    const count = await db
      .prepare('SELECT COUNT(*) AS count FROM bookings WHERE person_id = ?')
      .bind(person.id)
      .first<{ count: number }>();
    const bookings = count?.count ?? 0;
    if (bookings > 0) {
      return err(
        c,
        409,
        'has_bookings',
        `${person.name} has ${bookings} booking${bookings === 1 ? '' : 's'}. Cancel them or merge this character into another one.`,
        { bookings }
      );
    }
    await db.batch([
      db.prepare('DELETE FROM devices WHERE person_id = ?').bind(person.id),
      db.prepare('DELETE FROM releases WHERE person_id = ?').bind(person.id),
      db.prepare('DELETE FROM people WHERE id = ?').bind(person.id),
      // The person row goes in this batch, so the log row keeps the name itself.
      eventStatement(db, {
        personId: person.id,
        actor: ACTOR_ADMIN,
        personName: person.name,
        action: 'admin_remove_person',
        device: deviceHint(c.req.header('user-agent')),
        detail: { before: { name: person.name, fixedSeat: person.fixed_seat }, after: null }
      })
    ]);
    await forgetPerson(db, person.id); // office presence data (docs/presence.md), best effort
    return c.json({ ok: true });
  });
}
