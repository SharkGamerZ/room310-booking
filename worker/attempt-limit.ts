/**
 * Slows down guessing of the office code (/api/join, /api/characters), the admin code (/api/admin/login) and the
 * display code (/api/tv/login).
 *
 * Wrong codes are rows in D1 (auth_attempts, migration 0009). Two limits per scope:
 *   - per address: 10 wrong codes in ten minutes (8 for the display code), then that address waits;
 *   - shared: 20 wrong codes in two minutes from all addresses together, then new networks wait. The window is short,
 *     so the wait is over two minutes after the guessing stops. A network that gave any right code in the last
 *     30 days (auth_trusted, migration 0012) and a browser that is signed in as a person are not held up by it.
 * A right code does not stay counted. A locked caller gets 429 with a Retry-After header, even for the right code.
 *
 * An attempt is written down BEFORE the code is compared and taken back when the code was right, so many requests
 * at the same moment see each other.
 *
 * Without the table (migration 0009 not applied yet) the limit is skipped and sign-in works as before. The address is stored only as a SHA-256, an IPv6 address cut to its /64 (one household is one
 * /64, and a guesser can rotate inside it for free).
 */
import type { Context } from 'hono';
import type { Bindings } from './env';
import { sha256Hex } from './db';

export const AUTH_MAX_FAILURES = 10;
export const DISPLAY_MAX_FAILURES = 8;
export const AUTH_WINDOW_MS = 10 * 60 * 1000;
/** The shared limit of a scope: wrong codes from every address together. */
export const SHARED_MAX_FAILURES = 20;
export const SHARED_WINDOW_MS = 2 * 60 * 1000;
export const TRUST_DAYS = 30;
export const AUTH_LOCKED_MESSAGE = 'Too many wrong codes from this connection. Try again in a few minutes.';
export const SHARED_LOCKED_MESSAGE = 'Too many wrong codes just now. Try again in two minutes.';

export type AuthScope = 'join' | 'admin' | 'display';
type AttemptContext = Context<{ Bindings: Bindings }>;

export function maxFailures(scope: AuthScope): number {
  return scope === 'display' ? DISPLAY_MAX_FAILURES : AUTH_MAX_FAILURES;
}

/** The caller's address as Cloudflare reports it, an IPv6 address cut to its /64. */
export function clientAddress(c: AttemptContext): string {
  const raw = (c.req.header('cf-connecting-ip') ?? '').trim().toLowerCase();
  if (raw === '') return 'unknown';
  if (!raw.includes(':')) return raw;
  if (raw.startsWith('::ffff:') && raw.includes('.')) return raw.slice(7); // IPv4 written as IPv6
  const [head, tail = ''] = raw.split('::');
  const first = head === '' ? [] : head.split(':');
  const last = raw.includes('::') && tail !== '' ? tail.split(':') : [];
  const groups = raw.includes('::')
    ? [...first, ...Array<string>(Math.max(0, 8 - first.length - last.length)).fill('0'), ...last]
    : first;
  return `${groups.slice(0, 4).join(':')}::/64`;
}

export async function addressKey(c: AttemptContext): Promise<string> {
  return sha256Hex(`room310-auth:${clientAddress(c)}`);
}

export interface Attempt {
  /** Seconds to wait, or 0 when the code may be looked at. */
  locked: number;
  /** True when the shared limit holds this caller, not their own. */
  shared: boolean;
  /** Wrong codes in the window if this one is wrong too: from this address, and from everybody (short window). */
  failures: number;
  sharedFailures: number;
  /** The code was right: forget this attempt and remember the network. */
  right: () => Promise<void>;
}

/** Keyed with the office code: the stored value cannot be turned back into an address without it, and a new code starts afresh. */
async function trustKey(c: AttemptContext): Promise<string> {
  return sha256Hex(`room310-trusted:${c.env.OFFICE_CODE ?? ''}:${clientAddress(c)}`);
}

function trustSince(now: Date): string {
  return new Date(now.getTime() - TRUST_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

async function isTrusted(c: AttemptContext, now: Date): Promise<boolean> {
  try {
    const row = await c.env.DB
      .prepare('SELECT 1 AS ok FROM auth_trusted WHERE address_key = ? AND at >= ?')
      .bind(await trustKey(c), trustSince(now))
      .first<{ ok: number }>();
    return row !== null;
  } catch {
    return false;
  }
}

/** Seconds until the oldest of `max` counted failures (newest first) leaves the window. */
function wait(rows: Array<{ at: string }>, max: number, windowMs: number, now: Date): number {
  const oldest = rows[max - 1] ?? rows[rows.length - 1];
  return oldest ? Math.max(1, Math.ceil((Date.parse(oldest.at) + windowMs - now.getTime()) / 1000)) : 1;
}

/**
 * Open one attempt at a code. When `locked` is 0 compare the code, then call `right()` for a right one; a wrong one
 * stays counted (log it with recordWrongCode in events.ts). `known`: the caller is already signed in as a person, so
 * the shared limit does not apply to them (their address keeps its own).
 */
export async function openAttempt(c: AttemptContext, scope: AuthScope, known = false, now = new Date()): Promise<Attempt> {
  const db = c.env.DB;
  const max = maxFailures(scope);
  const key = await addressKey(c);
  const since = new Date(now.getTime() - AUTH_WINDOW_MS).toISOString();
  const sharedSince = new Date(now.getTime() - SHARED_WINDOW_MS).toISOString();
  const exempt = known || (await isTrusted(c, now)) ? 1 : 0;
  type Times = { results: Array<{ at: string }> };
  let answer: [unknown, { results: Array<{ id: number }> }, Times, Times];
  try {
    // One batch is one transaction: requests that arrive together are counted one after the other. The row is only
    // written while there is room, so a refused try leaves nothing behind: it cannot make anybody's wait longer.
    answer = (await db.batch([
      db.prepare('DELETE FROM auth_attempts WHERE at < ?').bind(since),
      db
        .prepare(
          `INSERT INTO auth_attempts (scope, ip_hash, at) SELECT ?, ?, ?
           WHERE (SELECT COUNT(*) FROM auth_attempts WHERE scope = ? AND ip_hash = ? AND at >= ?) < ?
             AND (? = 1 OR (SELECT COUNT(*) FROM auth_attempts WHERE scope = ? AND at >= ?) < ?)
           RETURNING rowid AS id`
        )
        .bind(scope, key, now.toISOString(), scope, key, since, max, exempt, scope, sharedSince, SHARED_MAX_FAILURES),
      db
        .prepare('SELECT at FROM auth_attempts WHERE scope = ? AND ip_hash = ? AND at >= ? ORDER BY at DESC LIMIT ?')
        .bind(scope, key, since, max),
      db
        .prepare('SELECT at FROM auth_attempts WHERE scope = ? AND at >= ? ORDER BY at DESC LIMIT ?')
        .bind(scope, sharedSince, SHARED_MAX_FAILURES)
    ])) as typeof answer;
  } catch (error) {
    // No table yet: nothing to count. Any other error is not a free try: the request fails.
    if (!(error instanceof Error && /no such table/i.test(error.message))) throw error;
    return { locked: 0, shared: false, failures: 0, sharedFailures: 0, right: async () => {} };
  }
  const [, inserted, own, all] = answer;
  const id = inserted.results[0]?.id;
  const counts = { failures: own.results.length, sharedFailures: all.results.length };
  if (id === undefined) {
    const shared = own.results.length < max;
    const locked = shared ? wait(all.results, SHARED_MAX_FAILURES, SHARED_WINDOW_MS, now) : wait(own.results, max, AUTH_WINDOW_MS, now);
    return { ...counts, locked, shared, right: async () => {} };
  }
  return {
    ...counts,
    locked: 0,
    shared: false,
    right: async () => {
      try {
        await db.prepare('DELETE FROM auth_attempts WHERE rowid = ?').bind(id).run();
        await db.batch([
          db.prepare('DELETE FROM auth_trusted WHERE at < ?').bind(trustSince(now)),
          db
            .prepare('INSERT INTO auth_trusted (address_key, at) VALUES (?, ?) ON CONFLICT(address_key) DO UPDATE SET at = excluded.at')
            .bind(await trustKey(c), now.toISOString())
        ]);
      } catch {
        // worst case one right code stays counted for ten minutes, or the network is not remembered
      }
    }
  };
}

/** The 429 answer: the shared error shape, a Retry-After header, never cached. */
export function lockedResponse(c: AttemptContext, attempt: Pick<Attempt, 'locked' | 'shared'>): Response {
  c.header('Retry-After', String(attempt.locked));
  c.header('Cache-Control', 'no-store');
  return c.json(
    { error: 'too_many', message: attempt.shared ? SHARED_LOCKED_MESSAGE : AUTH_LOCKED_MESSAGE, retryAfter: attempt.locked },
    429 as 400
  );
}
