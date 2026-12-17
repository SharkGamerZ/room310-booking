/**
 * The office dashboard (/tv): a read-only display on a wall monitor.
 *
 * Pairing: the admin sets (or generates) a "display code" on the admin page. The
 * display asks for it once (POST /api/tv/login) and gets a long-lived display
 * token in an httpOnly cookie. The token opens exactly one thing,
 * GET /api/tv/data (this week and next week of the room, no names of devices,
 * no write route). The live version counter is the public GET /api/version.
 *
 * Revoking: setting a new code (or generating one) deletes every display token,
 * so every paired display is signed out at its next request.
 *
 * Kept in its own file, like stats-routes.ts; index.ts passes in what it shares.
 */
import type { Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Bindings, D1Database } from './env';
import {
  ACTOR_ADMIN,
  ACTOR_SYSTEM,
  deviceHint,
  eventStatement,
  newId,
  nowIso,
  randomToken,
  sha256Hex
} from './db';
import { addDays, hourInRome, startOfWeek, todayInRome } from './rules';
import { buildPiPayload } from './tv-pi';
import { LOOKS_DEFAULTS, LOOKS_INDEX } from './looks-data';
import type { Look } from '../src/lib/characters/types';
import { latestBoardVersion } from './whiteboard';
import { recordCodeFailure } from './events';
import type { TvData } from '../src/tv/summary';

/** A saved look from its stored JSON, or null for anything that is not an object. */
function parseSavedLook(json: string): Look | null {
  try {
    const value: unknown = JSON.parse(json);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const look = value as Partial<Look>;
    // The shape the recolouring reads; the looks API validated the rest when it was saved.
    return typeof look.id === 'string' && look.body && look.face && look.wear && typeof look.wear === 'object'
      ? (look as Look)
      : null;
  } catch {
    return null;
  }
}

export const DISPLAY_COOKIE = 'room310_display';
/** Long-lived on purpose: the display is paired once and runs for months. */
export const DISPLAY_MAX_AGE = 400 * 24 * 60 * 60;
export const DISPLAY_CODE_MIN = 6;
export const DISPLAY_CODE_MAX = 32;
/** Wrong codes allowed in the window below before /api/tv/login answers 429. */
export const DISPLAY_MAX_ATTEMPTS = 8;
export const DISPLAY_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;
/** last_seen_at is refreshed at most this often (it only informs the admin). */
const SEEN_REFRESH_MS = 10 * 60 * 1000;

/** No 0/O/1/l/i: the code is typed on a keyboard next to a wall monitor. */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

type AppContext = Context<{ Bindings: Bindings }>;

/** What index.ts hands over: the shared bits of the app, so there is no import cycle. */
export interface DisplayDeps {
  isAdmin: (c: AppContext) => Promise<boolean>;
  /** The week payload of /api/week for a date range (people, bookings, away, closed). */
  rangeView: (
    db: D1Database,
    start: string,
    end: string
  ) => Promise<Record<string, unknown>>;
  /** The live data counter (what /api/version calls v). */
  version: (db: D1Database) => Promise<number>;
}

/** Trim, lower-case, drop spaces and dashes: "ABCD-2345 " equals "abcd2345". */
export function normaliseDisplayCode(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]/g, '');
}

export function generateDisplayCode(random: (n: number) => Uint8Array = randomBytes): string {
  const bytes = random(8);
  let code = '';
  for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return code;
}

function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

export type CodeCheck = { ok: true; code: string } | { ok: false; message: string };

/** A hand-typed code: 6 to 32 letters, digits or dashes. */
export function validateDisplayCode(raw: unknown): CodeCheck {
  if (typeof raw !== 'string') return { ok: false, message: 'Enter a display code.' };
  const code = normaliseDisplayCode(raw);
  if (code.length < DISPLAY_CODE_MIN || code.length > DISPLAY_CODE_MAX) {
    return {
      ok: false,
      message: `The display code needs ${DISPLAY_CODE_MIN} to ${DISPLAY_CODE_MAX} letters or digits.`
    };
  }
  if (!/^[a-z0-9]+$/.test(code)) {
    return { ok: false, message: 'Use letters and digits only.' };
  }
  return { ok: true, code };
}

async function storedCode(db: D1Database): Promise<{ code: string; updatedAt: string } | null> {
  const row = await db
    .prepare("SELECT value, updated_at FROM display_settings WHERE key = 'code'")
    .first<{ value: string; updated_at: string }>();
  return row ? { code: row.value, updatedAt: row.updated_at } : null;
}

/**
 * Replace the code and sign every display out, in one batch with its history row. The code itself
 * is never written to the log: only that it changed, and how many displays were signed out.
 */
async function replaceCode(
  db: D1Database,
  code: string,
  log: { device: string | null; generated: boolean }
): Promise<void> {
  const paired = await db
    .prepare('SELECT COUNT(*) AS n FROM display_tokens')
    .first<{ n: number }>();
  await db.batch([
    eventStatement(db, {
      personId: null,
      actor: ACTOR_ADMIN,
      action: 'admin_display_code_set',
      quiet: true,
      device: log.device,
      detail: { generated: log.generated, signedOutDisplays: paired?.n ?? 0 }
    }),
    db
      .prepare(
        `INSERT INTO display_settings (key, value, updated_at) VALUES ('code', ?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .bind(code, nowIso()),
    db.prepare('DELETE FROM display_tokens')
  ]);
}

async function recentFailures(db: D1Database, now: Date): Promise<number> {
  const since = new Date(now.getTime() - DISPLAY_ATTEMPT_WINDOW_MS).toISOString();
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM display_attempts WHERE at >= ?')
    .bind(since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * SameSite=None + Partitioned (CHIPS): the office kiosk shows /tv and /tv2d inside an iframe on another
 * origin, where a Lax cookie is never sent, so the screen asked for the code again after every pairing.
 * Partitioned keeps the cookie tied to the page that embeds it, so it works with third-party cookies off.
 */
const DISPLAY_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'None',
  partitioned: true,
  path: '/'
} as const;

function setDisplayCookie(c: AppContext, token: string): void {
  setCookie(c, DISPLAY_COOKIE, token, { ...DISPLAY_COOKIE_OPTIONS, maxAge: DISPLAY_MAX_AGE });
}

/** True when the request carries a display token that is still valid. */
async function displayAllowed(c: AppContext): Promise<boolean> {
  const token = getCookie(c, DISPLAY_COOKIE);
  if (!token) return false;
  const db = c.env.DB;
  const hash = await sha256Hex(token);
  const row = await db
    .prepare('SELECT id, last_seen_at FROM display_tokens WHERE token_hash = ?')
    .bind(hash)
    .first<{ id: string; last_seen_at: string | null }>();
  if (!row) return false;
  const stale =
    row.last_seen_at === null ||
    Date.now() - Date.parse(row.last_seen_at) > SEEN_REFRESH_MS;
  if (stale) {
    await db
      .prepare('UPDATE display_tokens SET last_seen_at = ? WHERE id = ?')
      .bind(nowIso(), row.id)
      .run();
  }
  // Sliding expiry, like the person session.
  setDisplayCookie(c, token);
  return true;
}

export function registerDisplayRoutes(
  app: Hono<{ Bindings: Bindings }>,
  deps: DisplayDeps
): void {
  // ---- the display ---------------------------------------------------------

  app.post('/api/tv/login', async (c) => {
    const db = c.env.DB;
    const now = new Date();
    c.header('Cache-Control', 'no-store');

    if ((await recentFailures(db, now)) >= DISPLAY_MAX_ATTEMPTS) {
      return c.json(
        { error: 'too_many', message: 'Too many wrong codes. Try again in ten minutes.' },
        429 as 400
      );
    }

    let raw: unknown = '';
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      raw = body?.code;
    } catch {
      raw = '';
    }
    const typed = typeof raw === 'string' ? normaliseDisplayCode(raw) : '';
    const current = await storedCode(db);
    // Compare hashes, not the strings themselves; an unset code never matches.
    const match =
      current !== null &&
      typed !== '' &&
      (await sha256Hex(`room310-display:${typed}`)) ===
        (await sha256Hex(`room310-display:${normaliseDisplayCode(current.code)}`));

    if (!match) {
      await db
        .prepare('INSERT INTO display_attempts (at) VALUES (?)')
        .bind(now.toISOString())
        .run();
      // Old failures are of no use: keep the table tiny.
      await db
        .prepare('DELETE FROM display_attempts WHERE at < ?')
        .bind(new Date(now.getTime() - DISPLAY_ATTEMPT_WINDOW_MS).toISOString())
        .run();
      try {
        // Counted in the history log (first wrong code of a streak, and the one that locks); best effort.
        await recordCodeFailure(c, 'display', await recentFailures(db, now), DISPLAY_MAX_ATTEMPTS);
      } catch {
        // logging never changes the answer
      }
      return c.json(
        { error: 'display_code', message: 'That display code is not correct.' },
        401
      );
    }

    const token = randomToken();
    await db.batch([
      db
        .prepare(
          'INSERT INTO display_tokens (id, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)'
        )
        .bind(newId('dt'), await sha256Hex(token), nowIso(), nowIso()),
      eventStatement(db, {
        personId: null,
        actor: ACTOR_SYSTEM,
        action: 'display_login',
        quiet: true,
        device: deviceHint(c.req.header('user-agent'))
      })
    ]);
    setDisplayCookie(c, token);
    return c.json({ ok: true });
  });

  app.post('/api/tv/logout', async (c) => {
    const token = getCookie(c, DISPLAY_COOKIE);
    if (token) {
      const db = c.env.DB;
      const hash = await sha256Hex(token);
      await db.batch([
        eventStatement(
          db,
          {
            personId: null,
            actor: ACTOR_SYSTEM,
            action: 'display_logout',
            quiet: true,
            device: deviceHint(c.req.header('user-agent'))
          },
          { sql: 'EXISTS (SELECT 1 FROM display_tokens WHERE token_hash = ?)', params: [hash] }
        ),
        db.prepare('DELETE FROM display_tokens WHERE token_hash = ?').bind(hash)
      ]);
    }
    deleteCookie(c, DISPLAY_COOKIE, DISPLAY_COOKIE_OPTIONS);
    return c.json({ ok: true });
  });

  /** This week and next week, read-only. The only data a display token opens. */
  app.get('/api/tv/data', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    if (!(await displayAllowed(c))) {
      return c.json({ error: 'display_required', message: 'Enter the display code.' }, 401);
    }
    const now = new Date();
    const today = todayInRome(now);
    const start = startOfWeek(today);
    const end = addDays(start, 13);
    const view = await deps.rangeView(c.env.DB, start, end);
    return c.json({
      serverTime: now.toISOString(),
      today,
      nowHour: hourInRome(now),
      rangeStart: start,
      rangeEnd: end,
      ...view
    });
  });

  /**
   * The same read-only data, boiled down for the Raspberry Pi console client (worker/tv-pi.ts):
   * the office clock, open or closed, the next open day and today's roster, about a kilobyte.
   */
  app.get('/api/tv/pi', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    if (!(await displayAllowed(c))) {
      return c.json({ error: 'display_required', message: 'Enter the display code.' }, 401);
    }
    const db = c.env.DB;
    const now = new Date();
    const today = todayInRome(now);
    const start = startOfWeek(today);
    const view = (await deps.rangeView(db, start, addDays(start, 13))) as unknown as Pick<
      TvData,
      'people' | 'bookings' | 'away' | 'closed'
    >;
    const data: TvData = {
      serverTime: now.toISOString(),
      today,
      nowHour: hourInRome(now),
      rangeStart: start,
      rangeEnd: addDays(start, 13),
      ...view
    };
    // What the site shows: the repo defaults with the saved looks laid over them (src/lib/characters/store.ts).
    const effective: Record<string, Look> = { ...LOOKS_DEFAULTS };
    try {
      const rows = await db
        .prepare('SELECT slug, look_json FROM character_looks')
        .all<{ slug: string; look_json: string }>();
      for (const row of rows.results ?? []) {
        const look = parseSavedLook(row.look_json);
        if (look) effective[row.slug] = look;
      }
    } catch {
      // Older database without the looks table: nobody has a saved look.
    }
    const board = await latestBoardVersion(db);
    const build = (c.env as { GIT_SHA?: string }).GIT_SHA ?? '';
    return c.json(
      buildPiPayload({
        now,
        version: await deps.version(db),
        data,
        looks: { effective, defaults: LOOKS_DEFAULTS, index: LOOKS_INDEX },
        board,
        build
      })
    );
  });

  // ---- the admin side ------------------------------------------------------

  app.get('/api/admin/display', async (c) => {
    if (!(await deps.isAdmin(c))) {
      return c.json({ error: 'admin_required', message: 'Enter the admin code.' }, 401);
    }
    const db = c.env.DB;
    const [current, tokens] = await Promise.all([
      storedCode(db),
      db
        .prepare('SELECT COUNT(*) AS n, MAX(last_seen_at) AS seen FROM display_tokens')
        .first<{ n: number; seen: string | null }>()
    ]);
    c.header('Cache-Control', 'no-store');
    return c.json({
      code: current?.code ?? null,
      updatedAt: current?.updatedAt ?? null,
      displays: tokens?.n ?? 0,
      lastSeenAt: tokens?.seen ?? null
    });
  });

  /** Body { code } sets a hand-typed code; no body (or empty) generates one. Signs every display out. */
  app.post('/api/admin/display', async (c) => {
    if (!(await deps.isAdmin(c))) {
      return c.json({ error: 'admin_required', message: 'Enter the admin code.' }, 401);
    }
    let raw: unknown;
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      raw = body?.code;
    } catch {
      raw = undefined;
    }
    let code: string;
    const generated = raw === undefined || raw === null || raw === '';
    if (generated) {
      code = generateDisplayCode();
    } else {
      const check = validateDisplayCode(raw);
      if (!check.ok) return c.json({ error: 'display_code', message: check.message }, 400);
      code = check.code;
    }
    await replaceCode(c.env.DB, code, { device: deviceHint(c.req.header('user-agent')), generated });
    c.header('Cache-Control', 'no-store');
    return c.json({ code, displays: 0 });
  });

  /** Turns the display off: no code, no tokens. */
  app.delete('/api/admin/display', async (c) => {
    if (!(await deps.isAdmin(c))) {
      return c.json({ error: 'admin_required', message: 'Enter the admin code.' }, 401);
    }
    const db = c.env.DB;
    const paired = await db
      .prepare('SELECT COUNT(*) AS n FROM display_tokens')
      .first<{ n: number }>();
    await db.batch([
      eventStatement(db, {
        personId: null,
        actor: ACTOR_ADMIN,
        action: 'admin_display_off',
        quiet: true,
        device: deviceHint(c.req.header('user-agent')),
        detail: { signedOutDisplays: paired?.n ?? 0 }
      }),
      db.prepare("DELETE FROM display_settings WHERE key = 'code'"),
      db.prepare('DELETE FROM display_tokens')
    ]);
    return c.json({ ok: true });
  });
}
