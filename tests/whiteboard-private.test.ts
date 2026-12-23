import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { bytesToBase64 } from '../worker/whiteboard';
import { createDb, type TestDb } from './helpers/d1';

// The drawing is for signed-in people and the paired office screen; everybody else gets nothing of it.

const MARK = 'SECRET-BOARD-BYTES';
const BYTES = new TextEncoder().encode(MARK);

let db: TestDb;
let env: Bindings;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T09:00:00Z'));
  db = createDb();
  env = {
    DB: db,
    ASSETS: { fetch: async () => new Response('asset') },
    OFFICE_CODE: 'office-test',
    ADMIN_CODE: 'admin-test'
  };
  db.raw
    .prepare("INSERT INTO people (id, name, name_key, created_at) VALUES ('p-zelda', 'Zeldaquist', 'zeldaquist', '2026-12-01')")
    .run();
  const save = db.raw.prepare(
    "INSERT INTO whiteboard_saves (person_id, saved_at, mime, bytes, image_base64) VALUES ('p-zelda', '2026-12-09T08:07:06.000Z', 'image/png', ?, ?)"
  );
  save.run(BYTES.length, bytesToBase64(BYTES));
  save.run(BYTES.length, bytesToBase64(BYTES));
});
afterEach(() => vi.useRealTimers());

const call = async (path: string, method = 'GET', cookie = '', body?: unknown): Promise<Response> =>
  app.request(
    path,
    {
      method,
      headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    },
    env
  );
const cookieOf = (response: Response, name: string): string => {
  expect(response.status).toBe(200);
  return (response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`)) ?? '').split(';')[0];
};
const member = async () => cookieOf(await call('/api/join', 'POST', '', { code: 'office-test', personId: 'p-zelda' }), 'room310_session');
const admin = async () => cookieOf(await call('/api/admin/login', 'POST', '', { code: 'admin-test' }), 'room310_admin');
async function screen(): Promise<string> {
  await call('/api/admin/display', 'POST', await admin(), { code: 'wall2345' });
  return cookieOf(await call('/api/tv/login', 'POST', '', { code: 'wall2345' }), 'room310_display');
}

async function expectShut(cookie: string): Promise<void> {
  for (const path of ['/api/whiteboard', '/api/whiteboard/image/2', '/api/whiteboard/image/1', '/api/whiteboard/image/999']) {
    const response = await call(path, 'GET', cookie);
    expect(response.status, path).toBe(401);
    expect(response.headers.get('cache-control'), path).toBe('private, no-store');
    expect(await response.json()).toEqual({
      error: 'sign_in',
      message: 'The whiteboard is only for people signed in to Room 310.'
    });
  }
}

async function expectPicture(cookie: string, version: number): Promise<void> {
  const response = await call(`/api/whiteboard/image/${version}`, 'GET', cookie);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('image/png');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.text()).toBe(MARK);
}

describe('an anonymous visitor', () => {
  it('gets the same refusal for the board and for every version, there or not', async () => {
    await expectShut('');
  });

  it.each(['room310_session=x', 'room310_admin=x', `room310_admin=${'a'.repeat(64)}`, 'room310_display=x', 'room310_session='])(
    'a made-up cookie opens nothing (%s)',
    expectShut
  );

  it('gets no board data from any route of the Worker, whatever the method', async () => {
    const seen = new Set<string>();
    for (const route of app.routes) {
      const path = route.path.replace(/:[a-z]+/gi, '2').replace('*', 'x');
      for (const method of route.method === 'ALL' ? ['GET', 'POST'] : [route.method]) {
        const key = `${method} ${path}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const response = await call(path, method, '', method === 'GET' ? undefined : {});
        const text = (await response.text()) + JSON.stringify([...response.headers]);
        expect(text, key).not.toContain(MARK);
        expect(text, key).not.toContain(bytesToBase64(BYTES));
        expect(text, key).not.toContain('2026-12-09T08:07:06');
        expect(text, key).not.toContain('Zeldaquist');
      }
    }
    expect(seen.has('GET /api/whiteboard/image/2')).toBe(true);
    expect(seen.has('GET /api/tv/pi')).toBe(true);
    expect(seen.size).toBeGreaterThan(50);
  });
});

describe('the people and the screen it is for', () => {
  it('a signed-in person reads the board and its picture', async () => {
    const cookie = await member();
    const state = await call('/api/whiteboard', 'GET', cookie);
    expect(state.headers.get('cache-control')).toBe('private, no-store');
    expect(await state.json()).toMatchObject({ version: 2, drawn: true, by: 'Zeldaquist' });
    await expectPicture(cookie, 2);
    expect((await call('/api/whiteboard/image/999', 'GET', cookie)).status).toBe(404);
  });

  it('a signed-out or unlinked session is an outsider again', async () => {
    const cookie = await member();
    const out = await call('/api/logout', 'POST', cookie);
    expect(out.headers.get('clear-site-data')).toBe('"cache"');
    await expectShut(cookie);
    const second = await member();
    db.raw.exec('DELETE FROM devices');
    await expectShut(second);
  });

  it('the admin page shows its list of saves without a person session, until the session is over', async () => {
    const cookie = await admin();
    await expectPicture(cookie, 1);
    vi.setSystemTime(Date.now() + 13 * 60 * 60 * 1000);
    await expectShut(cookie);
  });

  it('the paired screen learns the version from its feed and gets that picture, nothing older, no name', async () => {
    const cookie = await screen();
    const feed = (await (await call('/api/tv/pi', 'GET', cookie)).json()) as { board: number };
    expect(feed.board).toBe(2);
    await expectPicture(cookie, feed.board);
    expect((await call('/api/whiteboard/image/1', 'GET', cookie)).status).toBe(401);
    expect((await call('/api/whiteboard', 'GET', cookie)).status).toBe(401);
  });

  it('a new display code shuts the old screen out', async () => {
    const cookie = await screen();
    await call('/api/admin/display', 'POST', await admin(), { code: 'other2345' });
    await expectShut(cookie);
  });
});
