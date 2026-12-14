import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings, D1Database } from '../worker/env';
import { eventStatement } from '../worker/db';
import { recordEvent, recordPluginEvent } from '../worker/events';
import { AUTH_MAX_FAILURES } from '../worker/attempt-limit';
import { EVENT_PAYLOAD_MAX_CHARS, kindOf, matchKind, pluginKind } from '../src/lib/event-kinds';
import { createDb, type TestDb } from './helpers/d1';

// Thursday 10 December 2026, 10:00 in Rome. Only Date is faked.
const NOW = new Date('2026-12-10T09:00:00Z');
const IP = '203.0.113.7';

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
  vi.restoreAllMocks();
});

function call(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string; ip?: string; env?: Bindings } = {}
): Promise<Response> {
  const headers: Record<string, string> = { 'cf-connecting-ip': options.ip ?? IP };
  if (options.cookie) headers.cookie = options.cookie;
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  return Promise.resolve(
    app.request(
      path,
      {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body)
      },
      options.env ?? env
    )
  );
}

function cookieFrom(response: Response, name: string): string {
  const header = response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
  if (!header) throw new Error(`no ${name} cookie`);
  return header.split(';')[0];
}

async function adminCookie(): Promise<string> {
  const response = await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' } });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_admin');
}

interface Row {
  [key: string]: unknown;
  action: string;
  actor: string | null;
  person_id: string | null;
  quiet: number;
  detail: string | null;
  device: string | null;
}

function events(where = '1 = 1'): Row[] {
  return db.raw
    .prepare(`SELECT * FROM events WHERE ${where} ORDER BY rowid`)
    .all()
    .map((row) => ({ ...row })) as Row[];
}

describe('kinds', () => {
  it('gives every flat action a namespaced kind and leaves dotted names alone', () => {
    expect(kindOf('book')).toBe('booking.create');
    expect(kindOf('look_saved')).toBe('look.save');
    expect(kindOf('away')).toBe('release.create');
    expect(kindOf('auth.code_failed')).toBe('auth.code_failed');
    expect(kindOf('plugin.tea.slot_taken')).toBe('plugin.tea.slot_taken');
    expect(kindOf('something_new')).toBe('something_new');
  });

  it('turns kind filters into stored names and prefixes', () => {
    expect(matchKind('booking.create')).toEqual({ names: ['book'], prefixes: [] });
    expect(matchKind('book')).toEqual({ names: ['book'], prefixes: [] });
    expect(matchKind('booking.*').names.sort()).toEqual(['admin_cancel', 'book', 'cancel', 'move']);
    expect(matchKind('plugin.*')).toEqual({ names: [], prefixes: ['plugin.'] });
    expect(matchKind('plugin.tea.*')).toEqual({ names: [], prefixes: ['plugin.tea.'] });
    expect(matchKind('plugin.tea.slot_taken')).toEqual({ names: ['plugin.tea.slot_taken'], prefixes: [] });
  });

  it('checks plugin ids and names', () => {
    expect(pluginKind('tea-rota', 'slot_taken')).toBe('plugin.tea-rota.slot_taken');
    expect(pluginKind('Tea', 'x')).toBeNull();
    expect(pluginKind('tea', 'a.b')).toBeNull();
    expect(pluginKind('tea', '')).toBeNull();
    expect(pluginKind('', 'x')).toBeNull();
    expect(pluginKind('x'.repeat(40), 'x')).toBeNull();
  });
});

describe('payload cap', () => {
  it('replaces a payload over the cap by a marker that says how big it was', async () => {
    await db.batch([
      eventStatement(db, { personId: null, action: 'plugin.t.big', detail: { text: 'x'.repeat(EVENT_PAYLOAD_MAX_CHARS * 2) } })
    ]);
    const [row] = events("action = 'plugin.t.big'");
    expect(JSON.parse(String(row.detail))).toMatchObject({ truncated: true });
    expect(String(row.detail).length).toBeLessThan(100);
  });

  it('keeps a payload at the cap whole', async () => {
    const payload = { text: 'y'.repeat(100) };
    await db.batch([eventStatement(db, { personId: null, action: 'plugin.t.small', detail: payload })]);
    expect(JSON.parse(String(events("action = 'plugin.t.small'")[0].detail))).toEqual(payload);
  });
});

describe('plugin events', () => {
  it('writes plugin.<id>.<name> with the payload, the actor and the person', async () => {
    const ok = await recordPluginEvent(db, {
      pluginId: 'tea-rota',
      name: 'slot_taken',
      personId: null,
      actor: 'system',
      payload: { slot: 3 },
      text: 'Tea slot 3 taken'
    });
    expect(ok).toBe(true);
    const [row] = events("action LIKE 'plugin.%'");
    expect(row).toMatchObject({ action: 'plugin.tea-rota.slot_taken', actor: 'system', quiet: 1 });
    expect(JSON.parse(String(row.detail))).toEqual({ slot: 3, text: 'Tea slot 3 taken' });
  });

  it('refuses a bad id or name and writes nothing', async () => {
    expect(await recordPluginEvent(db, { pluginId: 'Bad Id', name: 'x' })).toBe(false);
    expect(await recordPluginEvent(db, { pluginId: 'ok', name: 'has.dot' })).toBe(false);
    expect(events()).toHaveLength(0);
  });

  it('never throws when the write fails', async () => {
    const broken: D1Database = {
      prepare: () => {
        throw new Error('disk full');
      },
      batch: async () => {
        throw new Error('disk full');
      }
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await recordEvent(broken, { personId: null, action: 'x.y' })).toBe(false);
    expect(await recordPluginEvent(broken, { pluginId: 'a', name: 'b' })).toBe(false);
  });
});

describe('wrong codes are logged as counts', () => {
  it('logs the first wrong office code and the one that locks, nothing in between', async () => {
    for (let i = 0; i < AUTH_MAX_FAILURES; i += 1) {
      const response = await call('/api/join', { method: 'POST', body: { code: `wrong-${i}`, name: 'Zed', create: true } });
      expect(response.status).toBe(401);
    }
    const rows = events("action = 'auth.code_failed'");
    expect(rows).toHaveLength(2);
    expect(JSON.parse(String(rows[0].detail))).toMatchObject({ scope: 'join', failures: 1, locked: false });
    expect(JSON.parse(String(rows[1].detail))).toMatchObject({ scope: 'join', failures: AUTH_MAX_FAILURES, locked: true });
    expect(rows.every((row) => row.actor === 'system' && row.quiet === 1 && row.person_id === null)).toBe(true);
  });

  it('stores neither the code nor the address', async () => {
    await call('/api/join', { method: 'POST', body: { code: 'hunter2-secret', name: 'Zed', create: true } });
    await call('/api/admin/login', { method: 'POST', body: { code: 'admin-guess-9' } });
    const dump = JSON.stringify(events());
    expect(dump).not.toContain('hunter2-secret');
    expect(dump).not.toContain('admin-guess-9');
    expect(dump).not.toContain(IP);
    const detail = JSON.parse(String(events("action = 'auth.code_failed'")[0].detail)) as { src: string };
    expect(detail.src).toMatch(/^[0-9a-f]{8}$/);
  });

  it('tells office, admin and display apart', async () => {
    await call('/api/join', { method: 'POST', body: { code: 'x', name: 'Zed', create: true } });
    await call('/api/admin/login', { method: 'POST', body: { code: 'x' } });
    await call('/api/tv/login', { method: 'POST', body: { code: 'x' } });
    const scopes = events("action = 'auth.code_failed'").map((row) => JSON.parse(String(row.detail)).scope);
    expect(scopes.sort()).toEqual(['admin', 'display', 'join']);
  });

  it('does not change the answer when logging fails', async () => {
    const real = db;
    const failing: Bindings = {
      ...env,
      DB: {
        prepare: (sql: string) => {
          if (/INSERT INTO events/i.test(sql)) throw new Error('boom');
          return real.prepare(sql);
        },
        batch: (statements) => real.batch(statements)
      }
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const wrong = await call('/api/admin/login', { method: 'POST', body: { code: 'nope' }, env: failing });
    expect(wrong.status).toBe(401);
    const right = await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' }, env: failing });
    expect(right.status).toBe(200);
  });
});

describe('admin sign-in and sign-out', () => {
  it('logs a quiet admin login row without the code', async () => {
    await adminCookie();
    const [row] = events("action = 'auth.admin_login'");
    expect(row).toMatchObject({ actor: 'admin', person_id: null, quiet: 1 });
    expect(JSON.stringify(row)).not.toContain('admin-test');
  });

  it('logs a logout only for a real admin session', async () => {
    await call('/api/admin/logout', { method: 'POST' });
    expect(events("action = 'auth.admin_logout'")).toHaveLength(0);
    const cookie = await adminCookie();
    await call('/api/admin/logout', { method: 'POST', cookie });
    expect(events("action = 'auth.admin_logout'")).toHaveLength(1);
  });

  it('does not move the live version', async () => {
    const before = ((await (await call('/api/version')).json()) as { v: number }).v;
    await adminCookie();
    await call('/api/admin/login', { method: 'POST', body: { code: 'bad' } });
    const after = ((await (await call('/api/version')).json()) as { v: number }).v;
    expect(after).toBe(before);
  });
});

describe('GET /api/admin/history: kinds, filters, paging, auth', () => {
  async function seed(): Promise<string> {
    const cookie = await adminCookie(); // auth.admin_login
    await call('/api/join', { method: 'POST', body: { code: 'bad', name: 'Zed', create: true } }); // auth.code_failed
    const join = await call('/api/join', { method: 'POST', body: { code: 'office-test', name: 'Matteo', create: true } });
    const session = cookieFrom(join, 'room310_session');
    const booked = await call('/api/bookings', {
      method: 'POST',
      cookie: session,
      body: { date: '2026-12-11', seat: 6, startHour: 9, endHour: 13 }
    });
    expect(booked.status).toBeLessThan(300);
    await recordPluginEvent(db, { pluginId: 'tea', name: 'brewed', actor: 'system', text: 'Tea brewed' });
    await recordPluginEvent(db, { pluginId: 'dice', name: 'rolled', actor: 'system' });
    return cookie;
  }

  it('answers 401 without the admin cookie, also to a signed-in person', async () => {
    const join = await call('/api/join', { method: 'POST', body: { code: 'office-test', name: 'Matteo', create: true } });
    const session = cookieFrom(join, 'room310_session');
    expect((await call('/api/admin/history')).status).toBe(401);
    expect((await call('/api/admin/history', { cookie: session })).status).toBe(401);
    expect((await call('/api/admin/history.csv', { cookie: session })).status).toBe(401);
  });

  it('puts the namespaced kind on every row, with a readable sentence', async () => {
    const cookie = await seed();
    const body = (await (await call('/api/admin/history', { cookie })).json()) as {
      events: Array<{ kind: string; action: string; text: string }>;
    };
    const kinds = body.events.map((event) => event.kind);
    expect(kinds).toEqual(
      expect.arrayContaining([
        'auth.admin_login',
        'auth.code_failed',
        'auth.join',
        'booking.create',
        'plugin.tea.brewed',
        'plugin.dice.rolled'
      ])
    );
    const tea = body.events.find((event) => event.kind === 'plugin.tea.brewed');
    expect(tea?.text).toBe('Tea brewed');
    const booking = body.events.find((event) => event.kind === 'booking.create');
    expect(booking?.text).toMatch(/Matteo booked seat 6 on Fri 11 Dec, 9-13/);
  });

  it('filters by kind, namespace, plugin and group', async () => {
    const cookie = await seed();
    const kindsOf = async (query: string): Promise<string[]> => {
      const body = (await (await call(`/api/admin/history?${query}`, { cookie })).json()) as {
        events: Array<{ kind: string }>;
      };
      return body.events.map((event) => event.kind).sort();
    };
    expect(await kindsOf('action=booking.create')).toEqual(['booking.create']);
    expect(await kindsOf('kind=booking.create')).toEqual(['booking.create']);
    expect(await kindsOf('action=plugin.*')).toEqual(['plugin.dice.rolled', 'plugin.tea.brewed']);
    expect(await kindsOf('action=plugin.tea.*')).toEqual(['plugin.tea.brewed']);
    expect(await kindsOf('action=plugins')).toEqual(['plugin.dice.rolled', 'plugin.tea.brewed']);
    expect(await kindsOf('action=auth.*')).toEqual(
      expect.arrayContaining(['auth.admin_login', 'auth.code_failed', 'auth.join'])
    );
    expect(await kindsOf('action=signins,bookings')).toEqual(
      expect.arrayContaining(['auth.code_failed', 'booking.create'])
    );
  });

  it('filters by who did it and by who it is about', async () => {
    const cookie = await seed();
    const get = async (query: string): Promise<Array<{ kind: string; actor: string }>> =>
      ((await (await call(`/api/admin/history?${query}`, { cookie })).json()) as {
        events: Array<{ kind: string; actor: string }>;
      }).events;
    const byAdmin = await get('actor=admin');
    expect(byAdmin.map((event) => event.kind)).toEqual(['auth.admin_login']);
    const bySystem = await get('actor=system');
    expect(bySystem.every((event) => event.actor === 'system')).toBe(true);
    expect(bySystem.map((event) => event.kind)).toContain('plugin.tea.brewed');
  });

  it('pages on the server and reports the total', async () => {
    const cookie = await seed();
    const first = (await (await call('/api/admin/history?pageSize=2&page=1', { cookie })).json()) as {
      events: Array<{ id: string }>;
      total: number;
      pages: number;
      page: number;
    };
    expect(first.events).toHaveLength(2);
    expect(first.total).toBeGreaterThanOrEqual(6);
    expect(first.pages).toBe(Math.ceil(first.total / 2));
    const second = (await (await call('/api/admin/history?pageSize=2&page=2', { cookie })).json()) as {
      events: Array<{ id: string }>;
    };
    expect(second.events.map((event) => event.id)).not.toEqual(first.events.map((event) => event.id));
    const capped = (await (await call('/api/admin/history?pageSize=100000', { cookie })).json()) as { pageSize: number };
    expect(capped.pageSize).toBe(200);
  });

  it('lists the kinds in the log and the wrong codes of the last minutes', async () => {
    const cookie = await seed();
    const body = (await (await call('/api/admin/history', { cookie })).json()) as {
      kinds: Array<{ kind: string; label: string; n: number }>;
      codeFailures: { join: number; admin: number; display: number; windowMinutes: number };
    };
    expect(body.kinds.find((item) => item.kind === 'booking.create')).toMatchObject({ label: 'Booked a seat', n: 1 });
    expect(body.kinds.some((item) => item.kind === 'plugin.tea.brewed')).toBe(true);
    expect(body.codeFailures).toMatchObject({ join: 1, admin: 0, display: 0, windowMinutes: 10 });
  });

  it('exports the kind in the CSV', async () => {
    const cookie = await seed();
    const response = await call('/api/admin/history.csv?action=plugin.*', { cookie });
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text.split('\r\n')[0]).toContain(',kind,action,');
    expect(text).toContain('plugin.tea.brewed');
    expect(text).not.toContain('booking.create');
  });
});
