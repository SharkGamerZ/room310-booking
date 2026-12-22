import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import {
  generateDisplayCode,
  normaliseDisplayCode,
  validateDisplayCode
} from '../worker/display';
import { DISPLAY_MAX_FAILURES } from '../worker/attempt-limit';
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

function cookieFrom(response: Response, name: string): string {
  const header = response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
  if (!header) throw new Error(`no ${name} cookie`);
  return header.split(';')[0];
}

async function call(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string } = {}
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  return app.request(
    path,
    {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    },
    env
  );
}

async function adminCookie(): Promise<string> {
  const response = await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' } });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_admin');
}

async function setCode(code?: string): Promise<string> {
  const response = await call('/api/admin/display', {
    method: 'POST',
    cookie: await adminCookie(),
    body: code === undefined ? undefined : { code }
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { code: string }).code;
}

async function pair(code: string): Promise<string> {
  const response = await call('/api/tv/login', { method: 'POST', body: { code } });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_display');
}

function count(sql: string): number {
  return Number((db.raw.prepare(sql).get() as { c: number }).c);
}

describe('migration 0007', () => {
  it('adds the display tables and nothing else', () => {
    const tables = db.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'display_%' ORDER BY name")
      .all()
      .map((row) => row.name);
    expect(tables).toEqual(['display_attempts', 'display_settings', 'display_tokens']);
    expect(count('SELECT COUNT(*) AS c FROM display_settings')).toBe(0);
  });
});

describe('display code helpers', () => {
  it('normalises case, spaces and dashes', () => {
    expect(normaliseDisplayCode('  ABCD-2345 ')).toBe('abcd2345');
  });

  it('generates 8 characters from the unambiguous alphabet', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(generateDisplayCode()).toMatch(/^[abcdefghjkmnpqrstuvwxyz23456789]{8}$/);
    }
  });

  it('validates a typed code', () => {
    expect(validateDisplayCode('Wall-Screen1')).toEqual({ ok: true, code: 'wallscreen1' });
    expect(validateDisplayCode('abc').ok).toBe(false);
    expect(validateDisplayCode('x'.repeat(33)).ok).toBe(false);
    expect(validateDisplayCode('abc def!').ok).toBe(false);
    expect(validateDisplayCode(12345678).ok).toBe(false);
  });
});

describe('admin side', () => {
  it('needs the admin cookie', async () => {
    expect((await call('/api/admin/display')).status).toBe(401);
    expect((await call('/api/admin/display', { method: 'POST', body: { code: 'abcdef' } })).status).toBe(401);
    expect((await call('/api/admin/display', { method: 'DELETE' })).status).toBe(401);
  });

  it('starts with no code, then generates one and shows it', async () => {
    const cookie = await adminCookie();
    const first = (await (await call('/api/admin/display', { cookie })).json()) as Record<string, unknown>;
    expect(first).toMatchObject({ code: null, displays: 0, lastSeenAt: null });

    const code = await setCode();
    expect(code).toMatch(/^[a-z0-9]{8}$/);
    const second = (await (await call('/api/admin/display', { cookie })).json()) as Record<string, unknown>;
    expect(second.code).toBe(code);
    expect(typeof second.updatedAt).toBe('string');
  });

  it('sets a hand-typed code in normal form and refuses a bad one', async () => {
    const cookie = await adminCookie();
    expect(await setCode('Room-310-TV')).toBe('room310tv');
    const bad = await call('/api/admin/display', { method: 'POST', cookie, body: { code: 'no' } });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('display_code');
    // The refused code did not replace the good one.
    const shown = (await (await call('/api/admin/display', { cookie })).json()) as { code: string };
    expect(shown.code).toBe('room310tv');
  });

  it('turns the display off with DELETE', async () => {
    const code = await setCode();
    const token = await pair(code);
    const cookie = await adminCookie();
    expect((await call('/api/admin/display', { method: 'DELETE', cookie })).status).toBe(200);
    expect((await call('/api/tv/data', { cookie: token })).status).toBe(401);
    expect((await call('/api/tv/login', { method: 'POST', body: { code } })).status).toBe(401);
  });
});

describe('pairing', () => {
  it('refuses every code while none is set', async () => {
    const response = await call('/api/tv/login', { method: 'POST', body: { code: 'anything1' } });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'display_code' });
  });

  it('accepts the code in any case and writes a long-lived httpOnly cookie', async () => {
    await setCode('Wall-Screen1');
    const response = await call('/api/tv/login', { method: 'POST', body: { code: ' WALL screen1 ' } });
    expect(response.status).toBe(200);
    const line = response.headers.getSetCookie().find((l) => l.startsWith('room310_display='));
    expect(line).toBeDefined();
    expect(line).toMatch(/HttpOnly/i);
    expect(line).toMatch(/Max-Age=34560000/i);
    // Works inside the kiosk's cross-site iframe.
    expect(line).toMatch(/SameSite=None/i);
    expect(line).toMatch(/Partitioned/i);
    expect(line).toMatch(/Secure/i);
    // Only the hash of the token is stored.
    const raw = line!.split(';')[0].split('=')[1];
    const rows = db.raw.prepare('SELECT token_hash FROM display_tokens').all();
    expect(rows).toHaveLength(1);
    expect(rows[0].token_hash).not.toBe(raw);
  });

  it('does not change the live version counter', async () => {
    const before = ((await (await call('/api/version')).json()) as { v: number }).v;
    const code = await setCode();
    await pair(code);
    await call('/api/tv/login', { method: 'POST', body: { code: 'wrong-code' } });
    const after = ((await (await call('/api/version')).json()) as { v: number }).v;
    expect(after).toBe(before);
  });

  it('slows guessing: a locked window answers 429, even for the right code', async () => {
    const code = await setCode();
    for (let i = 0; i < DISPLAY_MAX_FAILURES; i += 1) {
      const wrong = await call('/api/tv/login', { method: 'POST', body: { code: `wrong-code-${i}` } });
      expect(wrong.status).toBe(401);
    }
    const locked = await call('/api/tv/login', { method: 'POST', body: { code } });
    expect(locked.status).toBe(429);
    expect(await locked.json()).toMatchObject({ error: 'too_many' });

    // Ten minutes later the window has passed.
    vi.setSystemTime(new Date(NOW.getTime() + 11 * 60 * 1000));
    const later = await call('/api/tv/login', { method: 'POST', body: { code } });
    expect(later.status).toBe(200);
  });

  it('logout deletes the token', async () => {
    const token = await pair(await setCode());
    expect((await call('/api/tv/data', { cookie: token })).status).toBe(200);
    expect((await call('/api/tv/logout', { method: 'POST', cookie: token })).status).toBe(200);
    expect((await call('/api/tv/data', { cookie: token })).status).toBe(401);
    expect(count('SELECT COUNT(*) AS c FROM display_tokens')).toBe(0);
  });
});

describe('what a display token can read', () => {
  it('returns this week and next week, never me, never visitors', async () => {
    db.raw.exec(`
      INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor)
        VALUES ('p-marco', 'Marco', 'marco', NULL, 'x', 0),
               ('p-pont', 'Pontarelli', 'pontarelli', NULL, 'x', 1);
      INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at) VALUES
        ('b1', 'p-marco', '2026-12-10', 3, 9, 17, 0, NULL, 'x'),
        ('b2', 'p-marco', '2026-12-16', 3, 9, 12, 0, NULL, 'x'),
        ('b3', 'p-marco', '2026-12-28', 3, 9, 12, 0, NULL, 'x'),
        ('b4', 'p-pont', '2026-12-10', 6, 9, 12, 0, NULL, 'x');
    `);
    const token = await pair(await setCode());
    const response = await call('/api/tv/data', { cookie: token });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const body = (await response.json()) as Record<string, any>;

    expect(body.today).toBe('2026-12-10');
    expect(body.nowHour).toBe(10);
    expect(body.rangeStart).toBe('2026-12-07');
    expect(body.rangeEnd).toBe('2026-12-20');
    expect(body.serverTime).toBe(NOW.toISOString());
    expect(body).not.toHaveProperty('me');
    expect(body.people.map((person: { name: string }) => person.name)).not.toContain('Pontarelli');
    expect(body.bookings.map((entry: { id: string }) => entry.id).sort()).toEqual(['b1', 'b2']);
    expect(body.bookings[0]).toMatchObject({ name: 'Marco', seat: 3 });
    expect(body.closed.map((day: { date: string }) => day.date)).toContain('2026-12-07');
  });

  it('opens nothing else: the display token is not a session and not an admin cookie', async () => {
    const token = await pair(await setCode());
    for (const path of ['/api/week', '/api/me', '/api/stats', '/api/insights', '/api/admin/data', '/api/admin/display']) {
      expect((await call(path, { cookie: token })).status, path).toBe(401);
    }
    const write = await call('/api/bookings', {
      method: 'POST',
      cookie: token,
      body: { date: '2026-12-11', seat: 3, startHour: 9, endHour: 12 }
    });
    expect(write.status).toBe(401);
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(0);
  });

  it('a person session does not open the display data', async () => {
    const joined = await call('/api/join', {
      method: 'POST',
      body: { code: 'office-test', name: 'Marco', confirm: true }
    });
    const session = cookieFrom(joined, 'room310_session');
    expect((await call('/api/tv/data', { cookie: session })).status).toBe(401);
    expect((await call('/api/tv/data')).status).toBe(401);
  });

  it('the live version counter stays public', async () => {
    const response = await call('/api/version');
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveProperty('v');
  });

  it('refreshes the cookie and last_seen_at only when they are stale', async () => {
    const token = await pair(await setCode());
    const first = await call('/api/tv/data', { cookie: token });
    expect(first.headers.getSetCookie().some((l) => l.startsWith('room310_display='))).toBe(true);
    const seen1 = db.raw.prepare('SELECT last_seen_at AS s FROM display_tokens').get()!.s;
    vi.setSystemTime(new Date(NOW.getTime() + 60 * 1000));
    await call('/api/tv/data', { cookie: token });
    expect(db.raw.prepare('SELECT last_seen_at AS s FROM display_tokens').get()!.s).toBe(seen1);
    vi.setSystemTime(new Date(NOW.getTime() + 20 * 60 * 1000));
    await call('/api/tv/data', { cookie: token });
    expect(db.raw.prepare('SELECT last_seen_at AS s FROM display_tokens').get()!.s).not.toBe(seen1);
  });
});

describe('revoking', () => {
  it('regenerating the code signs every display out at once', async () => {
    const first = await setCode();
    const tokenA = await pair(first);
    const tokenB = await pair(first);
    expect(count('SELECT COUNT(*) AS c FROM display_tokens')).toBe(2);
    expect((await call('/api/tv/data', { cookie: tokenA })).status).toBe(200);

    const second = await setCode();
    expect(second).not.toBe(first);
    expect(count('SELECT COUNT(*) AS c FROM display_tokens')).toBe(0);
    expect((await call('/api/tv/data', { cookie: tokenA })).status).toBe(401);
    expect((await call('/api/tv/data', { cookie: tokenB })).status).toBe(401);
    // The old code is dead, the new one pairs again.
    expect((await call('/api/tv/login', { method: 'POST', body: { code: first } })).status).toBe(401);
    expect((await pair(second)).startsWith('room310_display=')).toBe(true);
  });

  it('setting the same code again still revokes', async () => {
    const token = await pair(await setCode('office-wall'));
    await setCode('office-wall');
    expect((await call('/api/tv/data', { cookie: token })).status).toBe(401);
  });

  it('shows the number of paired displays to the admin', async () => {
    const code = await setCode();
    await pair(code);
    await pair(code);
    const shown = (await (await call('/api/admin/display', { cookie: await adminCookie() })).json()) as {
      displays: number;
      lastSeenAt: string | null;
    };
    expect(shown.displays).toBe(2);
    expect(shown.lastSeenAt).not.toBeNull();
  });
});
