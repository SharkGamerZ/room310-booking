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
import { addressKey, AUTH_MAX_FAILURES, AUTH_WINDOW_MS, recordFailure, type AuthScope } from './attempt-limit';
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

/**
 * Log wrong codes as counts: one event for the first wrong code of a streak and one when the limit is reached
 * (the streak is then locked). Between the two nothing is written, so a guesser cannot flood the log.
 * `failures` is how many wrong codes the source has in the current window, this one included.
 */
export async function recordCodeFailure(
  c: EventContext,
  scope: AuthScope | 'display',
  failures: number,
  limit: number = AUTH_MAX_FAILURES
): Promise<void> {
  if (failures !== 1 && failures !== limit) return;
  await recordEvent(c.env.DB, {
    personId: null,
    actor: ACTOR_SYSTEM,
    action: 'auth.code_failed',
    quiet: true,
    device: deviceHint(c.req.header('user-agent')),
    detail: {
      scope,
      failures,
      locked: failures >= limit,
      windowMinutes: Math.round(AUTH_WINDOW_MS / 60_000),
      src: await sourceTag(c)
    }
  });
}

/**
 * A wrong office or admin code: count it for the rate limit (attempt-limit.ts) and log it as a count in the
 * history. Never throws, never stores the code.
 */
export async function recordWrongCode(c: EventContext, scope: AuthScope): Promise<void> {
  await recordFailure(c, scope);
  try {
    await recordCodeFailure(c, scope, await failuresInWindow(c, scope));
  } catch (error) {
    console.error('wrong code not logged', error);
  }
}

/** Wrong codes of one source in the current window, read from the rate limit table. 0 when it is not there. */
export async function failuresInWindow(c: EventContext, scope: AuthScope, now = new Date()): Promise<number> {
  try {
    const since = new Date(now.getTime() - AUTH_WINDOW_MS).toISOString();
    const row = await c.env.DB
      .prepare('SELECT COUNT(*) AS n FROM auth_attempts WHERE scope = ? AND ip_hash = ? AND at >= ?')
      .bind(scope, await addressKey(c), since)
      .first<{ n: number }>();
    return Number(row?.n ?? 0);
  } catch {
    return 0;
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
    }
  } catch {
    // table missing: leave zeros
  }
  try {
    const row = await db
      .prepare('SELECT COUNT(*) AS n FROM display_attempts WHERE at >= ?')
      .bind(since)
      .first<{ n: number }>();
    counts.display = Number(row?.n ?? 0);
  } catch {
    // table missing: leave zero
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
