import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import {
  AUTH_MAX_FAILURES,
  AUTH_WINDOW_MS,
  clientAddress,
  DISPLAY_MAX_FAILURES,
  SHARED_MAX_FAILURES,
  SHARED_WINDOW_MS,
  TRUST_DAYS
} from '../worker/attempt-limit';
import { FRAME_POLICY } from '../worker/frame-policy';
import { createDb, type TestDb } from './helpers/d1';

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

function post(path: string, code: string, ip = '203.0.113.7'): Promise<Response> {
  return Promise.resolve(
    app.request(
      path,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
        body: JSON.stringify({ code })
      },
      env
    )
  );
}

async function failTimes(path: string, times: number, ip?: string): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    expect((await post(path, `wrong-${i}`, ip)).status).toBe(401);
  }
}

describe('office code limit (/api/join, /api/characters)', () => {
  it('locks an address after 10 wrong codes: 429, Retry-After, even for the right code', async () => {
    await failTimes('/api/join', AUTH_MAX_FAILURES);
    const locked = await post('/api/join', 'office-test');
    expect(locked.status).toBe(429);
    expect(await locked.json()).toMatchObject({ error: 'too_many', message: expect.stringMatching(/try again/i) });
    const retry = Number(locked.headers.get('Retry-After'));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(AUTH_WINDOW_MS / 1000);
    expect(locked.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers 401 for the first 10 wrong codes, not 429', async () => {
    await failTimes('/api/join', AUTH_MAX_FAILURES);
    // the 10th was still a 401; only the 11th try is refused
    expect((await post('/api/join', 'wrong-again')).status).toBe(429);
  });

  it('counts failures only: many right codes (an office behind one NAT) are never slowed down', async () => {
    for (let i = 0; i < 40; i += 1) {
      expect((await post('/api/characters', 'office-test')).status).toBe(200);
    }
    // and nine wrong codes between right ones still leave the right code working
    await failTimes('/api/join', AUTH_MAX_FAILURES - 1);
    expect((await post('/api/characters', 'office-test')).status).toBe(200);
  });

  it('/api/characters shares the counter with /api/join, so it is no way around the limit', async () => {
    await failTimes('/api/characters', AUTH_MAX_FAILURES);
    expect((await post('/api/join', 'office-test')).status).toBe(429);
    expect((await post('/api/characters', 'office-test')).status).toBe(429);
  });

  it('does not lock another address', async () => {
    await failTimes('/api/join', AUTH_MAX_FAILURES, '203.0.113.7');
    expect((await post('/api/join', 'office-test', '203.0.113.8')).status).not.toBe(429);
    expect((await post('/api/characters', 'office-test', '198.51.100.4')).status).toBe(200);
  });

  it('unlocks when the window has passed, and Retry-After counts down', async () => {
    await failTimes('/api/join', AUTH_MAX_FAILURES);
    vi.setSystemTime(new Date(NOW.getTime() + 5 * 60 * 1000));
    const still = await post('/api/characters', 'office-test');
    expect(still.status).toBe(429);
    const retry = Number(still.headers.get('Retry-After'));
    expect(retry).toBeGreaterThan(200);
    expect(retry).toBeLessThanOrEqual(300);
    vi.setSystemTime(new Date(NOW.getTime() + AUTH_WINDOW_MS + 2000));
    expect((await post('/api/characters', 'office-test')).status).toBe(200);
  });

  it('keeps the table small: old failures are removed on the next failure', async () => {
    await failTimes('/api/join', 3);
    vi.setSystemTime(new Date(NOW.getTime() + AUTH_WINDOW_MS + 1000));
    await failTimes('/api/join', 1);
    const row = await db.prepare('SELECT COUNT(*) AS n FROM auth_attempts').first<{ n: number }>();
    expect(row?.n).toBe(1);
  });

  it('stores a hash of the address, never the address', async () => {
    await failTimes('/api/join', 1, '203.0.113.7');
    const rows = await db.prepare('SELECT scope, ip_hash FROM auth_attempts').all<{ scope: string; ip_hash: string }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0].scope).toBe('join');
    expect(rows.results[0].ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows.results)).not.toContain('203.0.113.7');
  });
});

describe('admin code limit (/api/admin/login)', () => {
  it('locks after 10 wrong codes with 429 and Retry-After', async () => {
    await failTimes('/api/admin/login', AUTH_MAX_FAILURES);
    const locked = await post('/api/admin/login', 'admin-test');
    expect(locked.status).toBe(429);
    expect(Number(locked.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await locked.json()).toMatchObject({ error: 'too_many' });
  });

  it('has its own counter: wrong office codes do not lock the admin login, and the other way round', async () => {
    await failTimes('/api/join', AUTH_MAX_FAILURES);
    expect((await post('/api/admin/login', 'admin-test')).status).toBe(200);
    await failTimes('/api/admin/login', AUTH_MAX_FAILURES, '198.51.100.9');
    expect((await post('/api/characters', 'office-test', '198.51.100.9')).status).toBe(200);
  });

  it('right codes are never counted', async () => {
    for (let i = 0; i < 30; i += 1) {
      expect((await post('/api/admin/login', 'admin-test')).status).toBe(200);
    }
  });
});

const SCOPES = [
  { scope: 'join', path: '/api/characters', right: 'office-test' },
  { scope: 'admin', path: '/api/admin/login', right: 'admin-test' },
  { scope: 'display', path: '/api/tv/login', right: 'wallscreen1' }
] as const;

describe.each(SCOPES)('shared limit ($scope)', ({ scope, path, right }) => {
  beforeEach(() => {
    db.raw.prepare("INSERT INTO display_settings (key, value, updated_at) VALUES ('code', 'wallscreen1', 'x')").run();
  });

  /** Guesses from many addresses, one each, until the shared limit is reached. */
  async function crowd(): Promise<void> {
    for (let i = 0; i < SHARED_MAX_FAILURES; i += 1) expect((await post(path, `wrong-${i}`, `198.51.100.${i}`)).status).toBe(401);
  }
  const rows = (where: string) => (db.raw.prepare(`SELECT COUNT(*) AS n FROM ${where}`).get() as { n: number }).n;

  it('holds up new networks after many wrong codes from many addresses, for two minutes at most', async () => {
    await crowd();
    const held = await post(path, right, '203.0.113.50');
    expect(held.status).toBe(429);
    expect(await held.json()).toMatchObject({ error: 'too_many', message: expect.stringMatching(/two minutes/) });
    const retry = Number(held.headers.get('Retry-After'));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(SHARED_WINDOW_MS / 1000);
    vi.setSystemTime(new Date(NOW.getTime() + SHARED_WINDOW_MS + 1000));
    expect((await post(path, right, '203.0.113.50')).status).toBe(200);
  });

  it('never holds up a network that gave a right code before, even while the guessing goes on', async () => {
    expect((await post(path, right, '203.0.113.7')).status).toBe(200);
    vi.setSystemTime(new Date(NOW.getTime() + 20 * 24 * 60 * 60 * 1000));
    await crowd();
    expect((await post(path, right, '203.0.113.7')).status).toBe(200);
    expect((await post(path, right, '203.0.113.8')).status).toBe(429);
  });

  it('a known network keeps its own limit', async () => {
    expect((await post(path, right, '203.0.113.7')).status).toBe(200);
    await failTimes(path, scope === 'display' ? DISPLAY_MAX_FAILURES : AUTH_MAX_FAILURES, '203.0.113.7');
    expect((await post(path, right, '203.0.113.7')).status).toBe(429);
    expect((await post(path, right, '203.0.113.8')).status).toBe(200);
  });

  it('forgets a known network after 30 days', async () => {
    expect((await post(path, right, '203.0.113.7')).status).toBe(200);
    vi.setSystemTime(new Date(NOW.getTime() + (TRUST_DAYS + 1) * 24 * 60 * 60 * 1000));
    await crowd();
    expect((await post(path, right, '203.0.113.7')).status).toBe(429);
  });

  it('refused tries are not counted, so knocking does not make the wait longer', async () => {
    await crowd();
    const before = rows(`auth_attempts WHERE scope = '${scope}'`);
    for (let i = 0; i < 15; i += 1) expect((await post(path, 'again', '203.0.113.60')).status).toBe(429);
    expect(rows(`auth_attempts WHERE scope = '${scope}'`)).toBe(before);
  });

  it('one address alone cannot use it up: it stops at its own limit and leaves no more rows', async () => {
    for (let i = 0; i < 40; i += 1) await post(path, `wrong-${i}`, '198.51.100.7');
    expect(rows(`auth_attempts WHERE scope = '${scope}'`)).toBe(scope === 'display' ? DISPLAY_MAX_FAILURES : AUTH_MAX_FAILURES);
    expect((await post(path, right, '203.0.113.50')).status).toBe(200);
  });

  it('a database error is not a free try', async () => {
    const real = db;
    env.DB = { prepare: (sql) => real.prepare(sql), batch: async () => { throw new Error('D1_ERROR: overloaded'); } };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await post(path, right, '203.0.113.50')).status).toBe(500);
    expect((await post(path, 'wrong', '203.0.113.50')).status).toBe(500);
    vi.restoreAllMocks();
  });

  it('counts requests that arrive together', async () => {
    const answers = await Promise.all(Array.from({ length: 60 }, (_, i) => post(path, `burst-${i}`, `192.0.2.${i}`)));
    expect(answers.filter((answer) => answer.status === 401).length).toBeLessThanOrEqual(SHARED_MAX_FAILURES);
    const same = await Promise.all(Array.from({ length: 40 }, (_, i) => post(path, `burst-${i}`, '192.0.2.200')));
    expect(same.filter((answer) => answer.status === 401)).toHaveLength(0);
  });

  it('does not touch the other codes', async () => {
    await crowd();
    for (const other of SCOPES) {
      if (other.scope !== scope) expect((await post(other.path, other.right, '203.0.113.50')).status).toBe(200);
    }
  });

  it('writes one history line for it, not one per guess', async () => {
    await crowd();
    vi.setSystemTime(new Date(NOW.getTime() + SHARED_WINDOW_MS + 1000));
    await crowd();
    const details = (db.raw.prepare("SELECT detail FROM events WHERE action = 'auth.code_failed'").all() as Array<{ detail: string }>).map(
      (row) => JSON.parse(row.detail) as { everyone?: boolean; scope: string }
    );
    expect(details.filter((detail) => detail.everyone)).toHaveLength(1);
    expect(details.length).toBeLessThanOrEqual(2 * 10 + 1);
  });

  it('keeps no address and no person with a known network', async () => {
    await post(path, right, '203.0.113.7');
    const kept = db.raw.prepare('SELECT * FROM auth_trusted').all() as Array<Record<string, unknown>>;
    expect(kept).toHaveLength(1);
    expect(Object.keys(kept[0]).sort()).toEqual(['address_key', 'at']);
    expect(kept[0].address_key).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('who the shared limit leaves alone', () => {
  async function crowd(path: string): Promise<void> {
    for (let i = 0; i < SHARED_MAX_FAILURES; i += 1) await post(path, `wrong-${i}`, `198.51.100.${i}`);
  }

  it('a network that gave the right office code may also enter the admin and the display code', async () => {
    db.raw.prepare("INSERT INTO display_settings (key, value, updated_at) VALUES ('code', 'wallscreen1', 'x')").run();
    expect((await post('/api/characters', 'office-test', '203.0.113.7')).status).toBe(200);
    for (const { path, right } of SCOPES) {
      await crowd(path);
      expect((await post(path, right, '203.0.113.7')).status, path).toBe(200);
      expect((await post(path, right, '203.0.113.99')).status, path).toBe(429);
    }
  });

  it('a browser signed in as a person may enter the admin code from a new network', async () => {
    const send = (path: string, body: object, ip: string, cookie = '') =>
      app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, cookie }, body: JSON.stringify(body) }, env);
    const joined = await send('/api/join', { code: 'office-test', name: 'Zed', create: true }, '203.0.113.7');
    const cookie = joined.headers.getSetCookie()[0].split(';')[0];
    await crowd('/api/admin/login');
    expect((await send('/api/admin/login', { code: 'admin-test' }, '203.0.113.80', cookie)).status).toBe(200);
    expect((await send('/api/admin/login', { code: 'admin-test' }, '203.0.113.81', 'room310_session=nope')).status).toBe(429);
  });
});

describe('without migration 0012', () => {
  it('the limits still work, only no network is known', async () => {
    db.raw.exec('DROP TABLE auth_trusted');
    expect((await post('/api/characters', 'office-test')).status).toBe(200);
    await failTimes('/api/characters', AUTH_MAX_FAILURES);
    expect((await post('/api/characters', 'office-test')).status).toBe(429);
  });
});

describe('when the table does not exist yet (migration 0009 not applied)', () => {
  it('fails open: wrong codes are 401, right codes work, nothing throws', async () => {
    db.raw.exec('DROP TABLE auth_attempts');
    await failTimes('/api/join', AUTH_MAX_FAILURES + 2);
    expect((await post('/api/join', 'office-test')).status).not.toBe(500);
    expect((await post('/api/characters', 'office-test')).status).toBe(200);
    await failTimes('/api/admin/login', AUTH_MAX_FAILURES + 2);
    expect((await post('/api/admin/login', 'admin-test')).status).toBe(200);
  });
});

describe('clientAddress', () => {
  function of(ip?: string): string {
    return clientAddress({ req: { header: (name: string) => (name === 'cf-connecting-ip' ? ip : undefined) } } as never);
  }

  it('keeps an IPv4 address and cuts an IPv6 address to its /64', () => {
    expect(of('203.0.113.7')).toBe('203.0.113.7');
    expect(of('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(of('2001:db8:1:2::1')).toBe('2001:db8:1:2::/64');
    expect(of('2001:db8::5')).toBe('2001:db8:0:0::/64');
    expect(of('::1')).toBe('0:0:0:0::/64');
    expect(of('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(of(undefined)).toBe('unknown');
  });

  it('treats addresses of one /64 as one caller', async () => {
    await failTimes('/api/join', AUTH_MAX_FAILURES, '2001:db8:1:2::1');
    expect((await post('/api/characters', 'office-test', '2001:db8:1:2:ffff::9')).status).toBe(429);
    expect((await post('/api/characters', 'office-test', '2001:db8:1:3::1')).status).toBe(200);
  });
});

describe('security headers on worker responses', () => {
  const expectHeaders = (response: Response) => {
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(response.headers.get('Content-Security-Policy')).toBe(FRAME_POLICY);
    expect(response.headers.get('X-Frame-Options')).toBeNull();
  };

  it('are on API answers: success, error and 429', async () => {
    expectHeaders(await post('/api/characters', 'office-test'));
    expectHeaders(await post('/api/characters', 'wrong'));
    await failTimes('/api/join', AUTH_MAX_FAILURES - 1);
    expectHeaders(await post('/api/join', 'office-test'));
  });

  it('are on answers that come from the static assets too, and cache headers are left alone', async () => {
    env.ASSETS = { fetch: async () => new Response('asset', { headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' } }) };
    const response = await app.request('/tv2d', {}, env);
    expectHeaders(response);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
  });
});
