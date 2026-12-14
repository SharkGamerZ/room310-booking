/**
 * Slows down guessing of the office code (/api/join, /api/characters) and the admin code (/api/admin/login).
 *
 * Same idea as the display pairing code (display.ts): wrong codes are rows in D1 (table auth_attempts, migration
 * 0009) and a window of ten minutes is counted. Differences: it counts per caller address (the display code is
 * one global counter), and only wrong codes are counted, so an office behind one NAT signing in with the right
 * code is never slowed down. A locked address gets 429 with a Retry-After header, even for the right code.
 *
 * Fail open: if D1 cannot answer (the migration is not applied yet), the limit is skipped and sign-in works
 * as before. The address is stored only as a SHA-256, an IPv6 address cut to its /64 (one household is one
 * /64, and a guesser can rotate inside it for free).
 */
import type { Context } from 'hono';
import type { Bindings } from './env';
import { sha256Hex } from './db';

export const AUTH_MAX_FAILURES = 10;
export const AUTH_WINDOW_MS = 10 * 60 * 1000;
export const AUTH_LOCKED_MESSAGE = 'Too many wrong codes from this connection. Try again in a few minutes.';

export type AuthScope = 'join' | 'admin';
type AttemptContext = Context<{ Bindings: Bindings }>;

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

/**
 * Seconds until this caller may try again, or 0 when it may. Looks only at wrong codes of the last ten minutes.
 */
export async function lockedSeconds(c: AttemptContext, scope: AuthScope, now = new Date()): Promise<number> {
  try {
    const since = new Date(now.getTime() - AUTH_WINDOW_MS).toISOString();
    const rows = await c.env.DB
      .prepare('SELECT at FROM auth_attempts WHERE scope = ? AND ip_hash = ? AND at >= ? ORDER BY at DESC LIMIT ?')
      .bind(scope, await addressKey(c), since, AUTH_MAX_FAILURES)
      .all<{ at: string }>();
    if (rows.results.length < AUTH_MAX_FAILURES) return 0;
    // Free again when the oldest of the counted failures leaves the window.
    const oldest = Date.parse(rows.results[rows.results.length - 1].at);
    return Math.max(1, Math.ceil((oldest + AUTH_WINDOW_MS - now.getTime()) / 1000));
  } catch {
    return 0;
  }
}

/** Record one wrong code and forget failures older than the window (any caller, any scope). */
export async function recordFailure(c: AttemptContext, scope: AuthScope, now = new Date()): Promise<void> {
  try {
    const db = c.env.DB;
    await db.batch([
      db.prepare('INSERT INTO auth_attempts (scope, ip_hash, at) VALUES (?, ?, ?)').bind(scope, await addressKey(c), now.toISOString()),
      db.prepare('DELETE FROM auth_attempts WHERE at < ?').bind(new Date(now.getTime() - AUTH_WINDOW_MS).toISOString())
    ]);
  } catch {
    // no table yet: nothing to count
  }
}

/** The 429 answer: the shared error shape, a Retry-After header, never cached. */
export function lockedResponse(c: AttemptContext, seconds: number): Response {
  c.header('Retry-After', String(seconds));
  c.header('Cache-Control', 'no-store');
  return c.json({ error: 'too_many', message: AUTH_LOCKED_MESSAGE, retryAfter: seconds }, 429 as 400);
}
