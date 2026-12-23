import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { sha256Hex } from '../worker/db';
import { deviceNoticeText, noticeTime } from '../src/lib/device-notice';
import { applyMigration, createDb, type TestDb } from './helpers/d1';

// "New device signed in as you": worker/device-notices.ts, migration 0013.

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64) Chrome/140.0 Safari/537.36';
const ANNA = 'p-anna';

interface Notice {
  id: string;
  at: string;
  device: string | null;
  active: boolean;
  earlier: boolean;
  canRemove: boolean;
  total: number;
  ended: number;
  confirmed: boolean;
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

const answer = (cookie: string, id: string, mine: unknown, more: object = {}): Promise<Response> =>
  call(`/api/device-notices/${id}`, 'POST', cookie, { mine, ...more });
const trusted = (): number => count('device_trust');
async function adminCookie(): Promise<string> {
  const login = await call('/api/admin/login', 'POST', '', { code: 'admin-test' });
  return (login.headers.getSetCookie()[0] ?? '').split(';')[0];
}
interface AdminDevice {
  id: string;
  createdAt: string;
  device: string | null;
  trusted: boolean;
}
/** Newest first, like the admin page. */
const adminDevices = async (admin: string): Promise<AdminDevice[]> =>
  ((await (await call('/api/admin/data', 'GET', admin)).json()) as { devices: AdminDevice[] }).devices;
const me = async (cookie: string): Promise<number> => (await call('/api/me', 'GET', cookie)).status;
const count = (table: string): number => (db.raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('who is told', () => {
  it('tells the older device when and what kind, never the new one', async () => {
    const phone = await signIn();
    expect(await notices(phone)).toEqual([]);
    const at = new Date().toISOString();
    const other = await signIn(ANNA, ANDROID);
    expect(await notices(phone)).toEqual([{ id: expect.any(String), at, device: 'Android, Chrome', active: true, earlier: false, canRemove: true, total: 1, ended: 0, confirmed: false }]);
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
    expect(await (await answer(phone, notice.id, false)).json()).toEqual({ ok: true, removed: 0 });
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
  it('from a trusted device settles it for everybody and makes the new device trusted', async () => {
    const phone = await signIn();
    const laptop = await signIn();
    const [first] = await notices(phone);
    expect((await answer(phone, first.id, true)).status).toBe(200);
    const tablet = await signIn(ANNA, ANDROID);
    const [onLaptop] = await notices(laptop);
    expect(onLaptop.canRemove).toBe(true);
    expect((await answer(laptop, onLaptop.id, true)).status).toBe(200);
    expect(await notices(phone, true)).toEqual([]);
    expect(await notices(tablet, true)).toEqual([]);
    expect(trusted()).toBe(3);
  });

  it('from any other device only closes it there: no trust, the others are still told', async () => {
    const phone = await signIn();
    const stranger = await signIn(ANNA, ANDROID);
    const second = await signIn();
    const [seen] = await notices(stranger);
    expect(seen.canRemove).toBe(false);
    expect((await answer(stranger, seen.id, true)).status).toBe(200);
    expect(await notices(stranger)).toEqual([]);
    expect((await notices(phone)).map((entry) => entry.id)).toContain(seen.id);
    expect(trusted()).toBe(1);
    expect(await me(second)).toBe(200);
  });
});

describe('"that wasn\'t me"', () => {
  it('signs the new device out at once, settles it everywhere, and logs it without the token', async () => {
    const phone = await signIn();
    const laptop = await signIn();
    const stranger = await signIn(ANNA, ANDROID);
    const notice = (await notices(phone)).find((entry) => entry.device === 'Android, Chrome');
    expect(await (await answer(phone, notice?.id ?? '', false)).json()).toEqual({ ok: true, removed: 1 });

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

describe('trust: a stranger who was first cannot sign the member out', () => {
  it('with the notice still open on the phone, the stranger cannot remove the new laptop, and the phone hears of it', async () => {
    const phone = await signIn();
    const stranger = await signIn(ANNA, ANDROID);
    const laptop = await signIn(ANNA, WINDOWS);
    const [seen] = await notices(stranger);
    expect(seen).toMatchObject({ total: 2, confirmed: true, canRemove: false });
    for (const more of [{}, { all: true }]) expect((await answer(stranger, seen?.id ?? '', false, more)).status).toBe(403);
    expect(await me(laptop)).toBe(200);
    expect((await notices(phone)).map((entry) => entry.device)).toEqual(['Windows, Chrome', 'Android, Chrome']);
  });

  it('after the member signs out and in again nobody can remove the other, over and over, until the admin decides', async () => {
    const phone = await signIn();
    const stranger = await signIn(ANNA, ANDROID);
    await call('/api/logout', 'POST', phone);
    let again = '';
    for (let i = 0; i < 3; i += 1) {
      again = await signIn();
      const [old] = await notices(again, true);
      expect(old).toMatchObject({ active: true, canRemove: false });
      expect((await answer(again, old?.id ?? '', false)).status).toBe(403);
      const [fresh] = await notices(stranger, true);
      expect((await answer(stranger, fresh?.id ?? '', false, { all: true })).status).toBe(403);
      expect([await me(again), await me(stranger)]).toEqual([200, 200]);
    }
    expect((await call('/api/bookings', 'POST', again, { date: '2026-12-10', seat: 3, startHour: 12, endHour: 13 })).status).toBe(200);

    const admin = await adminCookie();
    const [newest] = await adminDevices(admin);
    expect(newest.trusted).toBe(false);
    expect((await call(`/api/admin/devices/${newest.id}/trust`, 'POST')).status).toBe(401);
    expect((await call(`/api/admin/devices/${newest.id}/trust`, 'POST', again)).status).toBe(401);
    expect((await call('/api/admin/devices/nope/trust', 'POST', admin)).status).toBe(404);
    expect((await call(`/api/admin/devices/${newest.id}/trust`, 'POST', admin)).status).toBe(200);
    // Trusted now: it sees the kind of the older one and can sign it out.
    const old = (await notices(again, true)).find((entry) => entry.device === 'Android, Chrome');
    expect(old).toMatchObject({ earlier: true, canRemove: true });
    expect((await answer(again, old?.id ?? '', false)).status).toBe(200);
    expect(await me(stranger)).toBe(401);
    expect(await me(again)).toBe(200);
  });

  it('a lost trusted phone: the admin confirms the new one and removes the old one', async () => {
    const lost = await signIn();
    const fresh = await signIn(ANNA, ANDROID);
    const admin = await adminCookie();
    const [newDevice, oldDevice] = await adminDevices(admin);
    expect([newDevice.trusted, oldDevice.trusted]).toEqual([false, true]);
    await call(`/api/admin/devices/${newDevice.id}/trust`, 'POST', admin);
    expect((await call(`/api/admin/devices/${oldDevice.id}`, 'DELETE', admin)).status).toBe(200);
    expect([await me(lost), await me(fresh)]).toEqual([401, 200]);
    expect(await notices(fresh, true)).toEqual([]);
    await signIn();
    expect((await notices(fresh))[0].canRemove).toBe(true);
  });

  it('an answer from a device that just lost its session or its trust changes nothing', async () => {
    const phone = await signIn();
    const stranger = await signIn();
    const [notice] = await notices(phone);
    db.raw.exec('DELETE FROM device_trust');
    expect((await answer(phone, notice.id, false)).status).toBe(403);
    expect(await me(stranger)).toBe(200);
  });

  it('the first device ever is trusted, the next first one after everybody left is not', async () => {
    const phone = await signIn();
    expect(trusted()).toBe(1);
    await call('/api/logout', 'POST', phone);
    await signIn();
    db.raw.exec('DELETE FROM device_notices; DELETE FROM device_trust; DELETE FROM devices');
    await signIn(); // the log still knows this member signed in before
    expect(trusted()).toBe(0);
  });
});

describe('what a device that is not confirmed learns about the others', () => {
  it('one line: how many, and the day of an earlier one; never the kind', async () => {
    await signIn();
    await signIn(ANNA, WINDOWS);
    const stranger = await signIn(ANNA, ANDROID);
    expect(await notices(stranger, true)).toEqual([
      { id: expect.any(String), at: '2026-12-10', device: null, active: true, earlier: true, canRemove: false, total: 2, ended: 0, confirmed: true }
    ]);
    // Nor the kind of one that signs in later.
    await signIn(ANNA, WINDOWS);
    expect(await notices(stranger)).toMatchObject([{ device: null, earlier: false, total: 3 }]);
  });

  it('one OK closes what the line told and nothing that came after it', async () => {
    const phone = await signIn();
    await call('/api/logout', 'POST', phone);
    await signIn(ANNA, WINDOWS);
    await call('/api/logout', 'POST', await signIn(ANNA, ANDROID));
    const again = await signIn();
    const [line] = await notices(again, true);
    expect(line).toMatchObject({ active: true, total: 1, ended: 2 });
    await signIn(ANNA, ANDROID); // signs in between reading and OK
    expect((await answer(again, line.id, true)).status).toBe(200);
    expect(await notices(again, true)).toMatchObject([{ active: true, earlier: false, total: 1, ended: 0 }]);
  });

  it('a private window every day that is only closed: one tap a day at most', async () => {
    await signIn(); // the phone, never opened again
    for (let day = 0; day < 20; day += 1) {
      later(24 * 60 * 60 * 1000);
      const window = await signIn(ANNA, WINDOWS);
      const list = await notices(window, true);
      expect(list).toHaveLength(1);
      expect(list[0].total).toBe(day + 1);
      await answer(window, list[0].id, true);
      expect(await notices(window, true)).toEqual([]);
    }
  });
});

describe('a stranger who signed in before the member ever did', () => {
  it('is confirmed as the first device, but the member is told, signed in or gone', async () => {
    const stranger = await signIn(ANNA, ANDROID);
    const phone = await signIn();
    const [line] = await notices(phone, true);
    expect(line).toMatchObject({ active: true, confirmed: true, canRemove: false, device: null, total: 1 });
    expect((await answer(phone, line.id, false)).status).toBe(403);
    await answer(phone, line.id, true);
    expect(await notices(phone, true)).toEqual([]);
    await call('/api/logout', 'POST', stranger);
    expect(await notices(await signIn(), true)).toMatchObject([{ active: true, total: 1, ended: 1 }]);
  });

  it('also when the stranger made the character', async () => {
    const made = await call('/api/join', 'POST', '', { code: 'office-test', name: 'Carla', create: true });
    const stranger = (made.headers.getSetCookie()[0] ?? '').split(';')[0];
    const { person } = (await made.json()) as { person: { id: string } };
    expect(trusted()).toBe(1);
    later();
    const carla = await signIn(person.id);
    expect(await notices(carla, true)).toMatchObject([{ active: true, confirmed: true, total: 1 }]);
    expect(await notices(stranger)).toMatchObject([{ canRemove: true }]);
  });
});

describe('visits that ended', () => {
  it('are told to the next device for 30 days, all in one line, and one OK closes them', async () => {
    await call('/api/logout', 'POST', await signIn());
    for (let i = 0; i < 3; i += 1) await call('/api/logout', 'POST', await signIn(ANNA, ANDROID));
    const phone = await signIn();
    const list = await notices(phone, true);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ active: false, total: 4, device: null, canRemove: false });
    await answer(phone, list[0].id, true, { visits: true });
    expect(await notices(phone, true)).toEqual([]);
    // The first of the four was the member's first device ever, a stranger's for all we know: told as well.
    expect(await notices(await signIn(), true)).toMatchObject([{ active: true, total: 1, ended: 4 }]);
    later(31 * 24 * 60 * 60 * 1000);
    expect(await notices(await signIn(), true)).toMatchObject([{ active: true, total: 2, ended: 0 }]);
  });

  it('are settled for everybody by a trusted device, which never hides one that is still signed in', async () => {
    const phone = await signIn();
    await signIn(ANNA, WINDOWS);
    await call('/api/logout', 'POST', await signIn(ANNA, ANDROID));
    const list = await notices(phone);
    expect(list.map((entry) => entry.active)).toEqual([true, false]);
    await answer(phone, list[1].id, true, { visits: true });
    expect((await notices(phone)).map((entry) => entry.device)).toEqual(['Windows, Chrome']);
  });

  it('a trusted device that signs out leaves no notice about itself', async () => {
    const phone = await signIn();
    const laptop = await signIn();
    await answer(phone, (await notices(phone))[0].id, true);
    await call('/api/logout', 'POST', laptop);
    expect(await notices(phone, true)).toEqual([]);
  });
});

describe('flooding', () => {
  const from = (address: string, personId = ANNA): Promise<Response> =>
    Promise.resolve(
      app.request(
        '/api/join',
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'cf-connecting-ip': address },
          body: JSON.stringify({ code: 'office-test', personId })
        },
        env
      )
    );

  it('one network signs in at most ten devices of a member an hour; other networks and members go on', async () => {
    const phone = await signIn();
    for (let i = 0; i < 10; i += 1) expect((await from('192.0.2.1')).status).toBe(200);
    const refused = await from('192.0.2.1');
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ error: 'too_many_devices', message: expect.stringContaining('Anna') });
    expect(refused.headers.getSetCookie()).toEqual([]);
    expect((await from('192.0.2.2')).status).toBe(200);
    expect((await from('192.0.2.1', 'p-bruno')).status).toBe(200);
    expect(await me(phone)).toBe(200);
    // The older sign-in by name counts too.
    const byName = await app.request(
      '/api/join',
      { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.1' }, body: JSON.stringify({ code: 'office-test', name: 'Anna', confirm: true }) },
      env
    );
    expect(byName.status).toBe(429);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM device_signins WHERE bucket LIKE '%192.0%'").get()).toEqual({ n: 0 });
    later(61 * 60 * 1000);
    expect((await from('192.0.2.1')).status).toBe(200);
  });

  it('signing the strangers out frees the network at once, so they cannot hold the member up', async () => {
    const phone = await signIn();
    later();
    for (let i = 0; i < 10; i += 1) await from('192.0.2.1');
    const [notice] = await notices(phone);
    expect(await (await answer(phone, notice.id, false, { all: true })).json()).toEqual({ ok: true, removed: 10 });
    expect((await from('192.0.2.1')).status).toBe(200);
  });

  it('signing out gives the place back: in and out ten times does not hold the member up', async () => {
    await call('/api/logout', 'POST', await signIn());
    later(61 * 60 * 1000);
    for (let i = 0; i < 10; i += 1) {
      const response = await from('192.0.2.1');
      expect(response.status).toBe(200);
      await call('/api/logout', 'POST', (response.headers.getSetCookie()[0] ?? '').split(';')[0]);
    }
    expect((await from('192.0.2.1')).status).toBe(200);
    expect(count('device_signins')).toBe(1);
  });

  it('"that wasn\'t me" for all of them is one answer, and spares the trusted devices and other members', async () => {
    const phone = await signIn();
    const laptop = await signIn();
    await answer(phone, (await notices(phone))[0].id, true);
    const bruno = await signIn('p-bruno');
    later();
    const strangers: string[] = [];
    for (let i = 0; i < 40; i += 1) strangers.push(((await from(`198.51.100.${i}`)).headers.getSetCookie()[0] ?? '').split(';')[0]);
    const list = await notices(phone);
    expect(list).toHaveLength(20);
    expect(list[0].total).toBe(40);
    expect(await (await answer(phone, list[0].id, false, { all: true })).json()).toEqual({ ok: true, removed: 40 });
    expect(await Promise.all([phone, laptop, bruno, strangers[0], strangers[39]].map(me))).toEqual([200, 200, 200, 401, 401]);
    expect(await notices(phone, true)).toEqual([]);
    const log = db.raw.prepare("SELECT detail FROM events WHERE action = 'auth.device_removed'").all() as Array<{ detail: string }>;
    expect(log.map((entry) => JSON.parse(entry.detail))).toMatchObject([{ all: true, count: 40 }]);
  });
});

describe('an admin merge', () => {
  it('brings the devices in as not trusted, whatever they were or confirmed before', async () => {
    const phone = await signIn();
    const made = await call('/api/join', 'POST', '', { code: 'office-test', name: 'Anna R', create: true });
    const s1 = (made.headers.getSetCookie()[0] ?? '').split(';')[0];
    const { person } = (await made.json()) as { person: { id: string } };
    later();
    const s2 = await signIn(person.id, ANDROID);
    await answer(s1, (await notices(s1))[0].id, true); // both trusted inside "Anna R"
    const admin = await adminCookie();
    expect((await call('/api/admin/merge', 'POST', admin, { fromId: person.id, toId: ANNA })).status).toBe(200);
    const laptop = await signIn(ANNA, WINDOWS);
    const [seen] = await notices(s1);
    expect((await answer(s1, seen?.id ?? '', false, { all: true })).status).toBe(403);
    const list = await notices(phone);
    expect(list.map((entry) => entry.device)).toEqual(['Windows, Chrome', 'Android, Chrome', null]);
    await answer(phone, list[0].id, true);
    expect(await (await answer(phone, list[2].id, false, { all: true })).json()).toEqual({ ok: true, removed: 2 });
    expect(await Promise.all([phone, laptop, s1, s2].map(me))).toEqual([200, 200, 401, 401]);
  });

  it.each(['first', 'before', 'device', 'admin'])('tells the devices that lost their trust who is confirmed now (%s)', async (how) => {
    const anna = await signIn();
    const other = await signIn('p-bruno', ANDROID);
    db.raw.prepare("UPDATE device_trust SET how = ? WHERE person_id = 'p-bruno'").run(how);
    if (how === 'before') db.raw.exec("DELETE FROM device_notices WHERE person_id = 'p-bruno'");
    const admin = await adminCookie();
    expect((await call('/api/admin/merge', 'POST', admin, { fromId: ANNA, toId: 'p-bruno' })).status).toBe(200);
    const [line] = await notices(anna, true);
    expect(line).toMatchObject({ active: true, confirmed: true, canRemove: false, total: 1, ended: 0, device: null });
    expect((await answer(anna, line.id, false, { all: true })).status).toBe(403);
    await answer(anna, line.id, true);
    expect(await notices(anna, true)).toEqual([]);
    // The confirmed device hears of the one that came in, once, and never of itself.
    expect(await notices(other, true)).toMatchObject([{ total: 1, canRemove: true, confirmed: false }]);

    // Merged on into a third one: each device is told once there, too.
    db.raw.exec("INSERT INTO people (id, name, name_key, created_at) VALUES ('p-carla', 'Carla', 'carla', '2026-12-01T00:00:00.000Z')");
    const carla = await signIn('p-carla');
    expect((await call('/api/admin/merge', 'POST', admin, { fromId: 'p-bruno', toId: 'p-carla' })).status).toBe(200);
    expect(await notices(carla, true)).toHaveLength(2);
    expect((await notices(other, true))[0]).toMatchObject({ confirmed: true, total: 2 });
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
    // Signed in while 4c9b080 was live: one the old phone confirmed, one it did not, and Bruno's first device ever.
    const device = db.raw.prepare('INSERT INTO devices (id, token_hash, person_id, created_at) VALUES (?, ?, ?, ?)');
    const notice = db.raw.prepare('INSERT INTO device_notices (id, person_id, device_id, at) VALUES (?, ?, ?, ?)');
    for (const [id, who, at] of [['d-yes', ANNA, '2026-12-09T10:00:00.000Z'], ['d-no', ANNA, '2026-12-09T11:00:00.000Z'], ['d-bruno', 'p-bruno', '2026-12-09T12:00:00.000Z']]) {
      device.run(id, `hash-${id}`, who, at);
      notice.run(`n-${id}`, who, id, at);
    }
    db.raw.exec("INSERT INTO device_notice_seen VALUES ('n-d-yes', 'd-old'), ('n-d-no', 'd-yes')");
    applyMigration(db, '0014_device_trust.sql');
    expect(db.raw.prepare('SELECT device_id, how FROM device_trust ORDER BY device_id').all().map((row) => ({ ...row }))).toEqual([
      { device_id: 'd-bruno', how: 'first' },
      { device_id: 'd-old', how: 'before' },
      { device_id: 'd-yes', how: 'device' }
    ]);
    db.raw.exec("DELETE FROM devices WHERE id = 'd-no'; DELETE FROM device_notices WHERE id = 'n-d-no'");
    expect(await me(old)).toBe(200);
    expect(await notices(old)).toEqual([]);
    await signIn();
    expect(await notices(old)).toHaveLength(1);
  });
});

describe('housekeeping', () => {
  it('drops rows after 400 days, with a removed person, and when a device is unlinked', async () => {
    await signIn();
    const phone = await signIn(); // not trusted: its OK is a "seen" row
    await signIn();
    const [notice] = await notices(phone);
    await answer(phone, notice.id, true);
    expect(count('device_notice_seen')).toBe(2); // one OK, two devices
    await call('/api/logout', 'POST', phone);
    expect(count('device_notice_seen')).toBe(0);
    later(401 * 24 * 60 * 60 * 1000);
    await signIn();
    expect(count('device_notices')).toBe(1);
    db.raw.prepare('DELETE FROM people WHERE id = ?').run(ANNA);
    expect(count('device_notices')).toBe(0);
    expect(count('device_trust')).toBe(0);
    expect(count('device_signins')).toBeLessThanOrEqual(1);
  });
});

describe('the words', () => {
  it('says the kind and the office time', () => {
    expect(noticeTime('2026-12-22T13:05:00.000Z')).toBe('Tue 22 Dec, 14:05');
    const at = '2026-07-01T06:00:00.000Z';
    const base = { at, device: null, active: true, earlier: false, canRemove: false, total: 1, ended: 0, confirmed: false };
    expect(deviceNoticeText({ ...base, device: 'iPhone, Safari', canRemove: true })).toBe(
      'New device signed in as you: iPhone, Safari, Wed 1 Jul, 08:00.'
    );
    expect(deviceNoticeText({ ...base, active: false, canRemove: true, total: 3 })).toMatch(/^3 devices signed in as you and signed out again, the last one: Wed 1 Jul, 08:00/);
  });

  it('a device that is not confirmed reads first that its own other device needs nothing', () => {
    const base = { at: '2026-07-01', device: null, active: true, earlier: true, canRemove: false, total: 1, ended: 0, confirmed: false };
    expect(deviceNoticeText(base)).toBe(
      'Another device is signed in as you, since Wed 1 Jul. If it is yours, there is nothing to do. If not, ask the admin to remove it.'
    );
    expect(deviceNoticeText({ ...base, confirmed: true })).toBe(
      'Another device is signed in as you, since Wed 1 Jul. It is the confirmed one. If it is yours, there is nothing to do. If not, ask the admin to remove it.'
    );
    expect(deviceNoticeText({ ...base, total: 3, ended: 2, confirmed: true })).toBe(
      '3 other devices are signed in as you, the last one since Wed 1 Jul. The confirmed one is among them. 2 more signed in and out again. If they are all yours, there is nothing to do. If not, ask the admin to remove the one that is not.'
    );
    expect(deviceNoticeText({ ...base, active: false })).toBe(
      'A device signed in as you and signed out again: Wed 1 Jul. If that was you, there is nothing to do. If not, tell the admin.'
    );
  });
});

describe('sign-in from another website', () => {
  it('a form post cannot replace the session: only JSON is accepted', async () => {
    const send = (type: string | null) =>
      app.request('/api/join', { method: 'POST', headers: type ? { 'content-type': type } : {}, body: JSON.stringify({ code: 'office-test', personId: ANNA }) }, env);
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain; x=application/json', null]) {
      const response = await send(type);
      expect(response.status).toBe(415);
      expect(response.headers.getSetCookie()).toEqual([]);
    }
    expect((await send('application/json; charset=utf-8')).status).toBe(200);
  });
});
