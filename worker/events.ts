/**
 * Writing to the history log without ever hurting the request that caused it.
 *
 * The app's own mutations log inside the same D1 batch as the change (see eventStatement in db.ts), so "logged"
 * and "happened" cannot drift apart. Everything in THIS file is the other kind of write: an event about
 * something that has no row of its own to stay in step with (a wrong code, an admin sign-in, a plugin's own
 * event). Those are best effort: they never throw, never delay the answer more than one insert, and a missing
 * table or a full disk costs a log line, not a failed request.
 *
 * What is logged: no code, no address. A wrong-code event carries the scope (office, admin, display), a failure
 * count and a short hash of the caller's address, so several tries from one place read as one story.
 * Documented in docs/event-log.md.
 */
import type { Context } from 'hono';
import type { Bindings, D1Database } from './env';
import { ACTOR_ADMIN, ACTOR_SYSTEM, deviceHint, logEvent, type EventInput } from './db';
import {
  addressKey,
  AUTH_WINDOW_MS,
  maxFailures,
  SHARED_MAX_FAILURES,
  SHARED_WINDOW_MS,
  type Attempt,
  type AuthScope
} from './attempt-limit';
import { pluginKind } from '../src/lib/event-kinds';

type EventContext = Context<{ Bindings: Bindings }>;

/** Write one event, swallow any failure. True when the row was written. */
export async function recordEvent(db: D1Database, event: EventInput): Promise<boolean> {
  try {
    await logEvent(db, event);
    return true;
  } catch (error) {
    console.error('history event not written', event.action, error);
    return false;
  }
}

export interface PluginEventInput {
  /** Plugin id: lower-case words and dashes, `tea-rota`. */
  pluginId: string;
  /** Event name inside the plugin: lower-case with underscores, `slot_taken`. */
  name: string;
  /** The person it is about, if any. */
  personId?: string | null;
  /** Who did it: a person id, 'admin' or 'system' (default: the person, else 'system'). */
  actor?: string | null;
  /** A small JSON object. Cut to 2048 characters of JSON. */
  payload?: Record<string, unknown> | null;
  /** The one-line sentence the History tab shows (up to 160 characters). Optional. */
  text?: string | null;
  /** History only: does not move the live version counter (default true, plugins rarely change the room). */
  quiet?: boolean;
}

/**
 * The write API for plugins: `plugin.<id>.<name>` events with a payload. Returns false when the id or name is
 * not allowed or the write failed; never throws.
 */
export async function recordPluginEvent(db: D1Database, input: PluginEventInput): Promise<boolean> {
  const kind = pluginKind(input.pluginId, input.name);
  if (kind === null) return false;
  const payload: Record<string, unknown> = { ...(input.payload ?? {}) };
  if (typeof input.text === 'string' && input.text.trim() !== '') payload.text = input.text.trim().slice(0, 160);
  return recordEvent(db, {
    personId: input.personId ?? null,
    actor: input.actor ?? input.personId ?? ACTOR_SYSTEM,
    action: kind,
    quiet: input.quiet ?? true,
    detail: payload
  });
}

/** The first eight characters of the address hash: enough to tell sources apart, useless to find an address. */
async function sourceTag(c: EventContext): Promise<string> {
  return (await addressKey(c)).slice(0, 8);
}

/** Below this many recent wrong codes from everybody, the first one of each address gets a log line of its own. */
const QUIET_ABOVE = 10;

/**
 * A wrong code. It is already counted for the rate limit (openAttempt in attempt-limit.ts); this logs it in the
 * history as a count: one event for the first wrong code of a streak and one when the address reaches its limit,
 * plus one (at most every ten minutes per scope) when the shared limit is reached. Between those nothing is
 * written, so a guesser cannot flood the log. Never throws, never stores the code.
 */
export async function recordWrongCode(c: EventContext, scope: AuthScope, attempt: Attempt): Promise<void> {
  const { failures, sharedFailures } = attempt;
  const limit = maxFailures(scope);
  const everyone = sharedFailures >= SHARED_MAX_FAILURES && (await firstAlert(c, scope));
  if (!everyone && failures !== limit && !(failures === 1 && sharedFailures <= QUIET_ABOVE)) return;
  await recordEvent(c.env.DB, {
    personId: null,
    actor: ACTOR_SYSTEM,
    action: 'auth.code_failed',
    quiet: true,
    device: deviceHint(c.req.header('user-agent')),
    detail: {
      scope,
      failures: everyone ? sharedFailures : failures,
      locked: everyone || failures >= limit,
      ...(everyone ? { everyone: true } : {}),
      windowMinutes: Math.round((everyone ? SHARED_WINDOW_MS : AUTH_WINDOW_MS) / 60_000),
      src: await sourceTag(c)
    }
  });
}

/** True once per ten minutes and scope: a marker row next to the attempts (pruned with them) says it was logged. */
async function firstAlert(c: EventContext, scope: AuthScope, now = new Date()): Promise<boolean> {
  try {
    const marker = `alert:${scope}`;
    const result = await c.env.DB
      .prepare(
        `INSERT INTO auth_attempts (scope, ip_hash, at) SELECT ?, '', ?
         WHERE NOT EXISTS (SELECT 1 FROM auth_attempts WHERE scope = ? AND at >= ?)`
      )
      .bind(marker, now.toISOString(), marker, new Date(now.getTime() - AUTH_WINDOW_MS).toISOString())
      .run();
    return Number((result.meta as { changes?: number } | undefined)?.changes ?? 0) === 1;
  } catch {
    return false;
  }
}

/** Wrong codes of every source, per scope, over the last window: the numbers for the History tab. */
export async function currentFailureCounts(
  db: D1Database,
  now = new Date()
): Promise<{ join: number; admin: number; display: number; windowMinutes: number }> {
  const since = new Date(now.getTime() - AUTH_WINDOW_MS).toISOString();
  const counts = { join: 0, admin: 0, display: 0, windowMinutes: Math.round(AUTH_WINDOW_MS / 60_000) };
  try {
    const rows = await db
      .prepare('SELECT scope, COUNT(*) AS n FROM auth_attempts WHERE at >= ? GROUP BY scope')
      .bind(since)
      .all<{ scope: string; n: number }>();
    for (const row of rows.results) {
      if (row.scope === 'join') counts.join = Number(row.n);
      if (row.scope === 'admin') counts.admin = Number(row.n);
      if (row.scope === 'display') counts.display = Number(row.n);
    }
  } catch {
    // table missing: leave zeros
  }
  return counts;
}

/** The admin signed in or out: a quiet row, no code, a device hint. */
export async function recordAdminSession(c: EventContext, kind: 'auth.admin_login' | 'auth.admin_logout'): Promise<void> {
  await recordEvent(c.env.DB, {
    personId: null,
    actor: ACTOR_ADMIN,
    action: kind,
    quiet: true,
    device: deviceHint(c.req.header('user-agent'))
  });
}
