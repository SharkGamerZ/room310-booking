import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import { BOARD_HEIGHT, BOARD_VERSION_HEADER, BOARD_WIDTH, parseBaseVersion } from '../worker/whiteboard';
import type { Bindings } from '../worker/env';
import { createDb, type TestDb } from './helpers/d1';

// Optimistic concurrency of the shared whiteboard: PUT /api/whiteboard with X-Board-Version.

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

async function join(name: string): Promise<string> {
  const response = await app.request(
    '/api/join',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: OFFICE, name, create: true })
    },
    env
  );
  expect(response.status).toBe(200);
  const header = response.headers.getSetCookie().find((line) => line.startsWith('room310_session='));
  return (header ?? '').split(';')[0];
}

async function put(cookie: string, base?: string): Promise<Response> {
  const headers: Record<string, string> = { cookie, 'content-type': 'image/png' };
  if (base !== undefined) headers[BOARD_VERSION_HEADER] = base;
  return await app.request('/api/whiteboard', { method: 'PUT', headers, body: PNG as BodyInit }, env);
}

async function current(cookie: string): Promise<{ version: number | null; drawn: boolean }> {
  return (await app.request('/api/whiteboard', { headers: { cookie } }, env)).json() as Promise<{ version: number | null; drawn: boolean }>;
}

const saves = () => (db.raw.prepare('SELECT COUNT(*) AS n FROM whiteboard_saves').get() as { n: number }).n;
const saveEvents = () =>
  (db.raw.prepare("SELECT COUNT(*) AS n FROM events WHERE action = 'whiteboard_save'").get() as { n: number }).n;

describe('parseBaseVersion', () => {
  it('reads the header', () => {
    expect(parseBaseVersion(undefined)).toBeUndefined();
    expect(parseBaseVersion(null)).toBeUndefined();
    expect(parseBaseVersion('')).toBeUndefined();
    expect(parseBaseVersion('0')).toBe(0);
    expect(parseBaseVersion(' 12 ')).toBe(12);
    expect(parseBaseVersion('-1')).toBeNull();
    expect(parseBaseVersion('1.5')).toBeNull();
    expect(parseBaseVersion('abc')).toBeNull();
    expect(parseBaseVersion('1'.repeat(30))).toBeNull();
  });
});

describe('PUT /api/whiteboard with a base version', () => {
  it('saves on an empty board with version 0, then on the newest version', async () => {
    const marco = await join('Marco');
    const first = await put(marco, '0');
    expect(first.status).toBe(200);
    const v1 = ((await first.json()) as { version: number }).version;
    const second = await put(marco, String(v1));
    expect(second.status).toBe(200);
    const v2 = ((await second.json()) as { version: number }).version;
    expect(v2).toBeGreaterThan(v1);
    expect(saves()).toBe(2);
    expect(saveEvents()).toBe(2);
  });

  it('answers 409 with the current board when someone saved in between, and writes nothing', async () => {
    const marco = await join('Marco');
    const elia = await join('Elia');
    // both open the empty board (version 0); Elia saves first
    expect((await put(elia, '0')).status).toBe(200);
    const eliaVersion = (await current(marco)).version;
    const late = await put(marco, '0');
    expect(late.status).toBe(409);
    const body = (await late.json()) as { error: string; message: string; board: { version: number; drawn: boolean; by: string } };
    expect(body.error).toBe('board_changed');
    expect(body.board).toMatchObject({ version: eliaVersion, drawn: true, by: 'Elia' });
    expect(saves()).toBe(1);
    expect(saveEvents()).toBe(1);
    // the board is unchanged and Marco can save against the version he was given
    expect((await current(marco)).version).toBe(eliaVersion);
    expect((await put(marco, String(body.board.version))).status).toBe(200);
    expect(saves()).toBe(2);
  });

  it('rejects an old version after several saves', async () => {
    const marco = await join('Marco');
    expect((await put(marco, '0')).status).toBe(200);
    const v1 = (await current(marco)).version as number;
    expect((await put(marco, String(v1))).status).toBe(200);
    expect((await put(marco, String(v1))).status).toBe(409);
    expect(saves()).toBe(2);
  });

  it('rejects a version above the newest one as well (stale or made up)', async () => {
    const marco = await join('Marco');
    expect((await put(marco, '0')).status).toBe(200);
    expect((await put(marco, '999')).status).toBe(409);
  });

  it('answers 400 for a header that is not a number', async () => {
    const marco = await join('Marco');
    const response = await put(marco, 'abc');
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe('bad_version');
    expect(saves()).toBe(0);
  });

  it('keeps the old last-write-wins behaviour without the header', async () => {
    const marco = await join('Marco');
    expect((await put(marco)).status).toBe(200);
    expect((await put(marco)).status).toBe(200);
    expect(saves()).toBe(2);
    expect(saveEvents()).toBe(2);
  });

  it('still needs a signed-in person', async () => {
    const response = await app.request(
      '/api/whiteboard',
      { method: 'PUT', headers: { 'content-type': 'image/png', [BOARD_VERSION_HEADER]: '0' }, body: PNG as BodyInit },
      env
    );
    expect(response.status).toBe(401);
  });
});
