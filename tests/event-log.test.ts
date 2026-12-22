import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import { BOARD_HEIGHT, BOARD_WIDTH } from '../worker/whiteboard';
import { deviceHint, eventStatement, whenBookingExists, WHEN_PREVIOUS_CHANGED } from '../worker/db';
import type { Bindings } from '../worker/env';
import { applyMigration, createDb, type TestDb } from './helpers/d1';

// Thursday 10 December 2026, 10:00 in Rome. Only Date is faked.
const NOW = new Date('2026-12-10T09:00:00Z');
const OFFICE = 'office-test';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

let db: TestDb;
let env: Bindings;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  db = createDb();
  env = {
    DB: db,
    ASSETS: { fetch: async () => new Response('asset') },
    OFFICE_CODE: OFFICE,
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
  options: { method?: string; body?: unknown; cookie?: string; raw?: Uint8Array; ua?: string } = {}
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.cookie) headers.cookie = options.cookie;
  if (options.ua) headers['user-agent'] = options.ua;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.raw) headers['content-type'] = 'image/png';
  return app.request(
    path,
    {
      method: options.method ?? 'GET',
      headers,
      body: (options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body))) as BodyInit | undefined
    },
    env
  );
}

async function join(name: string, ua?: string): Promise<{ cookie: string; id: string }> {
  const response = await call('/api/join', {
    method: 'POST',
    body: { code: OFFICE, name, create: true },
    ua
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { person: { id: string } };
  return { cookie: cookieFrom(response, 'room310_session'), id: body.person.id };
}

async function claim(personId: string): Promise<string> {
  const response = await call('/api/join', { method: 'POST', body: { code: OFFICE, personId } });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_session');
}

async function adminCookie(): Promise<string> {
  const response = await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' } });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_admin');
}

async function version(): Promise<number> {
  return ((await (await call('/api/version')).json()) as { v: number }).v;
}

interface EventRow {
  [key: string]: unknown;
  id: string;
  person_id: string | null;
  actor: string | null;
  person_name: string | null;
  action: string;
  seat: number | null;
  date: string | null;
  start_hour: number | null;
  end_hour: number | null;
  guest: string | null;
  booking_id: string | null;
  device: string | null;
  quiet: number;
  detail: string | null;
}

function events(where = '1 = 1'): EventRow[] {
  return db.raw
    .prepare(`SELECT * FROM events WHERE ${where} ORDER BY rowid`)
    .all()
    .map((row) => ({ ...row })) as EventRow[];
}

function detailOf(row: EventRow): Record<string, any> {
  return JSON.parse(String(row.detail)) as Record<string, any>;
}

function lastEvent(action: string): EventRow {
  const rows = events(`action = '${action}'`);
  expect(rows.length).toBeGreaterThan(0);
  return rows[rows.length - 1];
}

function total(): number {
  return events().length;
}

async function book(cookie: string, body: Record<string, unknown>): Promise<Response> {
  return call('/api/bookings', { method: 'POST', cookie, body });
}

// ---------------------------------------------------------------------------

describe('sign-in', () => {
  it('logs one join row for a new character, with actor, name and a device hint', async () => {
    const { id } = await join('Marco', IPHONE);
    const rows = events("action = 'join'");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      person_id: id,
      actor: id,
      person_name: 'Marco',
      device: 'iPhone, Safari',
      quiet: 0
    });
    expect(detailOf(rows[0])).toEqual({ via: 'new_character' });
  });

  it('logs one link row when a device picks an existing character, and when a name is confirmed', async () => {
    await claim('p-taha');
    const picked = lastEvent('link');
    expect(picked).toMatchObject({ person_id: 'p-taha', actor: 'p-taha', person_name: 'Taha' });
    expect(detailOf(picked)).toEqual({ via: 'character_list' });

    const response = await call('/api/join', {
      method: 'POST',
      body: { code: OFFICE, name: 'Vladimiro', confirm: true }
    });
    expect(response.status).toBe(200);
    expect(events("action = 'link'")).toHaveLength(2);
    expect(detailOf(lastEvent('link'))).toEqual({ via: 'name_confirm' });
  });

  it('writes the log row and the device row together: a refused name writes neither', async () => {
    await join('Marco');
    const before = total();
    const devices = db.raw.prepare('SELECT COUNT(*) AS c FROM devices').get() as { c: number };
    const clash = await call('/api/join', {
      method: 'POST',
      body: { code: OFFICE, name: 'Marco', create: true }
    });
    expect(clash.status).toBe(409);
    expect(total()).toBe(before);
    expect((db.raw.prepare('SELECT COUNT(*) AS c FROM devices').get() as { c: number }).c).toBe(devices.c);
  });

  it('logs a quiet logout row that does not move the live version', async () => {
    const { cookie, id } = await join('Marco');
    const v = await version();
    const response = await call('/api/logout', { method: 'POST', cookie });
    expect(response.status).toBe(200);
    expect(lastEvent('logout')).toMatchObject({ person_id: id, actor: id, quiet: 1 });
    expect(await version()).toBe(v);
  });
});

describe('bookings', () => {
  it('logs a single booking: seat, hours, booking id, device and what was booked', async () => {
    const { cookie, id } = await join('Marco');
    const response = await book(cookie, { date: '2026-12-14', seat: 7, startHour: 12, endHour: 19 });
    expect(response.status).toBe(200);
    const bookingId = ((await response.json()) as { booking: { id: string } }).booking.id;
    const rows = events("action = 'book'");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      person_id: id,
      actor: id,
      person_name: 'Marco',
      seat: 7,
      date: '2026-12-14',
      start_hour: 12,
      end_hour: 19,
      guest: null,
      booking_id: bookingId
    });
    expect(detailOf(rows[0])).toEqual({ mode: 'single', after: { seat: 7, startHour: 12, endHour: 19 } });
  });

  it('logs a guest booking with the guest name', async () => {
    const { cookie } = await join('Marco');
    const response = await book(cookie, {
      date: '2026-12-14',
      seat: 7,
      startHour: 9,
      endHour: 13,
      guest: true,
      guestName: 'Anna'
    });
    expect(response.status).toBe(200);
    expect(lastEvent('book').guest).toBe('Anna');
  });

  it('logs nothing for a refused or lost booking', async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    expect((await book(marco.cookie, { date: '2026-12-14', seat: 7, startHour: 12, endHour: 19 })).status).toBe(200);
    const after = total();
    // Same seat and hours: refused.
    expect((await book(sara.cookie, { date: '2026-12-14', seat: 7, startHour: 12, endHour: 19 })).status).toBeGreaterThanOrEqual(400);
    // Bad seat.
    expect((await book(sara.cookie, { date: '2026-12-14', seat: 99, startHour: 12, endHour: 19 })).status).toBe(400);
    expect(total()).toBe(after);
  });

  it('every booking row can be matched to a live booking id', async () => {
    const { cookie } = await join('Marco');
    await book(cookie, { date: '2026-12-14', seat: 7, startHour: 12, endHour: 19 });
    const row = lastEvent('book');
    const booking = db.raw.prepare('SELECT seat FROM bookings WHERE id = ?').get(String(row.booking_id));
    expect(booking?.seat).toBe(7);
  });

  it('logs one row per booked day for a whole week', async () => {
    const { cookie } = await join('Marco');
    const response = await call('/api/bookings/week', {
      method: 'POST',
      cookie,
      body: { start: '2026-12-14', seat: 6, startHour: 8, endHour: 12 }
    });
    expect(response.status).toBe(200);
    const booked = ((await response.json()) as { booked: string[] }).booked;
    expect(booked.length).toBeGreaterThan(0);
    const rows = events("action = 'book'");
    expect(rows.map((row) => row.date).sort()).toEqual([...booked].sort());
    for (const row of rows) {
      expect(row.booking_id).toBeTruthy();
      expect(detailOf(row)).toMatchObject({ mode: 'week', weekStart: '2026-12-14' });
    }
  });

  it('logs a move as one row with before and after, not as a cancel plus a book', async () => {
    const { cookie, id } = await join('Marco');
    const first = await book(cookie, { date: '2026-12-14', seat: 3, startHour: 9, endHour: 17 });
    const from = ((await first.json()) as { booking: { id: string } }).booking.id;
    const response = await call('/api/bookings/move', {
      method: 'POST',
      cookie,
      body: { fromId: from, date: '2026-12-14', seat: 6, startHour: 9, endHour: 17 }
    });
    expect(response.status).toBe(200);
    expect(events("action IN ('cancel', 'move')")).toHaveLength(1);
    expect(events("action = 'book'")).toHaveLength(1);
    const move = lastEvent('move');
    expect(move).toMatchObject({ person_id: id, seat: 6, date: '2026-12-14', start_hour: 9, end_hour: 17 });
    expect(detailOf(move)).toMatchObject({
      before: { seat: 3, startHour: 9, endHour: 17, bookingId: from },
      after: { seat: 6, startHour: 9, endHour: 17 },
      oldBookingCutAt: null
    });
  });

  it('logs nothing when a move is refused', async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    const mine = await book(marco.cookie, { date: '2026-12-14', seat: 3, startHour: 9, endHour: 17 });
    const from = ((await mine.json()) as { booking: { id: string } }).booking.id;
    await book(sara.cookie, { date: '2026-12-14', seat: 6, startHour: 9, endHour: 17 });
    const count = total();
    const response = await call('/api/bookings/move', {
      method: 'POST',
      cookie: marco.cookie,
      body: { fromId: from, date: '2026-12-14', seat: 6, startHour: 9, endHour: 17 }
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(total()).toBe(count);
    expect(db.raw.prepare('SELECT seat FROM bookings WHERE id = ?').get(from)?.seat).toBe(3);
  });

  it('logs a cancel with the booking as it was and what is left of it (nothing)', async () => {
    const { cookie } = await join('Marco');
    const made = await book(cookie, { date: '2026-12-14', seat: 7, startHour: 12, endHour: 19 });
    const bookingId = ((await made.json()) as { booking: { id: string } }).booking.id;
    const response = await call(`/api/bookings/${bookingId}`, { method: 'DELETE', cookie });
    expect(response.status).toBe(200);
    const rows = events("action = 'cancel'");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ seat: 7, date: '2026-12-14', start_hour: 12, end_hour: 19, booking_id: bookingId });
    expect(detailOf(rows[0])).toEqual({
      mode: 'cancel',
      before: { seat: 7, startHour: 12, endHour: 19 },
      after: null
    });
  });

  it('logs a cut (a booking cancelled while it runs) with the old and the new end', async () => {
    const { cookie, id } = await join('Marco');
    // 10:00 in Rome: a booking from 08 to 19 is cut at 10.
    db.raw
      .prepare(
        `INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, created_at)
         VALUES ('b-run', ?, '2026-12-10', 7, 8, 19, 'x')`
      )
      .run(id);
    const response = await call('/api/bookings/b-run', { method: 'DELETE', cookie });
    expect(response.status).toBe(200);
    const row = lastEvent('cancel');
    expect(row).toMatchObject({ date: '2026-12-10', seat: 7, start_hour: 8, end_hour: 19 });
    expect(detailOf(row)).toMatchObject({ mode: 'cut', after: { startHour: 8, endHour: 10 } });
    expect(db.raw.prepare('SELECT end_hour FROM bookings WHERE id = ?').get('b-run')?.end_hour).toBe(10);
  });

  it('logs nothing for a missing booking or somebody else\'s booking', async () => {
    const marco = await join('Marco');
    const sara = await join('Sara');
    const made = await book(marco.cookie, { date: '2026-12-14', seat: 7, startHour: 12, endHour: 19 });
    const bookingId = ((await made.json()) as { booking: { id: string } }).booking.id;
    const count = total();
    expect((await call('/api/bookings/nope', { method: 'DELETE', cookie: sara.cookie })).status).toBe(404);
    expect((await call(`/api/bookings/${bookingId}`, { method: 'DELETE', cookie: sara.cookie })).status).toBe(403);
    expect(total()).toBe(count);
  });
});

describe('away hours', () => {
  it('logs away and undo_away, one row each, with the fixed seat and the hours', async () => {
    const cookie = await claim('p-vladimiro');
    const away = await call('/api/away', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-11', startHour: 7, endHour: 19, away: true }
    });
    expect(away.status).toBe(200);
    const row = lastEvent('away');
    expect(events("action = 'away'")).toHaveLength(1);
    expect(row).toMatchObject({
      person_id: 'p-vladimiro',
      actor: 'p-vladimiro',
      person_name: 'Vladimiro',
      seat: 5,
      date: '2026-12-11',
      start_hour: 7,
      end_hour: 19
    });

    const undo = await call('/api/away', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-11', startHour: 12, endHour: 16, away: false }
    });
    expect(undo.status).toBe(200);
    expect(events("action = 'undo_away'")).toHaveLength(1);
    expect(lastEvent('undo_away')).toMatchObject({ date: '2026-12-11', start_hour: 12, end_hour: 16, seat: 5 });
  });

  it('logs no undo_away when nothing could be undone', async () => {
    const cookie = await claim('p-vladimiro');
    const count = total();
    const undo = await call('/api/away', {
      method: 'POST',
      cookie,
      body: { date: '2026-12-11', startHour: 12, endHour: 16, away: false }
    });
    expect(undo.status).toBeGreaterThanOrEqual(400);
    expect(total()).toBe(count);
  });

  it('logs one row per day for a whole away week', async () => {
    const cookie = await claim('p-vladimiro');
    const response = await call('/api/away/week', {
      method: 'POST',
      cookie,
      body: { start: '2026-12-14', startHour: 7, endHour: 19 }
    });
    expect(response.status).toBe(200);
    const days = ((await response.json()) as { booked: string[] }).booked;
    const rows = events("action = 'away'");
    expect(rows.map((row) => row.date).sort()).toEqual([...days].sort());
    expect(detailOf(rows[0])).toMatchObject({ mode: 'week', weekStart: '2026-12-14' });
  });
});

describe('people', () => {
  it('logs a colour change with before and after', async () => {
    const { cookie, id } = await join('Marco');
    const response = await call('/api/me/color', { method: 'PUT', cookie, body: { color: 4 } });
    expect(response.status).toBe(200);
    expect(lastEvent('color')).toMatchObject({ person_id: id, actor: id });
    expect(detailOf(lastEvent('color'))).toEqual({ before: { color: null }, after: { color: 4 } });
    await call('/api/me/color', { method: 'PUT', cookie, body: { color: null } });
    expect(detailOf(lastEvent('color'))).toEqual({ before: { color: 4 }, after: { color: null } });
  });

  it('logs admin edits as the admin, about the person, with before and after', async () => {
    const admin = await adminCookie();
    const marco = await join('Marco');
    const patch = (body: unknown) =>
      call(`/api/admin/people/${marco.id}`, { method: 'PATCH', cookie: admin, body });

    expect((await patch({ name: 'Marco R' })).status).toBe(200);
    expect(lastEvent('admin_rename')).toMatchObject({
      person_id: marco.id,
      actor: 'admin',
      person_name: 'Marco R'
    });
    expect(detailOf(lastEvent('admin_rename'))).toEqual({ before: { name: 'Marco' }, after: { name: 'Marco R' } });

    expect((await patch({ fixedSeat: 6 })).status).toBe(200);
    expect(lastEvent('admin_fixed_seat')).toMatchObject({ person_id: marco.id, actor: 'admin', seat: 6 });
    expect(detailOf(lastEvent('admin_fixed_seat'))).toEqual({
      before: { fixedSeat: null },
      after: { fixedSeat: 6 }
    });

    expect((await patch({ color: 2 })).status).toBe(200);
    expect(detailOf(lastEvent('admin_color'))).toEqual({ before: { color: null }, after: { color: 2 } });

    // A patch that changes nothing writes nothing.
    const count = total();
    expect((await patch({ name: 'Marco R', fixedSeat: 6, color: 2 })).status).toBe(200);
    expect(total()).toBe(count);
  });

  it('keeps the log when a person is removed: the rows stay, named, and nothing cascades', async () => {
    const admin = await adminCookie();
    const typo = await join('Typo');
    await call('/api/me/color', { method: 'PUT', cookie: typo.cookie, body: { color: 3 } });
    const before = events(`person_id = '${typo.id}'`).length;
    expect(before).toBeGreaterThan(0);

    const response = await call(`/api/admin/people/${typo.id}`, { method: 'DELETE', cookie: admin });
    expect(response.status).toBe(200);
    expect(db.raw.prepare('SELECT COUNT(*) AS c FROM people WHERE id = ?').get(typo.id)?.c).toBe(0);
    const rows = events(`person_id = '${typo.id}'`);
    expect(rows).toHaveLength(before + 1);
    expect(rows.every((row) => row.person_name === 'Typo')).toBe(true);
    expect(lastEvent('admin_remove_person')).toMatchObject({ actor: 'admin', person_id: typo.id, person_name: 'Typo' });
  });

  it('logs a merge as one row, the cancelled bookings as admin_cancel rows, and keeps the old rows', async () => {
    const admin = await adminCookie();
    const marco = await join('Marco');
    const marc = await join('Marc');
    await book(marc.cookie, { date: '2026-12-14', seat: 3, startHour: 9, endHour: 12 });
    await book(marc.cookie, { date: '2026-12-15', seat: 3, startHour: 9, endHour: 12 });
    await book(marco.cookie, { date: '2026-12-15', seat: 6, startHour: 9, endHour: 12 }); // clashes with Marc's
    const before = total();

    const response = await call('/api/admin/merge', {
      method: 'POST',
      cookie: admin,
      body: { fromId: marc.id, toId: marco.id }
    });
    expect(response.status).toBe(200);
    const merge = lastEvent('admin_merge');
    expect(merge).toMatchObject({ actor: 'admin', person_id: marco.id, person_name: 'Marco' });
    expect(detailOf(merge)).toMatchObject({
      from: { id: marc.id, name: 'Marc' },
      into: { id: marco.id, name: 'Marco' },
      movedBookings: 1,
      cancelledBookings: 1
    });
    const cancelled = events("action = 'admin_cancel'");
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]).toMatchObject({ actor: 'admin', person_id: marc.id, person_name: 'Marc', date: '2026-12-15' });
    expect(detailOf(cancelled[0])).toMatchObject({ reason: 'merge', mergedInto: { name: 'Marco' } });
    // Everything logged before is still there, still about Marc.
    expect(total()).toBe(before + 2);
    expect(events(`person_id = '${marc.id}' AND action = 'join'`)).toHaveLength(1);
  });

  it('logs an admin device unlink with the device times', async () => {
    const admin = await adminCookie();
    const marco = await join('Marco');
    const device = db.raw.prepare('SELECT id FROM devices WHERE person_id = ?').get(marco.id) as { id: string };
    const response = await call(`/api/admin/devices/${device.id}`, { method: 'DELETE', cookie: admin });
    expect(response.status).toBe(200);
    expect(lastEvent('admin_unlink_device')).toMatchObject({ actor: 'admin', person_id: marco.id, person_name: 'Marco' });
    expect(detailOf(lastEvent('admin_unlink_device')).deviceId).toBe(device.id);
    // Gone: a second unlink is a 404 and logs nothing.
    const count = total();
    expect((await call(`/api/admin/devices/${device.id}`, { method: 'DELETE', cookie: admin })).status).toBe(404);
    expect(total()).toBe(count);
  });
});

describe('admin and shared things', () => {
  it('logs an admin cancel with the booking as it was', async () => {
    const admin = await adminCookie();
    const marco = await join('Marco');
    const made = await book(marco.cookie, { date: '2026-12-14', seat: 7, startHour: 12, endHour: 19 });
    const bookingId = ((await made.json()) as { booking: { id: string } }).booking.id;
    const response = await call(`/api/admin/bookings/${bookingId}`, { method: 'DELETE', cookie: admin });
    expect(response.status).toBe(200);
    expect(lastEvent('admin_cancel')).toMatchObject({
      actor: 'admin',
      person_id: marco.id,
      person_name: 'Marco',
      seat: 7,
      start_hour: 12,
      end_hour: 19,
      booking_id: bookingId
    });
    expect(detailOf(lastEvent('admin_cancel'))).toMatchObject({
      reason: 'admin',
      before: { seat: 7, startHour: 12, endHour: 19 },
      after: null
    });
  });

  it('logs closed days: add, remove and restore, with before and after', async () => {
    const admin = await adminCookie();
    const add = await call('/api/admin/closed-days', {
      method: 'POST',
      cookie: admin,
      body: { date: '2026-12-22', label: 'Lab move' }
    });
    expect(add.status).toBe(200);
    expect(lastEvent('admin_closed_add')).toMatchObject({ actor: 'admin', person_id: null, date: '2026-12-22' });
    expect(detailOf(lastEvent('admin_closed_add'))).toEqual({
      before: { closed: false },
      after: { closed: true, label: 'Lab move', source: 'admin' }
    });

    const remove = await call('/api/admin/closed-days/2026-12-22', { method: 'DELETE', cookie: admin });
    expect(remove.status).toBe(200);
    expect(detailOf(lastEvent('admin_closed_remove'))).toMatchObject({
      before: { closed: true, label: 'Lab move' },
      after: { closed: false }
    });

    // 25 December is a built-in holiday: removing it hides it, restoring brings it back.
    expect((await call('/api/admin/closed-days/2026-12-25', { method: 'DELETE', cookie: admin })).status).toBe(200);
    expect((await call('/api/admin/closed-days/2026-12-25/restore', { method: 'POST', cookie: admin })).status).toBe(200);
    expect(lastEvent('admin_closed_restore')).toMatchObject({ actor: 'admin', date: '2026-12-25' });
    expect(events("action LIKE 'admin_closed_%'")).toHaveLength(4);
  });

  it('logs demo seed and demo clear as the admin, one row each, with counts', async () => {
    const admin = await adminCookie();
    const seed = await call('/api/admin/demo/seed', { method: 'POST', cookie: admin, body: {} });
    expect(seed.status).toBe(200);
    const seeded = (await seed.json()) as { bookings: number; awayHours: number };
    expect(events("action = 'admin_demo_seed'")).toHaveLength(1);
    expect(lastEvent('admin_demo_seed')).toMatchObject({ actor: 'admin', person_id: null });
    expect(detailOf(lastEvent('admin_demo_seed'))).toMatchObject({
      bookings: seeded.bookings,
      awayHours: seeded.awayHours
    });

    const clear = await call('/api/admin/demo/clear', { method: 'POST', cookie: admin });
    expect(clear.status).toBe(200);
    expect(events("action = 'admin_demo_clear'")).toHaveLength(1);
    expect(detailOf(lastEvent('admin_demo_clear'))).toEqual({
      bookings: seeded.bookings,
      awayHours: seeded.awayHours
    });
  });

  it('logs whiteboard saves and admin restores', async () => {
    const admin = await adminCookie();
    const marco = await join('Marco');
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
      ...[BOARD_WIDTH, BOARD_HEIGHT].flatMap((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]),
      8, 6, 0, 0, 0
    ]);
    const saved = await call('/api/whiteboard', { method: 'PUT', cookie: marco.cookie, raw: png });
    expect(saved.status).toBe(200);
    const version = ((await saved.json()) as { version: number }).version;
    expect(events("action = 'whiteboard_save'")).toHaveLength(1);
    expect(lastEvent('whiteboard_save')).toMatchObject({ person_id: marco.id, actor: marco.id });

    const restored = await call(`/api/admin/whiteboard/${version}/restore`, { method: 'POST', cookie: admin });
    expect(restored.status).toBe(200);
    expect(lastEvent('admin_whiteboard_restore')).toMatchObject({ actor: 'admin' });
    expect(detailOf(lastEvent('admin_whiteboard_restore')).restoredFrom).toBe(version);
  });

  it('logs display codes without ever writing the code, and keeps them out of the live version', async () => {
    const admin = await adminCookie();
    const v = await version();
    const set = await call('/api/admin/display', { method: 'POST', cookie: admin, body: { code: 'wallscreen1' } });
    expect(set.status).toBe(200);
    expect(lastEvent('admin_display_code_set')).toMatchObject({ actor: 'admin', quiet: 1 });
    const login = await call('/api/tv/login', { method: 'POST', body: { code: 'wallscreen1' }, ua: IPHONE });
    expect(login.status).toBe(200);
    expect(lastEvent('display_login')).toMatchObject({ actor: 'system', quiet: 1, device: 'iPhone, Safari' });
    const off = await call('/api/admin/display', { method: 'DELETE', cookie: admin });
    expect(off.status).toBe(200);
    expect(lastEvent('admin_display_off')).toMatchObject({ actor: 'admin' });
    expect(JSON.stringify(events())).not.toContain('wallscreen1');
    expect(await version()).toBe(v);
  });
});

describe('the log itself', () => {
  it('moves the live version for a booking and not for a quiet row', async () => {
    const { cookie } = await join('Marco');
    const v = await version();
    await book(cookie, { date: '2026-12-14', seat: 7, startHour: 12, endHour: 19 });
    expect(await version()).toBeGreaterThan(v);
  });

  it('refuses to delete a row, and has no foreign key into people', async () => {
    await join('Marco');
    expect(() => db.raw.exec('DELETE FROM events')).toThrow(/append-only/);
    const keys = db.raw.prepare("PRAGMA foreign_key_list('events')").all();
    expect(keys).toEqual([]);
  });

  it('has the history indexes', () => {
    const names = db.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'events'")
      .all()
      .map((row) => row.name);
    expect(names).toEqual(
      expect.arrayContaining(['idx_events_at', 'idx_events_person_at', 'idx_events_date', 'idx_events_action'])
    );
  });

  it('a guarded row is written only while its guard holds, in the same batch', async () => {
    const base = { personId: null, action: 'test' };
    await db.batch([
      eventStatement(db, base, whenBookingExists('b-missing')),
      db.prepare("INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, created_at) VALUES ('b1', 'p-taha', '2026-12-14', 2, 8, 9, 'x')"),
      eventStatement(db, { ...base, action: 'test-after' }, whenBookingExists('b1')),
      db.prepare('DELETE FROM bookings WHERE id = ?').bind('nothing-here'),
      eventStatement(db, { ...base, action: 'test-none' }, WHEN_PREVIOUS_CHANGED),
      db.prepare('DELETE FROM bookings WHERE id = ?').bind('b1'),
      eventStatement(db, { ...base, action: 'test-deleted' }, WHEN_PREVIOUS_CHANGED)
    ]);
    expect(events("action LIKE 'test%'").map((row) => row.action)).toEqual(['test-after', 'test-deleted']);
  });

  it('migration 0008 keeps old rows and adds the new columns empty', () => {
    const old = createDb('0007');
    old.raw.exec(`
      INSERT INTO events (id, at, person_id, action, seat, date, detail)
        VALUES ('e1', '2026-12-09T10:00:00.000Z', 'p-taha', 'book', 2, '2026-12-10', 'single day'),
               ('e2', '2026-12-09T11:00:00.000Z', NULL, 'admin_demo_clear', NULL, NULL, '3 bookings, 0 away hours');
    `);
    applyMigration(old, '0008_event_log.sql');
    const rows = old.raw.prepare('SELECT id, actor, person_name, booking_id, device, quiet, detail FROM events ORDER BY id').all();
    expect(rows.map((row) => ({ ...row }))).toEqual([
      { id: 'e1', actor: null, person_name: null, booking_id: null, device: null, quiet: 0, detail: 'single day' },
      { id: 'e2', actor: null, person_name: null, booking_id: null, device: null, quiet: 0, detail: '3 bookings, 0 away hours' }
    ]);
  });
});

describe('deviceHint', () => {
  it('gives a coarse label, no versions', () => {
    expect(deviceHint(IPHONE)).toBe('iPhone, Safari');
    expect(
      deviceHint('Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0')
    ).toBe('Linux, Firefox');
    expect(
      deviceHint('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Edg/126.0')
    ).toBe('Windows, Edge');
    expect(deviceHint('')).toBeNull();
    expect(deviceHint(undefined)).toBeNull();
  });
});

describe('GET /api/admin/history', () => {
  async function history(query = '', cookie?: string): Promise<Response> {
    return call(`/api/admin/history${query}`, { cookie });
  }

  type Page = {
    events: Array<{ text: string; action: string; personName: string | null; actor: string; actorName: string; at: string }>;
    total: number;
    page: number;
    pageSize: number;
    pages: number;
    subjects: Array<{ id: string; name: string }>;
  };

  it('is admin only', async () => {
    expect((await history()).status).toBe(401);
    const { cookie } = await join('Marco');
    expect((await history('', cookie)).status).toBe(401);
    expect((await call('/api/admin/history.csv')).status).toBe(401);
    expect((await call('/api/admin/history.csv', { cookie })).status).toBe(401);
    const admin = await adminCookie();
    expect((await history('', admin)).status).toBe(200);
  });

  it('lists newest first with a sentence per row', async () => {
    const admin = await adminCookie();
    const marco = await join('Marco');
    await book(marco.cookie, { date: '2026-12-14', seat: 7, startHour: 12, endHour: 19 });
    const vladimiro = await claim('p-vladimiro');
    await call('/api/away', {
      method: 'POST',
      cookie: vladimiro,
      body: { date: '2026-12-11', startHour: 7, endHour: 19, away: true }
    });
    await call('/api/admin/demo/clear', { method: 'POST', cookie: admin });

    const page = (await (await history('', admin)).json()) as Page;
    const texts = page.events.map((event) => event.text);
    expect(texts[0]).toBe('admin cleared demo data (0 bookings, 0 away hours)');
    expect(texts).toContain('Vladimiro away Fri 11 Dec 7-19');
    expect(texts).toContain('Marco booked seat 7 on Mon 14 Dec, 12-19');
    expect(texts.indexOf('Vladimiro away Fri 11 Dec 7-19')).toBeLessThan(texts.indexOf('Marco booked seat 7 on Mon 14 Dec, 12-19'));
    expect(page.events[0]).toMatchObject({ actor: 'admin', actorName: 'admin', personName: null });
    expect(page.subjects.map((subject) => subject.name)).toEqual(expect.arrayContaining(['Marco', 'Vladimiro']));
  });

  it('pages: page size, page count, last page and out-of-range pages', async () => {
    const admin = await adminCookie();
    const marco = await join('Marco');
    for (let day = 14; day <= 18; day += 1) {
      await book(marco.cookie, { date: `2026-12-${day}`, seat: 7, startHour: 9, endHour: 10 });
    }
    const all = (await (await history('?action=book&pageSize=2', admin)).json()) as Page;
    expect(all).toMatchObject({ total: 5, page: 1, pageSize: 2, pages: 3 });
    expect(all.events).toHaveLength(2);
    const last = (await (await history('?action=book&pageSize=2&page=3', admin)).json()) as Page;
    expect(last.events).toHaveLength(1);
    const far = (await (await history('?action=book&pageSize=2&page=99', admin)).json()) as Page;
    expect(far.page).toBe(3);
    const seen = new Set<string>();
    for (const page of [1, 2, 3]) {
      const body = (await (await history(`?action=book&pageSize=2&page=${page}`, admin)).json()) as Page;
      for (const event of body.events) seen.add(event.text);
    }
    expect(seen.size).toBe(5);
    const capped = (await (await history('?pageSize=9999', admin)).json()) as Page;
    expect(capped.pageSize).toBe(200);
  });

  it('filters by person, actor, action name, action group and booking date', async () => {
    const admin = await adminCookie();
    const marco = await join('Marco');
    const sara = await join('Sara');
    await book(marco.cookie, { date: '2026-12-14', seat: 7, startHour: 9, endHour: 12 });
    await book(sara.cookie, { date: '2026-12-16', seat: 6, startHour: 9, endHour: 12 });
    await call('/api/me/color', { method: 'PUT', cookie: sara.cookie, body: { color: 2 } });
    await call('/api/admin/demo/clear', { method: 'POST', cookie: admin });

    const get = async (query: string) => ((await (await history(query, admin)).json()) as Page).events;

    expect((await get(`?person=${marco.id}`)).every((event) => event.personName === 'Marco')).toBe(true);
    expect((await get(`?person=${sara.id}&action=book`)).map((event) => event.text)).toEqual([
      'Sara booked seat 6 on Wed 16 Dec, 9-12'
    ]);
    // the admin sign-in of this test is a row of its own (auth.admin_login)
    expect((await get('?actor=admin')).map((event) => event.action)).toEqual(['admin_demo_clear', 'auth.admin_login']);
    expect((await get('?action=color')).map((event) => event.text)).toEqual(['Sara changed colour to lime']);
    expect((await get('?action=bookings')).map((event) => event.action)).toEqual(['book', 'book']);
    expect((await get('?action=color,admin_demo_clear')).map((event) => event.action).sort()).toEqual([
      'admin_demo_clear',
      'color'
    ]);
    expect((await get('?dateFrom=2026-12-15&dateTo=2026-12-31')).map((event) => event.action)).toEqual(['book']);
    expect((await get('?dateFrom=2026-12-14&dateTo=2026-12-14')).map((event) => event.personName)).toEqual(['Marco']);
    expect(await get('?person=nobody')).toEqual([]);
  });

  it('filters by the day the event was logged, in Rome time', async () => {
    const marco = await join('Marco');
    // 23:30 on 10 Dec in Rome is 22:30 UTC; 00:30 on 11 Dec in Rome is 23:30 UTC the day before.
    vi.setSystemTime(new Date('2026-12-10T22:30:00Z'));
    await book(marco.cookie, { date: '2026-12-14', seat: 7, startHour: 9, endHour: 10 });
    vi.setSystemTime(new Date('2026-12-10T23:30:00Z'));
    await book(marco.cookie, { date: '2026-12-15', seat: 7, startHour: 9, endHour: 10 });
    const admin = await adminCookie(); // after the clock moved: a session lasts twelve hours
    const get = async (query: string) => ((await (await history(query, admin)).json()) as Page).events;

    const tenth = await get('?action=book&from=2026-12-10&to=2026-12-10');
    expect(tenth.map((event) => event.text)).toEqual(['Marco booked seat 7 on Mon 14 Dec, 9-10']);
    const eleventh = await get('?action=book&from=2026-12-11&to=2026-12-11');
    expect(eleventh.map((event) => event.text)).toEqual(['Marco booked seat 7 on Tue 15 Dec, 9-10']);
    expect(await get('?action=book&from=2026-12-12')).toEqual([]);
    expect((await get('?action=book&to=2026-12-11')).length).toBe(2);
  });

  it('rejects a malformed date', async () => {
    const admin = await adminCookie();
    const response = await history('?from=tomorrow', admin);
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe('invalid-date');
    expect((await call('/api/admin/history.csv?dateTo=2026-13-45', { cookie: admin })).status).toBe(400);
  });

  it('reads old rows (no actor, no name, plain-text detail) and removed people', async () => {
    const admin = await adminCookie();
    db.raw.exec(`
      INSERT INTO events (id, at, person_id, action, seat, date, start_hour, end_hour, detail) VALUES
        ('o1', '2026-12-05T10:00:00.000Z', 'p-taha', 'book', 10, '2026-12-07', 8, 19, 'single day'),
        ('o2', '2026-12-05T11:00:00.000Z', NULL, 'admin_demo_clear', NULL, NULL, NULL, NULL, '34 bookings, 120 away hours'),
        ('o3', '2026-12-05T12:00:00.000Z', NULL, 'look_saved', NULL, NULL, NULL, NULL, 'admin:matteo'),
        ('o4', '2026-12-05T13:00:00.000Z', 'p-gone', 'color', NULL, NULL, NULL, NULL, '4');
    `);
    const page = (await (await history('?pageSize=10', admin)).json()) as Page;
    const byId = new Map(page.events.map((event) => [event.text, event]));
    expect(byId.get('Taha booked seat 10 on Mon 7 Dec, 8-19 (single day)')).toMatchObject({ actor: 'p-taha', actorName: 'Taha' });
    expect(byId.get('admin cleared demo data (34 bookings, 120 away hours)')).toMatchObject({ actor: 'admin' });
    expect([...byId.values()].find((event) => event.action === 'look_saved')).toMatchObject({ actor: 'admin' });
    // p-gone is no longer a person and the old row has no name: the filter still lists them, by id.
    expect(page.subjects.map((subject) => subject.id)).toContain('p-gone');
    expect(page.events.find((event) => event.action === 'color')?.text).toContain('changed colour');
    expect(((await (await history('?actor=p-taha', admin)).json()) as Page).events).toHaveLength(1);
  });

  it('exports the same filters as CSV, quoting commas and defusing spreadsheet formulas', async () => {
    const admin = await adminCookie();
    const marco = await join('=cmd|calc');
    await book(marco.cookie, {
      date: '2026-12-14',
      seat: 7,
      startHour: 12,
      endHour: 19,
      guest: true,
      guestName: 'Rossi, Anna'
    });
    await book(marco.cookie, { date: '2026-12-15', seat: 7, startHour: 12, endHour: 19 });
    const response = await call('/api/admin/history.csv?action=book&dateTo=2026-12-14', { cookie: admin });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="room310-history-2026-12-10.csv"');
    const lines = (await response.text()).trimEnd().split('\r\n');
    expect(lines[0]).toBe(
      'logged_at_utc,logged_at_rome,actor,person,kind,action,date,seat,start_hour,end_hour,guest,device,summary,detail'
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("'=cmd|calc");
    expect(lines[1]).toContain('"Rossi, Anna"');
    expect(lines[1]).toContain(',book,2026-12-14,7,12,19,');
    expect(lines[1].startsWith('2026-12-10T09:00:00.000Z,2026-12-10 10:00:00,')).toBe(true);
  });
});
