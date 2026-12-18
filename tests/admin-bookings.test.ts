import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { createDb, type TestDb } from './helpers/d1';

// Thursday 10 December 2026, 10:00 in Rome. Only Date is faked.
const NOW = new Date('2026-12-10T09:00:00Z');
// Week of Monday 14 December 2026: Mon 14 ... Fri 18, all open.
const WEEK = '2026-12-14';
const MON = '2026-12-14';
const TUE = '2026-12-15';
const WED = '2026-12-16';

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
  const headers: Record<string, string> = { 'user-agent': 'Mozilla/5.0 (iPhone) Safari/604.1' };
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

async function join(name: string): Promise<{ cookie: string; id: string }> {
  const response = await call('/api/join', {
    method: 'POST',
    body: { code: 'office-test', name, confirm: true }
  });
  expect(response.status).toBe(200);
  const me = (await (await call('/api/me', { cookie: cookieFrom(response, 'room310_session') })).json()) as {
    person: { id: string };
  };
  return { cookie: cookieFrom(response, 'room310_session'), id: me.person.id };
}

async function adminCookie(): Promise<string> {
  const response = await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' } });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_admin');
}

function count(sql: string): number {
  return Number((db.raw.prepare(sql).get() as { c: number }).c);
}

function rows(sql: string): Array<Record<string, unknown>> {
  return db.raw.prepare(sql).all() as Array<Record<string, unknown>>;
}

async function post(admin: string, path: string, body: unknown, method = 'POST') {
  const response = await call(path, { method, cookie: admin, body });
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}

describe('admin bookings: who may call', () => {
  const routes: Array<[string, string, unknown]> = [
    ['POST', '/api/admin/bookings', { personId: 'p-lorenzo', date: MON, seat: 2, startHour: 9, endHour: 13 }],
    ['POST', '/api/admin/bookings/week', { personId: 'p-lorenzo', start: WEEK, seat: 2, startHour: 9, endHour: 13 }],
    ['PATCH', '/api/admin/bookings/b_x', { seat: 3, startHour: 9, endHour: 13 }],
    ['POST', '/api/admin/bookings/cancel-week', { personId: 'p-lorenzo', start: WEEK }],
    ['POST', '/api/admin/away', { personId: 'p-lorenzo', date: MON, startHour: 7, endHour: 19, away: true }],
    ['POST', '/api/admin/away/week', { personId: 'p-lorenzo', start: WEEK, startHour: 7, endHour: 19, away: true }]
  ];

  it.each(routes)('%s %s refuses without the admin code', async (method, path, body) => {
    const none = await call(path, { method, body });
    expect(none.status).toBe(401);
    expect(((await none.json()) as { error: string }).error).toBe('admin_required');
  });

  it.each(routes)('%s %s refuses a signed-in person and a forged admin cookie', async (method, path, body) => {
    const user = await join('Marco');
    expect((await call(path, { method, body, cookie: user.cookie })).status).toBe(401);
    expect((await call(path, { method, body, cookie: 'room310_admin=nope' })).status).toBe(401);
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(0);
    expect(count("SELECT COUNT(*) AS c FROM events WHERE actor = 'admin' AND action IN ('book','move','away','undo_away')")).toBe(0);
  });
});

describe('admin books a seat for someone', () => {
  it('books one day for a person, logs it by admin, moves the live version', async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    const before = ((await (await call('/api/version')).json()) as { v: number }).v;
    const result = await post(admin, '/api/admin/bookings', {
      personId: marco.id,
      date: MON,
      seat: 3,
      startHour: 9,
      endHour: 13
    });
    expect(result.status).toBe(200);
    expect(result.body.booked).toEqual([MON]);
    expect(rows("SELECT person_id, seat, start_hour, end_hour, is_guest FROM bookings")).toEqual([
      { person_id: marco.id, seat: 3, start_hour: 9, end_hour: 13, is_guest: 0 }
    ]);
    const event = rows("SELECT * FROM events WHERE action = 'book'")[0];
    expect(event).toMatchObject({
      actor: 'admin',
      person_id: marco.id,
      person_name: 'Marco',
      seat: 3,
      date: MON,
      start_hour: 9,
      end_hour: 13,
      booking_id: (result.body.bookings as Array<{ id: string }>)[0].id,
      device: 'iPhone, Safari'
    });
    expect(JSON.parse(String(event.detail))).toMatchObject({ by: 'admin', mode: 'single' });
    expect(((await (await call('/api/version')).json()) as { v: number }).v).toBeGreaterThan(before);

    // the history page says "by admin" for it
    const history = (await (await call('/api/admin/history?action=book', { cookie: admin })).json()) as {
      events: Array<{ actor: string; actorName: string; personName: string; text: string }>;
    };
    expect(history.events[0]).toMatchObject({ actor: 'admin', actorName: 'admin', personName: 'Marco' });
    expect(history.events[0].text).toContain('Marco booked seat 3');
  });

  it('shows the person their booking like any other', async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    await post(admin, '/api/admin/bookings', { personId: marco.id, date: MON, seat: 3, startHour: 9, endHour: 13 });
    const week = (await (await call(`/api/week?start=${WEEK}`, { cookie: marco.cookie })).json()) as {
      bookings: Array<{ personId: string; seat: number }>;
    };
    expect(week.bookings).toEqual([expect.objectContaining({ personId: marco.id, seat: 3 })]);
  });

  it('enforces the same rules as the normal flow and says why', async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    const admin = await adminCookie();
    const book = (body: Record<string, unknown>) =>
      post(admin, '/api/admin/bookings', { personId: marco.id, date: MON, seat: 3, startHour: 9, endHour: 13, ...body });

    // closed day, weekend, past, outside the window, bad hours, bad seat, unknown person, visitor guest
    expect((await book({ date: '2026-12-24' })).body.error).toBe('closed');
    expect((await book({ date: '2026-12-12' })).body.error).toBe('weekend');
    expect((await book({ date: '2026-12-09' })).body.error).toBe('past');
    expect((await book({ date: '2027-02-01' })).body.error).toBe('window');
    expect((await book({ startHour: 6 })).body.error).toBe('hours');
    expect((await book({ endHour: 20 })).body.error).toBe('hours');
    expect((await book({ startHour: undefined })).body.error).toBe('hours');
    expect((await book({ seat: 11 })).body.error).toBe('seat');
    expect((await book({ personId: 'nobody' })).status).toBe(404);
    expect((await book({ guest: true, guestName: 'De Sensi' })).status).toBe(403);
    // today: an hour that already passed (it is 10:00)
    expect((await book({ date: '2026-12-10', startHour: 8, endHour: 12 })).body.error).toBe('past');
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(0);

    // a fixed seat is not free outside its owner's away hours
    const fixed = await book({ seat: 1 });
    expect(fixed.body.error).toBe('fixed');
    expect(fixed.body.message).toContain('Lorenzo');

    // seat taken: the conflict is shown with who holds it, no override
    expect((await book({ personId: sara.id })).status).toBe(200);
    const taken = await book({});
    expect(taken.status).toBe(400);
    expect(taken.body.error).toBe('taken');
    expect(taken.body.message).toBe('Seat 3 is booked by Sara, 09:00-13:00.');
  });

  it('one own seat per person at a time, and guests are limited to two seats at the same hour', async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    const book = (body: Record<string, unknown>) =>
      post(admin, '/api/admin/bookings', { personId: marco.id, date: MON, seat: 3, startHour: 9, endHour: 13, ...body });

    expect((await book({})).status).toBe(200);
    const again = await book({ seat: 6, startHour: 12, endHour: 14 });
    expect(again.body.error).toBe('already-seated');
    // a later hour is a different time slot, so it is allowed
    expect((await book({ seat: 6, startHour: 13, endHour: 15 })).status).toBe(200);
  });

  it('books a guest of a person and enforces the guest limit', async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    const guest = (seat: number, name: string) =>
      post(admin, '/api/admin/bookings', {
        personId: marco.id,
        date: MON,
        seat,
        startHour: 9,
        endHour: 13,
        guest: true,
        guestName: name
      });
    expect((await guest(3, 'Ana')).status).toBe(200);
    expect((await guest(6, 'Bob')).status).toBe(200);
    const third = await guest(7, 'Cleo');
    expect(third.body.error).toBe('guest-limit');
    const event = rows("SELECT guest, actor, person_id FROM events WHERE action = 'book'");
    expect(event).toEqual([
      { guest: 'Ana', actor: 'admin', person_id: marco.id },
      { guest: 'Bob', actor: 'admin', person_id: marco.id }
    ]);
    // the guest booking does not stop Marco from booking his own seat
    const own = await post(admin, '/api/admin/bookings', { personId: marco.id, date: MON, seat: 8, startHour: 9, endHour: 13 });
    expect(own.status).toBe(200);
  });

  it('dryRun reports the conflicts and writes nothing', async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    const admin = await adminCookie();
    await post(admin, '/api/admin/bookings', { personId: sara.id, date: TUE, seat: 3, startHour: 9, endHour: 13 });
    const eventsBefore = count('SELECT COUNT(*) AS c FROM events');

    const preview = await post(admin, '/api/admin/bookings/week', {
      personId: marco.id,
      start: WEEK,
      seat: 3,
      startHour: 9,
      endHour: 13,
      dryRun: true
    });
    expect(preview.status).toBe(200);
    expect(preview.body.dryRun).toBe(true);
    expect(preview.body.days.map((day: { date: string; ok: boolean }) => [day.date, day.ok])).toEqual([
      ['2026-12-14', true],
      ['2026-12-15', false],
      ['2026-12-16', true],
      ['2026-12-17', true],
      ['2026-12-18', true]
    ]);
    expect(preview.body.days[1]).toMatchObject({ code: 'taken', reason: 'Seat 3 is booked by Sara, 09:00-13:00.' });
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(1);
    expect(count('SELECT COUNT(*) AS c FROM events')).toBe(eventsBefore);
  });
});

describe('admin books a whole week', () => {
  it('books every free weekday, skips the refused ones, one history row per day', async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    const admin = await adminCookie();
    await post(admin, '/api/admin/bookings', { personId: sara.id, date: WED, seat: 3, startHour: 9, endHour: 13 });

    const result = await post(admin, '/api/admin/bookings/week', {
      personId: marco.id,
      start: WEEK,
      seat: 3,
      startHour: 9,
      endHour: 13
    });
    expect(result.status).toBe(200);
    expect(result.body.booked).toEqual(['2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18']);
    expect(result.body.skipped).toEqual([
      expect.objectContaining({ date: WED, ok: false, code: 'taken' })
    ]);
    const events = rows("SELECT date, actor, person_id, booking_id, detail FROM events WHERE action = 'book' AND person_id = '" + marco.id + "' ORDER BY date");
    expect(events.map((event) => event.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-17', '2026-12-18']);
    for (const event of events) {
      expect(event.actor).toBe('admin');
      expect(JSON.parse(String(event.detail))).toMatchObject({ by: 'admin', mode: 'week', weekStart: WEEK });
    }
  });

  it('skips closed days like the normal whole-week button', async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    const result = await post(admin, '/api/admin/bookings/week', {
      personId: marco.id,
      start: '2026-12-21',
      seat: 3,
      startHour: 9,
      endHour: 13
    });
    expect(result.body.booked).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    expect(result.body.skipped.map((day: { date: string; code: string }) => [day.date, day.code])).toEqual([
      ['2026-12-24', 'closed'],
      ['2026-12-25', 'closed']
    ]);
  });

  it('refuses a week outside the window and a week with nothing to book', async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    expect(
      (await post(admin, '/api/admin/bookings/week', { personId: marco.id, start: '2026-12-08', seat: 3, startHour: 9, endHour: 13 }))
        .body.error
    ).toBe('invalid_week');
    expect(
      (await post(admin, '/api/admin/bookings/week', { personId: marco.id, start: '2026-12-15', seat: 3, startHour: 9, endHour: 13 }))
        .body.error
    ).toBe('invalid_week');
    // every day of that week is refused: Lorenzo's fixed seat
    const none = await post(admin, '/api/admin/bookings/week', {
      personId: marco.id,
      start: WEEK,
      seat: 1,
      startHour: 9,
      endHour: 13
    });
    expect(none.status).toBe(400);
    expect(none.body.error).toBe('nothing_to_book');
    expect(none.body.days).toHaveLength(5);
  });

  it('rolls the whole week back, history rows included, when a race breaks one day', async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    const admin = await adminCookie();
    const bookingsBefore = count('SELECT COUNT(*) AS c FROM bookings');
    const eventsBefore = count('SELECT COUNT(*) AS c FROM events');

    // Sara takes Wednesday's seat between the check and the write.
    const realBatch = env.DB.batch.bind(env.DB);
    env.DB.batch = async (statements) => {
      db.raw
        .prepare(
          `INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at)
           VALUES ('b_race', ?, ?, 3, 9, 13, 0, NULL, 'x')`
        )
        .run(sara.id, WED);
      return realBatch(statements);
    };

    const result = await post(admin, '/api/admin/bookings/week', {
      personId: marco.id,
      start: WEEK,
      seat: 3,
      startHour: 9,
      endHour: 13
    });
    expect(result.status).toBe(409);
    expect(result.body.error).toBe('taken');
    expect(result.body.message).toContain('Nothing was saved');
    // only the racing booking exists: no Monday, Tuesday, Thursday or Friday for Marco, no history rows for them
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(bookingsBefore + 1);
    expect(count(`SELECT COUNT(*) AS c FROM bookings WHERE person_id = '${marco.id}'`)).toBe(0);
    expect(count('SELECT COUNT(*) AS c FROM events')).toBe(eventsBefore);
  });
});

describe('admin edits and cancels', () => {
  async function bookFor(admin: string, personId: string, body: Record<string, unknown> = {}) {
    const result = await post(admin, '/api/admin/bookings', {
      personId,
      date: MON,
      seat: 3,
      startHour: 9,
      endHour: 13,
      ...body
    });
    expect(result.status).toBe(200);
    return (result.body.bookings as Array<{ id: string }>)[0].id;
  }

  it('moves a booking to another seat and changes its hours, logged as a move by admin', async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    const id = await bookFor(admin, marco.id);

    const edit = await post(admin, `/api/admin/bookings/${id}`, { seat: 6, startHour: 9, endHour: 13 }, 'PATCH');
    expect(edit.status).toBe(200);
    expect(rows('SELECT seat, start_hour, end_hour, person_id FROM bookings')).toEqual([
      { seat: 6, start_hour: 9, end_hour: 13, person_id: marco.id }
    ]);
    const move = rows("SELECT * FROM events WHERE action = 'move'")[0];
    expect(move).toMatchObject({ actor: 'admin', person_id: marco.id, seat: 6, date: MON });
    expect(JSON.parse(String(move.detail))).toMatchObject({ by: 'admin', before: { seat: 3, startHour: 9, endHour: 13 } });

    // hours only, same seat: allowed even though the old hours overlap the new ones
    const hours = await post(admin, `/api/admin/bookings/${edit.body.booking.id}`, { seat: 6, startHour: 10, endHour: 15 }, 'PATCH');
    expect(hours.status).toBe(200);
    expect(rows('SELECT seat, start_hour, end_hour FROM bookings')).toEqual([{ seat: 6, start_hour: 10, end_hour: 15 }]);
    const history = (await (await call('/api/admin/history?action=move', { cookie: admin })).json()) as {
      events: Array<{ text: string; actorName: string }>;
    };
    expect(history.events[0].text).toContain('changed the hours of seat 6');
    expect(history.events[0].actorName).toBe('admin');
  });

  it('refuses an edit onto a taken or fixed seat, and a no-op, and keeps the old booking', async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    const admin = await adminCookie();
    const id = await bookFor(admin, marco.id);
    await bookFor(admin, sara.id, { seat: 6, startHour: 11, endHour: 15 });

    const taken = await post(admin, `/api/admin/bookings/${id}`, { seat: 6, startHour: 9, endHour: 13 }, 'PATCH');
    expect(taken.status).toBe(400);
    expect(taken.body.message).toBe('Seat 6 is booked by Sara, 11:00-15:00.');
    expect((await post(admin, `/api/admin/bookings/${id}`, { seat: 1, startHour: 9, endHour: 13 }, 'PATCH')).body.error).toBe('fixed');
    expect((await post(admin, `/api/admin/bookings/${id}`, { seat: 3, startHour: 9, endHour: 13 }, 'PATCH')).body.error).toBe('unchanged');
    expect((await post(admin, '/api/admin/bookings/b_missing', { seat: 5, startHour: 9, endHour: 13 }, 'PATCH')).status).toBe(404);
    expect(rows(`SELECT id, seat FROM bookings WHERE person_id = '${marco.id}'`)).toEqual([{ id, seat: 3 }]);

    const preview = await post(admin, `/api/admin/bookings/${id}`, { seat: 7, startHour: 9, endHour: 13, dryRun: true }, 'PATCH');
    expect(preview.body).toMatchObject({ dryRun: true, days: [{ date: MON, ok: true }] });
    expect(rows(`SELECT seat FROM bookings WHERE person_id = '${marco.id}'`)).toEqual([{ seat: 3 }]);
  });

  it('keeps the old booking when a race takes the new seat', async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    const admin = await adminCookie();
    const id = await bookFor(admin, marco.id);
    const eventsBefore = count('SELECT COUNT(*) AS c FROM events');
    const realBatch = env.DB.batch.bind(env.DB);
    env.DB.batch = async (statements) => {
      db.raw
        .prepare(
          `INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at)
           VALUES ('b_race', ?, ?, 6, 9, 13, 0, NULL, 'x')`
        )
        .run(sara.id, MON);
      return realBatch(statements);
    };
    const result = await post(admin, `/api/admin/bookings/${id}`, { seat: 6, startHour: 9, endHour: 13 }, 'PATCH');
    expect(result.status).toBe(409);
    expect(rows(`SELECT id, seat FROM bookings WHERE person_id = '${marco.id}'`)).toEqual([{ id, seat: 3 }]);
    expect(count('SELECT COUNT(*) AS c FROM events')).toBe(eventsBefore);
  });

  it('edits a guest booking and keeps the guest', async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    const id = await bookFor(admin, marco.id, { guest: true, guestName: 'Ana' });
    const edit = await post(admin, `/api/admin/bookings/${id}`, { seat: 7, startHour: 9, endHour: 13 }, 'PATCH');
    expect(edit.status).toBe(200);
    expect(rows('SELECT seat, is_guest, guest_name FROM bookings')).toEqual([{ seat: 7, is_guest: 1, guest_name: 'Ana' }]);
    expect(rows("SELECT guest FROM events WHERE action = 'move'")).toEqual([{ guest: 'Ana' }]);
  });

  it("cancels one booking (existing route) and logs it by admin for the booking's person", async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    const id = await bookFor(admin, marco.id);
    expect((await call(`/api/admin/bookings/${id}`, { method: 'DELETE', cookie: admin })).status).toBe(200);
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(0);
    expect(rows("SELECT actor, person_id FROM events WHERE action = 'admin_cancel'")).toEqual([
      { actor: 'admin', person_id: marco.id }
    ]);
  });

  it("cancels a person's whole week, only theirs, only from today on", async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    const admin = await adminCookie();
    await post(admin, '/api/admin/bookings/week', { personId: marco.id, start: WEEK, seat: 3, startHour: 9, endHour: 13 });
    await post(admin, '/api/admin/bookings/week', { personId: sara.id, start: WEEK, seat: 6, startHour: 9, endHour: 13 });

    const preview = await post(admin, '/api/admin/bookings/cancel-week', { personId: marco.id, start: WEEK, dryRun: true });
    expect(preview.body.bookings).toHaveLength(5);
    expect(count('SELECT COUNT(*) AS c FROM bookings')).toBe(10);

    const result = await post(admin, '/api/admin/bookings/cancel-week', { personId: marco.id, start: WEEK });
    expect(result.status).toBe(200);
    expect(result.body.cancelled).toHaveLength(5);
    expect(count(`SELECT COUNT(*) AS c FROM bookings WHERE person_id = '${marco.id}'`)).toBe(0);
    expect(count(`SELECT COUNT(*) AS c FROM bookings WHERE person_id = '${sara.id}'`)).toBe(5);
    const events = rows("SELECT actor, person_id, detail FROM events WHERE action = 'admin_cancel'");
    expect(events).toHaveLength(5);
    for (const event of events) {
      expect(event).toMatchObject({ actor: 'admin', person_id: marco.id });
      expect(JSON.parse(String(event.detail))).toMatchObject({ mode: 'week', weekStart: WEEK });
    }
    const again = await post(admin, '/api/admin/bookings/cancel-week', { personId: marco.id, start: WEEK });
    expect(again.status).toBe(400);
    expect(again.body.error).toBe('nothing_to_cancel');
  });
});

describe('admin away hours of fixed-seat owners', () => {
  const lorenzo = 'p-lorenzo';

  it('sets a full day and a range, then clears part of it, each logged by admin', async () => {
    const admin = await adminCookie();
    const full = await post(admin, '/api/admin/away', { personId: lorenzo, date: MON, startHour: 7, endHour: 19, away: true });
    expect(full.status).toBe(200);
    expect(count(`SELECT COUNT(*) AS c FROM releases WHERE person_id = '${lorenzo}' AND date = '${MON}'`)).toBe(12);
    const event = rows("SELECT * FROM events WHERE action = 'away'")[0];
    expect(event).toMatchObject({ actor: 'admin', person_id: lorenzo, person_name: 'Lorenzo', seat: 1, start_hour: 7, end_hour: 19 });
    expect(JSON.parse(String(event.detail))).toMatchObject({ by: 'admin', mode: 'single' });

    const range = await post(admin, '/api/admin/away', { personId: lorenzo, date: TUE, startHour: 13, endHour: 17, away: true });
    expect(range.status).toBe(200);
    expect(count(`SELECT COUNT(*) AS c FROM releases WHERE date = '${TUE}'`)).toBe(4);

    // the seat is now free for others in the released hours
    const sara = await join('Sara');
    const booked = await post(admin, '/api/admin/bookings', { personId: sara.id, date: TUE, seat: 1, startHour: 13, endHour: 17 });
    expect(booked.status).toBe(200);

    // clearing Monday's morning
    const clear = await post(admin, '/api/admin/away', { personId: lorenzo, date: MON, startHour: 7, endHour: 13, away: false });
    expect(clear.status).toBe(200);
    expect(count(`SELECT COUNT(*) AS c FROM releases WHERE date = '${MON}'`)).toBe(6);
    const undo = rows("SELECT * FROM events WHERE action = 'undo_away'")[0];
    expect(undo).toMatchObject({ actor: 'admin', person_id: lorenzo, date: MON, start_hour: 7, end_hour: 13 });
  });

  it('only people with a fixed seat can be away, and the normal rules apply', async () => {
    const marco = await join('Marco');
    const admin = await adminCookie();
    const no = await post(admin, '/api/admin/away', { personId: marco.id, date: MON, startHour: 7, endHour: 19, away: true });
    expect(no.status).toBe(400);
    expect(no.body.error).toBe('no-fixed-seat');
    const away = (date: string, extra: Record<string, unknown> = {}) =>
      post(admin, '/api/admin/away', { personId: lorenzo, date, startHour: 7, endHour: 19, away: true, ...extra });
    expect((await away('2026-12-24')).body.error).toBe('closed');
    expect((await away('2026-12-12')).body.error).toBe('weekend');
    expect((await away('2026-12-09')).body.error).toBe('past');
    expect((await away('2026-12-10')).body.error).toBe('past'); // today, from 07:00: hours already passed
    expect((await away(MON, { startHour: 5 })).body.error).toBe('hours');
    expect((await away(MON, { personId: 'nobody' })).status).toBe(404);
    expect(count('SELECT COUNT(*) AS c FROM releases')).toBe(0);
  });

  it('does not clear hours somebody booked, and says nothing is away when it is not', async () => {
    const admin = await adminCookie();
    const sara = await join('Sara');
    await post(admin, '/api/admin/away', { personId: lorenzo, date: MON, startHour: 7, endHour: 19, away: true });
    await post(admin, '/api/admin/bookings', { personId: sara.id, date: MON, seat: 1, startHour: 9, endHour: 13 });

    const preview = await post(admin, '/api/admin/away', { personId: lorenzo, date: MON, startHour: 7, endHour: 19, away: false, dryRun: true });
    expect(preview.body.days[0]).toMatchObject({
      ok: true,
      remove: [
        { startHour: 7, endHour: 9 },
        { startHour: 13, endHour: 19 }
      ],
      keep: [{ startHour: 9, endHour: 13 }]
    });
    const blocked = await post(admin, '/api/admin/away', { personId: lorenzo, date: MON, startHour: 9, endHour: 13, away: false });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error).toBe('occupied');
    const notAway = await post(admin, '/api/admin/away', { personId: lorenzo, date: TUE, startHour: 7, endHour: 19, away: false });
    expect(notAway.body.error).toBe('not-away');
    expect(count(`SELECT COUNT(*) AS c FROM releases WHERE date = '${MON}'`)).toBe(12);
  });

  it('sets and clears a whole week and skips the days the rules refuse', async () => {
    const admin = await adminCookie();
    const week = (away: boolean, extra: Record<string, unknown> = {}) =>
      post(admin, '/api/admin/away/week', { personId: lorenzo, start: '2026-12-21', startHour: 7, endHour: 19, away, ...extra });
    const set = await week(true);
    expect(set.status).toBe(200);
    expect(set.body.dates).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    expect(set.body.skipped.map((day: { code: string }) => day.code)).toEqual(['closed', 'closed']);
    expect(count('SELECT COUNT(*) AS c FROM releases')).toBe(36);
    const events = rows("SELECT date, actor, person_id, detail FROM events WHERE action = 'away' ORDER BY date");
    expect(events.map((event) => event.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    for (const event of events) {
      expect(event).toMatchObject({ actor: 'admin', person_id: lorenzo });
      expect(JSON.parse(String(event.detail))).toMatchObject({ mode: 'week', weekStart: '2026-12-21' });
    }

    const preview = await week(false, { dryRun: true });
    expect(preview.body.days.map((day: { ok: boolean }) => day.ok)).toEqual([true, true, true, false, false]);
    const clear = await week(false);
    expect(clear.status).toBe(200);
    expect(clear.body.dates).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
    expect(count('SELECT COUNT(*) AS c FROM releases')).toBe(0);
    expect(count("SELECT COUNT(*) AS c FROM events WHERE action = 'undo_away' AND actor = 'admin'")).toBe(3);
    const nothing = await week(false);
    expect(nothing.status).toBe(400);
    expect(nothing.body.error).toBe('nothing_to_book');
  });

  it('works for every fixed-seat owner', async () => {
    const admin = await adminCookie();
    for (const id of ['p-lorenzo', 'p-francesco', 'p-vladimiro', 'p-taha']) {
      const result = await post(admin, '/api/admin/away', { personId: id, date: MON, startHour: 9, endHour: 12, away: true });
      expect(result.status).toBe(200);
    }
    expect(count(`SELECT COUNT(*) AS c FROM releases WHERE date = '${MON}'`)).toBe(12);
  });
});
