import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { ADMIN_SESSION_SECONDS } from '../worker/admin-session';
import { createDb, type TestDb } from './helpers/d1';

// Thursday 10 December 2026, 10:00 in Rome. Only Date is faked.
const NOW = new Date('2026-12-10T09:00:00Z');

let db: TestDb;
let env: Bindings;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  db = createDb();
  env = {
    DB: db,
    ASSETS: { fetch: async () => new Response('asset') },
    OFFICE_CODE: 'office-test',
    ADMIN_CODE: 'admin-test'
  };
});

afterEach(() => {
  vi.useRealTimers();
});

const call = async (path: string, method = 'GET', cookie = '', body?: unknown): Promise<Response> =>
  app.request(
    path,
    { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) },
    env
  );

const setCookieOf = (response: Response): string => {
  const line = response.headers.getSetCookie().find((entry) => entry.startsWith('room310_admin='));
  if (!line) throw new Error('no admin cookie');
  return line;
};

async function login(): Promise<string> {
  const response = await call('/api/admin/login', 'POST', '', { code: 'admin-test' });
  expect(response.status).toBe(200);
  return setCookieOf(response).split(';')[0];
}

const open = async (cookie: string): Promise<number> => (await call('/api/admin/data', 'GET', cookie)).status;
const sessions = () => db.raw.prepare('SELECT * FROM admin_sessions').all() as Array<Record<string, string>>;

describe('admin session', () => {
  it('gives every sign-in its own random token in a guarded cookie', async () => {
    const response = await call('/api/admin/login', 'POST', '', { code: 'admin-test' });
    const line = setCookieOf(response);
    expect(line).toMatch(/^room310_admin=[0-9a-f]{64};/);
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/Secure/i);
    expect(line).toMatch(/SameSite=Lax/i);
    expect(line).toContain(`Max-Age=${ADMIN_SESSION_SECONDS}`);
    const cookies = new Set([line.split(';')[0], await login(), await login()]);
    expect(cookies.size).toBe(3);
    for (const cookie of cookies) expect(await open(cookie)).toBe(200);
  });

  it('keeps only a hash of the token, and nothing of the code', async () => {
    const token = (await login()).split('=')[1];
    const dump = JSON.stringify(sessions());
    expect(sessions()).toHaveLength(1);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain('admin-test');
  });

  it('refuses a made-up token, a malformed one, and the stored hash itself', async () => {
    await login();
    for (const value of ['', 'x', '0'.repeat(64), sessions()[0].session_hash, "' OR 1=1 --"]) {
      expect(await open(`room310_admin=${encodeURIComponent(value)}`), value).toBe(401);
    }
    expect(await open('')).toBe(401);
  });

  it('is over after twelve hours, however much it is used', async () => {
    const cookie = await login();
    vi.setSystemTime(new Date(NOW.getTime() + ADMIN_SESSION_SECONDS * 1000 - 1000));
    expect(await open(cookie)).toBe(200);
    vi.setSystemTime(new Date(NOW.getTime() + ADMIN_SESSION_SECONDS * 1000));
    expect(await open(cookie)).toBe(401);
    // The next sign-in drops the row of the old one.
    await login();
    expect(sessions()).toHaveLength(1);
  });

  it('Lock ends that session on the server: a copy of the cookie is worth nothing', async () => {
    const [one, two] = [await login(), await login()];
    expect((await call('/api/admin/logout', 'POST', one)).status).toBe(200);
    expect(await open(one)).toBe(401);
    expect(await open(two)).toBe(200);
  });

  it('Lock everywhere ends every session, and only an admin can do it', async () => {
    const [one, two] = [await login(), await login()];
    // Never "ok" when nothing was locked.
    expect((await call('/api/admin/logout', 'POST', '', { everywhere: true })).status).toBe(401);
    expect(await open(one)).toBe(200);
    await call('/api/admin/logout', 'POST', one, { everywhere: true });
    expect(await open(one)).toBe(401);
    expect(await open(two)).toBe(401);
    expect(sessions()).toHaveLength(0);
  });

  it('a new admin code ends the sessions of the old one', async () => {
    const cookie = await login();
    env.ADMIN_CODE = 'another-code';
    expect(await open(cookie)).toBe(401);
    env.ADMIN_CODE = undefined;
    expect(await open(cookie)).toBe(401);
  });

  it('fails closed when the table is not there', async () => {
    const cookie = await login();
    db.raw.exec('DROP TABLE admin_sessions');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await open(cookie)).toBe(401);
    expect((await call('/api/admin/login', 'POST', '', { code: 'admin-test' })).status).toBe(500);
    vi.restoreAllMocks();
  });
});

describe('the presence switch', () => {
  const ROUTES: Array<[string, string]> = [
    ['GET', '/api/presence/me'],
    ['POST', '/api/presence/enroll/start'],
    ['POST', '/api/presence/devices'],
    ['DELETE', '/api/presence/devices/x'],
    ['DELETE', '/api/presence/me'],
    ['POST', '/api/presence/pair'],
    ['GET', '/api/presence/pair/x'],
    ['GET', '/api/presence/targets'],
    ['POST', '/api/presence/report'],
    ['POST', '/api/presence/enroll/finish']
  ];

  it.each([undefined, 'off', '', '0', 'true'])('PRESENCE_ENABLED=%s: every endpoint is 503 and writes nothing', async (value) => {
    env.PRESENCE_SECRET = 'x'.repeat(24);
    env.PRESENCE_ENABLED = value;
    for (const [method, path] of ROUTES) {
      expect((await call(path, method, '', method === 'POST' ? { deviceName: 'x' } : undefined)).status, path).toBe(503);
    }
    const admin = await login();
    expect((await call('/api/admin/presence/pairings/x/approve', 'POST', admin)).status).toBe(503);
    expect(await (await call('/api/admin/presence', 'GET', admin)).json()).toMatchObject({ available: false });
    for (const table of ['presence_pairings', 'presence_limits', 'presence_tokens']) {
      expect(db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
    }
  });

  it('on: pairing answers again', async () => {
    env.PRESENCE_SECRET = 'x'.repeat(24);
    env.PRESENCE_ENABLED = 'on';
    expect((await call('/api/presence/pair', 'POST', '', { deviceName: 'x' })).status).toBe(200);
  });
});
