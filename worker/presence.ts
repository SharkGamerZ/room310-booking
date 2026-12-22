/**
 * Office presence (opt-in): the worker side of the Orange Pi that listens on the office cable network.
 * What is kept, for how long and how to switch it off: docs/presence.md. The hash scheme: worker/presence-core.ts.
 *
 * Person endpoints (signed in, the site's "Detect me in the office"):
 *   GET    /api/presence/me                 laptops, today's first and last seen
 *   POST   /api/presence/enroll/start       {label, consent} -> {code, expiresAt, piUrl}
 *   POST   /api/presence/devices            {mac, label, consent}  (typed by hand)
 *   DELETE /api/presence/devices/:id        one laptop (the last one also takes the days)
 *   DELETE /api/presence/me                 forget everything
 * Pi endpoints:
 *   POST   /api/presence/pair               {deviceName} -> {pairId, code, pollAfter}      (no auth, rate limited)
 *   GET    /api/presence/pair/:pairId       202 pending | 200 {token} (once) | 410
 *   GET    /api/presence/targets            Bearer: {salt, key, hashes, intervalSec, enrollCodes}
 *   POST   /api/presence/report             Bearer: {at, iface, seen, neighbours, version} -> {ok}
 *   POST   /api/presence/enroll/finish      Bearer: {code, mac, label?} -> {ok, name}
 * Admin endpoints:
 *   GET    /api/admin/presence?date=        pairings, tokens, diagnostics, who was seen, booked but not seen
 *   POST   /api/admin/presence/pairings/:id/approve | /reject
 *   POST   /api/admin/presence/tokens/:id/revoke
 *
 * One switch: the worker variable PRESENCE_ENABLED (wrangler.jsonc). Unless it is exactly "on", every endpoint above
 * answers 503 before it reads or writes anything, and the office screen shows nobody as in.
 *
 * Fail closed: without PRESENCE_SECRET (or without the tables of migration 0011) every presence endpoint answers 503
 * and nothing else changes. No-shows are only logged: nothing here releases a seat.
 */
import type { Context, Hono } from 'hono';
import type { Bindings, D1Database, D1PreparedStatement } from './env';
import { newId, randomToken, sha256Hex, type PersonRow } from './db';
import { clientAddress } from './attempt-limit';
import { DAY_END_HOUR, DAY_START_HOUR, addDays, todayInRome } from './rules';
import { romeNow } from '../src/tv/clock';
import { asWeek, dayRoster, type RosterEntry, type TvData } from '../src/tv/summary';
import {
  cleanText,
  dailySalt,
  deriveToken,
  generateCode,
  ipv4Of,
  macHmac,
  macKey,
  macTail,
  normaliseCode,
  normaliseMac,
  usableSecret,
  wireHash
} from './presence-core';

type AppContext = Context<{ Bindings: Bindings }>;

export const PRESENCE_INTERVAL_SEC = 120;
/** A laptop counts as "in" for this long after the last report that saw it. */
export const PRESENT_WINDOW_MS = 10 * 60 * 1000;
/** Reports outside these Rome hours are not recorded: a laptop left on overnight is not a person in the office. */
export const RECORD_FROM_HOUR = 6;
export const RECORD_TO_HOUR = 22;
export const PRESENCE_RETENTION_DAYS = 90;
export const MAX_DEVICES_PER_PERSON = 5;
export const ENROLL_CODE_MS = 10 * 60 * 1000;
export const PAIR_EXPIRY_MS = 30 * 60 * 1000;
export const PAIR_POLL_SEC = 5;
const MAX_PENDING_PAIRINGS = 20;
const LIMIT_WINDOW_MS = 10 * 60 * 1000;
const MAX_SEEN = 500;
/** A report older than this is "stale" in the admin diagnostics line. */
const STALE_MS = 10 * 60 * 1000;

/** Requests per ten minutes, by scope. */
export const LIMITS = {
  pair: 6,
  pairPoll: 200,
  enrollStart: 10,
  deviceAdd: 10,
  targets: 30,
  report: 30,
  finish: 60,
  finishWrong: 10
} as const;

export interface PresenceDeps {
  currentPerson: (c: AppContext) => Promise<PersonRow | null>;
  isAdmin: (c: AppContext) => Promise<boolean>;
  /** The week payload of /api/week for a date range (the same one the office screen uses). */
  rangeView: (db: D1Database, start: string, end: string) => Promise<Record<string, unknown>>;
}

/** The one switch of the whole feature. Anything but "on" (unset included) is off. */
export function presenceOn(env: Bindings): boolean {
  return env.PRESENCE_ENABLED === 'on';
}

// ---------------------------------------------------------------- small helpers

function unavailable(c: AppContext): Response {
  c.header('Cache-Control', 'no-store');
  return c.json({ error: 'presence_unavailable', message: 'Office presence is not set up on this server.' }, 503);
}

function isMissingTable(error: unknown): boolean {
  return error instanceof Error && /no such (table|column)/i.test(error.message);
}

function changes(result: { meta: unknown }): number {
  return Number((result.meta as { changes?: number } | undefined)?.changes ?? 0);
}

type Status = 400 | 401 | 403 | 404 | 409 | 410 | 429;

function refuse(c: AppContext, status: Status, code: string, message: string, extra: Record<string, unknown> = {}): Response {
  c.header('Cache-Control', 'no-store');
  return c.json({ error: code, message, ...extra }, status as 400);
}

type Handler = (c: AppContext, secret: string) => Promise<Response>;

/** Switched on, secret present, tables present, never cached. Anything else is a 503, not a crash. */
function guarded(handler: Handler): (c: AppContext) => Promise<Response> {
  return async (c) => {
    const secret = presenceOn(c.env) ? usableSecret(c.env.PRESENCE_SECRET) : null;
    if (!secret) return unavailable(c);
    c.header('Cache-Control', 'no-store');
    try {
      return await handler(c, secret);
    } catch (error) {
      if (isMissingTable(error)) return unavailable(c);
      throw error;
    }
  };
}

async function limitKey(scope: string, key: string): Promise<string> {
  return sha256Hex(`room310-presence-limit:${scope}:${key}`);
}

/** Requests of this scope and key in the last ten minutes, with the oldest one. */
async function recent(db: D1Database, scope: string, keyHash: string, now: Date): Promise<{ n: number; oldest: number }> {
  const since = new Date(now.getTime() - LIMIT_WINDOW_MS).toISOString();
  const row = await db
    .prepare('SELECT COUNT(*) AS n, MIN(at) AS oldest FROM presence_limits WHERE scope = ? AND key_hash = ? AND at >= ?')
    .bind(scope, keyHash, since)
    .first<{ n: number; oldest: string | null }>();
  return { n: row?.n ?? 0, oldest: row?.oldest ? Date.parse(row.oldest) : now.getTime() };
}

function tooMany(c: AppContext, oldest: number, now: Date): Response {
  const seconds = Math.max(1, Math.ceil((oldest + LIMIT_WINDOW_MS - now.getTime()) / 1000));
  c.header('Retry-After', String(seconds));
  return refuse(c, 429, 'too_many', 'Too many requests. Try again in a few minutes.', { retryAfter: seconds });
}

/** Write one row for this scope and key, and forget rows older than the window (any scope). */
async function record(db: D1Database, scope: string, keyHash: string, now: Date): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM presence_limits WHERE at < ?').bind(new Date(now.getTime() - LIMIT_WINDOW_MS).toISOString()),
    db.prepare('INSERT INTO presence_limits (scope, key_hash, at) VALUES (?, ?, ?)').bind(scope, keyHash, now.toISOString())
  ]);
}

/** Count this request; a response when the caller is over the limit, else null. */
async function limited(c: AppContext, scope: string, key: string, max: number, now = new Date()): Promise<Response | null> {
  const keyHash = await limitKey(scope, key);
  await record(c.env.DB, scope, keyHash, now);
  const seen = await recent(c.env.DB, scope, keyHash, now);
  return seen.n <= max ? null : tooMany(c, seen.oldest, now);
}

async function body(c: AppContext): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await c.req.json();
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

interface TokenRow {
  id: string;
  device_name: string;
}

/** The Pi behind `Authorization: Bearer <token>`, or a 401. */
async function piAuth(c: AppContext): Promise<TokenRow | Response> {
  const header = c.req.header('authorization') ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) return refuse(c, 401, 'token_required', 'Send the Pi token as a Bearer token.');
  const row = await c.env.DB
    .prepare('SELECT id, device_name FROM presence_tokens WHERE token_hash = ? AND revoked_at IS NULL')
    .bind(await sha256Hex(match[1]))
    .first<TokenRow>();
  if (!row) return refuse(c, 401, 'token_invalid', 'This token is not valid (revoked or unknown).');
  return row;
}

function hhmm(iso: string): string {
  const rome = romeNow(Date.parse(iso));
  return `${String(rome.hour).padStart(2, '0')}:${String(rome.minute).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- shared data operations

/** Bind a normalised MAC to a person: the same person re-enrolling is fine, another person's laptop is a 409. */
async function bindDevice(
  db: D1Database,
  secret: string,
  personId: string,
  mac: string,
  label: string,
  now: Date
): Promise<{ ok: true; id: string } | { ok: false; code: 'mac_taken' | 'too_many_devices' }> {
  const stored = await macHmac(await macKey(secret), mac);
  const known = await db
    .prepare('SELECT id, person_id FROM presence_devices WHERE mac_hmac = ?')
    .bind(stored)
    .first<{ id: string; person_id: string }>();
  if (known) {
    if (known.person_id !== personId) return { ok: false, code: 'mac_taken' };
    await db.prepare('UPDATE presence_devices SET label = ? WHERE id = ?').bind(label, known.id).run();
    return { ok: true, id: known.id };
  }
  const count = await db
    .prepare('SELECT COUNT(*) AS n FROM presence_devices WHERE person_id = ?')
    .bind(personId)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_DEVICES_PER_PERSON) return { ok: false, code: 'too_many_devices' };
  const id = newId('pdev');
  await db
    .prepare('INSERT INTO presence_devices (id, person_id, mac_hmac, label, tail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, personId, stored, label, macTail(mac), now.toISOString())
    .run();
  return { ok: true, id };
}

/** Everything presence keeps about a person: laptops, days, open codes. */
export function forgetStatements(db: D1Database, personId: string): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM presence_devices WHERE person_id = ?').bind(personId),
    db.prepare('DELETE FROM presence_days WHERE person_id = ?').bind(personId),
    db.prepare('DELETE FROM presence_enroll_codes WHERE person_id = ?').bind(personId)
  ];
}

/** Deleting a person (admin): their presence data goes too. Never throws: no table, nothing to forget. */
export async function forgetPerson(db: D1Database, personId: string): Promise<void> {
  try {
    await db.batch(forgetStatements(db, personId));
  } catch {
    // migration 0011 not applied: there is nothing to forget
  }
}

/** Merging two people (admin): the laptops follow, the days of the merged person go. Never throws. */
export async function movePresence(db: D1Database, fromId: string, toId: string): Promise<void> {
  try {
    await db.batch([
      db.prepare('UPDATE presence_devices SET person_id = ? WHERE person_id = ?').bind(toId, fromId),
      db.prepare('DELETE FROM presence_days WHERE person_id = ?').bind(fromId),
      db.prepare('DELETE FROM presence_enroll_codes WHERE person_id = ?').bind(fromId)
    ]);
  } catch {
    // migration 0011 not applied
  }
}

/** Who the office screen shows as in: seen in the last ten minutes today. Empty when presence is off. */
export async function presentNow(db: D1Database, now = new Date()): Promise<Array<{ name: string; since: string }>> {
  try {
    const rows = await db
      .prepare(
        `SELECT p.name AS name, d.first_seen AS since FROM presence_days d JOIN people p ON p.id = d.person_id
         WHERE d.date = ? AND d.last_seen >= ? ORDER BY d.first_seen, p.name`
      )
      .bind(todayInRome(now), new Date(now.getTime() - PRESENT_WINDOW_MS).toISOString())
      .all<{ name: string; since: string }>();
    return rows.results.map((row) => ({ name: row.name, since: row.since }));
  } catch {
    return [];
  }
}

async function latestPiAddress(db: D1Database): Promise<string | null> {
  const row = await db
    .prepare(
      `SELECT s.iface_cidr AS cidr FROM presence_status s JOIN presence_tokens t ON t.id = s.token_id
       WHERE t.revoked_at IS NULL ORDER BY s.at DESC LIMIT 1`
    )
    .first<{ cidr: string }>();
  return row ? ipv4Of(row.cidr) : null;
}

// ---------------------------------------------------------------- routes

export function registerPresence(app: Hono<{ Bindings: Bindings }>, deps: PresenceDeps): void {
  // ---- the person ------------------------------------------------------------

  async function person(c: AppContext): Promise<PersonRow | Response> {
    const me = await deps.currentPerson(c);
    return me ?? refuse(c, 401, 'not_signed_in', 'Sign in first.');
  }

  app.get(
    '/api/presence/me',
    guarded(async (c) => {
      const me = await person(c);
      if (me instanceof Response) return me;
      const db = c.env.DB;
      const now = new Date();
      const devices = await db
        .prepare('SELECT id, label, tail, created_at FROM presence_devices WHERE person_id = ? ORDER BY created_at')
        .bind(me.id)
        .all<{ id: string; label: string; tail: string; created_at: string }>();
      const day = await db
        .prepare('SELECT first_seen, last_seen FROM presence_days WHERE person_id = ? AND date = ?')
        .bind(me.id, todayInRome(now))
        .first<{ first_seen: string; last_seen: string }>();
      const pi = await latestPiAddress(db);
      return c.json({
        available: true,
        devices: devices.results.map((row) => ({ id: row.id, label: row.label, tail: row.tail, createdAt: row.created_at })),
        today: day
          ? {
              first: hhmm(day.first_seen),
              last: hhmm(day.last_seen),
              now: now.getTime() - Date.parse(day.last_seen) <= PRESENT_WINDOW_MS
            }
          : null,
        piOnline: pi !== null,
        maxDevices: MAX_DEVICES_PER_PERSON,
        retentionDays: PRESENCE_RETENTION_DAYS
      });
    })
  );

  app.post(
    '/api/presence/enroll/start',
    guarded(async (c) => {
      const me = await person(c);
      if (me instanceof Response) return me;
      const over = await limited(c, 'enroll_start', me.id, LIMITS.enrollStart);
      if (over) return over;
      const data = await body(c);
      if (data.consent !== true) {
        return refuse(c, 400, 'consent_required', 'Tick the box to agree before registering a laptop.');
      }
      const db = c.env.DB;
      const count = await db
        .prepare('SELECT COUNT(*) AS n FROM presence_devices WHERE person_id = ?')
        .bind(me.id)
        .first<{ n: number }>();
      if ((count?.n ?? 0) >= MAX_DEVICES_PER_PERSON) {
        return refuse(c, 409, 'too_many_devices', `You can register up to ${MAX_DEVICES_PER_PERSON} laptops. Remove one first.`);
      }
      const now = new Date();
      const label = cleanText(data.label, 30) || 'My laptop';
      const expiresAt = new Date(now.getTime() + ENROLL_CODE_MS).toISOString();
      let code = '';
      for (let attempt = 0; attempt < 5 && code === ''; attempt += 1) {
        const candidate = generateCode();
        const taken = await db.prepare('SELECT code FROM presence_enroll_codes WHERE code = ?').bind(candidate).first();
        if (!taken) code = candidate;
      }
      if (code === '') return refuse(c, 409, 'try_again', 'Could not make a code. Try again.');
      await db.batch([
        db.prepare('DELETE FROM presence_enroll_codes WHERE person_id = ? OR expires_at < ?').bind(me.id, now.toISOString()),
        db
          .prepare('INSERT INTO presence_enroll_codes (code, person_id, label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
          .bind(code, me.id, label, now.toISOString(), expiresAt)
      ]);
      const pi = await latestPiAddress(db);
      return c.json({ code, expiresAt, piUrl: pi ? `http://${pi}/dash/enroll?code=${code}` : null });
    })
  );

  app.post(
    '/api/presence/devices',
    guarded(async (c, secret) => {
      const me = await person(c);
      if (me instanceof Response) return me;
      const over = await limited(c, 'device_add', me.id, LIMITS.deviceAdd);
      if (over) return over;
      const data = await body(c);
      if (data.consent !== true) {
        return refuse(c, 400, 'consent_required', 'Tick the box to agree before registering a laptop.');
      }
      const mac = normaliseMac(data.mac);
      if (!mac) {
        return refuse(c, 400, 'bad_mac', 'That is not a network address. It looks like aa:bb:cc:dd:ee:ff.');
      }
      const bound = await bindDevice(c.env.DB, secret, me.id, mac.mac, cleanText(data.label, 30) || 'My laptop', new Date());
      if (!bound.ok) {
        return bound.code === 'mac_taken'
          ? refuse(c, 409, 'mac_taken', 'This address is already registered by someone else. Ask them to remove it first.')
          : refuse(c, 409, 'too_many_devices', `You can register up to ${MAX_DEVICES_PER_PERSON} laptops. Remove one first.`);
      }
      return c.json({
        ok: true,
        id: bound.id,
        tail: macTail(mac.mac),
        warning: mac.localAdmin
          ? 'This looks like a private (random) address. If it changes, you will not be detected: use the cable address.'
          : null
      });
    })
  );

  app.delete(
    '/api/presence/devices/:id',
    guarded(async (c) => {
      const me = await person(c);
      if (me instanceof Response) return me;
      const db = c.env.DB;
      const id = c.req.param('id');
      const mine = await db
        .prepare('SELECT id FROM presence_devices WHERE id = ? AND person_id = ?')
        .bind(id, me.id)
        .first();
      if (!mine) return refuse(c, 404, 'not_found', 'Laptop not found.');
      await db.prepare('DELETE FROM presence_devices WHERE id = ? AND person_id = ?').bind(id, me.id).run();
      const left = await db
        .prepare('SELECT COUNT(*) AS n FROM presence_devices WHERE person_id = ?')
        .bind(me.id)
        .first<{ n: number }>();
      // No laptop left: nothing can be seen any more, so the times go too.
      if ((left?.n ?? 0) === 0) await db.batch(forgetStatements(db, me.id));
      return c.json({ ok: true });
    })
  );

  app.delete(
    '/api/presence/me',
    guarded(async (c) => {
      const me = await person(c);
      if (me instanceof Response) return me;
      await c.env.DB.batch(forgetStatements(c.env.DB, me.id));
      return c.json({ ok: true });
    })
  );

  // ---- the Pi: pairing ------------------------------------------------------------

  app.post(
    '/api/presence/pair',
    guarded(async (c) => {
      const over = await limited(c, 'pair', clientAddress(c), LIMITS.pair);
      if (over) return over;
      const data = await body(c);
      const db = c.env.DB;
      const now = new Date();
      const pending = await db
        .prepare("SELECT COUNT(*) AS n FROM presence_pairings WHERE status = 'pending' AND expires_at > ?")
        .bind(now.toISOString())
        .first<{ n: number }>();
      if ((pending?.n ?? 0) >= MAX_PENDING_PAIRINGS) {
        return refuse(c, 429, 'too_many', 'Too many pairings are waiting. Try again later.');
      }
      const id = randomToken(16);
      const code = generateCode();
      await db.batch([
        // Old rows go after a day: a pairing is a short handshake, not a record.
        db
          .prepare('DELETE FROM presence_pairings WHERE expires_at < ?')
          .bind(new Date(now.getTime() - 24 * 3600 * 1000).toISOString()),
        db
          .prepare('INSERT INTO presence_pairings (id, code, device_name, created_at, expires_at, status) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(
            id,
            code,
            cleanText(data.deviceName, 40) || 'Orange Pi',
            now.toISOString(),
            new Date(now.getTime() + PAIR_EXPIRY_MS).toISOString(),
            'pending'
          )
      ]);
      return c.json({ pairId: id, code, pollAfter: PAIR_POLL_SEC });
    })
  );

  app.get(
    '/api/presence/pair/:pairId',
    guarded(async (c, secret) => {
      const over = await limited(c, 'pair_poll', clientAddress(c), LIMITS.pairPoll);
      if (over) return over;
      const db = c.env.DB;
      const id = c.req.param('pairId') ?? '';
      const row = await db
        .prepare('SELECT id, status, expires_at FROM presence_pairings WHERE id = ?')
        .bind(id)
        .first<{ id: string; status: string; expires_at: string }>();
      if (!row) return refuse(c, 404, 'not_found', 'Unknown pairing.');
      if (row.status === 'rejected') return refuse(c, 410, 'rejected', 'The admin refused this pairing.');
      if (row.status === 'collected') return refuse(c, 410, 'collected', 'The token was already handed over. Pair again.');
      if (Date.parse(row.expires_at) <= Date.now()) return refuse(c, 410, 'expired', 'This pairing expired. Pair again.');
      if (row.status === 'pending') return c.json({ status: 'pending', pollAfter: PAIR_POLL_SEC }, 202);
      // approved: hand the token over exactly once
      const taken = await db
        .prepare("UPDATE presence_pairings SET status = 'collected' WHERE id = ? AND status = 'approved'")
        .bind(id)
        .run();
      if (changes(taken) !== 1) return refuse(c, 410, 'collected', 'The token was already handed over. Pair again.');
      return c.json({ token: await deriveToken(secret, id) });
    })
  );

  // ---- the Pi: work ------------------------------------------------------------

  app.get(
    '/api/presence/targets',
    guarded(async (c, secret) => {
      const auth = await piAuth(c);
      if (auth instanceof Response) return auth;
      const over = await limited(c, 'targets', auth.id, LIMITS.targets);
      if (over) return over;
      const db = c.env.DB;
      const now = new Date();
      const salt = await dailySalt(secret, todayInRome(now));
      const devices = await db.prepare('SELECT mac_hmac FROM presence_devices').all<{ mac_hmac: string }>();
      const hashes = (await Promise.all(devices.results.map((row) => wireHash(salt, row.mac_hmac)))).sort();
      const codes = await db
        .prepare('SELECT code, expires_at FROM presence_enroll_codes WHERE expires_at > ? ORDER BY expires_at')
        .bind(now.toISOString())
        .all<{ code: string; expires_at: string }>();
      return c.json({
        salt,
        key: await macKey(secret),
        hashes,
        intervalSec: PRESENCE_INTERVAL_SEC,
        enrollCodes: codes.results.map((row) => ({ code: row.code, expiresAt: row.expires_at }))
      });
    })
  );

  app.post(
    '/api/presence/report',
    guarded(async (c, secret) => {
      const auth = await piAuth(c);
      if (auth instanceof Response) return auth;
      const over = await limited(c, 'report', auth.id, LIMITS.report);
      if (over) return over;
      const data = await body(c);
      const seen = Array.isArray(data.seen) ? data.seen : null;
      if (!seen || seen.length > MAX_SEEN || !seen.every((hash) => typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash))) {
        return refuse(c, 400, 'bad_report', `"seen" must be a list of at most ${MAX_SEEN} hashes (64 hex characters).`);
      }
      const iface = data.iface !== null && typeof data.iface === 'object' ? (data.iface as Record<string, unknown>) : {};
      const neighbours = Number.isInteger(data.neighbours) ? Math.min(100000, Math.max(0, data.neighbours as number)) : 0;
      const db = c.env.DB;
      const now = new Date();
      const rome = romeNow(now.getTime());
      const wanted = new Set(seen as string[]);
      // The Pi may still hold yesterday's salt for a few minutes after Rome midnight.
      const salts = [await dailySalt(secret, rome.date), await dailySalt(secret, addDays(rome.date, -1))];
      const devices = await db.prepare('SELECT person_id, mac_hmac FROM presence_devices').all<{ person_id: string; mac_hmac: string }>();
      const people = new Set<string>();
      if (wanted.size > 0) {
        for (const device of devices.results) {
          for (const salt of salts) {
            if (wanted.has(await wireHash(salt, device.mac_hmac))) {
              people.add(device.person_id);
              break;
            }
          }
        }
      }
      const iso = now.toISOString();
      const recording = rome.hour >= RECORD_FROM_HOUR && rome.hour < RECORD_TO_HOUR;
      const statements: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO presence_status (token_id, at, iface_name, iface_cidr, iface_mac, neighbours, matched, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(token_id) DO UPDATE SET at = excluded.at, iface_name = excluded.iface_name,
               iface_cidr = excluded.iface_cidr, iface_mac = excluded.iface_mac, neighbours = excluded.neighbours,
               matched = excluded.matched, version = excluded.version`
          )
          .bind(
            auth.id,
            iso,
            cleanText(iface.name, 32),
            cleanText(iface.cidr, 64),
            cleanText(iface.mac, 17),
            neighbours,
            people.size,
            cleanText(data.version, 40)
          ),
        db.prepare('UPDATE presence_tokens SET last_used_at = ? WHERE id = ?').bind(iso, auth.id),
        // Retention: old days, spent codes and old pairings go with every report.
        db.prepare('DELETE FROM presence_days WHERE date < ?').bind(addDays(rome.date, -PRESENCE_RETENTION_DAYS)),
        db.prepare('DELETE FROM presence_enroll_codes WHERE expires_at < ?').bind(iso)
      ];
      if (recording) {
        for (const personId of people) {
          statements.push(
            db
              .prepare(
                `INSERT INTO presence_days (person_id, date, first_seen, last_seen) VALUES (?, ?, ?, ?)
                 ON CONFLICT(person_id, date) DO UPDATE SET last_seen = MAX(last_seen, excluded.last_seen)`
              )
              .bind(personId, rome.date, iso, iso)
          );
        }
      }
      await db.batch(statements);
      return c.json({ ok: true });
    })
  );

  app.post(
    '/api/presence/enroll/finish',
    guarded(async (c, secret) => {
      const auth = await piAuth(c);
      if (auth instanceof Response) return auth;
      const over = await limited(c, 'finish', auth.id, LIMITS.finish);
      if (over) return over;
      const data = await body(c);
      const db = c.env.DB;
      const now = new Date();
      // Wrong guesses are counted on their own, and a locked token is refused before any code is looked at:
      // a leaked token cannot walk through the code space, not even with the right guess at the end.
      const wrongKey = await limitKey('finish_wrong', auth.id);
      const before = await recent(db, 'finish_wrong', wrongKey, now);
      if (before.n >= LIMITS.finishWrong) return tooMany(c, before.oldest, now);
      const wrong = async (status: Status, code: string, message: string): Promise<Response> => {
        await record(db, 'finish_wrong', wrongKey, now);
        return refuse(c, status, code, message);
      };
      const code = normaliseCode(data.code);
      const row = code
        ? await db
            .prepare(
              `SELECT c.code AS code, c.label AS label, c.person_id AS person_id, p.name AS name
               FROM presence_enroll_codes c JOIN people p ON p.id = c.person_id WHERE c.code = ? AND c.expires_at > ?`
            )
            .bind(code, now.toISOString())
            .first<{ code: string; label: string; person_id: string; name: string }>()
        : null;
      if (!row) return wrong(404, 'unknown_code', 'This code is unknown or expired.');
      const mac = normaliseMac(data.mac);
      if (!mac) return wrong(400, 'bad_mac', 'That is not a laptop network address.');
      const bound = await bindDevice(db, secret, row.person_id, mac.mac, cleanText(data.label, 30) || row.label, now);
      if (!bound.ok) {
        return bound.code === 'mac_taken'
          ? refuse(c, 409, 'mac_taken', 'This laptop is already registered by someone else.')
          : refuse(c, 409, 'too_many_devices', 'This person has registered the most laptops allowed.');
      }
      await db.prepare('DELETE FROM presence_enroll_codes WHERE code = ?').bind(row.code).run();
      return c.json({ ok: true, name: row.name });
    })
  );

  // ---- the admin ------------------------------------------------------------

  /** People booked on a date (stretches of the roster), as the office screen would list them. */
  async function rosterOn(db: D1Database, date: string): Promise<RosterEntry[]> {
    const view = (await deps.rangeView(db, date, date)) as unknown as Pick<TvData, 'people' | 'bookings' | 'away' | 'closed'>;
    const data: TvData = {
      serverTime: new Date().toISOString(),
      today: todayInRome(),
      nowHour: DAY_START_HOUR,
      rangeStart: date,
      rangeEnd: date,
      ...view
    };
    return dayRoster(asWeek(data), date);
  }

  function adminOnly(handler: Handler): (c: AppContext) => Promise<Response> {
    return async (c) => {
      if (!(await deps.isAdmin(c))) return refuse(c, 401, 'admin_required', 'Enter the admin code.');
      return guarded(handler)(c); // 503 while the feature is off
    };
  }

  app.get('/api/admin/presence', async (c) => {
    if (!(await deps.isAdmin(c))) return refuse(c, 401, 'admin_required', 'Enter the admin code.');
    c.header('Cache-Control', 'no-store');
    if (!presenceOn(c.env)) {
      return c.json({ available: false, message: 'It is switched off on this server.' });
    }
    if (!usableSecret(c.env.PRESENCE_SECRET)) {
      return c.json({ available: false, message: 'PRESENCE_SECRET is not set on this server.' });
    }
    try {
      const db = c.env.DB;
      const now = new Date();
      const today = todayInRome(now);
      const asked = c.req.query('date') ?? today;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : today;
      const pairings = await db
        .prepare("SELECT id, code, device_name, created_at, expires_at FROM presence_pairings WHERE status = 'pending' AND expires_at > ? ORDER BY created_at")
        .bind(now.toISOString())
        .all<{ id: string; code: string; device_name: string; created_at: string; expires_at: string }>();
      const tokens = await db
        .prepare('SELECT id, device_name, created_at, last_used_at, revoked_at FROM presence_tokens ORDER BY created_at DESC')
        .all<{ id: string; device_name: string; created_at: string; last_used_at: string | null; revoked_at: string | null }>();
      const status = await db
        .prepare(
          `SELECT s.at AS at, s.iface_cidr AS cidr, s.neighbours AS neighbours, s.matched AS matched, s.version AS version,
                  t.device_name AS device FROM presence_status s JOIN presence_tokens t ON t.id = s.token_id
           WHERE t.revoked_at IS NULL ORDER BY s.at DESC LIMIT 1`
        )
        .first<{ at: string; cidr: string; neighbours: number; matched: number; version: string; device: string }>();
      let diagnostics: { text: string; at: string; stale: boolean; version: string } | null = null;
      if (status) {
        const ageMin = Math.max(0, Math.round((now.getTime() - Date.parse(status.at)) / 60000));
        const stale = now.getTime() - Date.parse(status.at) > STALE_MS;
        const subnet = status.cidr || 'an unknown network';
        const text = `Pi on ${subnet}, ${status.neighbours} ${status.neighbours === 1 ? 'machine' : 'machines'} seen, ${status.matched} enrolled present${stale ? ` (last report ${ageMin} min ago)` : ''}`;
        diagnostics = { text, at: status.at, stale, version: status.version };
      }
      const enrolled = await db
        .prepare(
          `SELECT p.id AS id, p.name AS name, COUNT(d.id) AS laptops FROM presence_devices d JOIN people p ON p.id = d.person_id
           GROUP BY p.id, p.name ORDER BY p.name`
        )
        .all<{ id: string; name: string; laptops: number }>();
      const days = await db
        .prepare(
          `SELECT p.name AS name, d.first_seen AS first, d.last_seen AS last FROM presence_days d JOIN people p ON p.id = d.person_id
           WHERE d.date = ? ORDER BY d.first_seen, p.name`
        )
        .bind(date)
        .all<{ name: string; first: string; last: string }>();
      const seenNames = new Set(days.results.map((row) => row.name.toLowerCase()));
      const enrolledNames = new Set(enrolled.results.map((row) => row.name.toLowerCase()));

      // Booked but not seen: log only, and only for people who enrolled (the others cannot be seen at all).
      // Today counts a stretch once its first hour is over; a future day has nothing to say.
      const notSeen: Array<{ name: string; seat: number; from: number; to: number }> = [];
      let notEnrolled = 0;
      if (date <= today) {
        const roster = await rosterOn(db, date);
        const hour = romeNow(now.getTime()).hour;
        const people = await db.prepare('SELECT name FROM people').all<{ name: string }>();
        const personNames = new Set(people.results.map((row) => row.name.toLowerCase()));
        const counted = new Set<string>();
        for (const entry of roster) {
          const key = entry.name.toLowerCase();
          if (!personNames.has(key)) continue; // a guest
          if (date === today && entry.startHour + 1 > hour) continue;
          if (!enrolledNames.has(key)) {
            if (!counted.has(key)) notEnrolled += 1;
          } else if (!seenNames.has(key) && !counted.has(key)) {
            notSeen.push({ name: entry.name, seat: entry.seat, from: entry.startHour, to: entry.endHour });
          }
          counted.add(key);
        }
      }
      return c.json({
        available: true,
        date,
        today,
        officeHours: [DAY_START_HOUR, DAY_END_HOUR],
        pairings: pairings.results.map((row) => ({
          id: row.id,
          code: row.code,
          deviceName: row.device_name,
          createdAt: row.created_at,
          expiresAt: row.expires_at
        })),
        tokens: tokens.results.map((row) => ({
          id: row.id,
          deviceName: row.device_name,
          createdAt: row.created_at,
          lastUsedAt: row.last_used_at,
          revokedAt: row.revoked_at
        })),
        diagnostics,
        enrolled: enrolled.results.map((row) => ({ name: row.name, laptops: row.laptops })),
        seen: days.results.map((row) => ({ name: row.name, first: hhmm(row.first), last: hhmm(row.last) })),
        notSeen,
        notEnrolled,
        retentionDays: PRESENCE_RETENTION_DAYS
      });
    } catch (error) {
      if (isMissingTable(error)) return c.json({ available: false, message: 'Migration 0011_presence.sql is not applied.' });
      throw error;
    }
  });

  app.post(
    '/api/admin/presence/pairings/:id/approve',
    adminOnly(async (c, secret) => {
      const db = c.env.DB;
      const id = c.req.param('id');
      const now = new Date();
      const row = await db
        .prepare("SELECT id, device_name FROM presence_pairings WHERE id = ? AND status = 'pending' AND expires_at > ?")
        .bind(id, now.toISOString())
        .first<{ id: string; device_name: string }>();
      if (!row) return refuse(c, 404, 'not_found', 'This pairing is gone or expired.');
      const tokenId = newId('ptok');
      const hash = await sha256Hex(await deriveToken(secret, row.id));
      await db.batch([
        db
          .prepare('INSERT INTO presence_tokens (id, token_hash, device_name, created_at) VALUES (?, ?, ?, ?)')
          .bind(tokenId, hash, row.device_name, now.toISOString()),
        db.prepare("UPDATE presence_pairings SET status = 'approved', token_id = ? WHERE id = ? AND status = 'pending'").bind(tokenId, row.id)
      ]);
      return c.json({ ok: true });
    })
  );

  app.post(
    '/api/admin/presence/pairings/:id/reject',
    adminOnly(async (c) => {
      const result = await c.env.DB
        .prepare("UPDATE presence_pairings SET status = 'rejected' WHERE id = ? AND status = 'pending'")
        .bind(c.req.param('id'))
        .run();
      return changes(result) === 1 ? c.json({ ok: true }) : refuse(c, 404, 'not_found', 'This pairing is gone.');
    })
  );

  app.post(
    '/api/admin/presence/tokens/:id/revoke',
    adminOnly(async (c) => {
      const result = await c.env.DB
        .prepare('UPDATE presence_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
        .bind(new Date().toISOString(), c.req.param('id'))
        .run();
      return changes(result) === 1 ? c.json({ ok: true }) : refuse(c, 404, 'not_found', 'Token not found or already revoked.');
    })
  );
}
