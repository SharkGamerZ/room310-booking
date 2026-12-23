import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import { BOARD_HEIGHT, BOARD_WIDTH } from '../worker/whiteboard';
import type { Bindings } from '../worker/env';
import { createDb, type TestDb } from './helpers/d1';

// The whiteboard on the office display: /api/tv/pi carries the board version, the paired display can
// read the picture (the route is a public read) and can never write.

const NOW = new Date('2026-12-10T09:00:00Z');
const OFFICE = 'office-test';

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

const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
  ...[BOARD_WIDTH, BOARD_HEIGHT].flatMap((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]),
  8, 6, 0, 0, 0
]);

function cookieFrom(response: Response, name: string): string {
  const header = response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
  if (!header) throw new Error(`no ${name} cookie`);
  return header.split(';')[0];
}

async function json(path: string, body: unknown, cookie?: string): Promise<Response> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  return app.request(path, { method: 'POST', headers, body: JSON.stringify(body) }, env);
}

async function pairedDisplay(): Promise<string> {
  const admin = cookieFrom(await json('/api/admin/login', { code: 'admin-test' }), 'room310_admin');
  await json('/api/admin/display', { code: 'pidisplay1' }, admin);
  const paired = await json('/api/tv/login', { code: 'pidisplay1' });
  expect(paired.status).toBe(200);
  return cookieFrom(paired, 'room310_display');
}

async function person(name: string): Promise<string> {
  const response = await json('/api/join', { code: OFFICE, name, create: true });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_session');
}

async function save(cookie: string): Promise<Response> {
  return app.request(
    '/api/whiteboard',
    { method: 'PUT', headers: { cookie, 'content-type': 'image/png' }, body: PNG as BodyInit },
    env
  );
}

async function piBoard(display: string): Promise<number | null | undefined> {
  const response = await app.request('/api/tv/pi', { headers: { cookie: display } }, env);
  expect(response.status).toBe(200);
  return ((await response.json()) as { board?: number | null }).board;
}

describe('whiteboard on the office display', () => {
  it('sends board: null while nobody has drawn', async () => {
    expect(await piBoard(await pairedDisplay())).toBeNull();
  });

  it('sends the newest save id, and a new one after every save', async () => {
    const display = await pairedDisplay();
    const marco = await person('Marco');
    expect((await save(marco)).status).toBe(200);
    const first = await piBoard(display);
    expect(typeof first).toBe('number');
    const state = (await (await app.request('/api/whiteboard', { headers: { cookie: marco } }, env)).json()) as { version: number };
    expect(first).toBe(state.version);

    expect((await save(marco)).status).toBe(200);
    const second = await piBoard(display);
    expect(second).toBeGreaterThan(first as number);
  });

  it('lets the paired display read the picture of that version', async () => {
    const display = await pairedDisplay();
    expect((await save(await person('Marco'))).status).toBe(200);
    const version = await piBoard(display);
    const image = await app.request(`/api/whiteboard/image/${version}`, { headers: { cookie: display } }, env);
    expect(image.status).toBe(200);
    expect(image.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await image.arrayBuffer()).length).toBe(PNG.length);
  });

  it('never lets the display write: no save, no restore, no board row', async () => {
    const display = await pairedDisplay();
    const put = await save(display);
    expect(put.status).toBe(401);
    const restore = await app.request('/api/admin/whiteboard/1/restore', { method: 'POST', headers: { cookie: display } }, env);
    expect(restore.status).toBe(401);
    expect((db.raw.prepare('SELECT COUNT(*) AS n FROM whiteboard_saves').get() as { n: number }).n).toBe(0);
    expect(await piBoard(display)).toBeNull();
  });
});
