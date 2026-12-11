import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { createDb, migrationFiles, type TestDb } from './helpers/d1';

// Thursday 10 December 2026, 10:00 in Rome. Only Date is faked.
const NOW = new Date('2026-12-10T09:00:00Z');
const CODE = 'office-test';

let db: TestDb;
let env: Bindings;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  db = createDb();
  env = {
    DB: db,
    ASSETS: { fetch: async () => new Response('asset') },
    OFFICE_CODE: CODE,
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

interface Character {
  id: string;
  name: string;
  color: number | null;
  defaultLook: string | null;
}

async function characters(code = CODE): Promise<Character[]> {
  const response = await call('/api/characters', { method: 'POST', body: { code } });
  expect(response.status).toBe(200);
  return ((await response.json()) as { characters: Character[] }).characters;
}

async function claim(personId: string): Promise<string> {
  const response = await call('/api/join', { method: 'POST', body: { code: CODE, personId } });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_session');
}

async function addCharacter(name: string): Promise<{ cookie: string; id: string }> {
  const response = await call('/api/join', {
    method: 'POST',
    body: { code: CODE, name, create: true }
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { person: { id: string }; linked: boolean };
  expect(body.linked).toBe(false);
  return { cookie: cookieFrom(response, 'room310_session'), id: body.person.id };
}

async function adminCookie(): Promise<string> {
  const response = await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' } });
  return cookieFrom(response, 'room310_admin');
}

async function me(cookie: string): Promise<Response> {
  return call('/api/me', { cookie });
}

function count(sql: string): number {
  return Number((db.raw.prepare(sql).get() as { c: number }).c);
}

describe('migration 0006', () => {
  it('is the file that adds the colour and the default-look marker', () => {
    expect(migrationFiles()).toContain('0006_people_color.sql');
    const columns = db.raw.prepare('PRAGMA table_info(people)').all() as Array<{ name: string }>;
    expect(columns.map((column) => column.name)).toEqual(expect.arrayContaining(['color', 'default_look']));
  });

  it('refuses a colour outside 0..10 and an unknown marker at the database level', () => {
    expect(() => db.raw.prepare("UPDATE people SET color = 11 WHERE id = 'p-lorenzo'").run()).toThrow();
    expect(() => db.raw.prepare("UPDATE people SET color = -1 WHERE id = 'p-lorenzo'").run()).toThrow();
    expect(() => db.raw.prepare("UPDATE people SET default_look = 'x' WHERE id = 'p-lorenzo'").run()).toThrow();
    db.raw.prepare("UPDATE people SET color = 10, default_look = 'berlusconi' WHERE id = 'p-lorenzo'").run();
  });
});

describe('POST /api/characters', () => {
  it('needs the office code', async () => {
    const wrong = await call('/api/characters', { method: 'POST', body: { code: 'nope' } });
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as { error: string }).error).toBe('office_code');
    const none = await call('/api/characters', { method: 'POST', body: {} });
    expect(none.status).toBe(401);
    const get = await call('/api/characters');
    expect([404, 405]).toContain(get.status);
  });

  it('lists every character, claimed or not, and never a visitor', async () => {
    db.raw
      .prepare(
        `INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor)
         VALUES ('p-ds', 'De Sensi', 'de sensi', NULL, '2026-12-10T00:00:00.000Z', 1)`
      )
      .run();
    const before = await characters();
    expect(before.map((entry) => entry.name)).toEqual(['Francesco', 'Lorenzo', 'Taha', 'Vladimiro']);
    expect(before.every((entry) => entry.color === null && entry.defaultLook === null)).toBe(true);

    // Lorenzo is claimed on a device: still in the list for the next device.
    await claim('p-lorenzo');
    const after = await characters();
    expect(after.map((entry) => entry.name)).toContain('Lorenzo');
    expect(after.map((entry) => entry.name)).not.toContain('De Sensi');
  });

  it('carries colour and the (legacy) default-look marker, and nothing about bookings or devices', async () => {
    await addCharacter('Silvio');
    db.raw.prepare("UPDATE people SET color = 4 WHERE name_key = 'taha'").run();
    const list = await characters();
    const silvio = list.find((entry) => entry.name === 'Silvio');
    // T20: a new character gets a saved look instead of the marker.
    expect(silvio?.defaultLook).toBeNull();
    db.raw.prepare("UPDATE people SET default_look = 'berlusconi' WHERE name_key = 'lorenzo'").run();
    expect((await characters()).find((entry) => entry.name === 'Lorenzo')?.defaultLook).toBe('berlusconi');
    expect(list.find((entry) => entry.name === 'Taha')?.color).toBe(4);
    for (const entry of list) {
      expect(Object.keys(entry).sort()).toEqual(['color', 'defaultLook', 'id', 'name']);
    }
  });
});

describe('POST /api/join with personId (pick a character)', () => {
  it('signs a new device in as that character, again and again', async () => {
    const first = await claim('p-lorenzo');
    const second = await claim('p-lorenzo');
    expect(first).not.toBe(second);
    for (const cookie of [first, second]) {
      const response = await me(cookie);
      expect(response.status).toBe(200);
      expect(((await response.json()) as { person: { name: string } }).person.name).toBe('Lorenzo');
    }
    expect(count("SELECT COUNT(*) AS c FROM devices WHERE person_id = 'p-lorenzo'")).toBe(2);
  });

  it('still checks the office code', async () => {
    const response = await call('/api/join', { method: 'POST', body: { code: 'nope', personId: 'p-lorenzo' } });
    expect(response.status).toBe(401);
    expect(((await response.json()) as { error: string }).error).toBe('office_code');
    expect(count('SELECT COUNT(*) AS c FROM devices')).toBe(0);
  });

  it('answers 500 when no office code is configured', async () => {
    env = { ...env, OFFICE_CODE: '' };
    const response = await call('/api/join', { method: 'POST', body: { code: '', personId: 'p-lorenzo' } });
    expect(response.status).toBe(500);
  });

  it('answers 404 for an unknown or missing id', async () => {
    const unknown = await call('/api/join', { method: 'POST', body: { code: CODE, personId: 'p-nobody' } });
    expect(unknown.status).toBe(404);
    const empty = await call('/api/join', { method: 'POST', body: { code: CODE, personId: '' } });
    expect(empty.status).toBe(404);
    const wrongType = await call('/api/join', { method: 'POST', body: { code: CODE, personId: 7 } });
    expect(wrongType.status).toBe(404);
  });

  it('refuses a visitor', async () => {
    db.raw
      .prepare(
        `INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor)
         VALUES ('p-pont', 'Pontarelli', 'pontarelli', NULL, '2026-12-10T00:00:00.000Z', 1)`
      )
      .run();
    const response = await call('/api/join', { method: 'POST', body: { code: CODE, personId: 'p-pont' } });
    expect(response.status).toBe(403);
    expect(((await response.json()) as { error: string }).error).toBe('visitor');
    expect(count('SELECT COUNT(*) AS c FROM devices')).toBe(0);
  });

  it('logs a link event', async () => {
    await claim('p-taha');
    expect(count("SELECT COUNT(*) AS c FROM events WHERE action = 'link' AND person_id = 'p-taha'")).toBe(1);
  });
});

describe('POST /api/join with create (Add character)', () => {
  it('makes a new person with the new-character look as their saved look and signs this device in', async () => {
    const { cookie, id } = await addCharacter('Silvio');
    const response = await me(cookie);
    expect(((await response.json()) as { person: { name: string; id: string } }).person).toMatchObject({
      name: 'Silvio',
      id
    });
    const row = db.raw.prepare('SELECT default_look, color, visitor FROM people WHERE id = ?').get(id) as {
      default_look: string | null;
      color: number | null;
      visitor: number;
    };
    // T20: no marker any more; the person has a saved look instead.
    expect(row).toEqual({ default_look: null, color: null, visitor: 0 });
    expect(count("SELECT COUNT(*) AS c FROM character_looks WHERE slug = 'silvio'")).toBe(1);
    expect(count("SELECT COUNT(*) AS c FROM events WHERE action = 'join'")).toBe(1);
  });

  it('never silently links to an existing name, even with confirm', async () => {
    const response = await call('/api/join', {
      method: 'POST',
      body: { code: CODE, name: 'lorenzo', create: true, confirm: true }
    });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: string }).error).toBe('name_exists');
    expect(count('SELECT COUNT(*) AS c FROM devices')).toBe(0);
  });

  it('checks the code and the name rules', async () => {
    const wrongCode = await call('/api/join', { method: 'POST', body: { code: 'nope', name: 'Silvio', create: true } });
    expect(wrongCode.status).toBe(401);
    expect(count("SELECT COUNT(*) AS c FROM people WHERE name_key = 'silvio'")).toBe(0);
    const empty = await call('/api/join', { method: 'POST', body: { code: CODE, name: '  ', create: true } });
    expect(empty.status).toBe(400);
    const long = await call('/api/join', { method: 'POST', body: { code: CODE, name: 'x'.repeat(40), create: true } });
    expect(long.status).toBe(400);
  });

  it('refuses the visitor names', async () => {
    for (const name of ['De Sensi', 'desensi', 'Pontarelli']) {
      const response = await call('/api/join', { method: 'POST', body: { code: CODE, name, create: true } });
      expect(response.status).toBe(403);
    }
    expect(count("SELECT COUNT(*) AS c FROM people WHERE name_key IN ('de sensi', 'desensi', 'pontarelli')")).toBe(0);
  });

  it('the older name sign-in still links after confirm', async () => {
    const asked = await call('/api/join', { method: 'POST', body: { code: CODE, name: 'Taha' } });
    expect(asked.status).toBe(409);
    const linked = await call('/api/join', { method: 'POST', body: { code: CODE, name: 'Taha', confirm: true } });
    expect(linked.status).toBe(200);
    expect(((await linked.json()) as { linked: boolean }).linked).toBe(true);
  });
});

describe('POST /api/logout (sign this device out)', () => {
  it('removes only this device and keeps the other devices of the same person signed in', async () => {
    const phone = await claim('p-lorenzo');
    const laptop = await claim('p-lorenzo');
    expect(count("SELECT COUNT(*) AS c FROM devices WHERE person_id = 'p-lorenzo'")).toBe(2);

    const out = await call('/api/logout', { method: 'POST', cookie: phone });
    expect(out.status).toBe(200);
    expect(count("SELECT COUNT(*) AS c FROM devices WHERE person_id = 'p-lorenzo'")).toBe(1);

    expect((await me(phone)).status).toBe(401);
    expect((await me(laptop)).status).toBe(200);
  });

  it('the character list stays available to a signed-out device that has the code', async () => {
    const phone = await claim('p-taha');
    await call('/api/logout', { method: 'POST', cookie: phone });
    const list = await characters();
    expect(list.map((entry) => entry.name)).toContain('Taha');
  });

  it('is harmless without a session', async () => {
    const out = await call('/api/logout', { method: 'POST' });
    expect(out.status).toBe(200);
  });
});

describe('PUT /api/me/color', () => {
  it('stores my own colour and shows it in the week data for everybody', async () => {
    const lorenzo = await claim('p-lorenzo');
    const taha = await claim('p-taha');
    const set = await call('/api/me/color', { method: 'PUT', cookie: lorenzo, body: { color: 6 } });
    expect(set.status).toBe(200);
    expect(((await set.json()) as { color: number }).color).toBe(6);

    const week = await call('/api/week', { cookie: taha });
    const people = ((await week.json()) as { people: Array<{ name: string; color: number | null }> }).people;
    expect(people.find((person) => person.name === 'Lorenzo')?.color).toBe(6);
    expect(people.find((person) => person.name === 'Taha')?.color).toBeNull();

    const mine = await me(lorenzo);
    expect(((await mine.json()) as { person: { color: number } }).person.color).toBe(6);
  });

  it('two people may pick the same colour', async () => {
    const lorenzo = await claim('p-lorenzo');
    const taha = await claim('p-taha');
    expect((await call('/api/me/color', { method: 'PUT', cookie: lorenzo, body: { color: 3 } })).status).toBe(200);
    expect((await call('/api/me/color', { method: 'PUT', cookie: taha, body: { color: 3 } })).status).toBe(200);
    expect(count('SELECT COUNT(*) AS c FROM people WHERE color = 3')).toBe(2);
  });

  it('null puts the automatic colour back', async () => {
    const cookie = await claim('p-lorenzo');
    await call('/api/me/color', { method: 'PUT', cookie, body: { color: 2 } });
    const cleared = await call('/api/me/color', { method: 'PUT', cookie, body: { color: null } });
    expect(cleared.status).toBe(200);
    expect(count("SELECT COUNT(*) AS c FROM people WHERE id = 'p-lorenzo' AND color IS NULL")).toBe(1);
  });

  it('rejects a slot outside the palette and anything that is not a whole number', async () => {
    const cookie = await claim('p-lorenzo');
    for (const color of [11, -1, 1.5, '3', true, undefined]) {
      const response = await call('/api/me/color', { method: 'PUT', cookie, body: color === undefined ? {} : { color } });
      expect(response.status, String(color)).toBe(400);
      expect(((await response.json()) as { error: string }).error).toBe('color');
    }
    expect(count('SELECT COUNT(*) AS c FROM people WHERE color IS NOT NULL')).toBe(0);
  });

  it('needs a signed-in device and only ever changes that person', async () => {
    const anonymous = await call('/api/me/color', { method: 'PUT', body: { color: 1, personId: 'p-taha' } });
    expect(anonymous.status).toBe(401);
    const cookie = await claim('p-lorenzo');
    await call('/api/me/color', { method: 'PUT', cookie, body: { color: 1, personId: 'p-taha', id: 'p-taha' } });
    expect(count("SELECT COUNT(*) AS c FROM people WHERE color = 1 AND id = 'p-lorenzo'")).toBe(1);
    expect(count("SELECT COUNT(*) AS c FROM people WHERE id = 'p-taha' AND color IS NULL")).toBe(1);
  });

  it('bumps the live version so other devices refresh', async () => {
    const cookie = await claim('p-lorenzo');
    const before = ((await (await call('/api/version')).json()) as { v: number }).v;
    await call('/api/me/color', { method: 'PUT', cookie, body: { color: 5 } });
    const after = ((await (await call('/api/version')).json()) as { v: number }).v;
    expect(after).toBeGreaterThan(before);
  });
});

describe('admin: characters and devices', () => {
  it('lists characters with colour and the all-time booking count', async () => {
    const { cookie } = await addCharacter('Silvio');
    await call('/api/bookings', { method: 'POST', cookie, body: { date: '2026-12-11', seat: 2, startHour: 8, endHour: 12 } });
    const admin = await adminCookie();
    const response = await call('/api/admin/data', { cookie: admin });
    const data = (await response.json()) as {
      people: Array<{ name: string; color: number | null; defaultLook: string | null; bookingCount: number }>;
      devices: Array<{ personName: string }>;
    };
    const silvio = data.people.find((person) => person.name === 'Silvio');
    expect(silvio).toMatchObject({ defaultLook: null, color: null, bookingCount: 1 });
    expect(data.people.find((person) => person.name === 'Taha')?.bookingCount).toBe(0);
    expect(data.devices.map((device) => device.personName)).toContain('Silvio');
  });

  it('renames a character (existing route) and keeps name clashes out', async () => {
    const { id } = await addCharacter('Silvio');
    const admin = await adminCookie();
    const renamed = await call(`/api/admin/people/${id}`, { method: 'PATCH', cookie: admin, body: { name: 'Berlu' } });
    expect(renamed.status).toBe(200);
    expect(((await renamed.json()) as { person: { name: string } }).person.name).toBe('Berlu');
    const clash = await call(`/api/admin/people/${id}`, { method: 'PATCH', cookie: admin, body: { name: 'Taha' } });
    expect(clash.status).toBe(409);
  });

  it('the admin can set and clear a colour for anyone', async () => {
    const admin = await adminCookie();
    const set = await call('/api/admin/people/p-taha', { method: 'PATCH', cookie: admin, body: { color: 8 } });
    expect(set.status).toBe(200);
    expect(((await set.json()) as { person: { color: number } }).person.color).toBe(8);
    const bad = await call('/api/admin/people/p-taha', { method: 'PATCH', cookie: admin, body: { color: 12 } });
    expect(bad.status).toBe(400);
    const cleared = await call('/api/admin/people/p-taha', { method: 'PATCH', cookie: admin, body: { color: null } });
    expect(((await cleared.json()) as { person: { color: number | null } }).person.color).toBeNull();
  });

  it('revokes one device and leaves the other devices of that person', async () => {
    const phone = await claim('p-lorenzo');
    const laptop = await claim('p-lorenzo');
    const admin = await adminCookie();
    const data = (await (await call('/api/admin/data', { cookie: admin })).json()) as {
      devices: Array<{ id: string; personId: string }>;
    };
    const devices = data.devices.filter((device) => device.personId === 'p-lorenzo');
    expect(devices).toHaveLength(2);
    const revoked = await call(`/api/admin/devices/${devices[0].id}`, { method: 'DELETE', cookie: admin });
    expect(revoked.status).toBe(200);
    const statuses = [(await me(phone)).status, (await me(laptop)).status].sort();
    expect(statuses).toEqual([200, 401]);
    const missing = await call('/api/admin/devices/d_nope', { method: 'DELETE', cookie: admin });
    expect(missing.status).toBe(404);
  });
});

describe('DELETE /api/admin/people/:id', () => {
  it('removes a character made by mistake with its devices and away hours', async () => {
    const { cookie, id } = await addCharacter('Typo');
    await call('/api/away', { method: 'POST', cookie, body: { date: '2026-12-11', startHour: 8, endHour: 10, away: true } });
    const admin = await adminCookie();
    const response = await call(`/api/admin/people/${id}`, { method: 'DELETE', cookie: admin });
    expect(response.status).toBe(200);
    expect(count(`SELECT COUNT(*) AS c FROM people WHERE id = '${id}'`)).toBe(0);
    expect(count(`SELECT COUNT(*) AS c FROM devices WHERE person_id = '${id}'`)).toBe(0);
    expect(count(`SELECT COUNT(*) AS c FROM releases WHERE person_id = '${id}'`)).toBe(0);
    // The log keeps the removed person: the row names them and is not tied to the deleted people row.
    expect(
      count(
        `SELECT COUNT(*) AS c FROM events WHERE action = 'admin_remove_person' AND person_id = '${id}' AND person_name = 'Typo' AND actor = 'admin'`
      )
    ).toBe(1);
    expect((await me(cookie)).status).toBe(401);
    expect((await characters()).map((entry) => entry.name)).not.toContain('Typo');
  });

  it('refuses while the character has bookings, past ones included', async () => {
    const { cookie, id } = await addCharacter('Silvio');
    await call('/api/bookings', { method: 'POST', cookie, body: { date: '2026-12-11', seat: 2, startHour: 8, endHour: 12 } });
    const admin = await adminCookie();
    const response = await call(`/api/admin/people/${id}`, { method: 'DELETE', cookie: admin });
    expect(response.status).toBe(409);
    const body = (await response.json()) as { error: string; bookings: number };
    expect(body).toMatchObject({ error: 'has_bookings', bookings: 1 });
    expect(count(`SELECT COUNT(*) AS c FROM people WHERE id = '${id}'`)).toBe(1);

    // A booking in the past counts as well.
    db.raw.prepare(`DELETE FROM bookings WHERE person_id = '${id}'`).run();
    db.raw
      .prepare(
        `INSERT INTO bookings (id, person_id, date, seat, start_hour, end_hour, is_guest, guest_name, created_at)
         VALUES ('b-old', '${id}', '2026-01-05', 3, 8, 12, 0, NULL, '2026-01-01T00:00:00.000Z')`
      )
      .run();
    const again = await call(`/api/admin/people/${id}`, { method: 'DELETE', cookie: admin });
    expect(again.status).toBe(409);
  });

  it('refuses a character with a fixed seat', async () => {
    const admin = await adminCookie();
    const response = await call('/api/admin/people/p-lorenzo', { method: 'DELETE', cookie: admin });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: string }).error).toBe('has_fixed_seat');
    expect(count("SELECT COUNT(*) AS c FROM people WHERE id = 'p-lorenzo'")).toBe(1);
  });

  it('needs the admin cookie, a person cookie is not enough', async () => {
    const { cookie, id } = await addCharacter('Silvio');
    const anonymous = await call(`/api/admin/people/${id}`, { method: 'DELETE' });
    expect(anonymous.status).toBe(401);
    const asPerson = await call(`/api/admin/people/${id}`, { method: 'DELETE', cookie });
    expect(asPerson.status).toBe(401);
    expect(count(`SELECT COUNT(*) AS c FROM people WHERE id = '${id}'`)).toBe(1);
  });

  it('answers 404 for an unknown id and never removes a visitor', async () => {
    db.raw
      .prepare(
        `INSERT INTO people (id, name, name_key, fixed_seat, created_at, visitor)
         VALUES ('p-ds', 'De Sensi', 'de sensi', NULL, '2026-12-10T00:00:00.000Z', 1)`
      )
      .run();
    const admin = await adminCookie();
    expect((await call('/api/admin/people/p-nobody', { method: 'DELETE', cookie: admin })).status).toBe(404);
    expect((await call('/api/admin/people/p-ds', { method: 'DELETE', cookie: admin })).status).toBe(404);
    expect(count("SELECT COUNT(*) AS c FROM people WHERE id = 'p-ds'")).toBe(1);
  });
});
