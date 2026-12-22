/**
 * Baked sprites for the office screen (/tv2d). The screen has no WebGL, so a person whose look the pre-rendered
 * art does not have is drawn from a sprite that a browser WITH WebGL baked from the look the site shows
 * (src/lib/tvbake). This file is the Worker side: a small store keyed by a hash of the look.
 *
 *   GET /api/tv/sprites/missing         the looks this caller may draw that have no complete sprite yet
 *   GET /api/tv/sprite/:hash/:kind      the PNG (seat | walk); public, cached for a year (a hash never changes)
 *   PUT /api/tv/sprite/:hash/:kind      upload one atlas; the person who wears the look, or the admin
 *
 * An upload must be a real 8-bit RGBA PNG of exactly the size of its atlas (src/lib/tvbake/png.ts) for a hash that
 * belongs to a look some roster person has right now (the defaults with the saved looks laid over them, minus the
 * looks the pre-rendered art already is). Nobody can store a picture under a hash of their choosing, and the hash must
 * be the look the uploader wears right now (people in the same look share one sprite, so any of them may draw it); the admin may
 * draw anybody's. A column is written once: the first upload wins. A person may start about a dozen new rows an hour.
 *
 * The table is migrations/0010_tv_sprites.sql; without it every route here answers as if nothing were baked.
 */
import type { Context, Hono } from 'hono';
import type { Bindings, D1Database } from './env';
import { ACTOR_ADMIN, isVisitorRow, nowIso, type PersonRow } from './db';
import { slugForPerson } from './looks';
import { LOOKS_DEFAULTS } from './looks-data';
import { PI_SPRITES } from './tv-pi';
import { WALKERS_ONLY } from './tv-skin';
import { renderHash } from '../src/lib/characters/hash';
import { GUEST_SLUG, NEW_CHARACTER_SLUG, rosterFromLooks } from '../src/lib/characters/roster';
import type { Look } from '../src/lib/characters/types';
import { BAKE_HASH_PATTERN, BAKE_VERSION, MAX_PNG_BYTES, bakeHash, isBakeKind, type BakeKind } from '../src/lib/tvbake/geometry';
import { checkBakePng } from '../src/lib/tvbake/png';

type AppContext = Context<{ Bindings: Bindings }>;

/** New sprite rows one person may start per hour. */
export const SPRITE_ROWS_PER_HOUR = 12;
/** A row whose look nobody wears any more is dropped after this long (a person may switch back meanwhile). */
const STALE_DAYS = 30;
/** Pruning binds every current hash; skip it for an unusually large roster. */
const PRUNE_MAX_HASHES = 80;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface SpriteDeps {
  /** The signed-in person of the request (device cookie), or null. */
  currentPerson: (c: AppContext) => Promise<PersonRow | null>;
  isAdmin: (c: AppContext) => Promise<boolean>;
  /** Repo defaults by slug; the real ones unless a test passes its own. */
  defaults?: Readonly<Record<string, Look>>;
}

/** A saved look from its stored JSON, or null for anything that is not an object. */
export function parseSavedLook(json: string): Look | null {
  try {
    const value: unknown = JSON.parse(json);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const look = value as Partial<Look>;
    // The shape the art reads; the looks API validated the rest when it was saved.
    return typeof look.id === 'string' && look.body && look.face && look.wear && typeof look.wear === 'object'
      ? (look as Look)
      : null;
  } catch {
    return null;
  }
}

/** What the site shows: the repo defaults with the saved looks laid over them (src/lib/characters/store.ts). */
export async function loadEffectiveLooks(
  db: D1Database,
  defaults: Readonly<Record<string, Look>> = LOOKS_DEFAULTS
): Promise<Record<string, Look>> {
  const effective: Record<string, Look> = { ...defaults };
  try {
    const rows = await db.prepare('SELECT slug, look_json FROM character_looks').all<{ slug: string; look_json: string }>();
    for (const row of rows.results ?? []) {
      const look = parseSavedLook(row.look_json);
      if (look) effective[row.slug] = look;
    }
  } catch {
    // Older database without the looks table: nobody has a saved look.
  }
  return effective;
}

/**
 * The looks that need a baked sprite, by hash: every person's current look except the new-person template, the
 * guest, the two visitors and the looks the pre-rendered art already is.
 */
export function bakeCandidates(
  effective: Readonly<Record<string, Look>>,
  defaults: Readonly<Record<string, Look>> = LOOKS_DEFAULTS
): Map<string, string> {
  const art = new Set<string>();
  for (const key of PI_SPRITES) {
    if (Object.prototype.hasOwnProperty.call(defaults, key)) art.add(renderHash(defaults[key]));
  }
  const out = new Map<string, string>();
  for (const [slug, look] of Object.entries(effective)) {
    if (slug === GUEST_SLUG || slug === NEW_CHARACTER_SLUG || WALKERS_ONLY.has(slug)) continue;
    if (art.has(renderHash(look))) continue;
    const hash = bakeHash(look);
    if (!out.has(hash)) out.set(hash, slug);
  }
  return out;
}

/** Hashes that have both atlases; empty when the table is not there. */
export async function bakedHashes(db: D1Database): Promise<Set<string>> {
  try {
    const rows = await db
      .prepare('SELECT look_hash FROM tv_sprites WHERE seat_png IS NOT NULL AND walk_png IS NOT NULL')
      .all<{ look_hash: string }>();
    return new Set((rows.results ?? []).map((row) => row.look_hash));
  } catch {
    return new Set();
  }
}

/** A BLOB column as bytes, whatever shape the driver gives (ArrayBuffer, typed array, or a list of numbers). */
function blobBytes(value: unknown): Uint8Array | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  return null;
}

function column(kind: BakeKind): 'seat_png' | 'walk_png' {
  return kind === 'seat' ? 'seat_png' : 'walk_png';
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function readBounded(c: AppContext, limit: number): Promise<Uint8Array | null> {
  const declared = Number(c.req.header('content-length') ?? '');
  if (Number.isFinite(declared) && declared > limit) return null;
  const buffer = await c.req.arrayBuffer();
  return buffer.byteLength > limit ? null : new Uint8Array(buffer);
}

const REASON_STATUS: Record<string, 400 | 413> = {
  too_large: 413,
  not_png: 400,
  wrong_size: 400,
  wrong_format: 400,
  bad_pixels: 400
};

export function registerTvSprites(app: Hono<{ Bindings: Bindings }>, deps: SpriteDeps): void {
  const defaults = deps.defaults ?? LOOKS_DEFAULTS;
  const roster = rosterFromLooks(defaults);

  /** Whose sprites this caller may draw: their own look's hash, every one for the admin, none for anybody else. */
  async function painter(c: AppContext): Promise<{ id: string; may: (hash: string, effective: Record<string, Look>) => boolean } | null> {
    const person = await deps.currentPerson(c);
    if (await deps.isAdmin(c)) return { id: person?.id ?? ACTOR_ADMIN, may: () => true };
    if (!person || isVisitorRow(person)) return null;
    const slug = slugForPerson(roster, person);
    return {
      id: person.id,
      may: (hash, effective) => Object.prototype.hasOwnProperty.call(effective, slug) && bakeHash(effective[slug]) === hash
    };
  }

  app.get('/api/tv/sprites/missing', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    // Only what this caller could upload is listed.
    const who = await painter(c);
    if (!who) return c.json({ v: BAKE_VERSION, missing: [] });
    const effective = await loadEffectiveLooks(c.env.DB, defaults);
    const have = await bakedHashes(c.env.DB);
    const missing = [...bakeCandidates(effective, defaults)]
      .filter(([hash]) => !have.has(hash) && who.may(hash, effective))
      .map(([hash, slug]) => ({ hash, slug }));
    return c.json({ v: BAKE_VERSION, missing });
  });

  app.get('/api/tv/sprite/:hash/:kind', async (c) => {
    const hash = c.req.param('hash');
    const kind = c.req.param('kind');
    if (!BAKE_HASH_PATTERN.test(hash) || !isBakeKind(kind)) return c.json({ error: 'not_found' }, 404);
    const tag = `"${hash}-${kind}"`;
    if (c.req.header('if-none-match') === tag) return new Response(null, { status: 304, headers: { ETag: tag } });
    let bytes: Uint8Array | null = null;
    try {
      const row = await c.env.DB.prepare(`SELECT ${column(kind)} AS png FROM tv_sprites WHERE look_hash = ?`)
        .bind(hash)
        .first<{ png: unknown }>();
      bytes = blobBytes(row?.png);
    } catch {
      bytes = null;
    }
    if (!bytes) return c.json({ error: 'not_found' }, 404);
    // A hash names these bytes for good: cache them for a year.
    return new Response(toArrayBuffer(bytes), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: tag
      }
    });
  });

  app.put('/api/tv/sprite/:hash/:kind', async (c) => {
    c.header('Cache-Control', 'no-store');
    const who = await painter(c);
    if (!who) {
      return c.json({ error: 'sign_in_required', message: 'Sign in to upload a sprite.' }, 401);
    }
    const hash = c.req.param('hash');
    const kind = c.req.param('kind');
    if (!BAKE_HASH_PATTERN.test(hash) || !isBakeKind(kind)) {
      return c.json({ error: 'bad_request', message: 'Unknown sprite.' }, 400);
    }
    if ((c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase() !== 'image/png') {
      return c.json({ error: 'not_png', message: 'Send the sprite as image/png.' }, 415);
    }
    const bytes = await readBounded(c, MAX_PNG_BYTES[kind]);
    if (!bytes) return c.json({ error: 'too_large', message: 'The sprite is too large.' }, 413);
    const check = await checkBakePng(bytes, kind);
    if (!check.ok) {
      return c.json({ error: check.reason, message: 'That is not a sprite of the right kind.' }, REASON_STATUS[check.reason] ?? 400);
    }

    const db = c.env.DB;
    const effective = await loadEffectiveLooks(db, defaults);
    const candidates = bakeCandidates(effective, defaults);
    const slug = candidates.get(hash);
    if (slug === undefined) {
      return c.json({ error: 'unknown_look', message: 'No current look has this hash.' }, 404);
    }
    if (!who.may(hash, effective)) {
      return c.json({ error: 'not_your_look', message: 'You can only draw your own look.' }, 403);
    }

    try {
      const existing = await db
        .prepare('SELECT seat_png IS NOT NULL AS has_seat, walk_png IS NOT NULL AS has_walk FROM tv_sprites WHERE look_hash = ?')
        .bind(hash)
        .first<{ has_seat: number; has_walk: number }>();
      const now = new Date();
      if (!existing) {
        const since = new Date(now.getTime() - HOUR_MS).toISOString();
        const recent = await db
          .prepare('SELECT COUNT(*) AS n FROM tv_sprites WHERE uploaded_by = ? AND created_at >= ?')
          .bind(who.id, since)
          .first<{ n: number }>();
        if (Number(recent?.n ?? 0) >= SPRITE_ROWS_PER_HOUR) {
          return c.json({ error: 'rate_limited', message: 'Too many sprites just now. Try again later.' }, 429);
        }
      } else if (kind === 'seat' ? existing.has_seat : existing.has_walk) {
        // First upload wins.
        return c.json({ error: 'exists', message: 'This sprite is already stored.' }, 409);
      }
      const buffer = toArrayBuffer(bytes);
      const seat = kind === 'seat' ? buffer : null;
      const walk = kind === 'walk' ? buffer : null;
      await db
        .prepare(
          `INSERT INTO tv_sprites (look_hash, slug, seat_png, walk_png, created_at, uploaded_by)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(look_hash) DO UPDATE SET
             seat_png = COALESCE(tv_sprites.seat_png, excluded.seat_png),
             walk_png = COALESCE(tv_sprites.walk_png, excluded.walk_png)`
        )
        .bind(hash, slug, seat, walk, nowIso(), who.id)
        .run();
      const complete = existing ? (kind === 'seat' ? Boolean(existing.has_walk) : Boolean(existing.has_seat)) : false;
      // Housekeeping: rows of looks nobody wears, long gone.
      if (candidates.size <= PRUNE_MAX_HASHES) {
        const marks = [...candidates.keys()].map(() => '?').join(',');
        const stale = new Date(now.getTime() - STALE_DAYS * DAY_MS).toISOString();
        await db
          .prepare(`DELETE FROM tv_sprites WHERE created_at < ? AND look_hash NOT IN (${marks || "''"})`)
          .bind(stale, ...candidates.keys())
          .run();
      }
      return c.json({ ok: true, hash, kind, complete }, 201);
    } catch {
      // Older database without the table.
      return c.json({ error: 'unavailable', message: 'Sprites cannot be stored right now.' }, 500);
    }
  });
}
