/**
 * The admin session: a random token in an httpOnly cookie, and one row per sign-in in D1 (admin_sessions,
 * migration 0012). A session ends when its twelve hours are over (they do not slide), when its row is deleted
 * (Lock in the admin page, or Lock everywhere), or when ADMIN_CODE changes.
 *
 * The row keeps a SHA-256 over the token and the admin code: the database alone gives neither a usable cookie nor
 * anything to test a guessed code against (that would need the 256-bit token), and a new code matches no old row.
 *
 * Fail closed: without ADMIN_CODE, without the table or on a database error nobody is admin.
 */
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Bindings } from './env';
import { randomToken, sha256Hex } from './db';

export const ADMIN_COOKIE = 'room310_admin';
export const ADMIN_SESSION_SECONDS = 12 * 60 * 60;

type AppContext = Context<{ Bindings: Bindings }>;

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/' } as const;

/** The key of the session row this request's cookie points to, or null without a cookie of the right shape. */
async function sessionHash(c: AppContext, token = getCookie(c, ADMIN_COOKIE)): Promise<string | null> {
  if (!c.env.ADMIN_CODE || !token || !TOKEN_PATTERN.test(token)) return null;
  return sha256Hex(`room310-admin-session:${token}:${c.env.ADMIN_CODE}`);
}

export async function isAdmin(c: AppContext, now = new Date()): Promise<boolean> {
  const hash = await sessionHash(c);
  if (!hash) return false;
  try {
    const row = await c.env.DB
      .prepare('SELECT 1 AS ok FROM admin_sessions WHERE session_hash = ? AND expires_at > ?')
      .bind(hash, now.toISOString())
      .first<{ ok: number }>();
    return row !== null;
  } catch (error) {
    console.error('admin session not readable', error);
    return false;
  }
}

/** Start a session after a right admin code: the row first, then the cookie. Old rows are dropped on the way. */
export async function startAdminSession(c: AppContext, now = new Date()): Promise<void> {
  const token = randomToken(32);
  const hash = await sessionHash(c, token);
  if (!hash) throw new Error('ADMIN_CODE is not configured.');
  const db = c.env.DB;
  await db.batch([
    db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').bind(now.toISOString()),
    db
      .prepare('INSERT INTO admin_sessions (session_hash, created_at, expires_at) VALUES (?, ?, ?)')
      .bind(hash, now.toISOString(), new Date(now.getTime() + ADMIN_SESSION_SECONDS * 1000).toISOString())
  ]);
  setCookie(c, ADMIN_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: ADMIN_SESSION_SECONDS });
}

/** End this session on the server, or every admin session. The caller has checked isAdmin for `everywhere`. */
export async function endAdminSession(c: AppContext, everywhere = false): Promise<void> {
  const hash = await sessionHash(c);
  if (everywhere) await c.env.DB.prepare('DELETE FROM admin_sessions').run();
  else if (hash) await c.env.DB.prepare('DELETE FROM admin_sessions WHERE session_hash = ?').bind(hash).run();
}

export function clearAdminCookie(c: AppContext): void {
  deleteCookie(c, ADMIN_COOKIE, { path: '/' });
}
