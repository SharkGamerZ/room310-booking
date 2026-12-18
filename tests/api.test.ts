import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import { seededRandom } from '../worker/demo';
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
  const response = await call('/api/admin/login', {
    method: 'POST',
    body: { code: 'admin-test' }
  });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_admin');
}

async function version(): Promise<number> {
  const response = await call('/api/version');
  expect(response.headers.get('cache-control')).toBe('no-store');
  return ((await response.json()) as { v: number }).v;
}

function count(sql: string): number {
  return Number((db.raw.prepare(sql).get() as { c: number }).c);
}

describe('migrations', () => {
  it('a fresh database has the new tables, columns and the seeded closures', () => {
    expect(count('SELECT COUNT(*) AS c FROM people')).toBe(4);
    const closed = db.raw
      .prepare('SELECT date, label, source FROM closed_days ORDER BY date')
      .all();
    expect(closed.map((row) => row.date)).toEqual([
      '2026-12-07',
      '2026-12-24',
      '2026-12-27',
      '2026-12-31',
      '2027-06-28'
    ]);
    expect(closed[0]).toMatchObject({ label: 'Office closed', source: 'admin' });
    const columns = db.raw.prepare("PRAGMA table_info('bookings')").all().map((c) => c.name);
    expect(columns).toContain('demo');
    expect(db.raw.prepare("PRAGMA table_info('releases')").all().map((c) => c.name)).toContain('demo');
  });

  it('clips old rows to 19:00 and leaves people, devices and events alone', () => {
    const old = createDb('0002');
    old.raw.exec(`
      INSERT INTO people (id, name, name_key, fixed_seat, created_at)
        VALUES ('p-marco', 'Marco', 'marco', NULL, 'x'), ('p-andrea', 'Andrea', 'andrea', NULL, 'x');
      INSERT INTO devices (id, token_hash, person_id, created_at) VALUES ('d1', 'h1', 'p-marco', 'x'), ('d2', 'h2', 'p-lorenzo', 'x');
      INSERT INTO events (id, at, action) VALUES ('e1', 'x', 'join');
      INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at) VALUES
        ('b-full', 'p-marco', '2026-12-14', 2, 8, 20, 0, NULL, 'x'),
        ('b-part', 'p-andrea', '2026-12-14', 3, 13, 17, 0, NULL, 'x'),
        ('b-late', 'p-andrea', '2026-12-15', 3, 17, 20, 0, NULL, 'x'),
        ('b-gone', 'p-andrea', '2026-12-16', 3, 19, 20, 0, NULL, 'x'),
        ('b-guest', 'p-marco', '2026-12-16', 6, 10, 20, 1, 'Visitor', 'x');
      INSERT INTO releases (person_id, date, hour, created_at) VALUES
        ('p-lorenzo', '2026-12-14', 8, 'x'), ('p-lorenzo', '2026-12-14', 18, 'x'), ('p-lorenzo', '2026-12-14', 19, 'x');
    `);
    applyMigration(old, '0003_office_hours_7_19.sql');
    applyMigration(old, '0004_closed_days.sql');

    const bookings = old.raw
      .prepare('SELECT id, start_hour, end_hour, is_guest, guest_name, demo FROM bookings ORDER BY id')
      .all()
      .map((row) => ({ ...row }));
    expect(bookings).toEqual([
      { id: 'b-full', start_hour: 8, end_hour: 19, is_guest: 0, guest_name: null, demo: 0 },
      { id: 'b-guest', start_hour: 10, end_hour: 19, is_guest: 1, guest_name: 'Visitor', demo: 0 },
      { id: 'b-late', start_hour: 17, end_hour: 19, is_guest: 0, guest_name: null, demo: 0 },
      { id: 'b-part', start_hour: 13, end_hour: 17, is_guest: 0, guest_name: null, demo: 0 }
    ]);
    expect(
      old.raw.prepare('SELECT hour, demo FROM releases ORDER BY hour').all().map((row) => ({ ...row }))
    ).toEqual([
      { hour: 8, demo: 0 },
      { hour: 18, demo: 0 }
    ]);
    expect(Number((old.raw.prepare('SELECT COUNT(*) AS c FROM people').get() as { c: number }).c)).toBe(6);
    expect(Number((old.raw.prepare('SELECT COUNT(*) AS c FROM devices').get() as { c: number }).c)).toBe(2);
    expect(Number((old.raw.prepare('SELECT COUNT(*) AS c FROM events').get() as { c: number }).c)).toBe(1);
    expect(old.raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    // The new hours are accepted, the old 19-20 slot is not.
    old.raw.exec(
      "INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, created_at) VALUES ('n', 'p-marco', '2026-12-17', 2, 7, 19, 'x')"
    );
    expect(() =>
      old.raw.exec(
        "INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, created_at) VALUES ('m', 'p-marco', '2026-12-17', 2, 8, 20, 'x')"
      )
    ).toThrow();
  });
});

describe('office hours 07-19', () => {
  it('accepts 07-19 and refuses the old 08-20 outer edge', async () => {
    const cookie = await join('Marco');
    const ok = await call('/api/bookings', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-11', seat: 2, startHour: 12, endHour: 19 }
    });
    expect(ok.status).toBe(200);
    const early = await call('/api/bookings', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-14', seat: 2, startHour: 7, endHour: 19 }
    });
    expect(early.status).toBe(200);
    const late = await call('/api/bookings', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-15', seat: 2, startHour: 8, endHour: 20 }
    });
    expect(late.status).toBe(400);
    expect(((await late.json()) as { error: string }).error).toBe('hours');
    const week = await call('/api/bookings/week', {
      method: 'POST',
      cookie,
      body: { start: '2026-12-14', seat: 3, startHour: 8, endHour: 20 }
    });
    expect(week.status).toBe(400);
    expect(((await week.json()) as { message: string }).message).toContain('07:00 and 19:00');
  });
});

describe('closed days', () => {
  it('GET /api/week lists closed days with labels', async () => {
    const cookie = await join('Marco');
    const monday = (await (await call('/api/week?start=2026-12-07', { cookie })).json()) as {
      closed: Array<{ date: string; label: string }>;
    };
    expect(monday.closed).toEqual([
      { date: '2026-12-07', label: 'Office closed' },
      { date: '2026-12-08', label: 'Immaculate Conception' }
    ]);
    const christmas = (await (await call('/api/week?start=2026-12-21', { cookie })).json()) as {
      closed: Array<{ date: string; label: string }>;
    };
    expect(christmas.closed.map((day) => day.date)).toEqual(['2026-12-24', '2026-12-25']);
    const open = (await (await call('/api/week?start=2026-12-28', { cookie })).json()) as {
      closed: unknown[];
    };
    // 28, 29, 30 stay open; 31 December is closed, and so is 1 January.
    expect(open.closed).toEqual([
      { date: '2026-12-31', label: "New Year's Eve closure" },
      { date: '2027-01-01', label: 'New Year' }
    ]);
  });

  it('refuses a booking on a closed day with a clear reason', async () => {
    const cookie = await join('Marco');
    const response = await call('/api/bookings', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-24', seat: 2, startHour: 9, endHour: 13 }
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe('closed');
    expect(body.message).toContain('Christmas closure');
    const week = await call('/api/bookings/week', {
      method: 'POST',
      cookie,
      body: { start: '2026-12-21', seat: 2, startHour: 9, endHour: 13 }
    });
    const result = (await week.json()) as {
      booked: string[];
      skipped: Array<{ date: string; code: string }>;
    };
    expect(result.booked).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    expect(result.skipped.map((entry) => [entry.date, entry.code])).toEqual([
      ['2026-12-24', 'closed'],
      ['2026-12-25', 'closed']
    ]);
  });

  it('the admin adds, removes, hides a built-in holiday and restores it', async () => {
    const user = await join('Marco');
    const admin = await adminCookie();

    const data = (await (await call('/api/admin/data', { cookie: admin })).json()) as {
      closedDays: Array<{ date: string; label: string; source: string }>;
      hiddenHolidays: unknown[];
    };
    expect(data.closedDays.find((day) => day.date === '2026-12-24')).toMatchObject({
      source: 'admin'
    });
    expect(data.closedDays.find((day) => day.date === '2026-12-25')).toMatchObject({
      source: 'national'
    });
    expect(data.closedDays.some((day) => day.date === '2027-04-26' || day.date === '2027-03-29')).toBe(true);

    // add
    const add = await call('/api/admin/closed-days', {
      method: 'POST',
      cookie: admin,
      body: { date: '2026-12-29', label: 'Building works' }
    });
    expect(add.status).toBe(200);
    const blocked = await call('/api/bookings', {
      method: 'POST',
      cookie: user,
      body: { date: '2026-12-29', seat: 2, startHour: 9, endHour: 13 }
    });
    expect(((await blocked.json()) as { error: string }).error).toBe('closed');

    // remove an admin closure
    expect((await call('/api/admin/closed-days/2026-12-29', { method: 'DELETE', cookie: admin })).status).toBe(200);
    expect(count("SELECT COUNT(*) AS c FROM closed_days WHERE date = '2026-12-29'")).toBe(0);
    expect(
      (
        await call('/api/bookings', {
          method: 'POST',
          cookie: user,
          body: { date: '2026-12-29', seat: 2, startHour: 9, endHour: 13 }
        })
      ).status
    ).toBe(200);

    // hide a built-in holiday: the office is open on Christmas Day
    expect((await call('/api/admin/closed-days/2026-12-25', { method: 'DELETE', cookie: admin })).status).toBe(200);
    const hidden = (await (await call('/api/admin/data', { cookie: admin })).json()) as {
      closedDays: Array<{ date: string }>;
      hiddenHolidays: Array<{ date: string; label: string }>;
    };
    expect(hidden.closedDays.some((day) => day.date === '2026-12-25')).toBe(false);
    expect(hidden.hiddenHolidays).toEqual([{ date: '2026-12-25', label: 'Christmas' }]);
    const openWeek = (await (await call('/api/week?start=2026-12-21', { cookie: user })).json()) as {
      closed: Array<{ date: string }>;
    };
    expect(openWeek.closed.map((day) => day.date)).toEqual(['2026-12-24']);
    const christmasBooking = {
      method: 'POST',
      cookie: user,
      body: { date: '2026-12-25', seat: 2, startHour: 9, endHour: 13 }
    };
    expect((await call('/api/bookings', christmasBooking)).status).toBe(200);
    await call(`/api/admin/bookings/${(db.raw.prepare("SELECT id FROM bookings WHERE date = '2026-12-25'").get() as { id: string }).id}`, {
      method: 'DELETE',
      cookie: admin
    });

    // restore
    expect((await call('/api/admin/closed-days/2026-12-25/restore', { method: 'POST', cookie: admin })).status).toBe(200);
    const restored = (await (await call('/api/week?start=2026-12-21', { cookie: user })).json()) as {
      closed: Array<{ date: string }>;
    };
    expect(restored.closed.map((day) => day.date)).toContain('2026-12-25');
    expect((await call('/api/bookings', christmasBooking)).status).toBe(400);

    // removing a day that is not closed
    expect((await call('/api/admin/closed-days/2026-12-30', { method: 'DELETE', cookie: admin })).status).toBe(404);
    // bad input and no admin
    expect((await call('/api/admin/closed-days', { method: 'POST', cookie: admin, body: { date: 'nope' } })).status).toBe(400);
    expect((await call('/api/admin/closed-days', { method: 'POST', cookie: user, body: { date: '2026-12-29' } })).status).toBe(401);
  });

  it('an existing booking on a day that gets closed is kept and counted', async () => {
    const user = await join('Marco');
    const admin = await adminCookie();
    await call('/api/bookings', {
      method: 'POST',
      cookie: user,
      body: { date: '2026-12-29', seat: 2, startHour: 9, endHour: 13 }
    });
    const response = await call('/api/admin/closed-days', {
      method: 'POST',
      cookie: admin,
      body: { date: '2026-12-29', label: 'Water leak' }
    });
    expect(((await response.json()) as { existingBookings: number }).existingBookings).toBe(1);
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(1);
  });
});

describe('demo data', () => {
  it('seed fills flagged rows; clear removes only those', async () => {
    const user = await join('Marco');
    const admin = await adminCookie();
    // Real data that must survive: a booking and an away hour of a fixed owner.
    expect(
      (
        await call('/api/bookings', {
          method: 'POST',
          cookie: user,
          body: { date: '2026-12-16', seat: 9, startHour: 9, endHour: 13 }
        })
      ).status
    ).toBe(200);
    db.raw.exec(
      "INSERT INTO releases (person_id, date, hour, created_at) VALUES ('p-lorenzo', '2026-12-17', 9, 'x')"
    );
    const realBookings = count('SELECT COUNT(*) AS c FROM bookings');
    const realReleases = count('SELECT COUNT(*) AS c FROM releases');
    expect(realBookings).toBe(1);

    const seeded = await call('/api/admin/demo/seed', { method: 'POST', cookie: admin, body: {} });
    expect(seeded.status).toBe(200);
    const result = (await seeded.json()) as {
      bookings: number;
      awayHours: number;
      until: string;
      addedPeople: string[];
    };
    expect(result.bookings).toBeGreaterThan(20);
    expect(result.until).toBe('2026-12-23');
    // The roster was completed with the real names.
    expect(result.addedPeople.sort()).toEqual(
      ['Andrea', 'Chiara', 'Elia', 'Matteo', 'Saverio']
    );

    expect(count('SELECT COUNT(*) AS c FROM bookings WHERE demo = 1')).toBe(result.bookings);
    expect(count('SELECT COUNT(*) AS c FROM bookings WHERE demo = 0')).toBe(realBookings);
    expect(count('SELECT COUNT(*) AS c FROM bookings WHERE date > \'2026-12-23\' OR date < \'2026-12-10\'')).toBe(0);
    expect(
      count("SELECT COUNT(*) AS c FROM bookings WHERE date IN ('2026-12-24', '2026-12-25', '2026-12-12')")
    ).toBe(0);
    expect(count('SELECT COUNT(*) AS c FROM bookings WHERE date = \'2026-12-10\' AND start_hour < 10')).toBe(0);

    // the demo shows up in the week view like real bookings
    const week = (await (await call('/api/week?start=2026-12-14', { cookie: user })).json()) as {
      bookings: unknown[];
    };
    expect(week.bookings.length).toBeGreaterThan(5);

    // seeding again replaces, it does not pile up
    await call('/api/admin/demo/seed', { method: 'POST', cookie: admin, body: {} });
    expect(count('SELECT COUNT(*) AS c FROM bookings WHERE demo = 0')).toBe(realBookings);
    expect(count('SELECT COUNT(*) AS c FROM bookings WHERE demo = 1')).toBeLessThan(result.bookings * 2);

    const cleared = await call('/api/admin/demo/clear', { method: 'POST', cookie: admin });
    expect(cleared.status).toBe(200);
    expect(count('SELECT COUNT(*) AS c FROM bookings WHERE demo = 1')).toBe(0);
    expect(count('SELECT COUNT(*) AS c FROM releases WHERE demo = 1')).toBe(0);
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(realBookings);
    expect(count('SELECT COUNT(*) AS c FROM releases')).toBe(realReleases);
    expect(
      db.raw.prepare("SELECT id FROM bookings WHERE date = '2026-12-16' AND seat = 9").get()
    ).toBeTruthy();
    // people are real data and stay
    expect(count('SELECT COUNT(*) AS c FROM people')).toBe(10);
  });

  it('a real person who marks an away hour on a demo hour adopts it: clear keeps it', async () => {
    const admin = await adminCookie();
    vi.spyOn(Math, 'random').mockImplementation(seededRandom(7));
    await call('/api/admin/demo/seed', { method: 'POST', cookie: admin, body: {} });
    vi.restoreAllMocks();
    const demoRelease = db.raw
      .prepare("SELECT person_id, date, hour FROM releases WHERE demo = 1 AND date >= '2026-12-11' LIMIT 1")
      .get() as { person_id: string; date: string; hour: number } | undefined;
    expect(demoRelease).toBeTruthy();
    if (!demoRelease) return;
    const owner = db.raw
      .prepare('SELECT id FROM people WHERE id = ?')
      .get(demoRelease.person_id) as { id: string };
    // sign in as that owner
    db.raw
      .prepare("INSERT INTO devices (id, token_hash, person_id, created_at) VALUES ('dx', ?, ?, 'x')")
      .run(
        Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tok')))
        )
          .map((b) => b.toString(16).padStart(2, '0'))
          .join(''),
        owner.id
      );
    const response = await call('/api/away', {
      method: 'POST',
      cookie: 'room310_session=tok',
      body: {
        date: demoRelease.date,
        startHour: demoRelease.hour,
        endHour: demoRelease.hour + 1,
        away: true
      }
    });
    expect(response.status).toBe(200);
    await call('/api/admin/demo/clear', { method: 'POST', cookie: admin });
    expect(
      db.raw
        .prepare('SELECT demo FROM releases WHERE person_id = ? AND date = ? AND hour = ?')
        .get(demoRelease.person_id, demoRelease.date, demoRelease.hour)
    ).toMatchObject({ demo: 0 });
  });

  it('is admin only', async () => {
    const user = await join('Marco');
    expect((await call('/api/admin/demo/seed', { method: 'POST', cookie: user })).status).toBe(401);
    expect((await call('/api/admin/demo/clear', { method: 'POST' })).status).toBe(401);
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(0);
  });
});

describe('version for live updates', () => {
  it('is 0 on an empty log, needs no sign-in, and grows with every change', async () => {
    const first = await version();
    expect(first).toBe(0);

    const user = await join('Marco');
    const afterJoin = await version();
    expect(afterJoin).toBeGreaterThan(first);

    const book = await call('/api/bookings', {
      method: 'POST',
      cookie: user,
      body: { date: '2026-12-16', seat: 9, startHour: 9, endHour: 13 }
    });
    const booking = ((await book.json()) as { booking: { id: string } }).booking;
    const afterBook = await version();
    expect(afterBook).toBeGreaterThan(afterJoin);

    // a read does not move it
    await call('/api/week?start=2026-12-14', { cookie: user });
    await call('/api/me', { cookie: user });
    expect(await version()).toBe(afterBook);

    const move = await call('/api/bookings/move', {
      method: 'POST',
      cookie: user,
      body: { fromId: booking.id, date: '2026-12-16', seat: 8, startHour: 9, endHour: 13 }
    });
    expect(move.status).toBe(200);
    const movedId = ((await move.json()) as { booking: { id: string } }).booking.id;
    const afterMove = await version();
    expect(afterMove).toBeGreaterThan(afterBook);

    const weekBook = await call('/api/bookings/week', {
      method: 'POST',
      cookie: user,
      body: { start: '2026-12-21', seat: 7, startHour: 9, endHour: 13 }
    });
    expect(weekBook.status).toBe(200);
    const afterWeek = await version();
    expect(afterWeek).toBeGreaterThan(afterMove);

    const cancel = await call(`/api/bookings/${encodeURIComponent(movedId)}`, {
      method: 'DELETE',
      cookie: user
    });
    expect(cancel.status).toBe(200);
    const afterCancel = await version();
    expect(afterCancel).toBeGreaterThan(afterWeek);

    // away and back (Lorenzo's fixed seat)
    const lorenzo = await join('Lorenzo');
    const afterLorenzo = await version();
    const away = await call('/api/away', {
      method: 'POST',
      cookie: lorenzo,
      body: { date: '2026-12-16', startHour: 9, endHour: 13, away: true }
    });
    expect(away.status).toBe(200);
    const afterAway = await version();
    expect(afterAway).toBeGreaterThan(afterLorenzo);
    const back = await call('/api/away', {
      method: 'POST',
      cookie: lorenzo,
      body: { date: '2026-12-16', startHour: 9, endHour: 13, away: false }
    });
    expect(back.status).toBe(200);
    const afterBack = await version();
    expect(afterBack).toBeGreaterThan(afterAway);

    const awayWeek = await call('/api/away/week', {
      method: 'POST',
      cookie: lorenzo,
      body: { start: '2026-12-14', startHour: 9, endHour: 13 }
    });
    expect(awayWeek.status).toBe(200);
    const afterAwayWeek = await version();
    expect(afterAwayWeek).toBeGreaterThan(afterBack);

    // admin: closed days, demo seed and clear, cancel
    const admin = await adminCookie();
    await call('/api/admin/closed-days', { method: 'POST', cookie: admin, body: { date: '2026-12-29', label: 'x' } });
    const afterClosed = await version();
    expect(afterClosed).toBeGreaterThan(afterAwayWeek);
    await call('/api/admin/closed-days/2026-12-29', { method: 'DELETE', cookie: admin });
    const afterOpen = await version();
    expect(afterOpen).toBeGreaterThan(afterClosed);
    await call('/api/admin/demo/seed', { method: 'POST', cookie: admin, body: {} });
    const afterSeed = await version();
    expect(afterSeed).toBeGreaterThan(afterOpen);
    await call('/api/admin/demo/clear', { method: 'POST', cookie: admin });
    const afterClear = await version();
    expect(afterClear).toBeGreaterThan(afterSeed);
    const first2 = db.raw.prepare('SELECT id FROM bookings LIMIT 1').get() as { id: string } | undefined;
    if (first2) {
      await call(`/api/admin/bookings/${first2.id}`, { method: 'DELETE', cookie: admin });
      expect(await version()).toBeGreaterThan(afterClear);
    }
  });
});

describe('sliding session', () => {
  it('every signed-in request sets the session cookie again with the full lifetime', async () => {
    const cookie = await join('Marco');
    for (const path of ['/api/me', '/api/week?start=2026-12-07']) {
      const response = await call(path, { cookie });
      const line = response.headers
        .getSetCookie()
        .find((entry) => entry.startsWith('room310_session='));
      expect(line, path).toBeTruthy();
      expect(line).toContain(`Max-Age=${400 * 24 * 60 * 60}`);
      expect(line).toContain(cookie.split('=')[1]);
    }
    const anonymous = await call('/api/me');
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.getSetCookie()).toEqual([]);
  });
});

describe('away: one day by default, and the whole day can be taken back', () => {
  // Francesco's accident, replayed: away marked at 08:00, undone at 10:00 for "the rest of the day" left 08-10 away.
  const hoursAway = (date: string): number[] =>
    (db.raw.prepare('SELECT hour FROM releases WHERE date = ? ORDER BY hour').all(date) as Array<{ hour: number }>).map((row) => row.hour);

  it('"from now on" leaves the hours already gone away; the whole-day undo clears them, and the log keeps both', async () => {
    const francesco = await join('Francesco');
    vi.setSystemTime(new Date('2026-12-10T07:00:00Z')); // 08:00 in Rome
    const away = await call('/api/away', {
      method: 'POST',
      cookie: francesco,
      body: { date: '2026-12-10', startHour: 8, endHour: 19, away: true }
    });
    expect(away.status).toBe(200);
    expect(hoursAway('2026-12-10')).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);

    vi.setSystemTime(new Date('2026-12-10T09:00:00Z')); // 10:00 in Rome
    const fromNow = await call('/api/away', {
      method: 'POST',
      cookie: francesco,
      body: { date: '2026-12-10', startHour: 10, endHour: 19, away: false }
    });
    expect(fromNow.status).toBe(200);
    expect(hoursAway('2026-12-10')).toEqual([8, 9]); // the old behaviour: the past hours stay away

    // those hours cannot be undone one by one any more (they are in the past) ...
    const past = await call('/api/away', {
      method: 'POST',
      cookie: francesco,
      body: { date: '2026-12-10', startHour: 8, endHour: 10, away: false }
    });
    expect(past.status).toBe(400);
    expect((await past.json()) as { error?: string }).toMatchObject({ error: 'past' });

    // ... but the whole-day undo takes them back
    const whole = await call('/api/away', {
      method: 'POST',
      cookie: francesco,
      body: { date: '2026-12-10', startHour: 10, endHour: 19, away: false, wholeDay: true }
    });
    expect(whole.status).toBe(200);
    expect(((await whole.json()) as { removed: unknown }).removed).toEqual([{ startHour: 8, endHour: 10 }]);
    expect(hoursAway('2026-12-10')).toEqual([]);

    // history: the away row and both undo rows stay, the whole-day one logs what it really took back
    const rows = db.raw
      .prepare("SELECT action, start_hour, end_hour, detail FROM events WHERE action IN ('away', 'undo_away') ORDER BY rowid")
      .all() as Array<{ action: string; start_hour: number; end_hour: number; detail: string }>;
    expect(rows.map((row) => row.action)).toEqual(['away', 'undo_away', 'undo_away']);
    expect([rows[2].start_hour, rows[2].end_hour]).toEqual([8, 10]);
    expect(JSON.parse(rows[2].detail)).toMatchObject({ wholeDay: true, removed: [{ startHour: 8, endHour: 10 }] });
    expect(JSON.parse(rows[1].detail).wholeDay).toBeUndefined();
  });

  it('whole-day undo clears a day that is only partly in the past, and refuses someone without a fixed seat', async () => {
    const francesco = await join('Francesco');
    const marco = await join('Marco');
    await call('/api/away', { method: 'POST', cookie: francesco, body: { date: '2026-12-10', startHour: 10, endHour: 19, away: true } });
    await call('/api/away', { method: 'POST', cookie: francesco, body: { date: '2026-12-11', startHour: 7, endHour: 19, away: true } });
    const refused = await call('/api/away', { method: 'POST', cookie: marco, body: { date: '2026-12-10', away: false, wholeDay: true } });
    expect(refused.status).toBe(403);
    // wholeDay needs no hours in the body
    const today = await call('/api/away', { method: 'POST', cookie: francesco, body: { date: '2026-12-10', away: false, wholeDay: true } });
    expect(today.status).toBe(200);
    expect(hoursAway('2026-12-10')).toEqual([]);
    expect(hoursAway('2026-12-11')).toHaveLength(12); // another day is not touched
    // nothing left to take back
    const again = await call('/api/away', { method: 'POST', cookie: francesco, body: { date: '2026-12-10', away: false, wholeDay: true } });
    expect(again.status).toBe(400);
  });

  it('a week away is one explicit request for the week (and a single day never becomes one)', async () => {
    const francesco = await join('Francesco');
    const one = await call('/api/away', { method: 'POST', cookie: francesco, body: { date: '2026-12-15', startHour: 8, endHour: 19, away: true } });
    expect(one.status).toBe(200);
    expect(hoursAway('2026-12-14')).toEqual([]);
    expect(hoursAway('2026-12-16')).toEqual([]);
    const modes = (db.raw.prepare("SELECT detail FROM events WHERE action = 'away'").all() as Array<{ detail: string }>).map((row) => JSON.parse(row.detail).mode);
    expect(modes).toEqual(['single']);
  });
});
