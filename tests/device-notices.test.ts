import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { sha256Hex } from '../worker/db';
import { deviceNoticeText, noticeTime } from '../src/lib/device-notice';
import { applyMigration, createDb, type TestDb } from './helpers/d1';

// "New device signed in as you": worker/device-notices.ts, migration 0013.

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const ANNA = 'p-anna';

interface Notice {
  id: string;
  at: string;
  device: string | null;
  active: boolean;
  earlier: boolean;
}

let db: TestDb;
let env: Bindings;

function setup(upTo?: string): void {
  db = createDb(upTo);
  env = {
    DB: db,
    ASSETS: { fetch: async () => new Response('asset') },
    OFFICE_CODE: 'office-test',
    ADMIN_CODE: 'admin-test'
  };
  const add = db.raw.prepare('INSERT INTO people (id, name, name_key, created_at) VALUES (?, ?, ?, ?)');
  add.run(ANNA, 'Anna', 'anna', '2026-12-01T00:00:00.000Z');
  add.run('p-bruno', 'Bruno', 'bruno', '2026-12-01T00:00:00.000Z');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
  setup();
});
afterEach(() => vi.useRealTimers());

const later = (ms = 60_000): void => void vi.setSystemTime(Date.now() + ms);

const call = async (path: string, method = 'GET', cookie = '', body?: unknown, agent = ''): Promise<Response> =>
  app.request(
    path,
    {
      method,
      headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json', ...(agent ? { 'user-agent': agent } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    },
    env
  );

/** Sign a new device in and move the clock on. Returns its cookie. */
async function signIn(personId = ANNA, agent = IPHONE): Promise<string> {
  const response = await call('/api/join', 'POST', '', { code: 'office-test', personId }, agent);
  expect(response.status).toBe(200);
  later();
  return (response.headers.getSetCookie()[0] ?? '').split(';')[0];
}

/** What the device is told. `all` includes sign-ins from before it (read-only). */
async function notices(cookie: string, all = false): Promise<Notice[]> {
  const response = await call('/api/week', 'GET', cookie);
  expect(response.status).toBe(200);
  const list = ((await response.json()) as { newDevices: Notice[] }).newDevices;
  return all ? list : list.filter((notice) => !notice.earlier);
}

const answer = (cookie: string, id: string, mine: unknown): Promise<Response> =>
  call(`/api/device-notices/${id}`, 'POST', cookie, { mine });
const me = async (cookie: string): Promise<number> => (await call('/api/me', 'GET', cookie)).status;
const count = (table: string): number => (db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('who is told', () => {
  it('tells the older device when and what kind, never the new one', async () => {
    const phone = await signIn();
    expect(await notices(phone)).toEqual([]);
    const at = new Date().toISOString();
    const other = await signIn(ANNA, ANDROID);
    expect(await notices(phone)).toEqual([{ id: expect.any(String), at, device: 'Android, Chrome', active: true, earlier: false }]);
    expect(await notices(other)).toEqual([]);
  });

  it('does not tell anybody else, and a first device or a new character has no notice', async () => {
    const bruno = await signIn('p-bruno');
    await signIn();
    await signIn();
    expect(await notices(bruno)).toEqual([]);
    const made = await call('/api/join', 'POST', '', { code: 'office-test', name: 'Carla', create: true });
    expect(made.status).toBe(200);
    expect(await notices((made.headers.getSetCookie()[0] ?? '').split(';')[0])).toEqual([]);
  });

  it('covers the older sign-in by name too', async () => {
    const phone = await signIn();
    const response = await call('/api/join', 'POST', '', { code: 'office-test', name: 'Anna', confirm: true });
    expect(response.status).toBe(200);
    expect(await notices(phone)).toHaveLength(1);
  });

  it('moves the live version, so an open page hears about it', async () => {
    await signIn();
    const version = async () => ((await (await call('/api/version')).json()) as { v: number }).v;
    const before = await version();
    await signIn();
    expect(await version()).toBeGreaterThan(before);
  });

  it('still tells when the new device has signed out again', async () => {
    const phone = await signIn();
    const other = await signIn();
    await call('/api/logout', 'POST', other);
    const [notice] = await notices(phone);
    expect(notice.active).toBe(false);
    expect(await (await answer(phone, notice.id, false)).json()).toEqual({ ok: true, removed: false });
    expect(await notices(phone)).toEqual([]);
  });

  it('tells again when a signed-in browser signs in once more (a second session is a second device)', async () => {
    const phone = await signIn();
    const other = await signIn();
    await call('/api/join', 'POST', other, { code: 'office-test', personId: ANNA });
    expect(await notices(phone)).toHaveLength(2);
  });

  it('a wrong code tells nobody', async () => {
    const phone = await signIn();
    expect((await call('/api/join', 'POST', '', { code: 'nope', personId: ANNA })).status).toBe(401);
    expect(await notices(phone)).toEqual([]);
  });
});

describe('"that was me"', () => {
  it('settles it for the device that says it, the others are still told', async () => {
    const phone = await signIn();
    const laptop = await signIn();
    const [first] = await notices(phone);
    expect((await answer(phone, first.id, true)).status).toBe(200);
    const tablet = await signIn();
    const [onPhone] = await notices(phone);
    const [onLaptop] = await notices(laptop);
    expect(onPhone.id).toBe(onLaptop.id);
    await answer(laptop, onLaptop.id, true);
    expect(await notices(laptop)).toEqual([]);
    expect(await notices(phone)).toHaveLength(1);
    expect(await me(tablet)).toBe(200);
  });
});

describe('"that wasn\'t me"', () => {
  it('signs the new device out at once, settles it everywhere, and logs it without the token', async () => {
    const phone = await signIn();
    const laptop = await signIn();
    const stranger = await signIn(ANNA, ANDROID);
    const notice = (await notices(phone)).find((entry) => entry.device === 'Android, Chrome');
    expect(await (await answer(phone, notice?.id ?? '', false)).json()).toEqual({ ok: true, removed: true });

    expect(await me(stranger)).toBe(401);
    expect((await call('/api/week', 'GET', stranger)).status).toBe(401);
    expect((await call('/api/bookings', 'POST', stranger, { date: '2026-12-10', seat: 3, startHour: 12, endHour: 13 })).status).toBe(401);
    expect(await me(phone)).toBe(200);
    expect(await me(laptop)).toBe(200);
    expect(await notices(laptop)).toEqual([]);

    const rows = db.raw.prepare("SELECT person_id, actor, detail FROM events WHERE action = 'auth.device_removed'").all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ person_id: ANNA, actor: ANNA });
    expect((await answer(phone, notice?.id ?? '', false)).status).toBe(404);
  });

  it('the new device cannot answer its own notice, nor touch the devices that were there first', async () => {
    const phone = await signIn();
    const stranger = await signIn();
    const [own] = await notices(phone);
    expect((await answer(stranger, own.id, true)).status).toBe(404);
    expect((await answer(stranger, own.id, false)).status).toBe(404);
    // The phone's own sign-in has a row as well: a newer device must not be able to use it.
    const ids = db.raw.prepare('SELECT id FROM device_notices').all() as Array<{ id: string }>;
    expect(ids).toHaveLength(2);
    for (const { id } of ids) expect([403, 404]).toContain((await answer(stranger, id, false)).status);
    expect(await me(phone)).toBe(200);
    expect(await notices(phone)).toHaveLength(1);
  });

  it('nobody else can answer: another member, an anonymous visitor, a signed-out device', async () => {
    const phone = await signIn();
    const bruno = await signIn('p-bruno');
    const other = await signIn();
    const [notice] = await notices(phone);
    expect((await answer(bruno, notice.id, false)).status).toBe(404);
    expect((await answer('', notice.id, false)).status).toBe(401);
    expect((await answer('room310_session=nonsense', notice.id, false)).status).toBe(401);
    await call('/api/logout', 'POST', phone);
    expect((await answer(phone, notice.id, false)).status).toBe(401);
    expect(await me(other)).toBe(200);
  });

  it.each([undefined, null, 'false', 0])('needs a plain yes or no (%s)', async (value) => {
    const phone = await signIn();
    const other = await signIn();
    const [notice] = await notices(phone);
    expect((await answer(phone, notice.id, value)).status).toBe(400);
    expect(await me(other)).toBe(200);
  });
});

describe('a sign-in while the member had no device', () => {
  it('is told to the next device, which can close it but not remove the older one', async () => {
    const stranger = await signIn(ANNA, ANDROID);
    const phone = await signIn();
    const [notice] = await notices(phone, true);
    expect(notice).toMatchObject({ device: 'Android, Chrome', active: true, earlier: true });
    expect((await answer(phone, notice.id, false)).status).toBe(403);
    expect(await me(stranger)).toBe(200);
    expect((await answer(phone, notice.id, true)).status).toBe(200);
    expect(await notices(phone, true)).toEqual([]);
  });

  it('a newer device cannot confirm it for the others; an older one can, and visits that ended are left out', async () => {
    const laptop = await signIn();
    const stranger = await signIn(ANNA, ANDROID);
    const helper = await signIn();
    const seen = (await notices(helper, true)).find((entry) => entry.device === 'Android, Chrome');
    await answer(helper, seen?.id ?? '', true);
    const tablet = await signIn();
    expect((await notices(tablet, true)).some((entry) => entry.id === seen?.id)).toBe(true);
    await answer(laptop, seen?.id ?? '', true);
    expect((await notices(tablet, true)).some((entry) => entry.id === seen?.id)).toBe(false);
    await call('/api/logout', 'POST', stranger);
    await call('/api/logout', 'POST', helper);
    expect((await notices(await signIn(), true)).filter((entry) => !entry.active)).toEqual([]);
  });

  it('the admin sees the kind of every device, to pick the right one', async () => {
    await signIn(ANNA, ANDROID);
    const login = await call('/api/admin/login', 'POST', '', { code: 'admin-test' });
    const data = await call('/api/admin/data', 'GET', (login.headers.getSetCookie()[0] ?? '').split(';')[0]);
    expect(((await data.json()) as { devices: unknown[] }).devices).toMatchObject([{ personId: ANNA, device: 'Android, Chrome' }]);
  });
});

describe('many visits', () => {
  it('cannot bury a device that is still signed in', async () => {
    const phone = await signIn();
    await signIn(ANNA, ANDROID);
    for (let i = 0; i < 25; i += 1) await call('/api/logout', 'POST', await signIn());
    const list = await notices(phone);
    expect(list).toHaveLength(20);
    expect(list[0]).toMatchObject({ device: 'Android, Chrome', active: true });
  });
});

describe('an admin merge', () => {
  it('keeps the open notices and tells about the devices that came along', async () => {
    const phone = await signIn();
    const made = await call('/api/join', 'POST', '', { code: 'office-test', name: 'Anna R', create: true });
    const stranger = (made.headers.getSetCookie()[0] ?? '').split(';')[0];
    const { person } = (await made.json()) as { person: { id: string } };
    later();
    await signIn(person.id, ANDROID);
    const login = await call('/api/admin/login', 'POST', '', { code: 'admin-test' });
    const admin = (login.headers.getSetCookie()[0] ?? '').split(';')[0];
    expect((await call('/api/admin/merge', 'POST', admin, { fromId: person.id, toId: ANNA })).status).toBe(200);
    const list = await notices(phone);
    expect(list.map((entry) => entry.device)).toEqual(['Android, Chrome', null]);
    expect(await (await answer(phone, list[1].id, false)).json()).toEqual({ ok: true, removed: true });
    expect(await me(stranger)).toBe(401);
  });
});

describe('sessions from before the migration', () => {
  it('stay signed in, see nothing old, and are told about the next sign-in', async () => {
    setup('0012');
    db.raw
      .prepare('INSERT INTO devices (id, token_hash, person_id, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)')
      .run('d-old', await sha256Hex('old-token'), ANNA, '2026-12-04T10:00:00.000Z', null);
    const old = 'room310_session=old-token';
    // The new Worker on a database without the tables: the page works, there is just no notice.
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await notices(old)).toEqual([]);
    quiet.mockRestore();
    applyMigration(db, '0013_device_notices.sql');
    expect(await me(old)).toBe(200);
    expect(await notices(old)).toEqual([]);
    await signIn();
    expect(await notices(old)).toHaveLength(1);
  });
});

describe('housekeeping', () => {
  it('drops rows after 400 days, with a removed person, and when a device is unlinked', async () => {
    const phone = await signIn();
    await signIn();
    const [notice] = await notices(phone);
    await answer(phone, notice.id, true);
    expect(count('device_notice_seen')).toBe(1);
    await call('/api/logout', 'POST', phone);
    expect(count('device_notice_seen')).toBe(0);
    later(401 * 24 * 60 * 60 * 1000);
    await signIn();
    expect(count('device_notices')).toBe(1);
    db.raw.prepare('DELETE FROM people WHERE id = ?').run(ANNA);
    expect(count('device_notices')).toBe(0);
  });
});

describe('the words', () => {
  it('says the kind and the office time', () => {
    expect(noticeTime('2026-12-22T13:05:00.000Z')).toBe('Tue 22 Dec, 14:05');
    const at = '2026-07-01T06:00:00.000Z';
    expect(deviceNoticeText({ at, device: 'iPhone, Safari', active: true, earlier: false })).toBe(
      'New device signed in as you: iPhone, Safari, Wed 1 Jul, 08:00.'
    );
    expect(deviceNoticeText({ at, device: null, active: false, earlier: false })).toMatch(/unknown kind.*signed out since/);
    expect(deviceNoticeText({ at, device: null, active: true, earlier: true })).toMatch(/^Also signed in as you.*Tell the admin/);
  });
});
