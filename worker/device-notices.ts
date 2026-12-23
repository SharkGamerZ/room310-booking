/**
 * "A new device signed in as you." The office code is shared, so anyone who has it can sign in as any member: the
 * member's other devices are told, and a trusted one can sign the new one out.
 *
 * Trusted (table device_trust) is a device that is older than the notices (migration 0013), the first one the member
 * ever had, or one confirmed by a trusted device ("That was me") or by the admin. Trust is written when it is given and
 * only decides about other devices, never about booking or reading.
 *
 *  - A trusted device sees every device of the member that is not trusted, older or newer, and confirms it or signs it
 *    out, for everybody. "That wasn't me" can take all of them at once.
 *  - Any other device gets one line about all of them (how many, never the kind, only the day of one from before its
 *    own) and can only close it for itself. Without a trusted device nobody signs anybody out, the admin decides.
 *  - The first device ever may be a stranger's who came before the member did. It is trusted, so a device that is not
 *    hears about it like about the others. After an admin merge the devices that came along hear who is trusted there.
 *  - A visit that ended is told for 30 days, all of them in one line.
 *
 * New devices are limited per member AND network: a stranger who uses it up holds up nobody on another network, and
 * removing or confirming the devices frees it at once.
 */
import type { Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Bindings, D1Database, D1PreparedStatement } from './env';
import { ACTOR_ADMIN, changesOf, deviceHint, eventStatement, newId, nowIso, sha256Hex } from './db';
import { clientAddress } from './attempt-limit';
import { todayInRome } from './rules';

type AppContext = Context<{ Bindings: Bindings }>;

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 400;
/** How long an ended visit is told. */
export const VISIT_DAYS = 30;
/** Most devices in one answer; the next ones follow once these are answered. */
const MAX_SHOWN = 20;
export const NEW_DEVICES_MAX = 10;
export const NEW_DEVICES_WINDOW_MS = 60 * 60 * 1000;

export interface DeviceNotice {
  id: string;
  /** Time of the sign-in; only the day (`YYYY-MM-DD`) for an earlier one shown to a device that is not trusted. */
  at: string;
  /** Coarse kind of device ("iPhone, Safari"), null when unknown or when this device is not trusted. */
  device: string | null;
  /** False when that device is signed out already. */
  active: boolean;
  /** True when it was there before this device. */
  earlier: boolean;
  /** This device is trusted: it may confirm that one or sign it out. */
  canRemove: boolean;
  /** Active: devices this line stands for (trusted: all that nobody confirmed). Ended: visits told by this one line. */
  total: number;
  /** Visits that ended, told by the same line about signed-in devices. Only for a device that is not trusted. */
  ended: number;
  /** One of the devices of this line is trusted. Only for a device that is not. */
  confirmed: boolean;
}

const ago = (ms: number, from = Date.now()): string => new Date(from - ms).toISOString();

/** Row `d` of devices is trusted. */
const TRUSTED = 'EXISTS (SELECT 1 FROM device_trust t WHERE t.device_id = d.id AND t.person_id = d.person_id)';
/** Same for the device of notice `n`, signed in or not. */
const KNOWN = 'EXISTS (SELECT 1 FROM device_trust t WHERE t.device_id = n.device_id AND t.person_id = n.person_id)';
/**
 * Known to a device that is not trusted itself: not the first device ever, which nobody confirmed, and not a row that
 * a merge wrote to tell about a trusted device (id 'm-...').
 */
const KNOWN_TO_OTHERS = `(n.id NOT LIKE 'm-%' AND EXISTS
  (SELECT 1 FROM device_trust t WHERE t.device_id = n.device_id AND t.person_id = n.person_id AND t.how <> 'first'))`;
const ACTIVE = 'EXISTS (SELECT 1 FROM devices d WHERE d.id = n.device_id AND d.person_id = n.person_id)';

/** The rows for one sign-in, also of a new character; they go in the batch that adds the device, before its log row. */
export function noticeStatements(
  db: D1Database,
  notice: { personId: string; deviceId: string; at: string; hint: string | null }
): D1PreparedStatement[] {
  const { personId, deviceId, at, hint } = notice;
  return [
    db.prepare('DELETE FROM device_notices WHERE person_id = ? AND at < ?').bind(personId, ago(KEEP_DAYS * DAY_MS, Date.parse(at))),
    db
      .prepare(
        `INSERT INTO device_trust (device_id, person_id, at, how) SELECT ?, ?, ?, 'first'
         WHERE NOT EXISTS (SELECT 1 FROM devices WHERE person_id = ? AND id <> ?)
           AND NOT EXISTS (SELECT 1 FROM device_notices WHERE person_id = ?)
           AND NOT EXISTS (SELECT 1 FROM device_trust WHERE person_id = ?)
           AND NOT EXISTS (SELECT 1 FROM events WHERE person_id = ? AND action IN ('join', 'link'))`
      )
      .bind(deviceId, personId, at, personId, deviceId, personId, personId, personId),
    db
      .prepare('INSERT INTO device_notices (id, person_id, device_id, at, hint) VALUES (?, ?, ?, ?, ?)')
      .bind(newId('n'), personId, deviceId, at, hint)
  ];
}

/** Trust given by the admin. Nothing happens when the device is gone. */
function trustStatement(db: D1Database, deviceId: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO device_trust (device_id, person_id, at, how) SELECT id, person_id, ?, 'admin' FROM devices WHERE id = ?
       ON CONFLICT (device_id) DO UPDATE SET person_id = excluded.person_id, at = excluded.at, how = excluded.how`
    )
    .bind(nowIso(), deviceId);
}

/** Take a place for one more device of this member from this network. False: the limit of the last hour is reached. */
export async function takeSignin(c: AppContext, personId: string, deviceId: string, at: string): Promise<boolean> {
  const db = c.env.DB;
  const bucket = await sha256Hex(`room310-signin:${c.env.OFFICE_CODE ?? ''}:${personId}:${clientAddress(c)}`);
  const since = ago(NEW_DEVICES_WINDOW_MS, Date.parse(at));
  const results = await db.batch([
    db.prepare('DELETE FROM device_signins WHERE at < ?').bind(since),
    db
      .prepare(
        `INSERT INTO device_signins (device_id, bucket, at) SELECT ?, ?, ?
         WHERE (SELECT COUNT(*) FROM device_signins WHERE bucket = ?) < ?`
      )
      .bind(deviceId, bucket, at, bucket, NEW_DEVICES_MAX)
  ]);
  return changesOf(results[1]) > 0;
}

/** What goes with a device the admin signs out: its notice is settled, its trust ends, its place is free again. */
export function forgetDeviceStatements(db: D1Database, deviceId: string): D1PreparedStatement[] {
  return [
    db.prepare('UPDATE device_notices SET removed_at = ? WHERE device_id = ? AND removed_at IS NULL').bind(nowIso(), deviceId),
    db.prepare('DELETE FROM device_trust WHERE device_id = ?').bind(deviceId),
    db.prepare('DELETE FROM device_signins WHERE device_id = ?').bind(deviceId)
  ];
}

/**
 * For an admin merge, before the merged person is deleted: their notices move along, and a device that has none gets
 * one, so the devices of the person they join hear about it. Their trust does not move: it was given by the merged
 * character, which anybody can create. They are told which devices are trusted now by rows with an id 'm-...', which only
 * devices that are not trusted ever see; a first device that has its own row is told by that one.
 */
export function mergeNoticeStatements(db: D1Database, fromId: string, toId: string): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM device_trust WHERE person_id = ?').bind(fromId),
    db.prepare("DELETE FROM device_notices WHERE person_id = ? AND id LIKE 'm-%'").bind(fromId),
    db.prepare('UPDATE device_notices SET person_id = ? WHERE person_id = ?').bind(toId, fromId),
    db
      .prepare(
        `INSERT INTO device_notices (id, person_id, device_id, at)
         SELECT 'n-' || d.id, ?, d.id, d.created_at FROM devices d
         WHERE d.person_id = ? AND NOT EXISTS (SELECT 1 FROM device_notices n WHERE n.device_id = d.id)`
      )
      .bind(toId, fromId),
    db
      .prepare(
        `INSERT OR IGNORE INTO device_notices (id, person_id, device_id, at)
         SELECT 'm-' || d.id, d.person_id, d.id, d.created_at FROM devices d
         JOIN device_trust t ON t.device_id = d.id AND t.person_id = d.person_id
         WHERE d.person_id = ?
           AND NOT (t.how = 'first' AND EXISTS (SELECT 1 FROM device_notices n WHERE n.device_id = d.id AND n.person_id = d.person_id))`
      )
      .bind(toId)
  ];
}

interface Me {
  id: string;
  person_id: string;
  created_at: string;
  trusted: number;
}

async function deviceOfToken(db: D1Database, token: string): Promise<Me | null> {
  return db
    .prepare(`SELECT d.id, d.person_id, d.created_at, ${TRUSTED} AS trusted FROM devices d WHERE d.token_hash = ?`)
    .bind(await sha256Hex(token))
    .first<Me>();
}

/**
 * Notices `n` that are open for `me`, with their three parameters. Closing one for itself ("seen") counts only while
 * the device is not trusted: what a trusted one answers is settled for everybody and needs no such row.
 */
const OPEN = 'n.person_id = ? AND n.device_id <> ? AND n.removed_at IS NULL';
const NOT_CLOSED = 'NOT EXISTS (SELECT 1 FROM device_notice_seen s WHERE s.notice_id = n.id AND s.device_id = ?)';
const openFor = (me: Me): { sql: string; params: string[] } =>
  me.trusted === 1
    ? { sql: `${OPEN} AND NOT ${KNOWN}`, params: [me.person_id, me.id] }
    : { sql: `${OPEN} AND NOT ${KNOWN_TO_OTHERS} AND ${NOT_CLOSED}`, params: [me.person_id, me.id, me.id] };

/**
 * The open notices of the device behind this session. Trusted: signed-in devices, then one line for ended visits. Any
 * other device: a single line for everything, so a browser that signs in every day has one tap a day at most. Never
 * breaks the page.
 */
export async function openNotices(db: D1Database, token: string | undefined): Promise<DeviceNotice[]> {
  if (!token) return [];
  try {
    const me = await deviceOfToken(db, token);
    if (!me) return [];
    const open = openFor(me);
    type Row = { id: string; at: string; hint: string | null; total: number; confirmed: number };
    const trusted = me.trusted === 1;
    const [active, ended] = await Promise.all([
      db
        .prepare(
          `SELECT n.id, n.at, n.hint,
                  ${trusted ? `(SELECT COUNT(*) FROM devices d WHERE d.person_id = ? AND d.id <> ? AND NOT ${TRUSTED})` : 'COUNT(*) OVER ()'} AS total,
                  MAX(${KNOWN}) OVER () AS confirmed
           FROM device_notices n WHERE ${open.sql} AND ${ACTIVE}
           ORDER BY n.at DESC, n.id LIMIT ${trusted ? MAX_SHOWN : 1}`
        )
        .bind(...(trusted ? [me.person_id, me.id] : []), ...open.params)
        .all<Row>(),
      db
        .prepare(
          `SELECT n.id, n.at, n.hint, COUNT(*) OVER () AS total, 0 AS confirmed
           FROM device_notices n WHERE ${open.sql} AND n.at >= ? AND NOT ${ACTIVE}
           ORDER BY n.at DESC, n.id LIMIT 1`
        )
        .bind(...open.params, ago(VISIT_DAYS * DAY_MS))
        .all<Row>()
    ]);
    const view = (row: Row, isActive: boolean): DeviceNotice => {
      const earlier = row.at <= me.created_at;
      return {
        id: row.id,
        at: earlier && !trusted ? todayInRome(new Date(row.at)) : row.at,
        device: trusted ? row.hint : null,
        active: isActive,
        earlier,
        canRemove: trusted,
        total: row.total,
        ended: 0,
        confirmed: row.confirmed === 1
      };
    };
    const [device] = active.results;
    const [visit] = ended.results;
    if (!trusted && device && visit) {
      // Told together, so closed together: the answer covers everything up to the later one of the two.
      return [{ ...view(device, true), id: visit.at > device.at ? visit.id : device.id, ended: visit.total }];
    }
    return [...active.results.map((row) => view(row, true)), ...ended.results.map((row) => view(row, false))];
  } catch (error) {
    console.error('device notices not readable', error);
    return [];
  }
}

export function registerDeviceNotices(
  app: Hono<{ Bindings: Bindings }>,
  deps: {
    currentPerson: (c: AppContext) => Promise<{ id: string; name: string } | null>;
    isAdmin: (c: AppContext) => Promise<boolean>;
    sessionCookie: string;
  }
): void {
  /**
   * { mine: true }               "That was me" from a trusted device. From any other: close this one and all before it, here
   * { mine: true, visits: true } trusted: close this ended visit and the ones before it
   * { mine: false }              "That wasn't me": signs that device out (trusted devices only)
   * { mine: false, all: true }   signs out every device of the member that nobody confirmed (trusted devices only)
   */
  app.post('/api/device-notices/:id', async (c) => {
    c.header('Cache-Control', 'no-store');
    const person = await deps.currentPerson(c);
    const token = getCookie(c, deps.sessionCookie);
    const db = c.env.DB;
    const me = person && token ? await deviceOfToken(db, token) : null;
    if (!person || !me || me.person_id !== person.id) return c.json({ error: 'sign_in', message: 'Sign in to continue.' }, 401);

    let body: Record<string, unknown> | null = null;
    try {
      body = (await c.req.json()) as Record<string, unknown> | null;
    } catch {
      body = null;
    }
    const mine = body?.mine;
    if (typeof mine !== 'boolean') return c.json({ error: 'answer', message: 'Say if that was you.' }, 400);

    const open = openFor(me);
    const row = await db
      .prepare(`SELECT n.id, n.at, n.hint, n.device_id, ${ACTIVE} AS active FROM device_notices n WHERE ${open.sql} AND n.id = ?`)
      .bind(...open.params, c.req.param('id'))
      .first<{ id: string; at: string; hint: string | null; device_id: string; active: number }>();
    if (!row) return c.json({ error: 'not_found', message: 'That was already answered.' }, 404);
    if (!mine && me.trusted !== 1) {
      return c.json({ error: 'not_trusted', message: 'This device is not confirmed yet. Ask the admin to remove the other one.' }, 403);
    }

    if (mine && me.trusted !== 1) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO device_notice_seen (notice_id, device_id)
           SELECT n.id, d.id FROM device_notices n JOIN devices d ON d.id = ? WHERE ${open.sql} AND n.at <= ?`
        )
        .bind(me.id, ...open.params, row.at)
        .run();
      return c.json({ ok: true, removed: 0 });
    }

    // Everything below needs trust, checked again inside the batch: this device may have been signed out, or its
    // trust taken, since the lookup.
    const still = `EXISTS (SELECT 1 FROM devices d WHERE d.id = ? AND d.person_id = ? AND ${TRUSTED})`;
    const stillParams = [me.id, person.id];

    if (mine) {
      // What the answer covers: this device, or with `visits` every ended visit up to it.
      const visits = body?.visits === true && row.active !== 1;
      const covered = visits ? { sql: `n.at <= ? AND NOT ${ACTIVE}`, param: row.at } : { sql: 'n.id = ?', param: row.id };
      const results = await db.batch([
        db
          .prepare(
            `INSERT OR IGNORE INTO device_trust (device_id, person_id, at, how)
             SELECT n.device_id, n.person_id, ?, 'device' FROM device_notices n
             WHERE ${open.sql} AND ${covered.sql} AND ${still}`
          )
          .bind(nowIso(), ...open.params, covered.param, ...stillParams),
        db
          .prepare(
            `DELETE FROM device_signins WHERE device_id IN
               (SELECT device_id FROM device_trust WHERE person_id = ?)`
          )
          .bind(person.id)
      ]);
      if (changesOf(results[0]) === 0) return c.json({ error: 'changed', message: 'That did not work. Try again.' }, 409);
      return c.json({ ok: true, removed: 0 });
    }

    const all = body?.all === true;
    // The devices to go, as rows `d`: never this one, never a trusted one.
    const gone = `d.person_id = ? AND d.id <> ? AND NOT ${TRUSTED}${all ? '' : ' AND d.id = ?'}`;
    const goneParams = [person.id, me.id, ...(all ? [] : [row.device_id])];
    const count = await db
      .prepare(`SELECT COUNT(*) AS n FROM devices d WHERE ${gone}`)
      .bind(...goneParams)
      .first<{ n: number }>();
    const results = await db.batch([
      eventStatement(
        db,
        {
          personId: person.id,
          actor: person.id,
          personName: person.name,
          action: 'auth.device_removed',
          device: deviceHint(c.req.header('user-agent')),
          detail: { deviceId: row.device_id, signedInAt: row.at, removedDevice: row.hint, count: count?.n ?? 0, all }
        },
        {
          sql: `${still} AND EXISTS (SELECT 1 FROM device_notices WHERE id = ? AND removed_at IS NULL)`,
          params: [...stillParams, row.id]
        }
      ),
      db
        .prepare(
          `UPDATE device_notices SET removed_at = ? WHERE removed_at IS NULL AND person_id = ?
             AND (id = ? OR device_id IN (SELECT d.id FROM devices d WHERE ${gone})) AND ${still}`
        )
        .bind(nowIso(), person.id, row.id, ...goneParams, ...stillParams),
      db
        .prepare(`DELETE FROM device_signins WHERE device_id IN (SELECT d.id FROM devices d WHERE ${gone}) AND ${still}`)
        .bind(...goneParams, ...stillParams),
      db
        .prepare(`DELETE FROM devices WHERE id IN (SELECT d.id FROM devices d WHERE ${gone}) AND ${still}`)
        .bind(...goneParams, ...stillParams)
    ]);
    if (changesOf(results[1]) === 0) return c.json({ error: 'changed', message: 'That did not work. Try again.' }, 409);
    return c.json({ ok: true, removed: changesOf(results[3]) });
  });

  /** The admin confirms a device: for a member who lost their trusted one, or never had one. */
  app.post('/api/admin/devices/:id/trust', async (c) => {
    if (!(await deps.isAdmin(c))) return c.json({ error: 'admin_required', message: 'Enter the admin code.' }, 401);
    const db = c.env.DB;
    const device = await db
      .prepare(`SELECT d.id, d.person_id, d.created_at, ${TRUSTED} AS trusted FROM devices d WHERE d.id = ?`)
      .bind(c.req.param('id'))
      .first<Me>();
    if (!device) return c.json({ error: 'not_found', message: 'Device not found.' }, 404);
    if (device.trusted !== 1) {
      await db.batch([
        eventStatement(
          db,
          {
            personId: device.person_id,
            actor: ACTOR_ADMIN,
            action: 'admin.device_trust',
            device: deviceHint(c.req.header('user-agent')),
            detail: { deviceId: device.id, linkedAt: device.created_at }
          },
          { sql: 'EXISTS (SELECT 1 FROM devices WHERE id = ?)', params: [device.id] }
        ),
        trustStatement(db, device.id),
        db.prepare('DELETE FROM device_signins WHERE device_id = ?').bind(device.id)
      ]);
    }
    return c.json({ ok: true });
  });
}
