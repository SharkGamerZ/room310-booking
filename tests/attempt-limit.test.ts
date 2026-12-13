import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { AUTH_MAX_FAILURES, AUTH_WINDOW_MS, clientAddress } from '../worker/attempt-limit';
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
    expect(response.headers.get('Content-Security-Policy')).toBeNull();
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
