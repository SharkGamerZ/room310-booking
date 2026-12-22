import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bindings, D1Database, D1PreparedStatement } from './env';
import {
  CODE_ALPHABET,
  cleanText,
  dailySalt,
  generateCode,
  hmacHex,
  ipv4Of,
  macHmac,
  macKey,
  macTail,
  normaliseCode,
  normaliseMac,
  usableSecret,
  wireHash
} from './presence-core';
import {
  ENROLL_CODE_MS,
  LIMITS,
  MAX_DEVICES_PER_PERSON,
  PRESENCE_RETENTION_DAYS,
  forgetPerson,
  movePresence,
  presentNow,
  registerPresence
} from './presence';
import { buildPiPayload } from './tv-pi';

// ---------------------------------------------------------------- harness

const MIGRATIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const PEPPER = 'test-secret-with-enough-length-0123456789';

function d1(db: DatabaseSync): D1Database {
  const statement = (sql: string, params: unknown[] = []): D1PreparedStatement => ({
    bind: (...values: unknown[]) => statement(sql, values),
    first: async <T>(column?: string) => {
      const row = db.prepare(sql).get(...(params as never[])) as Record<string, unknown> | undefined;
      if (!row) return null;
      return (column ? row[column] : { ...row }) as T;
    },
    all: async <T>() => ({
      results: db.prepare(sql).all(...(params as never[])).map((row) => ({ ...row })) as T[],
      success: true,
      meta: {}
    }),
    run: async () => {
      const result = db.prepare(sql).run(...(params as never[]));
      return { success: true, meta: { changes: Number(result.changes) } };
    }
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: D1PreparedStatement[]) => {
      db.exec('BEGIN');
      try {
        const results: unknown[] = [];
        for (const item of statements) results.push(await item.run());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

function freshDatabase(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort()) {
    db.exec(readFileSync(path.join(MIGRATIONS, file), 'utf8'));
  }
  db.exec('DELETE FROM people');
  db.exec("INSERT INTO people (id, name, name_key, fixed_seat, created_at) VALUES ('p1', 'Marco', 'marco', NULL, 'x'), ('p2', 'Sara', 'sara', NULL, 'x'), ('p3', 'Augustin', 'augustin', NULL, 'x')");
  return db;
}

interface Booked {
  personId: string;
  name: string;
  seat: number;
  startHour: number;
  endHour: number;
  isGuest?: boolean;
  guestName?: string | null;
}

interface World {
  db: DatabaseSync;
  env: Bindings;
  app: Hono<{ Bindings: Bindings }>;
  /** Bookings the stub rangeView returns. */
  booked: Booked[];
  call: (as: string | null, method: string, url: string, body?: unknown, headers?: Record<string, string>) => Promise<Response>;
  /** Pair a Pi, approve it as admin, collect the token. */
  pi: () => Promise<string>;
}

function world(secret: string | null = PEPPER, db: DatabaseSync = freshDatabase()): World {
  const env = { DB: d1(db), ASSETS: { fetch: async () => new Response('') }, PRESENCE_ENABLED: 'on', PRESENCE_SECRET: secret ?? undefined } as unknown as Bindings;
  const app = new Hono<{ Bindings: Bindings }>();
  const booked: Booked[] = [];
  registerPresence(app, {
    currentPerson: async (c) => {
      const id = c.req.header('x-as');
      if (!id || id === 'admin') return null;
      return env.DB.prepare('SELECT id, name, name_key, fixed_seat, created_at FROM people WHERE id = ?').bind(id).first();
    },
    isAdmin: async (c) => c.req.header('x-as') === 'admin',
    rangeView: async (database, start) => {
      const people = (await database.prepare('SELECT id, name, fixed_seat FROM people').all<{ id: string; name: string; fixed_seat: number | null }>()).results;
      return {
        people: people.map((p) => ({ id: p.id, name: p.name, fixedSeat: p.fixed_seat, color: null })),
        bookings: booked.map((b, i) => ({
          id: `b${i}`,
          personId: b.personId,
          date: start,
          seat: b.seat,
          startHour: b.startHour,
          endHour: b.endHour,
          isGuest: b.isGuest ?? false,
          guestName: b.guestName ?? null,
          name: b.name
        })),
        away: [],
        closed: []
      };
    }
  });
  const call: World['call'] = async (as, method, url, body, headers = {}) =>
    app.request(
      url,
      {
        method,
        headers: { 'content-type': 'application/json', ...(as ? { 'x-as': as } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body)
      },
      env
    );
  const pi = async (): Promise<string> => {
    const paired = (await (await call(null, 'POST', '/api/presence/pair', { deviceName: 'Orange Pi' })).json()) as { pairId: string };
    expect((await call('admin', 'POST', `/api/admin/presence/pairings/${paired.pairId}/approve`)).status).toBe(200);
    const got = (await (await call(null, 'GET', `/api/presence/pair/${paired.pairId}`)).json()) as { token: string };
    return got.token;
  };
  return { db, env, app, booked, call, pi };
}

const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

/** Enrol `mac` for person `as` through the manual route. */
async function enrol(w: World, as: string, mac: string, label = 'Laptop'): Promise<void> {
  const res = await w.call(as, 'POST', '/api/presence/devices', { mac, label, consent: true });
  expect(res.status).toBe(200);
}

/** The hash the Pi reports for a laptop on a given Rome date. */
async function piHash(mac: string, romeDate: string): Promise<string> {
  const normal = normaliseMac(mac)!.mac;
  return wireHash(await dailySalt(PEPPER, romeDate), await macHmac(await macKey(PEPPER), normal));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-18T07:52:00Z')); // 08:52 in Rome (winter time, UTC+1)
});

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------- the pure part

describe('mac addresses', () => {
  it('takes the common spellings', () => {
    for (const raw of ['AA:BB:CC:DD:EE:00', 'aa-bb-cc-dd-ee-00', 'aabb.ccdd.ee00', 'aabbccddee00', ' AA BB CC DD EE 00 ']) {
      expect(normaliseMac(raw)?.mac, raw).toBe('aa:bb:cc:dd:ee:00');
    }
  });

  it('refuses what no laptop has', () => {
    for (const raw of ['', 'hello', 'aa:bb:cc:dd:ee', 'aa:bb:cc:dd:ee:gg', '00:00:00:00:00:00', 'ff:ff:ff:ff:ff:ff', '01:00:5e:00:00:01', 12, null]) {
      expect(normaliseMac(raw), String(raw)).toBeNull();
    }
  });

  it('notices private (random) addresses and keeps only the tail for display', () => {
    expect(normaliseMac('02:11:22:33:44:55')?.localAdmin).toBe(true);
    expect(normaliseMac('00:11:22:33:44:55')?.localAdmin).toBe(false);
    expect(macTail('aa:bb:cc:dd:ee:ff')).toBe('..:ee:ff');
  });
});

describe('hash scheme', () => {
  it('is stable for a day, rotates with the salt, and never holds the mac', async () => {
    const stored = await macHmac(await macKey(PEPPER), 'aa:bb:cc:dd:ee:ff');
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toContain('aabbcc');
    const monday = await dailySalt(PEPPER, '2026-12-14');
    expect(await dailySalt(PEPPER, '2026-12-14')).toBe(monday);
    const tuesday = await dailySalt(PEPPER, '2026-12-15');
    expect(tuesday).not.toBe(monday);
    expect(monday).toMatch(/^[0-9a-f]{32}$/);
    expect(await wireHash(monday, stored)).not.toBe(await wireHash(tuesday, stored));
    expect(await wireHash(monday, stored)).toBe(await wireHash(monday, stored));
    // another secret gives other keys, salts and hashes
    expect(await macKey('another-secret-another-secret')).not.toBe(await macKey(PEPPER));
  });

  it('matches the worked example of docs/presence.md (the Pi side checks itself against it)', async () => {
    const docsPepper = 'example-secret-for-the-docs-0000';
    const key = await macKey(docsPepper);
    expect(key).toBe('f6ea8899c35bffd5616a34ced281e752cfec344a6fc413ecd6cf4f2bd17845c9');
    const salt = await dailySalt(docsPepper, '2026-12-18');
    expect(salt).toBe('aa58e7c79b286c75be9c06d2cb327d62');
    const stored = await macHmac(key, 'aa:bb:cc:dd:ee:ff');
    expect(stored).toBe('9c7a42e57ed623c1d4a4d3893ece0ceb89712c8a37e85da7f0626d8cb02ae283');
    expect(await wireHash(salt, stored)).toBe('4da6b1ab2e52df532935fcf61413ae9ad5774ae507f9614c5667be96fee97494');
  });

  it('matches the documented HMAC test vector', async () => {
    expect(await hmacHex('key', 'The quick brown fox jumps over the lazy dog')).toBe(
      'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8'
    );
  });
});

describe('small helpers', () => {
  it('makes codes from the clear alphabet and reads them back loosely', () => {
    const code = generateCode();
    expect(code).toHaveLength(6);
    for (const letter of code) expect(CODE_ALPHABET).toContain(letter);
    expect(normaliseCode(' ab-c d23 ')).toBe('ABCD23');
    expect(normaliseCode(5)).toBe('');
  });

  it('cleans text and reads addresses', () => {
    expect(cleanText('  Think\u0000Pad \n X1  ', 30)).toBe('Think Pad X1');
    expect(cleanText('x'.repeat(50), 10)).toHaveLength(10);
    expect(cleanText(7, 10)).toBe('');
    expect(ipv4Of('192.0.2.5/24')).toBe('192.0.2.5');
    expect(ipv4Of('fe80::1/64')).toBeNull();
    expect(ipv4Of('300.1.1.1/8')).toBeNull();
    expect(usableSecret('short')).toBeNull();
    expect(usableSecret(undefined)).toBeNull();
    expect(usableSecret(`  ${PEPPER} `)).toBe(PEPPER);
  });
});

// ---------------------------------------------------------------- fail closed

describe('without PRESENCE_SECRET', () => {
  it('answers 503 everywhere and changes nothing', async () => {
    for (const secret of [null, '', 'too-short']) {
      const w = world(secret);
      const paths: Array<[string | null, string, string, unknown?]> = [
        ['p1', 'GET', '/api/presence/me'],
        ['p1', 'POST', '/api/presence/enroll/start', { consent: true }],
        ['p1', 'POST', '/api/presence/devices', { mac: '00:11:22:33:44:55', consent: true }],
        ['p1', 'DELETE', '/api/presence/me'],
        [null, 'POST', '/api/presence/pair', { deviceName: 'Pi' }],
        [null, 'GET', '/api/presence/pair/abc'],
        [null, 'GET', '/api/presence/targets'],
        [null, 'POST', '/api/presence/report', { seen: [] }],
        [null, 'POST', '/api/presence/enroll/finish', {}],
        ['admin', 'POST', '/api/admin/presence/pairings/x/approve'],
        ['admin', 'POST', '/api/admin/presence/tokens/x/revoke']
      ];
      for (const [as, method, url, body] of paths) {
        const res = await w.call(as, method, url, body);
        expect(res.status, `${method} ${url}`).toBe(503);
      }
      const admin = (await (await w.call('admin', 'GET', '/api/admin/presence')).json()) as { available: boolean };
      expect(admin.available).toBe(false);
      expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_devices').get()).toEqual({ n: 0 });
      expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_pairings').get()).toEqual({ n: 0 });
    }
  });

  it('answers 503, not a crash, when the migration is not applied', async () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE people (id TEXT PRIMARY KEY, name TEXT, name_key TEXT, fixed_seat INTEGER, created_at TEXT)');
    db.exec("INSERT INTO people VALUES ('p1', 'Marco', 'marco', NULL, 'x')");
    const w = world(PEPPER, db);
    expect((await w.call(null, 'POST', '/api/presence/pair', {})).status).toBe(503);
    expect((await w.call('p1', 'GET', '/api/presence/me')).status).toBe(503);
    expect(await presentNow(w.env.DB)).toEqual([]);
    await forgetPerson(w.env.DB, 'p1'); // does not throw
  });
});

// ---------------------------------------------------------------- pairing and the token

describe('pairing a Pi', () => {
  it('pairs without ssh: code, approve, token once, token works', async () => {
    const w = world();
    const paired = await w.call(null, 'POST', '/api/presence/pair', { deviceName: 'Orange Pi 3' });
    expect(paired.status).toBe(200);
    const { pairId, code, pollAfter } = (await paired.json()) as { pairId: string; code: string; pollAfter: number };
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(pollAfter).toBeGreaterThan(0);

    const pending = await w.call(null, 'GET', `/api/presence/pair/${pairId}`);
    expect(pending.status).toBe(202);
    expect(((await pending.json()) as { status: string }).status).toBe('pending');

    // The admin sees the code; only the admin can approve.
    const list = (await (await w.call('admin', 'GET', '/api/admin/presence')).json()) as {
      pairings: Array<{ id: string; code: string; deviceName: string }>;
    };
    expect(list.pairings).toEqual([expect.objectContaining({ id: pairId, code, deviceName: 'Orange Pi 3' })]);
    expect((await w.call('p1', 'POST', `/api/admin/presence/pairings/${pairId}/approve`)).status).toBe(401);
    expect((await w.call(null, 'POST', `/api/admin/presence/pairings/${pairId}/approve`)).status).toBe(401);
    expect((await w.call(null, 'GET', `/api/presence/pair/${pairId}`)).status).toBe(202);
    expect((await w.call('admin', 'POST', `/api/admin/presence/pairings/${pairId}/approve`)).status).toBe(200);

    const got = await w.call(null, 'GET', `/api/presence/pair/${pairId}`);
    expect(got.status).toBe(200);
    const { token } = (await got.json()) as { token: string };
    expect(token).toMatch(/^rp_[0-9a-f]{64}$/);
    // once: the second poll gets 410 and no token
    const again = await w.call(null, 'GET', `/api/presence/pair/${pairId}`);
    expect(again.status).toBe(410);
    expect(await again.text()).not.toContain('rp_');
    // only a hash is stored
    const rows = w.db.prepare('SELECT token_hash FROM presence_tokens').all() as Array<{ token_hash: string }>;
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(w.db.prepare('SELECT * FROM presence_tokens').all())).not.toContain(token);
    expect(JSON.stringify(w.db.prepare('SELECT * FROM presence_pairings').all())).not.toContain(token);
    expect((await w.call(null, 'GET', '/api/presence/targets', undefined, bearer(token))).status).toBe(200);
  });

  it('refuses requests without a valid token', async () => {
    const w = world();
    const token = await w.pi();
    for (const [method, url, body] of [
      ['GET', '/api/presence/targets', undefined],
      ['POST', '/api/presence/report', { seen: [] }],
      ['POST', '/api/presence/enroll/finish', { code: 'AAAAAA', mac: '00:11:22:33:44:55' }]
    ] as const) {
      expect((await w.call(null, method, url, body)).status, `${url} no header`).toBe(401);
      expect((await w.call(null, method, url, body, { authorization: 'Bearer nope' })).status, `${url} wrong`).toBe(401);
      expect((await w.call(null, method, url, body, { authorization: `Basic ${token}` })).status, `${url} scheme`).toBe(401);
      expect((await w.call('p1', method, url, body)).status, `${url} cookie only`).toBe(401);
    }
    // a person's session is not a Pi token, a Pi token is not a person's session
    expect((await w.call(null, 'GET', '/api/presence/me', undefined, bearer(token))).status).toBe(401);
  });

  it('can revoke a token in admin', async () => {
    const w = world();
    const token = await w.pi();
    const tokens = (await (await w.call('admin', 'GET', '/api/admin/presence')).json()) as { tokens: Array<{ id: string; revokedAt: string | null }> };
    expect(tokens.tokens).toHaveLength(1);
    expect((await w.call('p1', 'POST', `/api/admin/presence/tokens/${tokens.tokens[0].id}/revoke`)).status).toBe(401);
    expect((await w.call('admin', 'POST', `/api/admin/presence/tokens/${tokens.tokens[0].id}/revoke`)).status).toBe(200);
    expect((await w.call(null, 'GET', '/api/presence/targets', undefined, bearer(token))).status).toBe(401);
    expect((await w.call('admin', 'POST', `/api/admin/presence/tokens/${tokens.tokens[0].id}/revoke`)).status).toBe(404);
  });

  it('expires a pairing after 30 minutes', async () => {
    const w = world();
    const { pairId } = (await (await w.call(null, 'POST', '/api/presence/pair', {})).json()) as { pairId: string };
    vi.setSystemTime(new Date('2026-12-18T08:30:00Z')); // 38 minutes later
    expect((await w.call(null, 'GET', `/api/presence/pair/${pairId}`)).status).toBe(410);
    expect((await w.call('admin', 'POST', `/api/admin/presence/pairings/${pairId}/approve`)).status).toBe(404);
    const list = (await (await w.call('admin', 'GET', '/api/admin/presence')).json()) as { pairings: unknown[] };
    expect(list.pairings).toEqual([]);
  });

  it('lets the admin refuse a pairing, and 404s unknown ones', async () => {
    const w = world();
    const { pairId } = (await (await w.call(null, 'POST', '/api/presence/pair', {})).json()) as { pairId: string };
    expect((await w.call('admin', 'POST', `/api/admin/presence/pairings/${pairId}/reject`)).status).toBe(200);
    expect((await w.call(null, 'GET', `/api/presence/pair/${pairId}`)).status).toBe(410);
    expect((await w.call(null, 'GET', '/api/presence/pair/unknown')).status).toBe(404);
  });

  it('rate limits pairing per address, and caps what waits', async () => {
    const w = world();
    let last = 200;
    for (let i = 0; i < LIMITS.pair + 1; i += 1) {
      last = (await w.call(null, 'POST', '/api/presence/pair', {}, { 'cf-connecting-ip': '203.0.113.7' })).status;
    }
    expect(last).toBe(429);
    const limited = await w.call(null, 'POST', '/api/presence/pair', {}, { 'cf-connecting-ip': '203.0.113.7' });
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    // another address is not affected; the window passes
    expect((await w.call(null, 'POST', '/api/presence/pair', {}, { 'cf-connecting-ip': '203.0.113.8' })).status).toBe(200);
    vi.setSystemTime(new Date('2026-12-18T08:10:00Z'));
    expect((await w.call(null, 'POST', '/api/presence/pair', {}, { 'cf-connecting-ip': '203.0.113.7' })).status).toBe(200);
  });
});

// ---------------------------------------------------------------- enrolment

describe('enrolling a laptop', () => {
  it('needs a signed-in person and their consent', async () => {
    const w = world();
    expect((await w.call(null, 'POST', '/api/presence/enroll/start', { consent: true })).status).toBe(401);
    expect((await w.call('p1', 'POST', '/api/presence/enroll/start', { label: 'X' })).status).toBe(400);
    expect((await w.call('p1', 'POST', '/api/presence/devices', { mac: '00:11:22:33:44:55' })).status).toBe(400);
    expect((await w.call('p1', 'POST', '/api/presence/devices', { mac: 'nonsense', consent: true })).status).toBe(400);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_devices').get()).toEqual({ n: 0 });
  });

  it('start -> Pi finish binds the mac to the person who started the code, once', async () => {
    const w = world();
    const token = await w.pi();
    const started = await w.call('p1', 'POST', '/api/presence/enroll/start', { label: 'ThinkPad', consent: true });
    expect(started.status).toBe(200);
    const { code, expiresAt, piUrl } = (await started.json()) as { code: string; expiresAt: string; piUrl: string | null };
    expect(Date.parse(expiresAt) - Date.now()).toBe(ENROLL_CODE_MS);
    expect(piUrl).toBeNull(); // no report from the Pi yet: the site falls back to the manual way

    const targets = (await (await w.call(null, 'GET', '/api/presence/targets', undefined, bearer(token))).json()) as {
      enrollCodes: Array<{ code: string; expiresAt: string }>;
    };
    expect(targets.enrollCodes).toEqual([{ code, expiresAt }]);

    const finish = await w.call(null, 'POST', '/api/presence/enroll/finish', { code: code.toLowerCase(), mac: 'AA-BB-CC-DD-EE-00' }, bearer(token));
    expect(finish.status).toBe(200);
    expect(await finish.json()).toEqual({ ok: true, name: 'Marco' });
    const me = (await (await w.call('p1', 'GET', '/api/presence/me')).json()) as { devices: Array<{ label: string; tail: string }> };
    expect(me.devices).toEqual([expect.objectContaining({ label: 'ThinkPad', tail: '..:ee:00' })]);
    // single use
    expect((await w.call(null, 'POST', '/api/presence/enroll/finish', { code, mac: 'aa:bb:cc:dd:ee:01' }, bearer(token))).status).toBe(404);
  });

  it('builds piUrl from the last report\'s interface address', async () => {
    const w = world();
    const token = await w.pi();
    const seen: string[] = [];
    await w.call(null, 'POST', '/api/presence/report', { at: new Date().toISOString(), iface: { name: 'end0', cidr: '192.0.2.20/24', mac: '11:22:33:44:55:66' }, seen, neighbours: 14, version: '1' }, bearer(token));
    const started = (await (await w.call('p1', 'POST', '/api/presence/enroll/start', { consent: true })).json()) as { code: string; piUrl: string };
    expect(started.piUrl).toBe(`http://192.0.2.20/dash/enroll?code=${started.code}`);
  });

  it('stores no mac, only the keyed hash, a label and the last two bytes', async () => {
    const w = world();
    await enrol(w, 'p1', 'AA:BB:CC:DD:EE:00', 'ThinkPad');
    const dump = JSON.stringify(
      ['presence_devices', 'presence_days', 'presence_enroll_codes', 'presence_status', 'presence_limits'].map((table) =>
        w.db.prepare(`SELECT * FROM ${table}`).all()
      )
    ).toLowerCase();
    expect(dump).not.toContain('aa:bb:cc:dd:ee:00');
    expect(dump).not.toContain('aabbccddee00');
    expect(dump).toContain('..:ee:00');
    expect(dump).toContain(await macHmac(await macKey(PEPPER), 'aa:bb:cc:dd:ee:00'));
  });

  it('rejects expired and unknown codes and counts wrong guesses', async () => {
    const w = world();
    const token = await w.pi();
    const { code } = (await (await w.call('p1', 'POST', '/api/presence/enroll/start', { consent: true })).json()) as { code: string };
    vi.setSystemTime(new Date(Date.now() + ENROLL_CODE_MS + 1000));
    const expired = await w.call(null, 'POST', '/api/presence/enroll/finish', { code, mac: 'aa:bb:cc:dd:ee:00' }, bearer(token));
    expect(expired.status).toBe(404);
    expect(((await expired.json()) as { error: string }).error).toBe('unknown_code');
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_devices').get()).toEqual({ n: 0 });
    // ten wrong guesses in a window, then 429 even for a good code
    let status = 0;
    for (let i = 0; i < LIMITS.finishWrong + 1; i += 1) {
      status = (await w.call(null, 'POST', '/api/presence/enroll/finish', { code: `ZZZZZ${i}`, mac: 'aa:bb:cc:dd:ee:00' }, bearer(token))).status;
    }
    expect(status).toBe(429);
    const fresh = (await (await w.call('p1', 'POST', '/api/presence/enroll/start', { consent: true })).json()) as { code: string };
    expect((await w.call(null, 'POST', '/api/presence/enroll/finish', { code: fresh.code, mac: 'aa:bb:cc:dd:ee:00' }, bearer(token))).status).toBe(429);
  });

  it('keeps a laptop to one person, and caps the number per person', async () => {
    const w = world();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00', 'First');
    const clash = await w.call('p2', 'POST', '/api/presence/devices', { mac: 'AA-BB-CC-DD-EE-00', label: 'Mine', consent: true });
    expect(clash.status).toBe(409);
    expect(((await clash.json()) as { error: string }).error).toBe('mac_taken');
    // the owner may register it again (a new label), it stays one laptop
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00', 'Renamed');
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_devices').get()).toEqual({ n: 1 });
    expect(w.db.prepare('SELECT label FROM presence_devices').get()).toEqual({ label: 'Renamed' });
    for (let i = 1; i < MAX_DEVICES_PER_PERSON; i += 1) await enrol(w, 'p1', `aa:bb:cc:dd:ee:0${i}`);
    const over = await w.call('p1', 'POST', '/api/presence/devices', { mac: 'aa:bb:cc:dd:ee:f0', consent: true });
    expect(over.status).toBe(409);
    expect(((await over.json()) as { error: string }).error).toBe('too_many_devices');
    expect((await w.call('p1', 'POST', '/api/presence/enroll/start', { consent: true })).status).toBe(409);
  });

  it('warns about private addresses and rate limits the person', async () => {
    const w = world();
    const res = await w.call('p1', 'POST', '/api/presence/devices', { mac: '02:11:22:33:44:55', consent: true });
    expect(((await res.json()) as { warning: string | null }).warning).toMatch(/private/);
    let status = 200;
    for (let i = 0; i < LIMITS.deviceAdd + 1; i += 1) {
      status = (await w.call('p1', 'POST', '/api/presence/devices', { mac: 'bad', consent: true })).status;
    }
    expect(status).toBe(429);
    expect((await w.call('p2', 'POST', '/api/presence/devices', { mac: 'bad', consent: true })).status).toBe(400);
  });
});

// ---------------------------------------------------------------- targets and reports

describe('targets and reports', () => {
  it('gives the Pi a daily salt and the hashes of enrolled laptops, and only that', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    await enrol(w, 'p2', 'aa:bb:cc:dd:ee:01');
    const res = await w.call(null, 'GET', '/api/presence/targets', undefined, bearer(token));
    expect(res.headers.get('cache-control')).toBe('no-store');
    const targets = (await res.json()) as { salt: string; key: string; hashes: string[]; intervalSec: number; enrollCodes: unknown[] };
    expect(targets.intervalSec).toBe(120);
    expect(targets.salt).toBe(await dailySalt(PEPPER, '2026-12-18'));
    expect(targets.hashes).toEqual([await piHash('aa:bb:cc:dd:ee:00', '2026-12-18'), await piHash('aa:bb:cc:dd:ee:01', '2026-12-18')].sort());
    // the Pi computes the same stored value from the key it is given
    expect(await macHmac(targets.key, 'aa:bb:cc:dd:ee:00')).toBe(await macHmac(await macKey(PEPPER), 'aa:bb:cc:dd:ee:00'));
    expect(JSON.stringify(targets)).not.toContain('aa:bb:cc');
    expect(JSON.stringify(targets)).not.toContain('Marco');
  });

  it('rotates the salt every day, so yesterday\'s hashes mean nothing today', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    const first = (await (await w.call(null, 'GET', '/api/presence/targets', undefined, bearer(token))).json()) as { salt: string; hashes: string[] };
    vi.setSystemTime(new Date('2026-12-19T07:52:00Z'));
    const next = (await (await w.call(null, 'GET', '/api/presence/targets', undefined, bearer(token))).json()) as { salt: string; hashes: string[] };
    expect(next.salt).not.toBe(first.salt);
    expect(next.hashes[0]).not.toBe(first.hashes[0]);
  });

  async function report(w: World, token: string, seen: string[], extra: Record<string, unknown> = {}): Promise<Response> {
    return w.call(
      null,
      'POST',
      '/api/presence/report',
      { at: new Date().toISOString(), iface: { name: 'end0', cidr: '192.0.2.20/24', mac: '11:22:33:44:55:66' }, seen, neighbours: 14, version: 'pi-1', ...extra },
      bearer(token)
    );
  }

  it('sets first_seen on the first match and moves last_seen after that, in Rome time', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    const hash = await piHash('aa:bb:cc:dd:ee:00', '2026-12-18');
    expect(await (await report(w, token, [hash])).json()).toEqual({ ok: true });
    vi.setSystemTime(new Date('2026-12-18T13:10:00Z')); // 14:10 Rome
    expect((await report(w, token, [hash])).status).toBe(200);
    expect(w.db.prepare('SELECT person_id, date, first_seen, last_seen FROM presence_days').all()).toEqual([
      { person_id: 'p1', date: '2026-12-18', first_seen: '2026-12-18T07:52:00.000Z', last_seen: '2026-12-18T13:10:00.000Z' }
    ]);
    const me = (await (await w.call('p1', 'GET', '/api/presence/me')).json()) as { today: { first: string; last: string; now: boolean } };
    expect(me.today).toEqual({ first: '08:52', last: '14:10', now: true });
    vi.setSystemTime(new Date('2026-12-18T14:30:00Z'));
    const later = (await (await w.call('p1', 'GET', '/api/presence/me')).json()) as { today: { now: boolean } };
    expect(later.today.now).toBe(false); // not seen for over ten minutes
  });

  it('uses the Rome date and its summer time', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    vi.setSystemTime(new Date('2026-07-01T04:30:00Z')); // 06:30 in Rome (UTC+2)
    expect((await report(w, token, [await piHash('aa:bb:cc:dd:ee:00', '2026-07-01')])).status).toBe(200);
    expect(w.db.prepare('SELECT date FROM presence_days').all()).toEqual([{ date: '2026-07-01' }]);
    const me = (await (await w.call('p1', 'GET', '/api/presence/me')).json()) as { today: { first: string } };
    expect(me.today.first).toBe('06:30');
  });

  it('does not record the night, but still takes the diagnostics', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    vi.setSystemTime(new Date('2026-12-18T22:30:00Z')); // 23:30 in Rome
    expect((await report(w, token, [await piHash('aa:bb:cc:dd:ee:00', '2026-12-19')])).status).toBe(200);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_days').get()).toEqual({ n: 0 });
    expect(w.db.prepare('SELECT neighbours FROM presence_status').get()).toEqual({ neighbours: 14 });
  });

  it('ignores hashes that match nobody, and stores nothing about them', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    const strangers = [await piHash('00:11:22:33:44:55', '2026-12-18'), 'f'.repeat(64)];
    expect((await report(w, token, strangers)).status).toBe(200);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_days').get()).toEqual({ n: 0 });
    // yesterday's salt is accepted for a short while (the Pi may not have refreshed across midnight)
    expect((await report(w, token, [await piHash('aa:bb:cc:dd:ee:00', '2026-12-17')])).status).toBe(200);
    expect(w.db.prepare('SELECT person_id FROM presence_days').all()).toEqual([{ person_id: 'p1' }]);
    // a salt from two days ago is not
    w.db.exec('DELETE FROM presence_days');
    expect((await report(w, token, [await piHash('aa:bb:cc:dd:ee:00', '2026-12-16')])).status).toBe(200);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_days').get()).toEqual({ n: 0 });
  });

  it('validates the report and rate limits the token', async () => {
    const w = world();
    const token = await w.pi();
    expect((await report(w, token, ['not-a-hash'])).status).toBe(400);
    expect((await w.call(null, 'POST', '/api/presence/report', { at: 'x' }, bearer(token))).status).toBe(400);
    expect((await report(w, token, Array(501).fill('a'.repeat(64)))).status).toBe(400);
    let status = 200;
    for (let i = 0; i < LIMITS.report + 1; i += 1) status = (await report(w, token, [])).status;
    expect(status).toBe(429);
  });

  it('forgets days older than the retention', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    w.db.exec("INSERT INTO presence_days VALUES ('p1', '2026-01-02', 'a', 'b'), ('p1', '2026-12-10', 'a', 'b')");
    expect((await report(w, token, [])).status).toBe(200);
    expect(w.db.prepare('SELECT date FROM presence_days').all()).toEqual([{ date: '2026-12-10' }]);
    expect(PRESENCE_RETENTION_DAYS).toBe(90);
  });
});

// ---------------------------------------------------------------- deletion

describe('forgetting', () => {
  async function seenToday(w: World, token: string): Promise<void> {
    await w.call(null, 'POST', '/api/presence/report', { seen: [await piHash('aa:bb:cc:dd:ee:00', '2026-12-18')], neighbours: 1 }, bearer(token));
  }

  it('lets a person delete one laptop, only their own, and the last one takes the times too', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:01');
    await enrol(w, 'p2', 'aa:bb:cc:dd:ee:02');
    await seenToday(w, token);
    const mine = (await (await w.call('p1', 'GET', '/api/presence/me')).json()) as { devices: Array<{ id: string }> };
    expect((await w.call('p2', 'DELETE', `/api/presence/devices/${mine.devices[0].id}`)).status).toBe(404);
    expect((await w.call(null, 'DELETE', `/api/presence/devices/${mine.devices[0].id}`)).status).toBe(401);
    expect((await w.call('p1', 'DELETE', `/api/presence/devices/${mine.devices[0].id}`)).status).toBe(200);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_days').get()).toEqual({ n: 1 }); // one laptop left
    expect((await w.call('p1', 'DELETE', `/api/presence/devices/${mine.devices[1].id}`)).status).toBe(200);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_days').get()).toEqual({ n: 0 });
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_devices').get()).toEqual({ n: 1 }); // Sara's stays
  });

  it('forget my laptops deletes laptops, times and open codes', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    await w.call('p1', 'POST', '/api/presence/enroll/start', { consent: true });
    await seenToday(w, token);
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_days').get()).toEqual({ n: 1 });
    expect((await w.call('p1', 'DELETE', '/api/presence/me')).status).toBe(200);
    for (const table of ['presence_devices', 'presence_days', 'presence_enroll_codes']) {
      expect(w.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
    }
    // and the Pi's targets no longer list the laptop
    const targets = (await (await w.call(null, 'GET', '/api/presence/targets', undefined, bearer(token))).json()) as { hashes: string[] };
    expect(targets.hashes).toEqual([]);
  });

  it('goes with the person (admin delete) and follows a merge', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    await enrol(w, 'p2', 'aa:bb:cc:dd:ee:01');
    await seenToday(w, token);
    await movePresence(w.env.DB, 'p1', 'p3');
    expect(w.db.prepare("SELECT COUNT(*) AS n FROM presence_devices WHERE person_id = 'p3'").get()).toEqual({ n: 1 });
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_days').get()).toEqual({ n: 0 });
    await forgetPerson(w.env.DB, 'p2');
    await forgetPerson(w.env.DB, 'p3');
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM presence_devices').get()).toEqual({ n: 0 });
  });
});

// ---------------------------------------------------------------- display

describe('who is in', () => {
  it('lists people seen in the last ten minutes today, in order of arrival', async () => {
    const w = world();
    w.db.exec(`INSERT INTO presence_days VALUES
      ('p1', '2026-12-18', '2026-12-18T07:30:00.000Z', '2026-12-18T07:50:00.000Z'),
      ('p2', '2026-12-18', '2026-12-18T07:00:00.000Z', '2026-12-18T07:46:00.000Z'),
      ('p3', '2026-12-18', '2026-12-18T06:00:00.000Z', '2026-12-18T07:20:00.000Z'),
      ('p3', '2026-12-17', '2026-12-17T06:00:00.000Z', '2026-12-17T07:51:00.000Z')`);
    expect(await presentNow(w.env.DB)).toEqual([
      { name: 'Sara', since: '2026-12-18T07:00:00.000Z' },
      { name: 'Marco', since: '2026-12-18T07:30:00.000Z' }
    ]);
  });

  it('is part of the Pi payload and empty when nobody is in', () => {
    const data = { serverTime: '', today: '2026-12-18', nowHour: 9, rangeStart: '2026-12-14', rangeEnd: '2026-12-27', people: [], bookings: [], away: [], closed: [] };
    const input = { now: new Date('2026-12-18T08:00:00Z'), version: 1, data };
    expect(buildPiPayload(input).present).toEqual([]);
    expect(buildPiPayload({ ...input, present: [{ name: 'Marco', since: '2026-12-18T07:30:00.000Z' }] }).present).toEqual([
      { name: 'Marco', since: '2026-12-18T07:30:00.000Z' }
    ]);
  });
});

// ---------------------------------------------------------------- admin page data

describe('admin', () => {
  it('needs the admin cookie', async () => {
    const w = world();
    expect((await w.call(null, 'GET', '/api/admin/presence')).status).toBe(401);
    expect((await w.call('p1', 'GET', '/api/admin/presence')).status).toBe(401);
  });

  it('shows the diagnostics line of the last report', async () => {
    const w = world();
    const token = await w.pi();
    expect(((await (await w.call('admin', 'GET', '/api/admin/presence')).json()) as { diagnostics: unknown }).diagnostics).toBeNull();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00');
    await w.call(
      null,
      'POST',
      '/api/presence/report',
      { iface: { name: 'end0', cidr: '192.0.2.0/24', mac: '11:22:33:44:55:66' }, seen: [await piHash('aa:bb:cc:dd:ee:00', '2026-12-18')], neighbours: 14, version: 'pi-1' },
      bearer(token)
    );
    const view = (await (await w.call('admin', 'GET', '/api/admin/presence')).json()) as { diagnostics: { text: string; stale: boolean } };
    expect(view.diagnostics.text).toBe('Pi on 192.0.2.0/24, 14 machines seen, 1 enrolled present');
    expect(view.diagnostics.stale).toBe(false);
    vi.setSystemTime(new Date('2026-12-18T08:20:00Z'));
    const old = (await (await w.call('admin', 'GET', '/api/admin/presence')).json()) as { diagnostics: { text: string; stale: boolean } };
    expect(old.diagnostics.stale).toBe(true);
    expect(old.diagnostics.text).toContain('last report 28 min ago');
  });

  it('lists who was booked but not seen, only among people who enrolled', async () => {
    const w = world();
    const token = await w.pi();
    await enrol(w, 'p1', 'aa:bb:cc:dd:ee:00'); // Marco
    await enrol(w, 'p2', 'aa:bb:cc:dd:ee:01'); // Sara
    // Augustin did not enrol, Marco was seen, Sara was booked 9 to 17 and not seen.
    w.booked.push(
      { personId: 'p1', name: 'Marco', seat: 2, startHour: 9, endHour: 17 },
      { personId: 'p2', name: 'Sara', seat: 3, startHour: 9, endHour: 17 },
      { personId: 'p3', name: 'Augustin', seat: 4, startHour: 9, endHour: 17 },
      { personId: 'p3', name: 'A friend', seat: 5, startHour: 9, endHour: 17, isGuest: true, guestName: 'A friend' }
    );
    vi.setSystemTime(new Date('2026-12-18T09:30:00Z')); // 10:30 Rome
    await w.call(null, 'POST', '/api/presence/report', { seen: [await piHash('aa:bb:cc:dd:ee:00', '2026-12-18')], neighbours: 3 }, bearer(token));
    const view = (await (await w.call('admin', 'GET', '/api/admin/presence?date=2026-12-18')).json()) as {
      notSeen: Array<{ name: string; seat: number; from: number; to: number }>;
      notEnrolled: number;
      seen: Array<{ name: string; first: string }>;
    };
    expect(view.seen).toEqual([{ name: 'Marco', first: '10:30', last: '10:30' }]);
    expect(view.notSeen).toEqual([{ name: 'Sara', seat: 3, from: 9, to: 17 }]);
    expect(view.notEnrolled).toBe(1);
    // earlier the same day nothing is late yet (09:20 Rome: the first hour is not over)
    vi.setSystemTime(new Date('2026-12-18T08:20:00Z'));
    const early = (await (await w.call('admin', 'GET', '/api/admin/presence')).json()) as { notSeen: unknown[] };
    expect(early.notSeen).toEqual([]);
    // a future day has nothing to say
    const future = (await (await w.call('admin', 'GET', '/api/admin/presence?date=2026-12-21')).json()) as { notSeen: unknown[] };
    expect(future.notSeen).toEqual([]);
  });
});
