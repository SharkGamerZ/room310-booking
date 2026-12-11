import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import { isVisitorName } from '../worker/rules';
import type { Bindings } from '../worker/env';
import { applyMigration, createDb, type TestDb } from './helpers/d1';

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

async function join(name: string): Promise<string> {
  const response = await call('/api/join', {
    method: 'POST',
    body: { code: 'office-test', name, confirm: true }
  });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_session');
}

async function adminCookie(): Promise<string> {
  const response = await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' } });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_admin');
}

function count(sql: string): number {
  return Number((db.raw.prepare(sql).get() as { c: number }).c);
}

/** A visitor row with a signed-in device, as a leftover from before the flag could exist. */
async function visitorSession(name: string): Promise<string> {
  const token = `tok-${name.replace(/\s+/g, '-')}`;
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const id = `p-${name.toLowerCase().replace(/\s+/g, '-')}`;
  db.raw.exec(
    `INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor)
       VALUES ('${id}', '${name}', '${name.toLowerCase()}', NULL, '2026-12-01T00:00:00Z', 1);
     INSERT INTO devices (id, token_hash, person_id, created_at)
       VALUES ('d-${id}', '${hash}', '${id}', 'x')`
  );
  return `room310_session=${token}`;
}

const WEEK = '2026-12-14';

describe('visitors: migration', () => {
  it('a fresh database has the column, with the four fixed owners as members', () => {
    expect(db.raw.prepare("PRAGMA table_info('people')").all().map((c) => c.name)).toContain('visitor');
    expect(count('SELECT COUNT(*) AS c FROM people WHERE visitor = 0')).toBe(4);
    expect(count('SELECT COUNT(*) AS c FROM people WHERE visitor = 1')).toBe(0);
  });

  it('flags De Sensi and Pontarelli (also "desensi"), nobody else, and drops only their demo rows', () => {
    const old = createDb('0004');
    expect(old.raw.prepare("PRAGMA table_info('people')").all().map((c) => c.name)).not.toContain('visitor');
    old.raw.exec(`
      INSERT INTO people (id, name, name_key, fixed_seat, created_at) VALUES
        ('p0', 'De Sensi', 'de sensi', NULL, 'x'),
        ('p1', 'Pontarelli', 'pontarelli', NULL, 'x'),
        ('p2', 'DeSensi', 'desensi', NULL, 'x'),
        ('p3', 'Marco', 'marco', NULL, 'x');
      INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at, demo) VALUES
        ('b-ds-demo', 'p0', '2026-12-16', 6, 9, 13, 0, NULL, 'x', 1),
        ('b-ds-real', 'p0', '2026-12-17', 6, 9, 13, 0, NULL, 'x', 0),
        ('b-marco-demo', 'p3', '2026-12-16', 7, 9, 13, 0, NULL, 'x', 1);
      INSERT INTO releases (person_id, date, hour, created_at, demo) VALUES
        ('p1', '2026-12-16', 9, 'x', 1), ('p3', '2026-12-16', 9, 'x', 1);
    `);
    applyMigration(old, '0005_visitors.sql');
    const rows = old.raw.prepare('SELECT name_key, visitor FROM people WHERE id LIKE \'p_\' ORDER BY name_key').all();
    expect(rows.filter((row) => row.visitor === 1).map((row) => row.name_key)).toEqual([
      'de sensi',
      'desensi',
      'pontarelli'
    ]);
    expect(rows.find((row) => row.name_key === 'marco')?.visitor).toBe(0);
    expect(
      old.raw.prepare('SELECT id FROM bookings ORDER BY id').all().map((row) => row.id)
    ).toEqual(['b-ds-real', 'b-marco-demo']);
    expect(old.raw.prepare('SELECT person_id FROM releases').all().map((row) => row.person_id)).toEqual(['p3']);
    // the fixed owners stay members
    expect(
      Number((old.raw.prepare("SELECT COUNT(*) AS c FROM people WHERE visitor = 0 AND fixed_seat IS NOT NULL").get() as { c: number }).c)
    ).toBe(4);
  });
});

describe('visitors: nobody signs in as a visitor', () => {
  it('refuses the names De Sensi and Pontarelli at sign-in and creates no person', async () => {
    for (const name of ['De Sensi', 'de  sensi', 'DESENSI', 'Pontarelli', 'pontarelli']) {
      const response = await call('/api/join', {
        method: 'POST',
        body: { code: 'office-test', name, confirm: true }
      });
      expect(response.status, name).toBe(403);
      expect(((await response.json()) as { error: string }).error).toBe('visitor');
    }
    expect(count('SELECT COUNT(*) AS c FROM people')).toBe(4);
    expect(count('SELECT COUNT(*) AS c FROM devices')).toBe(0);
  });

  it('refuses a sign-in that would link to an existing visitor row', async () => {
    db.raw.exec(
      "INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor) VALUES ('p-x', 'Zorro', 'zorro', NULL, 'x', 1)"
    );
    const response = await call('/api/join', {
      method: 'POST',
      body: { code: 'office-test', name: 'Zorro', confirm: true }
    });
    expect(response.status).toBe(403);
    expect(count('SELECT COUNT(*) AS c FROM devices')).toBe(0);
  });

  it('isVisitorName matches by name key', () => {
    expect(isVisitorName('De Sensi')).toBe(true);
    expect(isVisitorName(' de   sensi ')).toBe(true);
    expect(isVisitorName('Pontarelli')).toBe(true);
    expect(isVisitorName('Marco')).toBe(false);
  });
});

describe('visitors: the worker refuses every booking action', () => {
  it('bookings, guest bookings, week bookings, moves, cancels and away hours all answer 403', async () => {
    const cookie = await visitorSession('Pontarelli');
    const room = { date: '2026-12-16', seat: 9, startHour: 9, endHour: 13 };
    const requests: Array<[string, string, unknown]> = [
      ['POST', '/api/bookings', room],
      ['POST', '/api/bookings', { ...room, guest: true, guestName: 'Someone' }],
      ['POST', '/api/bookings/week', { start: WEEK, seat: 9, startHour: 9, endHour: 13 }],
      ['POST', '/api/bookings/week', { start: WEEK, seat: 9, startHour: 9, endHour: 13, guest: true, guestName: 'Someone' }],
      ['POST', '/api/bookings/move', { fromId: 'b-none', date: '2026-12-16', seat: 9, startHour: 9, endHour: 13 }],
      ['DELETE', '/api/bookings/b-none', undefined],
      ['POST', '/api/away', { date: '2026-12-16', startHour: 9, endHour: 13 }],
      ['POST', '/api/away/week', { start: WEEK, startHour: 9, endHour: 13 }]
    ];
    for (const [method, path, body] of requests) {
      const response = await call(path, { method, cookie, body });
      expect(response.status, `${method} ${path}`).toBe(403);
      expect(((await response.json()) as { error: string }).error).toBe('visitor');
    }
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(0);
    expect(count('SELECT COUNT(*) AS c FROM releases')).toBe(0);
  });

  it('refuses the personal stats and badges of a visitor', async () => {
    const cookie = await visitorSession('De Sensi');
    for (const path of ['/api/stats', '/api/badges', '/api/insights']) {
      expect((await call(path, { cookie })).status, path).toBe(401);
    }
  });

  it('a member cannot book a guest seat for a visitor name', async () => {
    const cookie = await join('Marco');
    for (const guestName of ['De Sensi', 'pontarelli']) {
      const single = await call('/api/bookings', {
        method: 'POST',
        cookie,
        body: { date: '2026-12-16', seat: 9, startHour: 9, endHour: 13, guest: true, guestName }
      });
      expect(single.status, guestName).toBe(403);
      const week = await call('/api/bookings/week', {
        method: 'POST',
        cookie,
        body: { start: WEEK, seat: 9, startHour: 9, endHour: 13, guest: true, guestName }
      });
      expect(week.status, guestName).toBe(403);
    }
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(0);
    // a normal guest still works
    const ok = await call('/api/bookings', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-16', seat: 9, startHour: 9, endHour: 13, guest: true, guestName: 'Visiting friend' }
    });
    expect(ok.status).toBe(200);
  });

  it('members still book normally', async () => {
    const cookie = await join('Marco');
    const ok = await call('/api/bookings', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-16', seat: 9, startHour: 9, endHour: 13 }
    });
    expect(ok.status).toBe(200);
  });
});

describe('visitors: hidden from lists and counts', () => {
  async function plantVisitors(): Promise<void> {
    db.raw.exec(`
      INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor) VALUES
        ('p-ds', 'De Sensi', 'de sensi', NULL, '2026-12-01T00:00:00Z', 1),
        ('p-pt', 'Pontarelli', 'pontarelli', NULL, '2026-12-01T00:00:00Z', 1);
      INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at) VALUES
        ('b-ds', 'p-ds', '2026-12-16', 6, 9, 13, 0, NULL, 'x'),
        ('b-pt', 'p-pt', '2026-12-16', 7, 9, 13, 0, NULL, 'x');
      INSERT INTO releases (person_id, date, hour, created_at) VALUES ('p-ds', '2026-12-16', 9, 'x');
    `);
  }

  it('/api/week lists no visitor in people, bookings or away hours', async () => {
    await plantVisitors();
    const cookie = await join('Marco');
    await call('/api/bookings', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-16', seat: 9, startHour: 9, endHour: 13 }
    });
    const week = (await (await call(`/api/week?start=${WEEK}`, { cookie })).json()) as {
      people: Array<{ name: string }>;
      bookings: Array<{ personName?: string; seat: number }>;
      away: Array<{ personId: string }>;
    };
    const names = week.people.map((person) => person.name);
    expect(names).toContain('Marco');
    expect(names.some((name) => /sensi|pontarelli/i.test(name))).toBe(false);
    expect(week.bookings.map((entry) => entry.seat)).toEqual([9]);
    expect(week.away.some((entry) => entry.personId === 'p-ds')).toBe(false);
  });

  it('badges and the admin data leave them out', async () => {
    await plantVisitors();
    const cookie = await join('Marco');
    const badges = (await (await call('/api/badges', { cookie })).json()) as {
      people: Record<string, unknown>;
    };
    expect(Object.keys(badges.people)).not.toContain('p-ds');
    expect(Object.keys(badges.people)).not.toContain('p-pt');

    const admin = await adminCookie();
    const data = (await (await call('/api/admin/data', { cookie: admin })).json()) as {
      people: Array<{ name: string }>;
      bookings: unknown[];
    };
    expect(data.people.some((person) => /sensi|pontarelli/i.test(person.name))).toBe(false);
    expect(data.bookings).toEqual([]);
  });
});

describe('visitors: demo seed and clear', () => {
  it('the seed never creates, books or frees anything for them', async () => {
    const admin = await adminCookie();
    db.raw.exec(`
      INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor) VALUES
        ('p-ds', 'De Sensi', 'de sensi', NULL, '2026-12-01T00:00:00Z', 1),
        ('p-pt', 'Pontarelli', 'pontarelli', NULL, '2026-12-01T00:00:00Z', 1)
    `);
    const seeded = await call('/api/admin/demo/seed', { method: 'POST', cookie: admin, body: {} });
    expect(seeded.status).toBe(200);
    const result = (await seeded.json()) as { bookings: number; addedPeople: string[] };
    expect(result.bookings).toBeGreaterThan(20);
    expect(result.addedPeople.some((name) => /sensi|pontarelli/i.test(name))).toBe(false);
    expect(
      count("SELECT COUNT(*) AS c FROM bookings WHERE person_id IN ('p-ds', 'p-pt')")
    ).toBe(0);
    expect(
      count("SELECT COUNT(*) AS c FROM releases WHERE person_id IN ('p-ds', 'p-pt')")
    ).toBe(0);
    expect(count("SELECT COUNT(*) AS c FROM people WHERE name_key IN ('de sensi', 'pontarelli')")).toBe(2);
  });

  it('a fresh seed does not add a De Sensi row', async () => {
    const admin = await adminCookie();
    await call('/api/admin/demo/seed', { method: 'POST', cookie: admin, body: {} });
    expect(count("SELECT COUNT(*) AS c FROM people WHERE name_key IN ('de sensi', 'pontarelli')")).toBe(0);
  });

  it('clear removes demo bookings and away hours that a visitor already has, and keeps real ones', async () => {
    const admin = await adminCookie();
    db.raw.exec(`
      INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor) VALUES
        ('p-ds', 'De Sensi', 'de sensi', NULL, '2026-12-01T00:00:00Z', 1);
      INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at, demo) VALUES
        ('b-demo', 'p-ds', '2026-12-16', 6, 9, 13, 0, NULL, 'x', 1),
        ('b-real', 'p-ds', '2026-12-17', 6, 9, 13, 0, NULL, 'x', 0);
      INSERT INTO releases (person_id, date, hour, created_at, demo) VALUES ('p-ds', '2026-12-16', 9, 'x', 1);
    `);
    const cleared = await call('/api/admin/demo/clear', { method: 'POST', cookie: admin });
    expect(cleared.status).toBe(200);
    expect(count("SELECT COUNT(*) AS c FROM bookings WHERE id = 'b-demo'")).toBe(0);
    expect(count("SELECT COUNT(*) AS c FROM releases WHERE person_id = 'p-ds'")).toBe(0);
    // a non-demo row is real data: clear never touches it (it stays hidden from every list)
    expect(count("SELECT COUNT(*) AS c FROM bookings WHERE id = 'b-real'")).toBe(1);
  });
});
