import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { PI_SPRITES, spriteFor } from '../worker/tv-pi';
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

function cookieFrom(response: Response, name: string): string {
  const header = response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
  if (!header) throw new Error(`no ${name} cookie`);
  return header.split(';')[0];
}

/** Sets a display code as admin and pairs a display with it, like the Pi does. */
async function pairedCookie(): Promise<string> {
  const login = await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' } });
  const admin = cookieFrom(login, 'room310_admin');
  await call('/api/admin/display', { method: 'POST', cookie: admin, body: { code: 'pidisplay1' } });
  const paired = await call('/api/tv/login', { method: 'POST', body: { code: 'pidisplay1' } });
  expect(paired.status).toBe(200);
  return cookieFrom(paired, 'room310_display');
}

interface Pi {
  v: number;
  version: number;
  serverTime: string;
  date: string;
  seconds: number;
  phase: string;
  closed: string | null;
  next: string | null;
  open: [number, number];
  roster: Array<{ seat: number; name: string; sprite: string; from: number; to: number }>;
  nextRoster: Array<{ seat: number; name: string; sprite: string; from: number; to: number }>;
}

async function fetchPi(cookie: string): Promise<Pi> {
  const response = await call('/api/tv/pi', { cookie });
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  return (await response.json()) as Pi;
}

describe('spriteFor', () => {
  it('maps known names, aliases and accents to the art key', () => {
    expect(spriteFor('Lorenzo', false)).toBe('lorenzo');
    expect(spriteFor('Francesco', false)).toBe('ciz');
    expect(spriteFor('  Ciz ', false)).toBe('ciz');
    expect(spriteFor('ELIA', false)).toBe('elia');
  });

  it('falls back to the guest art for guests and unknown names', () => {
    expect(spriteFor('Lorenzo', true)).toBe('guest');
    expect(spriteFor('Zoe', false)).toBe('guest');
    expect(spriteFor('', false)).toBe('guest');
    // Visitors have art only as walkers, never for a seat.
    expect(spriteFor('De Sensi', false)).toBe('guest');
  });

  it('falls back to the guest art for a person with a saved look', () => {
    expect(spriteFor('Marco', false, new Set(['marco']))).toBe('guest');
    expect(spriteFor('Francesco', false, new Set(['ciz']))).toBe('guest');
    expect(spriteFor('Francesco', false, new Set(['francesco']))).toBe('guest');
    expect(spriteFor('Elia', false, new Set(['marco']))).toBe('elia');
  });

  it('lists the art the build script renders', () => {
    expect([...PI_SPRITES].sort()).toEqual(
      ['andrea', 'chiara', 'ciz', 'elia', 'guest', 'lorenzo', 'marco', 'matteo', 'saverio', 'taha', 'vladimiro']
    );
  });
});

describe('GET /api/tv/pi', () => {
  it('needs a display token', async () => {
    expect((await call('/api/tv/pi')).status).toBe(401);
    expect((await call('/api/tv/pi', { cookie: 'room310_display=nope' })).status).toBe(401);
  });

  it('is not opened by the admin cookie', async () => {
    const login = await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' } });
    expect((await call('/api/tv/pi', { cookie: cookieFrom(login, 'room310_admin') })).status).toBe(401);
  });

  it('answers the office clock, the open phase and the roster of today', async () => {
    db.raw.exec(`
      INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor)
        VALUES ('p-marco', 'Marco', 'marco', NULL, 'x', 0),
               ('p-zoe', 'Zoe', 'zoe', NULL, 'x', 0),
               ('p-pont', 'Pontarelli', 'pontarelli', NULL, 'x', 1);
      INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at) VALUES
        ('b1', 'p-marco', '2026-12-10', 3, 9, 17, 0, NULL, 'x'),
        ('b2', 'p-zoe', '2026-12-10', 6, 10, 12, 0, NULL, 'x'),
        ('b3', 'p-marco', '2026-12-10', 7, 13, 15, 1, 'Visiting Ada', 'x'),
        ('b4', 'p-pont', '2026-12-10', 9, 9, 12, 0, NULL, 'x');
    `);
    const body = await fetchPi(await pairedCookie());

    expect(body).toMatchObject({
      v: 1,
      date: '2026-12-10',
      seconds: 10 * 3600,
      serverTime: NOW.toISOString(),
      phase: 'open',
      closed: null,
      open: [7, 19]
    });
    expect(typeof body.version).toBe('number');
    // The next open day counts from tomorrow once today's hours have started.
    expect(body.next).toBe('2026-12-11');

    const stretch = (name: string) => body.roster.find((entry) => entry.name === name);
    expect(stretch('Marco')).toMatchObject({ seat: 3, from: 9, to: 17, sprite: 'marco' });
    expect(stretch('Zoe')).toMatchObject({ seat: 6, from: 10, to: 12, sprite: 'guest' });
    expect(stretch('Visiting Ada')).toMatchObject({ seat: 7, from: 13, to: 15, sprite: 'guest' });
    // The fixed seat owners are in the roster for the whole day, with their own art.
    expect(stretch('Lorenzo')).toMatchObject({ seat: 1, sprite: 'lorenzo' });
    expect(stretch('Francesco')).toMatchObject({ seat: 4, sprite: 'ciz' });
    // Visitors never appear (as in /api/tv/data).
    expect(body.roster.map((entry) => entry.name)).not.toContain('Pontarelli');
    // Small: a roster of a dozen stretches stays far under 4 KB.
    expect(JSON.stringify(body).length).toBeLessThan(4000);
  });

  it('gives a person with a saved look the guest art', async () => {
    db.raw.exec(`
      INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor)
        VALUES ('p-marco', 'Marco', 'marco', NULL, 'x', 0);
      INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at)
        VALUES ('b1', 'p-marco', '2026-12-10', 3, 9, 17, 0, NULL, 'x');
      INSERT INTO character_looks (slug, look_json, schema_version, rev, base_hash, updated_at, updated_by)
        VALUES ('marco', '{}', 1, 1, NULL, 'x', 'admin');
    `);
    const body = await fetchPi(await pairedCookie());
    expect(body.roster.find((entry) => entry.name === 'Marco')?.sprite).toBe('guest');
    expect(body.roster.find((entry) => entry.name === 'Lorenzo')?.sprite).toBe('lorenzo');
  });

  it('is closed on a weekend, with an empty roster and Monday as the next open day', async () => {
    const cookie = await pairedCookie();
    vi.setSystemTime(new Date('2026-12-12T09:00:00Z'));
    const body = await fetchPi(cookie);
    expect(body).toMatchObject({ date: '2026-12-12', phase: 'closed', roster: [], next: '2026-12-14' });
  });

  it('is closed on a closed day and names it, and skips it for the next open day', async () => {
    const cookie = await pairedCookie();
    vi.setSystemTime(new Date('2026-12-08T09:00:00Z')); // 8 December, Immacolata
    const body = await fetchPi(cookie);
    expect(body.phase).toBe('closed');
    expect(body.closed).toBeTruthy();
    expect(body.roster).toEqual([]);
    expect(body.next).toBe('2026-12-09');
  });

  it('before opening time it is today that comes next, and after closing it is tomorrow', async () => {
    const cookie = await pairedCookie();
    vi.setSystemTime(new Date('2026-12-10T05:30:00Z')); // 06:30 in Rome
    let body = await fetchPi(cookie);
    expect(body).toMatchObject({ phase: 'before', next: '2026-12-10', seconds: 6.5 * 3600 });
    expect(body.roster.length).toBeGreaterThan(0);

    vi.setSystemTime(new Date('2026-12-10T19:30:00Z')); // 20:30 in Rome
    body = await fetchPi(cookie);
    expect(body).toMatchObject({ phase: 'after', next: '2026-12-11' });
  });

  it('sends the roster of the next open day for the night and weekend screens', async () => {
    db.raw.exec(`
      INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor)
        VALUES ('p-marco', 'Marco', 'marco', NULL, 'x', 0);
      INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at) VALUES
        ('b1', 'p-marco', '2026-12-11', 3, 9, 17, 0, NULL, 'x'),
        ('b2', 'p-marco', '2026-12-14', 6, 10, 15, 0, NULL, 'x');
    `);
    const cookie = await pairedCookie();

    // Open day, 10:00: the next day is tomorrow; its stretches ride along.
    let body = await fetchPi(cookie);
    expect(body.next).toBe('2026-12-11');
    expect(body.nextRoster.find((entry) => entry.name === 'Marco')).toMatchObject({ seat: 3, from: 9, to: 17, sprite: 'marco' });
    expect(body.nextRoster.map((entry) => entry.name)).toContain('Lorenzo'); // fixed seats count for the day

    // Saturday: nothing today, Monday's table is what the display lists.
    vi.setSystemTime(new Date('2026-12-12T09:00:00Z'));
    body = await fetchPi(cookie);
    expect(body).toMatchObject({ phase: 'closed', roster: [], next: '2026-12-14' });
    expect(body.nextRoster.find((entry) => entry.name === 'Marco')).toMatchObject({ seat: 6, from: 10, to: 15 });

    // Before opening time the next day is today itself: roster has it, nextRoster stays empty.
    vi.setSystemTime(new Date('2026-12-11T05:30:00Z'));
    body = await fetchPi(cookie);
    expect(body).toMatchObject({ phase: 'before', next: '2026-12-11' });
    expect(body.nextRoster).toEqual([]);
    expect(body.roster.length).toBeGreaterThan(0);
  });

  it('follows the Rome clock across the summer time change', async () => {
    const cookie = await pairedCookie();
    vi.setSystemTime(new Date('2026-07-15T07:15:30Z')); // 09:15:30 in Rome (UTC+2)
    const body = await fetchPi(cookie);
    expect(body.date).toBe('2026-07-15');
    expect(body.seconds).toBe(9 * 3600 + 15 * 60 + 30);
  });
});
