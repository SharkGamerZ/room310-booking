import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import app from '../worker/index';
import type { Bindings } from '../worker/env';
import { LOOKS_DEFAULTS } from '../worker/looks-data';
import { SPRITE_ROWS_PER_HOUR, bakeCandidates } from '../worker/tv-sprites';
import { BAKE_GEOMETRY, MAX_PNG_BYTES, bakeHash } from '../src/lib/tvbake/geometry';
import type { Look } from '../src/lib/characters/types';
import { createDb, type TestDb } from './helpers/d1';
import { makePng } from './helpers/png';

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

async function call(
  path: string,
  options: { method?: string; body?: BodyInit | object; cookie?: string; headers?: Record<string, string> } = {}
): Promise<Response> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.cookie) headers.cookie = options.cookie;
  let body: BodyInit | undefined;
  if (options.body instanceof Uint8Array || typeof options.body === 'string') {
    body = options.body as BodyInit;
  } else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  return app.request(path, { method: options.method ?? 'GET', headers, body }, env);
}

function cookieFrom(response: Response, name: string): string {
  const header = response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
  if (!header) throw new Error(`no ${name} cookie`);
  return header.split(';')[0];
}

/** A person signed in on a device, like the site does it. */
async function join(name: string): Promise<string> {
  const response = await call('/api/join', { method: 'POST', body: { code: 'office-test', name, confirm: true } });
  expect(response.status).toBe(200);
  return cookieFrom(response, 'room310_session');
}

async function adminCookie(): Promise<string> {
  return cookieFrom(await call('/api/admin/login', { method: 'POST', body: { code: 'admin-test' } }), 'room310_admin');
}

async function pairedDisplay(): Promise<string> {
  const admin = await adminCookie();
  await call('/api/admin/display', { method: 'POST', cookie: admin, body: { code: 'pidisplay1' } });
  const paired = await call('/api/tv/login', { method: 'POST', body: { code: 'pidisplay1' } });
  return cookieFrom(paired, 'room310_display');
}

/** Francesco's real look is nothing like any pre-rendered one: a crop top, a midi skirt, a bob. */
function francescoLook(): Look {
  const look = structuredClone(LOOKS_DEFAULTS['default-new']);
  look.id = 'francesco';
  look.name = 'Francesco';
  look.body.skin = '#7a4a30';
  look.wear.top = { id: 'crop' };
  look.wear.bottom = { id: 'skirt-midi' };
  look.wear.hair = { id: 'bob', colors: { main: '#e8e6de' } };
  return look;
}

function saveLook(look: Look, slug = look.id): void {
  db.raw
    .prepare(
      `INSERT OR REPLACE INTO character_looks (slug, look_json, schema_version, rev, base_hash, updated_at, updated_by)
       VALUES (?, ?, 1, 1, NULL, 'x', 'admin')`
    )
    .run(slug, JSON.stringify(look));
}

const png = (kind: 'seat' | 'walk') => makePng(...expectedDims(kind));
const expectedDims = (kind: 'seat' | 'walk'): [number, number] =>
  kind === 'seat' ? BAKE_GEOMETRY.seatAtlas : BAKE_GEOMETRY.walk.atlas;

const put = (hash: string, kind: string, body: Uint8Array | string, cookie?: string) =>
  call(`/api/tv/sprite/${hash}/${kind}`, { method: 'PUT', body, cookie, headers: { 'content-type': 'image/png' } });

describe('which looks need a baked sprite', () => {
  it('skips the guest, the new-person template, the visitors and every look the pre-rendered art already is', () => {
    expect([...bakeCandidates(LOOKS_DEFAULTS).values()]).toEqual([]);
  });

  it('lists a saved look the art does not have, once, under its slug', () => {
    const look = francescoLook();
    const wanted = bakeCandidates({ ...LOOKS_DEFAULTS, francesco: look });
    expect([...wanted]).toEqual([[bakeHash(look), 'francesco']]);
  });
});

describe('GET /api/tv/sprites/missing', () => {
  it('is empty for someone who is not signed in', async () => {
    saveLook(francescoLook());
    const response = await call('/api/tv/sprites/missing');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(((await response.json()) as { missing: unknown[] }).missing).toEqual([]);
  });

  it('names the looks without a complete sprite for a signed-in person, and drops them once both atlases are in', async () => {
    const look = francescoLook();
    saveLook(look);
    const cookie = await join('Francesco');
    const first = (await (await call('/api/tv/sprites/missing', { cookie })).json()) as { missing: Array<{ hash: string; slug: string }> };
    expect(first.missing).toEqual([{ hash: bakeHash(look), slug: 'francesco' }]);

    expect((await put(bakeHash(look), 'seat', png('seat'), cookie)).status).toBe(201);
    const half = (await (await call('/api/tv/sprites/missing', { cookie })).json()) as { missing: unknown[] };
    expect(half.missing).toHaveLength(1); // one atlas is not enough
    expect((await put(bakeHash(look), 'walk', png('walk'), cookie)).status).toBe(201);
    const done = (await (await call('/api/tv/sprites/missing', { cookie })).json()) as { missing: unknown[] };
    expect(done.missing).toEqual([]);
  });
});

describe('PUT /api/tv/sprite/:hash/:kind', () => {
  let hash: string;
  let cookie: string;

  beforeEach(async () => {
    const look = francescoLook();
    saveLook(look);
    hash = bakeHash(look);
    cookie = await join('Francesco');
  });

  it('refuses someone who is not signed in', async () => {
    const response = await put(hash, 'seat', png('seat'));
    expect(response.status).toBe(401);
    expect(((await response.json()) as { error: string }).error).toBe('sign_in_required');
    // The display cookie is not a person either.
    expect((await put(hash, 'seat', png('seat'), await pairedDisplay())).status).toBe(401);
  });

  it('refuses something that is not a PNG', async () => {
    const response = await put(hash, 'seat', 'GIF89a not a png at all, only text and more text and more text', cookie);
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe('not_png');
  });

  it('refuses a PNG of the wrong size, for either kind', async () => {
    const [w, h] = BAKE_GEOMETRY.seatAtlas;
    const small = await put(hash, 'seat', makePng(w - 1, h), cookie);
    expect(small.status).toBe(400);
    expect(((await small.json()) as { error: string }).error).toBe('wrong_size');
    // A seat atlas is not a walk atlas.
    const swapped = await put(hash, 'walk', png('seat'), cookie);
    expect(((await swapped.json()) as { error: string }).error).toBe('wrong_size');
  });

  it('refuses a header that lies about its pixels, and a colour format the art does not use', async () => {
    const [w, h] = BAKE_GEOMETRY.seatAtlas;
    const lying = await put(hash, 'seat', makePng(w, h, { rows: 3 }), cookie);
    expect(((await lying.json()) as { error: string }).error).toBe('bad_pixels');
    const rgb = await put(hash, 'seat', makePng(w, h, { colorType: 2 }), cookie);
    expect(((await rgb.json()) as { error: string }).error).toBe('wrong_format');
  });

  it('refuses a file over the size cap', async () => {
    const big = new Uint8Array(MAX_PNG_BYTES.seat + 1);
    big.set(png('seat').subarray(0, 64));
    const response = await put(hash, 'seat', big, cookie);
    expect(response.status).toBe(413);
  });

  it('refuses a hash no current look has, and a malformed hash or kind', async () => {
    const stranger = await put('0123456789abcd', 'seat', png('seat'), cookie);
    expect(stranger.status).toBe(404);
    expect(((await stranger.json()) as { error: string }).error).toBe('unknown_look');
    expect((await put('not-a-hash', 'seat', png('seat'), cookie)).status).toBe(400);
    expect((await put(hash, 'idle', png('seat'), cookie)).status).toBe(400);
    // A look the pre-rendered art already is needs no sprite: nobody may store one under its hash.
    expect((await put(bakeHash(LOOKS_DEFAULTS.lorenzo), 'seat', png('seat'), cookie)).status).toBe(404);
  });

  it('stores an atlas once: the first upload wins', async () => {
    const first = await put(hash, 'seat', png('seat'), cookie);
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({ ok: true, hash, kind: 'seat', complete: false });
    const again = await put(hash, 'seat', png('seat'), cookie);
    expect(again.status).toBe(409);
    const second = await put(hash, 'walk', png('walk'), cookie);
    expect(await second.json()).toMatchObject({ complete: true });
  });

  it('refuses the look of somebody else, whatever the picture', async () => {
    const other = await join('Leyla');
    const response = await put(hash, 'seat', png('seat'), other);
    expect(response.status).toBe(403);
    expect(((await response.json()) as { error: string }).error).toBe('not_your_look');
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM tv_sprites').get()).toEqual({ n: 0 });
    // Not on their list of looks to draw either.
    const list = (await (await call('/api/tv/sprites/missing', { cookie: other })).json()) as { missing: Array<{ slug: string }> };
    expect(list.missing.map((entry) => entry.slug)).not.toContain('francesco');
  });

  it('lets somebody in the very same look draw it: the two share one sprite', async () => {
    const other = await join('Leyla');
    saveLook({ ...francescoLook(), id: 'leyla', name: 'Leyla' }, 'leyla');
    expect((await put(hash, 'seat', png('seat'), other)).status).toBe(201);
  });

  it("lets the admin draw anybody's look, signed in as a member or not", async () => {
    const admin = await adminCookie();
    const list = (await (await call('/api/tv/sprites/missing', { cookie: admin })).json()) as { missing: Array<{ slug: string }> };
    expect(list.missing.map((entry) => entry.slug)).toContain('francesco');
    expect((await put(hash, 'seat', png('seat'), admin)).status).toBe(201);
    expect((await put(hash, 'walk', png('walk'), `${admin}; ${await join('Leyla')}`)).status).toBe(201);
  });

  it('refuses a body that does not say it is a PNG', async () => {
    const response = await call(`/api/tv/sprite/${hash}/seat`, { method: 'PUT', body: png('seat'), cookie, headers: { 'content-type': 'text/html' } });
    expect(response.status).toBe(415);
  });

  it('lets a person start only a dozen new rows an hour', async () => {
    cookie = await adminCookie(); // only the admin may draw this many different looks
    const hashes: string[] = [];
    for (let i = 0; i < SPRITE_ROWS_PER_HOUR; i += 1) {
      const look = francescoLook();
      look.id = `fan${i}`;
      look.name = `Fan ${i}`;
      look.body.skin = `#${(0x400000 + i * 4096).toString(16)}`;
      saveLook(look);
      hashes.push(bakeHash(look));
    }
    for (const h of hashes) expect((await put(h, 'seat', png('seat'), cookie)).status).toBe(201);
    // The 13th new row (the Francesco look of beforeEach has not been started yet) is refused.
    const over = await put(hash, 'seat', png('seat'), cookie);
    expect(over.status).toBe(429);
    // An atlas for a row that already exists is not a new row.
    expect((await put(hashes[0], 'walk', png('walk'), cookie)).status).toBe(201);
  });

  it('drops rows of looks nobody wears, once they are old', async () => {
    db.raw
      .prepare(`INSERT INTO tv_sprites (look_hash, slug, seat_png, walk_png, created_at, uploaded_by) VALUES (?, 'gone', x'00', x'00', ?, 'p')`)
      .run('00000000000001', '2026-10-01T00:00:00.000Z');
    db.raw
      .prepare(`INSERT INTO tv_sprites (look_hash, slug, seat_png, walk_png, created_at, uploaded_by) VALUES (?, 'new', x'00', x'00', ?, 'p')`)
      .run('00000000000002', '2026-12-09T00:00:00.000Z');
    expect((await put(hash, 'seat', png('seat'), cookie)).status).toBe(201);
    const left = db.raw.prepare('SELECT look_hash FROM tv_sprites ORDER BY look_hash').all() as Array<{ look_hash: string }>;
    expect(left.map((row) => row.look_hash)).toEqual(['00000000000002', hash].sort());
  });
});

describe('GET /api/tv/sprite/:hash/:kind', () => {
  it('serves a stored atlas as an immutable PNG and answers a repeat with 304', async () => {
    const look = francescoLook();
    saveLook(look);
    const hash = bakeHash(look);
    const cookie = await join('Francesco');
    const bytes = png('seat');
    await put(hash, 'seat', bytes, cookie);

    const response = await call(`/api/tv/sprite/${hash}/seat`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    const etag = response.headers.get('etag')!;
    const again = await call(`/api/tv/sprite/${hash}/seat`, { headers: { 'if-none-match': etag } });
    expect(again.status).toBe(304);
  });

  it('is 404 for a sprite that is not there (the other atlas, a bad hash, a bad kind)', async () => {
    const look = francescoLook();
    saveLook(look);
    const hash = bakeHash(look);
    await put(hash, 'seat', png('seat'), await join('Francesco'));
    expect((await call(`/api/tv/sprite/${hash}/walk`)).status).toBe(404);
    expect((await call('/api/tv/sprite/zzz/seat')).status).toBe(404);
    expect((await call(`/api/tv/sprite/${hash}/idle`)).status).toBe(404);
  });
});

describe('GET /api/tv/pi with baked sprites', () => {
  async function fetchPi(): Promise<{ roster: Array<{ name: string; sprite: string; skin?: string; bake?: string }> }> {
    const response = await call('/api/tv/pi', { cookie: await pairedDisplay() });
    expect(response.status).toBe(200);
    return (await response.json()) as never;
  }

  beforeEach(() => {
    saveLook(francescoLook());
    // Francesco is one of the fixed-seat owners the migrations seed: he is on today's roster without a booking.
  });

  it('has no bake until both atlases are stored, and keeps the repaint meanwhile', async () => {
    const hash = bakeHash(francescoLook());
    const before = (await fetchPi()).roster.find((entry) => entry.name === 'Francesco')!;
    expect(before.bake).toBeUndefined();
    expect(before.skin).toMatch(/^guest~/);

    const cookie = await join('Francesco');
    await put(hash, 'seat', png('seat'), cookie);
    expect((await fetchPi()).roster.find((entry) => entry.name === 'Francesco')!.bake).toBeUndefined();

    await put(hash, 'walk', png('walk'), cookie);
    const after = (await fetchPi()).roster.find((entry) => entry.name === 'Francesco')!;
    expect(after.bake).toBe(hash);
    // The fallbacks stay in the payload for a screen that cannot load the sprite.
    expect(after.sprite).toBe('guest');
    expect(after.skin).toMatch(/^guest~/);
  });

  it('gives a person whose look the art already is no bake, whatever is stored', async () => {
    const lorenzo = (await fetchPi()).roster.find((entry) => entry.name === 'Lorenzo')!;
    expect(lorenzo).toMatchObject({ sprite: 'lorenzo' });
    expect(lorenzo.bake).toBeUndefined();
  });

  it('still answers when the table is missing (the migration is not applied yet)', async () => {
    db.raw.exec('DROP TABLE tv_sprites');
    const body = await fetchPi();
    expect(body.roster.find((entry) => entry.name === 'Francesco')!.bake).toBeUndefined();
  });
});
