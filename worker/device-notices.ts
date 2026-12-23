/**
 * "A new device signed in as you." The office code is shared, so anyone who has it can sign in as any member: the
 * member's other devices are told, and can sign the new one out.
 *
 * Who may see and answer a notice: only a device of the same person that signed in BEFORE the new one. The new device
 * therefore never sees its own notice, cannot wave it away for the others, and cannot sign out the devices that were
 * there first. "That was me" counts for the device that says it; "that wasn't me" removes the new device for good and
 * settles the notice everywhere.
 *
 * The notice stays when the new device has signed out by itself (`active: false`), so a short visit is told too.
 *
 * Somebody can also sign in while the member has no device at all. The member's next device is then the newer one, so
 * it is told about that sign-in (`earlier: true`) but cannot remove it: the site cannot know which of the two is
 * right, the admin can. Only sign-ins that are still active and that no older device has confirmed are told this way.
 */
import type { Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Bindings, D1Database, D1PreparedStatement } from './env';
import { changesOf, deviceHint, eventStatement, newId, nowIso, sha256Hex } from './db';

type AppContext = Context<{ Bindings: Bindings }>;

const KEEP_DAYS = 400;
/** Most notices in one answer; the next ones follow once these are answered. */
const MAX_SHOWN = 20;

export interface DeviceNotice {
  id: string;
  at: string;
  /** Coarse kind of device ("iPhone, Safari"), null when the browser gave none. */
  device: string | null;
  /** False when that device is signed out already. */
  active: boolean;
  /** True when it was there before this device: this device can only close the notice, not sign it out. */
  earlier: boolean;
}

/** The rows for one sign-in as an existing member; they go in the batch that adds the device. */
export function noticeStatements(
  db: D1Database,
  notice: { personId: string; deviceId: string; at: string; hint: string | null }
): D1PreparedStatement[] {
  const cutoff = new Date(Date.parse(notice.at) - KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
  return [
    db.prepare('DELETE FROM device_notices WHERE person_id = ? AND at < ?').bind(notice.personId, cutoff),
    db
      .prepare('INSERT INTO device_notices (id, person_id, device_id, at, hint) VALUES (?, ?, ?, ?, ?)')
      .bind(newId('n'), notice.personId, notice.deviceId, notice.at, notice.hint)
  ];
}

const ACTIVE = 'EXISTS (SELECT 1 FROM devices d WHERE d.id = n.device_id AND d.person_id = n.person_id)';

/**
 * Notices `n` that the device `me` may see (the rules at the top). A row with `earlier` = 1 may only be closed. "That
 * was me" from a device that is newer than the sign-in itself does not count as a confirmation for others.
 */
const OPEN_FOR_ME = `FROM devices me JOIN device_notices n
    ON n.person_id = me.person_id AND n.device_id <> me.id AND n.removed_at IS NULL
  WHERE me.token_hash = ?
    AND NOT EXISTS (SELECT 1 FROM device_notice_seen s WHERE s.notice_id = n.id AND s.device_id = me.id)
    AND (n.at > me.created_at OR (${ACTIVE} AND NOT EXISTS (
      SELECT 1 FROM device_notice_seen s JOIN devices o ON o.id = s.device_id
      WHERE s.notice_id = n.id AND o.person_id = n.person_id AND o.created_at < n.at)))`;
const EARLIER = '(n.at <= me.created_at) AS earlier';

/**
 * For an admin merge, before the merged person is deleted: their notices move along, and a device that has none (the
 * first one of a character) gets one, so the devices of the person they join hear about it.
 */
export function mergeNoticeStatements(db: D1Database, fromId: string, toId: string): D1PreparedStatement[] {
  return [
    db.prepare('UPDATE device_notices SET person_id = ? WHERE person_id = ?').bind(toId, fromId),
    db
      .prepare(
        `INSERT INTO device_notices (id, person_id, device_id, at)
         SELECT 'n-' || d.id, ?, d.id, d.created_at FROM devices d
         WHERE d.person_id = ? AND NOT EXISTS (SELECT 1 FROM device_notices n WHERE n.device_id = d.id)`
      )
      .bind(toId, fromId)
  ];
}

/** The open notices of the device behind this session: signed-in devices first (visits cannot bury them), then newest. Never breaks the page it is shown on. */
export async function openNotices(db: D1Database, token: string | undefined): Promise<DeviceNotice[]> {
  if (!token) return [];
  try {
    const rows = await db
      .prepare(
        `SELECT n.id, n.at, n.hint, ${ACTIVE} AS active, ${EARLIER}
         ${OPEN_FOR_ME} ORDER BY active DESC, earlier, n.at DESC, n.id LIMIT ${MAX_SHOWN}`
      )
      .bind(await sha256Hex(token))
      .all<{ id: string; at: string; hint: string | null; active: number; earlier: number }>();
    return rows.results.map((row) => ({
      id: row.id,
      at: row.at,
      device: row.hint,
      active: row.active === 1,
      earlier: row.earlier === 1
    }));
  } catch (error) {
    console.error('device notices not readable', error);
    return [];
  }
}

export function registerDeviceNotices(
  app: Hono<{ Bindings: Bindings }>,
  deps: { currentPerson: (c: AppContext) => Promise<{ id: string; name: string } | null>; sessionCookie: string }
): void {
  /** Body { mine: true } = "that was me", { mine: false } = "that wasn't me": signs the new device out. */
  app.post('/api/device-notices/:id', async (c) => {
    c.header('Cache-Control', 'no-store');
    const person = await deps.currentPerson(c);
    const token = getCookie(c, deps.sessionCookie);
    if (!person || !token) return c.json({ error: 'sign_in', message: 'Sign in to continue.' }, 401);

    let mine: unknown;
    try {
      mine = ((await c.req.json()) as Record<string, unknown> | null)?.mine;
    } catch {
      mine = undefined;
    }
    if (typeof mine !== 'boolean') return c.json({ error: 'answer', message: 'Say if that was you.' }, 400);

    const db = c.env.DB;
    const row = await db
      .prepare(`SELECT n.id, n.at, n.hint, n.device_id, me.id AS me_id, ${EARLIER} ${OPEN_FOR_ME} AND n.id = ?`)
      .bind(await sha256Hex(token), c.req.param('id'))
      .first<{ id: string; at: string; hint: string | null; device_id: string; me_id: string; earlier: number }>();
    if (!row) return c.json({ error: 'not_found', message: 'That was already answered.' }, 404);
    if (!mine && row.earlier === 1) {
      return c.json({ error: 'earlier_device', message: 'That device was here before this one. Ask the admin to remove it.' }, 403);
    }

    if (mine) {
      await db
        .prepare(
          `INSERT OR IGNORE INTO device_notice_seen (notice_id, device_id)
           SELECT ?, id FROM devices WHERE id = ?`
        )
        .bind(row.id, row.me_id)
        .run();
      return c.json({ ok: true, removed: false });
    }

    // The answer counts only while the device that gives it is still signed in: one that an older device has just
    // signed out can no longer sign out others. Checked inside the batch, not only above.
    const stillHere = 'EXISTS (SELECT 1 FROM devices WHERE id = ? AND person_id = ?)';
    const results = await db.batch([
      eventStatement(
        db,
        {
          personId: person.id,
          actor: person.id,
          personName: person.name,
          action: 'auth.device_removed',
          device: deviceHint(c.req.header('user-agent')),
          detail: { deviceId: row.device_id, signedInAt: row.at, removedDevice: row.hint }
        },
        {
          sql: `${stillHere} AND EXISTS (SELECT 1 FROM device_notices WHERE id = ? AND removed_at IS NULL)`,
          params: [row.me_id, person.id, row.id]
        }
      ),
      db
        .prepare(`UPDATE device_notices SET removed_at = ? WHERE id = ? AND removed_at IS NULL AND ${stillHere}`)
        .bind(nowIso(), row.id, row.me_id, person.id),
      db
        .prepare(`DELETE FROM devices WHERE id = ? AND person_id = ? AND ${stillHere}`)
        .bind(row.device_id, person.id, row.me_id, person.id)
    ]);
    // Nothing written: this device was signed out, or the notice was answered, since the lookup above.
    if (changesOf(results[1]) === 0) {
      return c.json({ error: 'changed', message: 'That did not work. Try again.' }, 409);
    }
    return c.json({ ok: true, removed: changesOf(results[2]) > 0 });
  });
}
