import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { lookHash } from '../src/lib/characters/hash';
import { NEW_CHARACTER_SLUG, rosterFromLooks } from '../src/lib/characters/roster';
import { validateLook } from '../src/lib/characters/validate';
import type { Look } from '../src/lib/characters/types';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { LOOKS_DEFAULTS, LOOKS_INDEX } from '../worker/looks-data';
import { NEW_CHARACTER_WRITER, backfillNewCharacterLooks, newCharacterLookStatements, registerLooks } from '../worker/looks';
import { createDb, type TestDb } from './helpers/d1';

const CODE = 'test-office-code';

/** A database with the real migrations; the four seeded owners are removed so every test adds its own people. */
function setup() {
  const test = createDb();
  test.raw.exec('DELETE FROM people');
  const env = { DB: test, ASSETS: { fetch: async () => new Response('') }, OFFICE_CODE: CODE, ADMIN_CODE: 'test-admin' } as unknown as Bindings;
  return { db: test.raw, test, env };
}

async function join(env: Bindings, body: Record<string, unknown>) {
  return app.request('/api/join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: CODE, ...body }) }, env);
}

interface LookRow {
  slug: string;
  look_json: string;
  rev: number;
  base_hash: string | null;
  updated_by: string;
}

describe('the new-character look (characters/default-new.json)', () => {
  it('is in the repo defaults, validates, and is not a roster member', () => {
    const look = LOOKS_DEFAULTS[NEW_CHARACTER_SLUG];
    expect(look).toBeDefined();
    expect(look.wear.outer?.id).toBe('suit-double');
    expect(look.wear.hair?.id).toBe('slick-back');
    expect(look.face.mouth.style).toBe('grin');
    const result = validateLook(look, LOOKS_INDEX, { source: 'repo' });
    expect(result.ok, JSON.stringify(result.ok ? [] : result.errors)).toBe(true);
    // No name or alias maps to it: "New character" is an ordinary name outside the roster.
    const roster = rosterFromLooks(LOOKS_DEFAULTS);
    expect(roster.slugs.has(NEW_CHARACTER_SLUG)).toBe(false);
    expect(roster.bySlugOrAlias.get('newcharacter')).toBeUndefined();
    expect(roster.bySlugOrAlias.get('defaultnew')).toBeUndefined();
    expect(roster.slugs.has('matteo')).toBe(true);
  });
  it('is the guest look: a new person starts as the default character the room draws for people without a look', () => {
    const { id: _a, name: _b, ...fresh } = LOOKS_DEFAULTS[NEW_CHARACTER_SLUG];
    // `screen` (what the guest's monitor shows in the room) is the one field a new person does not inherit
    const { id: _c, name: _d, screen: _e, ...guest } = LOOKS_DEFAULTS.guest;
    expect(fresh).toEqual(guest);
  });
});

describe('POST /api/join with create: true (Add character)', () => {
  it('saves the suit look as the new person’s own look and leaves the old marker unset', async () => {
    const { db, env } = setup();
    const response = await join(env, { name: 'Gigi', create: true });
    expect(response.status).toBe(200);
    const { person } = (await response.json()) as { person: { id: string; name: string } };
    expect(person.name).toBe('Gigi');

    const row = db.prepare('SELECT * FROM character_looks').get() as unknown as LookRow;
    expect(row.slug).toBe('gigi');
    expect(row.rev).toBe(1);
    expect(row.updated_by).toBe(NEW_CHARACTER_WRITER);
    expect(row.base_hash).toBeNull();
    const saved = JSON.parse(row.look_json) as Look;
    expect(saved.id).toBe('gigi');
    expect(saved.name).toBe('Gigi');
    // The same look as the repo default, only id and name differ.
    const expected = { ...LOOKS_DEFAULTS[NEW_CHARACTER_SLUG], id: 'gigi', name: 'Gigi' };
    expect(lookHash(saved)).toBe(lookHash(expected));
    expect(validateLook(saved, LOOKS_INDEX, { source: 'stored' }).ok).toBe(true);

    const history = db.prepare('SELECT slug, saved_by FROM character_look_history').all() as Array<{ slug: string; saved_by: string }>;
    expect(history).toEqual([{ slug: 'gigi', saved_by: NEW_CHARACTER_WRITER }]);
    const marker = db.prepare('SELECT default_look FROM people WHERE id = ?').get(person.id) as { default_look: string | null };
    expect(marker.default_look).toBeNull();
  });

  it('a name the look format does not allow falls back to the slug as the look name', async () => {
    const { db, env } = setup();
    expect((await join(env, { name: 'Gigi 🙂', create: true })).status).toBe(200);
    const row = db.prepare('SELECT look_json, slug FROM character_looks').get() as unknown as LookRow;
    expect(row.slug).toBe('gigi');
    expect(validateLook(JSON.parse(row.look_json), LOOKS_INDEX, { source: 'stored' }).ok).toBe(true);
  });

  it('a name with no letters at all (no slug from the name) uses the person id', async () => {
    const { db, env } = setup();
    expect((await join(env, { name: '-- 7 --', create: true })).status).toBe(200);
    const rows = db.prepare('SELECT slug FROM character_looks').all() as Array<{ slug: string }>;
    expect(rows).toHaveLength(1);
    expect(rows[0].slug).toBe('7');
  });

  it('a roster name keeps the repo default of that person: no row is written', async () => {
    const { db, env } = setup();
    expect((await join(env, { name: 'Matteo', create: true })).status).toBe(200);
    expect(db.prepare('SELECT COUNT(*) AS n FROM character_looks').get()).toEqual({ n: 0 });
  });

  it('a taken name is a 409 and writes nothing more', async () => {
    const { db, env } = setup();
    expect((await join(env, { name: 'Gigi', create: true })).status).toBe(200);
    expect((await join(env, { name: 'gigi', create: true })).status).toBe(409);
    expect(db.prepare('SELECT COUNT(*) AS n FROM character_looks').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM character_look_history').get()).toEqual({ n: 1 });
  });

  it('signing in as an existing character does not touch their look', async () => {
    const { db, env } = setup();
    const created = (await (await join(env, { name: 'Gigi', create: true })).json()) as { person: { id: string } };
    const before = db.prepare('SELECT * FROM character_looks').get();
    expect((await join(env, { personId: created.person.id })).status).toBe(200);
    expect(db.prepare('SELECT * FROM character_looks').get()).toEqual(before);
  });

  it('an invalid look in the repo must not stop the sign-in', async () => {
    const { test } = setup();
    const broken = { ...LOOKS_DEFAULTS, [NEW_CHARACTER_SLUG]: { ...LOOKS_DEFAULTS[NEW_CHARACTER_SLUG], wear: { top: { id: 'no-such-part' } } } } as unknown as Record<string, Look>;
    expect(newCharacterLookStatements(test, { index: LOOKS_INDEX, defaults: broken }, { id: 'p1', name: 'Gigi' })).toBeNull();
    expect(newCharacterLookStatements(test, { index: LOOKS_INDEX, defaults: {} }, { id: 'p1', name: 'Gigi' })).toBeNull();
  });
});

describe('backfill of people made with the old default_look marker', () => {
  const deps = { index: LOOKS_INDEX, defaults: LOOKS_DEFAULTS };

  function addPerson(db: TestDb['raw'], id: string, name: string, marker: string | null) {
    db.prepare('INSERT INTO people (id, name, name_key, created_at, default_look) VALUES (?, ?, ?, ?, ?)').run(
      id,
      name,
      name.toLowerCase().replace(/[^a-z0-9]/g, ''),
      '2026-12-09T10:00:00.000Z',
      marker
    );
  }

  it('writes the look for marked people with no row, once, and leaves everybody else alone', async () => {
    const { db, env } = setup();
    addPerson(db, 'p1', 'Gigi', 'berlusconi');
    addPerson(db, 'p2', 'Éva Verde', 'berlusconi');
    addPerson(db, 'p3', 'Piero', null);
    addPerson(db, 'p4', 'Matteo', 'berlusconi');
    addPerson(db, 'p5', 'Rosa', 'berlusconi');
    // Rosa already saved her own look: it must survive.
    const own = JSON.stringify({ ...LOOKS_DEFAULTS[NEW_CHARACTER_SLUG], id: 'rosa', name: 'Rosa', body: { ...LOOKS_DEFAULTS[NEW_CHARACTER_SLUG].body, skin: '#112233' } });
    db.prepare("INSERT INTO character_looks (slug, look_json, schema_version, rev, base_hash, updated_at, updated_by) VALUES ('rosa', ?, 1, 4, NULL, '2026-12-10T08:00:00.000Z', 'person:p5')").run(own);

    expect(await backfillNewCharacterLooks(env.DB, deps)).toBe(2);
    const slugs = (db.prepare('SELECT slug FROM character_looks ORDER BY slug').all() as Array<{ slug: string }>).map((r) => r.slug);
    expect(slugs).toEqual(['evaverde', 'gigi', 'rosa']);
    const rosa = db.prepare("SELECT look_json, rev FROM character_looks WHERE slug = 'rosa'").get() as unknown as LookRow;
    expect(rosa.look_json).toBe(own);
    expect(rosa.rev).toBe(4);
    expect(db.prepare('SELECT COUNT(*) AS n FROM character_look_history').get()).toEqual({ n: 2 });
    // The marker column is untouched, so a rollback still finds it.
    expect(db.prepare("SELECT COUNT(*) AS n FROM people WHERE default_look = 'berlusconi'").get()).toEqual({ n: 4 });

    // Idempotent: nothing more to write.
    expect(await backfillNewCharacterLooks(env.DB, deps)).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM character_looks').get()).toEqual({ n: 3 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM character_look_history').get()).toEqual({ n: 2 });
  });

  it('does nothing and does not throw when nobody is marked or the tables are missing', async () => {
    const { db, env } = setup();
    expect(await backfillNewCharacterLooks(env.DB, deps)).toBe(0);
    db.exec('DROP TABLE character_looks');
    addPerson(db, 'p1', 'Gigi', 'berlusconi');
    expect(await backfillNewCharacterLooks(env.DB, deps)).toBe(0);
  });

  it('GET /api/looks runs it, so the room sees the marked person’s look on first read', async () => {
    const { db, env } = setup();
    addPerson(db, 'p1', 'Gigi', 'berlusconi');
    const api = new Hono<{ Bindings: Bindings }>();
    registerLooks(api, {
      currentPerson: async () => ({ id: 'p1', name: 'Gigi', name_key: 'gigi', fixed_seat: null, created_at: '2026-12-09T10:00:00.000Z' }),
      isAdmin: async () => false,
      ...deps
    });
    const response = await api.request('/api/looks', {}, env);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { rev: number; looks: Record<string, Look> };
    expect(Object.keys(body.looks)).toEqual(['gigi']);
    expect(body.looks.gigi.wear.outer?.id).toBe('suit-double');
    expect(body.rev).toBeGreaterThan(0);
  });
});
