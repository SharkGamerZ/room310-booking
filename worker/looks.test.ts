import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { FIXTURE_INDEX } from '../src/lib/characters/fixtures/slim-index';
import { BAD_CASES, BASE_LOOK, VALID_MUTATIONS } from '../src/lib/characters/fixtures/looks';
import { lookHash } from '../src/lib/characters/hash';
import { rosterFromLooks } from '../src/lib/characters/roster';
import type { Look } from '../src/lib/characters/types';
import type { Bindings, D1Database, D1PreparedStatement } from './env';
import { HISTORY_KEEP, LOOKS_PER_HOUR, MAX_BODY_BYTES, etagMatches, parseIfMatch, registerLooks, slugForPerson } from './looks';

// ---------------------------------------------------------------- harness

const MIGRATIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

/** A D1 look-alike over node:sqlite, with the real migrations applied. */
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
  // The migrations seed the four owners; the tests add their own people.
  db.exec('DELETE FROM people');
  return db;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Repo-file form of a default: the fixtures' base look under another id and name. */
function repoDefault(id: string, name: string, extra: Partial<Look> = {}): Look {
  return { ...clone(BASE_LOOK), id, name, ...extra } as unknown as Look;
}

const DEFAULTS: Record<string, Look> = {
  matteo: repoDefault('matteo', 'Matteo'),
  lorenzo: repoDefault('lorenzo', 'Lorenzo'),
  francesco: repoDefault('francesco', 'Francesco'),
  guest: repoDefault('guest', 'Guest')
};

/** The stored form of the fixtures' base look: no repo-only fields. */
function storedBase(): Record<string, any> {
  const look = clone(BASE_LOOK) as unknown as Record<string, any>;
  delete look.$schema;
  delete look.github;
  return look;
}

interface World {
  db: DatabaseSync;
  env: Bindings;
  app: Hono<{ Bindings: Bindings }>;
  addPerson: (id: string, name: string) => void;
  /** Send a request as a person ('p1'), as the admin ('admin') or anonymously (null). */
  call: (as: string | null, method: string, url: string, body?: unknown, headers?: Record<string, string>) => Promise<Response>;
}

function world(defaults: Record<string, Look> = DEFAULTS, db: DatabaseSync = freshDatabase()): World {
  const env = { DB: d1(db), ASSETS: { fetch: async () => new Response('') } } as unknown as Bindings;
  const app = new Hono<{ Bindings: Bindings }>();
  registerLooks(app, {
    currentPerson: async (c) => {
      const id = c.req.header('x-as');
      if (!id || id === 'admin') return null;
      return env.DB.prepare('SELECT id, name, name_key, fixed_seat, created_at FROM people WHERE id = ?').bind(id).first();
    },
    isAdmin: async (c) => c.req.header('x-as') === 'admin',
    index: FIXTURE_INDEX,
    defaults
  });
  return {
    db,
    env,
    app,
    addPerson: (id, name) => {
      db.prepare('INSERT INTO people (id, name, name_key, created_at) VALUES (?, ?, ?, ?)').run(
        id,
        name,
        name.toLowerCase(),
        '2026-12-10T00:00:00.000Z'
      );
    },
    call: (as, method, url, body, headers = {}) =>
      Promise.resolve(
        app.request(
          url,
          {
            method,
            headers: { ...(as ? { 'x-as': as } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
            body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
          },
          env
        )
      )
  };
}

function withPeople(defaults: Record<string, Look> = DEFAULTS, db?: DatabaseSync): World {
  const w = world(defaults, db);
  if (!db) {
    w.addPerson('p1', 'Matteo');
    w.addPerson('p2', 'Lorenzo');
  }
  return w;
}

async function json(response: Response): Promise<any> {
  return response.json();
}

const IF0 = { 'if-match': '0' };

// ---------------------------------------------------------------- pure helpers

describe('slugForPerson', () => {
  const roster = rosterFromLooks(DEFAULTS);

  it('maps names and aliases of the active set to their slug', () => {
    expect(slugForPerson(roster, { id: 'p1', name: 'Matteo' })).toBe('matteo');
    expect(slugForPerson(roster, { id: 'p1', name: ' MATTEO ' })).toBe('matteo');
    expect(slugForPerson(roster, { id: 'p1', name: 'Francesco' })).toBe('francesco');
  });

  it('gives people outside the roster their own slug, never the guest slug', () => {
    expect(slugForPerson(roster, { id: 'p9', name: 'Zed Q.' })).toBe('zedq');
    expect(slugForPerson(roster, { id: 'p9', name: 'Guest' })).toBe('p-p9');
    expect(slugForPerson(roster, { id: 'p_9AB', name: '...' })).toBe('p-p-9ab');
    expect(slugForPerson(roster, { id: 'p9', name: 'x'.repeat(60) })).toHaveLength(41);
  });
});

describe('header helpers', () => {
  it('reads If-Match revisions in the usual spellings', () => {
    expect(parseIfMatch('0')).toBe(0);
    expect(parseIfMatch('"7"')).toBe(7);
    expect(parseIfMatch('W/"7"')).toBe(7);
    expect(parseIfMatch(' 12 ')).toBe(12);
    expect(parseIfMatch(undefined)).toBeNull();
    expect(parseIfMatch('abc')).toBeNull();
    expect(parseIfMatch('-1')).toBeNull();
    expect(parseIfMatch('*')).toBeNull();
  });

  it('matches If-None-Match lists, weak validators and *', () => {
    expect(etagMatches('"looks-3"', '"looks-3"')).toBe(true);
    expect(etagMatches('W/"looks-3"', '"looks-3"')).toBe(true);
    expect(etagMatches('"looks-1", "looks-3"', '"looks-3"')).toBe(true);
    expect(etagMatches('*', '"looks-3"')).toBe(true);
    expect(etagMatches('"looks-2"', '"looks-3"')).toBe(false);
    expect(etagMatches(undefined, '"looks-3"')).toBe(false);
  });
});

// ---------------------------------------------------------------- migration

describe('migration 0004', () => {
  it('creates both tables and enforces the 4096 character cap', () => {
    const db = freshDatabase();
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
    expect(names).toContain('character_looks');
    expect(names).toContain('character_look_history');
    const insert = db.prepare(
      'INSERT INTO character_looks (slug, look_json, schema_version, rev, base_hash, updated_at, updated_by) VALUES (?, ?, 1, 1, NULL, ?, ?)'
    );
    expect(() => insert.run('a', 'x'.repeat(4096), 'now', 'admin')).not.toThrow();
    expect(() => insert.run('b', 'x'.repeat(4097), 'now', 'admin')).toThrow();
  });
});

// ---------------------------------------------------------------- own look

describe('PUT /api/me/look', () => {
  it('saves a valid look, forces id and name, and the person reads it back', async () => {
    const w = withPeople();
    const body = { ...storedBase(), id: 'lorenzo', name: 'Somebody Else' };
    const response = await w.call('p1', 'PUT', '/api/me/look', body, IF0);
    expect(response.status).toBe(200);
    const saved = await json(response);
    expect(saved.slug).toBe('matteo');
    expect(saved.rev).toBe(1);
    expect(saved.look.id).toBe('matteo');
    expect(saved.look.name).toBe('Matteo');
    expect(saved.looksRev).toBeGreaterThan(0);

    const me = await json(await w.call('p1', 'GET', '/api/me/look'));
    expect(me.slug).toBe('matteo');
    expect(me.override.id).toBe('matteo');
    expect(me.default.id).toBe('matteo');
    expect(me.rev).toBe(1);
    expect(me.stale).toBe(false);
  });

  it('stores canonical JSON with no repo-only fields and records the repo default hash', async () => {
    const w = withPeople();
    await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
    const row = w.db.prepare('SELECT * FROM character_looks WHERE slug = ?').get('matteo') as Record<string, any>;
    expect(row.schema_version).toBe(1);
    expect(row.updated_by).toBe('person:p1');
    expect(row.base_hash).toBe(lookHash(DEFAULTS.matteo));
    const stored = JSON.parse(row.look_json);
    expect(stored.$schema).toBeUndefined();
    expect(stored.github).toBeUndefined();
    expect(row.look_json).toBe(JSON.stringify(stored)); // already canonical
  });

  it('never reads the slug from the body: lorenzo is untouched', async () => {
    const w = withPeople();
    await w.call('p1', 'PUT', '/api/me/look', { ...storedBase(), id: 'lorenzo' }, IF0);
    const rows = w.db.prepare('SELECT slug FROM character_looks').all();
    expect(rows).toEqual([{ slug: 'matteo' }]);
    const lorenzo = await json(await w.call('p2', 'GET', '/api/me/look'));
    expect(lorenzo.slug).toBe('lorenzo');
    expect(lorenzo.override).toBeNull();
    expect(lorenzo.rev).toBe(0);
  });

  it('gives an unknown name its own slug instead of the guest slug', async () => {
    const w = withPeople();
    w.addPerson('p3', 'Zed Q');
    const response = await w.call('p3', 'PUT', '/api/me/look', storedBase(), IF0);
    expect(response.status).toBe(200);
    expect((await json(response)).slug).toBe('zedq');
    const me = await json(await w.call('p3', 'GET', '/api/me/look'));
    expect(me.default).toBeNull();
    expect(me.stale).toBe(false);
    const guest = w.db.prepare("SELECT 1 FROM character_looks WHERE slug = 'guest'").get();
    expect(guest).toBeUndefined();
  });

  it('maps an alias to the roster slug', async () => {
    const w = withPeople();
    w.addPerson('p4', 'Francesco');
    expect((await json(await w.call('p4', 'PUT', '/api/me/look', storedBase(), IF0))).slug).toBe('francesco');
  });

  it('falls back to the slug as name when the sign-in name is not allowed in a look', async () => {
    const w = withPeople();
    w.addPerson('p5', 'Marco <3');
    const response = await w.call('p5', 'PUT', '/api/me/look', storedBase(), IF0);
    expect(response.status).toBe(200);
    expect((await json(response)).look.name).toBe('marco3');
  });

  it('requires a signed-in person', async () => {
    const w = withPeople();
    const response = await w.call(null, 'PUT', '/api/me/look', storedBase(), IF0);
    expect(response.status).toBe(401);
    expect((await json(response)).error).toBe('sign_in');
    expect((await w.call(null, 'GET', '/api/me/look')).status).toBe(401);
    expect((await w.call(null, 'DELETE', '/api/me/look')).status).toBe(401);
    // The admin cookie alone is not a person.
    expect((await w.call('admin', 'PUT', '/api/me/look', storedBase(), IF0)).status).toBe(401);
  });

  it('rejects bad JSON and oversized bodies', async () => {
    const w = withPeople();
    const broken = await w.call('p1', 'PUT', '/api/me/look', '{not json', IF0);
    expect(broken.status).toBe(400);
    expect((await json(broken)).error).toBe('invalid_json');
    const huge = await w.call('p1', 'PUT', '/api/me/look', 'x'.repeat(MAX_BODY_BYTES + 1), IF0);
    expect(huge.status).toBe(400);
    expect((await json(huge)).error).toBe('invalid_look');
  });

  describe('validation', () => {
    // The server owns these fields, so a bad value cannot reach the validator.
    const SERVER_OWNED = new Set([
      'id with capitals',
      'id starting with a hyphen',
      'name with angle brackets',
      'name too long',
      // The cap is a worker constant (3600), and the repo-source github check is not a stored-look rule.
      'over the tri budget',
      'github with spaces',
      // `consent` is a repo-file field; the API rejects it as repo-only, which the fixture 'repo-only consent when stored' covers.
      'consent that is not a boolean',
      'consent missing where required',
      'consent false where required'
    ]);
    // The format migration runs first and reports these as a version error.
    const MIGRATION_FIRST = new Set([
      'not an object',
      'missing version',
      'version too new',
      'version zero',
      'version not an integer'
    ]);

    it('accepts every valid fixture look', async () => {
      for (const valid of VALID_MUTATIONS) {
        const w = withPeople();
        const body = valid.mutate(storedBase());
        const response = await w.call('p1', 'PUT', '/api/me/look', body as object, IF0);
        expect(response.status, valid.name).toBe(200);
      }
    });

    it('rejects every bad fixture look with its error code and stores nothing', async () => {
      const w = withPeople();
      let checked = 0;
      for (const bad of BAD_CASES) {
        if (SERVER_OWNED.has(bad.name)) continue;
        const repoOnly = bad.code === 'repo-only';
        const body = bad.mutate(repoOnly ? clone(BASE_LOOK as unknown as Record<string, any>) : storedBase());
        const response = await w.call('p1', 'PUT', '/api/me/look', JSON.stringify(body), IF0);
        expect(response.status, bad.name).toBe(400);
        const payload = await json(response);
        expect(payload.error, bad.name).toBe('invalid_look');
        expect(typeof payload.message, bad.name).toBe('string');
        if (!MIGRATION_FIRST.has(bad.name)) {
          const codes = (payload.errors as { code: string }[]).map((issue) => issue.code);
          expect(codes, bad.name).toContain(bad.code);
        }
        checked += 1;
      }
      expect(checked).toBeGreaterThan(40);
      expect(w.db.prepare('SELECT COUNT(*) AS n FROM character_looks').get()).toEqual({ n: 0 });
      expect(w.db.prepare('SELECT COUNT(*) AS n FROM character_look_history').get()).toEqual({ n: 0 });
    });

    it('rejects an item the part library removed or never had (a path-like id included)', async () => {
      const w = withPeople();
      for (const id of ['gone-hair', '../../etc/passwd', 'constructor', '__proto__']) {
        const body = storedBase();
        body.wear.hair = { id };
        expect((await w.call('p1', 'PUT', '/api/me/look', body, IF0)).status, id).toBe(400);
      }
    });

    it('accepts a deprecated part and a renamed one', async () => {
      const w = withPeople();
      const body = storedBase();
      body.wear.outer = { id: 'old-parka' };
      body.wear.hair = { id: 'old-crop' };
      expect((await w.call('p1', 'PUT', '/api/me/look', body, IF0)).status).toBe(200);
    });

    it('rejects padding: an unknown key carrying thousands of bytes', async () => {
      const w = withPeople();
      const response = await w.call('p1', 'PUT', '/api/me/look', { ...storedBase(), padding: 'x'.repeat(9000) }, IF0);
      expect(response.status).toBe(400);
      expect((await json(response)).errors.map((issue: { code: string }) => issue.code)).toContain('unknown-key');
    });

    it('migrates nothing it does not know: an unsupported version is a 400', async () => {
      const w = withPeople();
      const response = await w.call('p1', 'PUT', '/api/me/look', { ...storedBase(), version: 2 }, IF0);
      expect(response.status).toBe(400);
      expect((await json(response)).errors[0].code).toBe('bad-version');
    });
  });

  describe('concurrency', () => {
    it('needs If-Match', async () => {
      const w = withPeople();
      const response = await w.call('p1', 'PUT', '/api/me/look', storedBase());
      expect(response.status).toBe(428);
      expect((await json(response)).error).toBe('precondition_required');
      const garbage = await w.call('p1', 'PUT', '/api/me/look', storedBase(), { 'if-match': 'soon' });
      expect(garbage.status).toBe(400);
      expect((await json(garbage)).error).toBe('invalid_if_match');
    });

    it('accepts a save at the current rev and refuses a stale one with the current look', async () => {
      const w = withPeople();
      const first = await json(await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0));
      expect(first.rev).toBe(1);

      const second = storedBase();
      second.body.height = 1.8;
      const ok = await w.call('p1', 'PUT', '/api/me/look', second, { 'if-match': '1' });
      expect(ok.status).toBe(200);
      expect((await json(ok)).rev).toBe(2);

      // A second device still holding rev 1.
      const third = storedBase();
      third.body.height = 1.7;
      const stale = await w.call('p1', 'PUT', '/api/me/look', third, { 'if-match': '"1"' });
      expect(stale.status).toBe(409);
      const payload = await json(stale);
      expect(payload.error).toBe('conflict');
      expect(payload.rev).toBe(2);
      expect(payload.look.body.height).toBe(1.8);

      // Nothing was overwritten and no history row was added for the refused save.
      const row = w.db.prepare('SELECT look_json, rev FROM character_looks WHERE slug = ?').get('matteo') as Record<string, any>;
      expect(JSON.parse(row.look_json).body.height).toBe(1.8);
      expect(row.rev).toBe(2);
      expect(w.db.prepare('SELECT COUNT(*) AS n FROM character_look_history').get()).toEqual({ n: 2 });
    });

    it('treats rev 0 as "I have no saved look": it conflicts once a look exists', async () => {
      const w = withPeople();
      await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
      expect((await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0)).status).toBe(409);
    });

    it('refuses rev 5 for a person who has no override yet', async () => {
      const w = withPeople();
      const response = await w.call('p1', 'PUT', '/api/me/look', storedBase(), { 'if-match': '5' });
      expect(response.status).toBe(409);
      expect((await json(response)).look).toBeNull();
      expect(w.db.prepare('SELECT COUNT(*) AS n FROM character_looks').get()).toEqual({ n: 0 });
    });
  });

  describe('rate limit', () => {
    function seedHistory(w: World, personId: string, count: number, savedAt: string, suffix = ''): void {
      const insert = w.db.prepare('INSERT INTO character_look_history (slug, look_json, saved_at, saved_by) VALUES (?, ?, ?, ?)');
      for (let i = 0; i < count; i += 1) insert.run('matteo', '{}', savedAt, `person:${personId}${suffix}`);
    }

    it('refuses the 31st save in an hour with 429', async () => {
      const w = withPeople();
      seedHistory(w, 'p1', LOOKS_PER_HOUR, new Date().toISOString());
      const response = await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
      expect(response.status).toBe(429);
      expect((await json(response)).error).toBe('rate_limited');
      expect(w.db.prepare('SELECT COUNT(*) AS n FROM character_looks').get()).toEqual({ n: 0 });
    });

    it('allows the 30th save', async () => {
      const w = withPeople();
      seedHistory(w, 'p1', LOOKS_PER_HOUR - 1, new Date().toISOString());
      expect((await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0)).status).toBe(200);
    });

    it('does not count saves older than an hour, other people, or the admin', async () => {
      const w = withPeople();
      seedHistory(w, 'p1', LOOKS_PER_HOUR, new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString());
      seedHistory(w, 'p2', LOOKS_PER_HOUR, new Date().toISOString());
      w.db.prepare("INSERT INTO character_look_history (slug, look_json, saved_at, saved_by) VALUES ('matteo', '{}', ?, 'admin')").run(
        new Date().toISOString()
      );
      expect((await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0)).status).toBe(200);
    });

    it('counts resets too, and limits DELETE', async () => {
      const w = withPeople();
      await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
      seedHistory(w, 'p1', LOOKS_PER_HOUR, new Date().toISOString(), ':reset');
      expect((await w.call('p1', 'DELETE', '/api/me/look')).status).toBe(429);
    });

    it('keeps the newest 10 rows per slug, but never rows the limit still needs', async () => {
      const w = withPeople();
      let rev = 0;
      for (let i = 0; i < 14; i += 1) {
        const look = storedBase();
        look.body.height = 1.5 + i / 100;
        const response = await w.call('p1', 'PUT', '/api/me/look', look, { 'if-match': String(rev) });
        expect(response.status).toBe(200);
        rev = (await json(response)).rev;
      }
      // All 14 are younger than an hour, so all are kept (the limit counts them).
      expect(w.db.prepare('SELECT COUNT(*) AS n FROM character_look_history').get()).toEqual({ n: 14 });
      // Age them all: the next save prunes down to the newest HISTORY_KEEP.
      w.db.prepare("UPDATE character_look_history SET saved_at = '2020-01-01T00:00:00.000Z'").run();
      const last = storedBase();
      last.body.height = 1.9;
      await w.call('p1', 'PUT', '/api/me/look', last, { 'if-match': String(rev) });
      const kept = w.db.prepare('SELECT id FROM character_look_history ORDER BY id').all();
      expect(kept).toHaveLength(HISTORY_KEEP);
      expect(kept.at(-1)).toEqual({ id: 15 }); // the fresh row is among the newest
    });
  });

  it('logs look_saved in the events table', async () => {
    const w = withPeople();
    await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
    const events = w.db.prepare("SELECT person_id, actor, action, detail FROM events WHERE action LIKE 'look_%'").all();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ person_id: 'p1', actor: 'p1', action: 'look_saved' });
    const detail = JSON.parse(String(events[0].detail));
    expect(detail).toMatchObject({ slug: 'matteo', before: { rev: 0 }, after: { rev: 1 } });
    expect(detail.changed).toContain('body');
  });

  it('logs a short diff of what changed on the next save, not the whole look', async () => {
    const w = withPeople();
    await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
    const next = storedBase();
    next.body.height = 1.77;
    await w.call('p1', 'PUT', '/api/me/look', next, { 'if-match': '1' });
    const rows = w.db.prepare("SELECT detail FROM events WHERE action = 'look_saved' ORDER BY rowid").all();
    expect(rows).toHaveLength(2);
    const detail = JSON.parse(String(rows[1].detail));
    expect(detail.diff).toEqual(['body.height: 1.75 > 1.77']);
    expect(String(rows[1].detail).length).toBeLessThan(300);
  });
});

describe('stale overrides', () => {
  it('flags an override saved against an older repo default', async () => {
    const db = freshDatabase();
    const before = world(DEFAULTS, db);
    before.addPerson('p1', 'Matteo');
    await before.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);

    const changed = { ...DEFAULTS, matteo: repoDefault('matteo', 'Matteo', { mug: { color: '#112233' } }) };
    const after = world(changed, db);
    const me = await json(await after.call('p1', 'GET', '/api/me/look'));
    expect(me.stale).toBe(true);
    expect(me.default.mug.color).toBe('#112233');

    const same = await json(await before.call('p1', 'GET', '/api/me/look'));
    expect(same.stale).toBe(false);
  });

  it('is never stale for a person with no repo default', async () => {
    const w = withPeople();
    w.addPerson('p3', 'Zed Q');
    await w.call('p3', 'PUT', '/api/me/look', storedBase(), IF0);
    expect((await json(await w.call('p3', 'GET', '/api/me/look'))).stale).toBe(false);
  });
});

describe('DELETE /api/me/look', () => {
  it('drops the override, returns the default and keeps the removed look in the history', async () => {
    const w = withPeople();
    await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
    const response = await w.call('p1', 'DELETE', '/api/me/look');
    expect(response.status).toBe(200);
    const payload = await json(response);
    expect(payload.rev).toBe(0);
    expect(payload.default.id).toBe('matteo');
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM character_looks').get()).toEqual({ n: 0 });
    const history = w.db.prepare('SELECT saved_by FROM character_look_history ORDER BY id').all();
    expect(history).toEqual([{ saved_by: 'person:p1' }, { saved_by: 'person:p1:reset' }]);
    const me = await json(await w.call('p1', 'GET', '/api/me/look'));
    expect(me.override).toBeNull();
    expect(me.rev).toBe(0);
    // Saving again starts at rev 1 again.
    expect((await json(await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0))).rev).toBe(1);
  });

  it('is a 404 when nothing is saved', async () => {
    const w = withPeople();
    const response = await w.call('p1', 'DELETE', '/api/me/look');
    expect(response.status).toBe(404);
    expect((await json(response)).error).toBe('no_override');
  });

  it('only touches the own slug', async () => {
    const w = withPeople();
    await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
    await w.call('p2', 'PUT', '/api/me/look', storedBase(), IF0);
    await w.call('p1', 'DELETE', '/api/me/look');
    expect(w.db.prepare('SELECT slug FROM character_looks').all()).toEqual([{ slug: 'lorenzo' }]);
  });
});

// ---------------------------------------------------------------- GET /api/looks

describe('GET /api/looks', () => {
  it('needs a person or the admin', async () => {
    const w = withPeople();
    expect((await w.call(null, 'GET', '/api/looks')).status).toBe(401);
    expect((await w.call('admin', 'GET', '/api/looks')).status).toBe(200);
    expect((await w.call('p1', 'GET', '/api/looks')).status).toBe(200);
  });

  it('lists every override by slug with the global rev', async () => {
    const w = withPeople();
    const empty = await json(await w.call('p1', 'GET', '/api/looks'));
    expect(empty).toEqual({ rev: 0, looks: {} });
    await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
    await w.call('p2', 'PUT', '/api/me/look', storedBase(), IF0);
    const all = await json(await w.call('p1', 'GET', '/api/looks'));
    expect(Object.keys(all.looks)).toEqual(['lorenzo', 'matteo']);
    expect(all.looks.matteo.id).toBe('matteo');
    expect(all.rev).toBe(2);
  });

  it('answers 304 with no body while nothing changed, and a new ETag after every change', async () => {
    const w = withPeople();
    await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
    const first = await w.call('p1', 'GET', '/api/looks');
    const etag1 = first.headers.get('etag') ?? '';
    expect(etag1).toMatch(/^"looks-\d+"$/);
    expect(first.headers.get('cache-control')).toBe('no-cache');

    const again = await w.call('p1', 'GET', '/api/looks', undefined, { 'if-none-match': etag1 });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe('');
    expect(again.headers.get('etag')).toBe(etag1);

    // Another person saves: new ETag, full body.
    await w.call('p2', 'PUT', '/api/me/look', storedBase(), IF0);
    const afterSave = await w.call('p1', 'GET', '/api/looks', undefined, { 'if-none-match': etag1 });
    expect(afterSave.status).toBe(200);
    const etag2 = afterSave.headers.get('etag') ?? '';
    expect(etag2).not.toBe(etag1);

    // A reset also changes it (a remove must never look like "nothing changed").
    await w.call('p2', 'DELETE', '/api/me/look');
    const afterReset = await w.call('p1', 'GET', '/api/looks', undefined, { 'if-none-match': etag2 });
    expect(afterReset.status).toBe(200);
    const etag3 = afterReset.headers.get('etag') ?? '';
    expect(etag3).not.toBe(etag2);
    expect(Object.keys((await json(afterReset)).looks)).toEqual(['matteo']);

    // Save, reset, save the same thing again: never the same ETag as before.
    await w.call('p2', 'PUT', '/api/me/look', storedBase(), IF0);
    const etag4 = (await w.call('p1', 'GET', '/api/looks')).headers.get('etag');
    expect(new Set([etag1, etag2, etag3, etag4]).size).toBe(4);
  });

  it('skips a corrupt row instead of failing', async () => {
    const w = withPeople();
    w.db.prepare(
      "INSERT INTO character_looks (slug, look_json, schema_version, rev, base_hash, updated_at, updated_by) VALUES ('bad', 'not json', 1, 1, NULL, 'now', 'admin')"
    ).run();
    const response = await json(await w.call('p1', 'GET', '/api/looks'));
    expect(response.looks).toEqual({});
  });
});

// ---------------------------------------------------------------- admin

describe('admin routes', () => {
  it('refuse everyone who is not the admin', async () => {
    const w = withPeople();
    const routes: [string, string][] = [
      ['GET', '/api/admin/looks'],
      ['GET', '/api/admin/looks/matteo/history'],
      ['PUT', '/api/admin/looks/matteo'],
      ['DELETE', '/api/admin/looks/matteo'],
      ['POST', '/api/admin/looks/matteo/restore/1']
    ];
    for (const [method, url] of routes) {
      for (const as of [null, 'p1']) {
        const response = await w.call(as, method, url, method === 'PUT' ? storedBase() : undefined);
        expect(response.status, `${method} ${url} as ${as}`).toBe(401);
        expect((await json(response)).error).toBe('admin_required');
      }
    }
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM character_looks').get()).toEqual({ n: 0 });
  });

  it('edits anyone, forces the id, lists, and resets to the repo default', async () => {
    const w = withPeople();
    const body = { ...storedBase(), id: 'matteo', name: 'Lorenzo' };
    const saved = await w.call('admin', 'PUT', '/api/admin/looks/lorenzo', body);
    expect(saved.status).toBe(200);
    const payload = await json(saved);
    expect(payload.slug).toBe('lorenzo');
    expect(payload.look.id).toBe('lorenzo');
    expect(payload.rev).toBe(1);

    // The person sees it.
    const me = await json(await w.call('p2', 'GET', '/api/me/look'));
    expect(me.override.id).toBe('lorenzo');
    expect(me.rev).toBe(1);

    const list = await json(await w.call('admin', 'GET', '/api/admin/looks'));
    expect(list.looks).toHaveLength(1);
    expect(list.looks[0]).toMatchObject({ slug: 'lorenzo', rev: 1, updatedBy: 'admin', stale: false });
    expect(list.looks[0].look.id).toBe('lorenzo');

    const reset = await w.call('admin', 'DELETE', '/api/admin/looks/lorenzo');
    expect(reset.status).toBe(200);
    expect((await json(reset)).default.id).toBe('lorenzo');
    expect((await json(await w.call('p2', 'GET', '/api/me/look'))).override).toBeNull();
    expect((await w.call('admin', 'DELETE', '/api/admin/looks/lorenzo')).status).toBe(404);
  });

  it('can edit a slug that is not in the roster (for example the guest look)', async () => {
    const w = withPeople();
    expect((await w.call('admin', 'PUT', '/api/admin/looks/guest', storedBase())).status).toBe(200);
    expect((await w.call('admin', 'PUT', '/api/admin/looks/someone-new', storedBase())).status).toBe(200);
  });

  it('validates the look and the slug', async () => {
    const w = withPeople();
    const bad = storedBase();
    bad.wear.hair = { id: 'no-such-hair' };
    expect((await w.call('admin', 'PUT', '/api/admin/looks/matteo', bad)).status).toBe(400);
    for (const slug of ['Matteo', '-x', 'a_b', 'x'.repeat(42)]) {
      const response = await w.call('admin', 'PUT', `/api/admin/looks/${slug}`, storedBase());
      expect(response.status, slug).toBe(400);
      expect((await json(response)).error).toBe('invalid_slug');
    }
    expect((await w.call('admin', 'GET', '/api/admin/looks/x_y/history')).status).toBe(400);
  });

  it('replaces whatever is there, and honours an explicit If-Match', async () => {
    const w = withPeople();
    await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
    const edit = storedBase();
    edit.body.height = 1.9;
    expect((await w.call('admin', 'PUT', '/api/admin/looks/matteo', edit)).status).toBe(200);
    const row = w.db.prepare('SELECT rev, updated_by FROM character_looks WHERE slug = ?').get('matteo');
    expect(row).toEqual({ rev: 2, updated_by: 'admin' });

    const stale = await w.call('admin', 'PUT', '/api/admin/looks/matteo', edit, { 'if-match': '1' });
    expect(stale.status).toBe(409);
    expect((await json(stale)).rev).toBe(2);
    expect((await w.call('admin', 'PUT', '/api/admin/looks/matteo', edit, { 'if-match': 'x' })).status).toBe(400);
  });

  it('shows history and restores an older look, also one removed by a reset', async () => {
    const w = withPeople();
    const v1 = storedBase();
    v1.body.height = 1.6;
    const v2 = storedBase();
    v2.body.height = 1.8;
    await w.call('p1', 'PUT', '/api/me/look', v1, IF0);
    await w.call('p1', 'PUT', '/api/me/look', v2, { 'if-match': '1' });

    const history = await json(await w.call('admin', 'GET', '/api/admin/looks/matteo/history'));
    expect(history.history).toHaveLength(2);
    expect(history.history[0].look.body.height).toBe(1.8); // newest first
    expect(history.history[1].look.body.height).toBe(1.6);
    expect(history.history[0]).toMatchObject({ savedBy: 'person:p1', reset: false });

    // Restore the first save.
    const oldest = history.history[1].id;
    const restored = await w.call('admin', 'POST', `/api/admin/looks/matteo/restore/${oldest}`);
    expect(restored.status).toBe(200);
    const payload = await json(restored);
    expect(payload.look.body.height).toBe(1.6);
    expect(payload.rev).toBe(3);
    const me = await json(await w.call('p1', 'GET', '/api/me/look'));
    expect(me.override.body.height).toBe(1.6);

    // After a person reset, the removed look is still recoverable.
    await w.call('p1', 'DELETE', '/api/me/look');
    const afterReset = await json(await w.call('admin', 'GET', '/api/admin/looks/matteo/history'));
    expect(afterReset.history[0].reset).toBe(true);
    const back = await w.call('admin', 'POST', `/api/admin/looks/matteo/restore/${afterReset.history[0].id}`);
    expect(back.status).toBe(200);
    expect((await json(back)).look.body.height).toBe(1.6);
    expect((await json(await w.call('p1', 'GET', '/api/me/look'))).override.body.height).toBe(1.6);
  });

  it('refuses to restore across slugs, unknown ids, and looks the part library no longer accepts', async () => {
    const w = withPeople();
    await w.call('p1', 'PUT', '/api/me/look', storedBase(), IF0);
    const id = (w.db.prepare('SELECT id FROM character_look_history').get() as { id: number }).id;
    expect((await w.call('admin', 'POST', `/api/admin/looks/lorenzo/restore/${id}`)).status).toBe(404);
    expect((await w.call('admin', 'POST', '/api/admin/looks/matteo/restore/999')).status).toBe(404);
    expect((await w.call('admin', 'POST', '/api/admin/looks/matteo/restore/abc')).status).toBe(400);

    const old = storedBase();
    old.wear.hair = { id: 'removed-hair' };
    w.db.prepare("INSERT INTO character_look_history (slug, look_json, saved_at, saved_by) VALUES ('matteo', ?, 'x', 'admin')").run(JSON.stringify(old));
    const orphan = (w.db.prepare('SELECT MAX(id) AS id FROM character_look_history').get() as { id: number }).id;
    const response = await w.call('admin', 'POST', `/api/admin/looks/matteo/restore/${orphan}`);
    expect(response.status).toBe(409);
    expect((await json(response)).error).toBe('invalid_history');
  });

  it('logs admin saves, resets and restores with no person id', async () => {
    const w = withPeople();
    await w.call('admin', 'PUT', '/api/admin/looks/matteo', storedBase());
    const id = (w.db.prepare('SELECT id FROM character_look_history').get() as { id: number }).id;
    await w.call('admin', 'POST', `/api/admin/looks/matteo/restore/${id}`);
    await w.call('admin', 'DELETE', '/api/admin/looks/matteo');
    const events = w.db.prepare("SELECT person_id, actor, action, detail FROM events WHERE action LIKE 'look_%'").all();
    expect(events.map((event) => event.action).sort()).toEqual(['look_reset', 'look_restored', 'look_saved']);
    expect(events.every((event) => event.person_id === null)).toBe(true);
    expect(events.every((event) => event.actor === 'admin')).toBe(true);
    expect(events.every((event) => JSON.parse(String(event.detail)).slug === 'matteo')).toBe(true);
  });
});
