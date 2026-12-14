/**
 * Character looks API (spec 8). A look is a small JSON document that picks parts and colours; this
 * module stores the saved overrides of the repo defaults in D1 and serves them.
 *
 * Routes (all JSON, errors use the shape of the rest of the Worker: `{ error, message, ... }`):
 *   GET    /api/looks                          every override, ETag from the global rev (304 supported)
 *   GET    /api/me/look                        my slug, my override, the repo default, stale flag, my rev
 *   PUT    /api/me/look                        save my look (needs `If-Match: <rev from GET /api/me/look>`)
 *   DELETE /api/me/look                        drop my override (back to the repo default)
 *   GET    /api/admin/looks                    overrides with metadata (admin)
 *   GET    /api/admin/looks/:slug/history      last saves and resets of one slug (admin)
 *   PUT    /api/admin/looks/:slug              save anyone's look (admin)
 *   DELETE /api/admin/looks/:slug              reset to the repo default (admin)
 *   POST   /api/admin/looks/:slug/restore/:id  put a history row back (admin)
 *
 * Rules that matter:
 *  - The slug of a person is derived on the server (`slugForPerson`), never read from a body. The
 *    body's `id` is overwritten with it; for the person's own saves `name` is too.
 *  - Every look goes through `validateLook` against the slim part index, so part ids resolve only
 *    through the index and nothing in a look is ever treated as a path or as code.
 *  - Two counters: `rev` per slug (optimistic concurrency, `If-Match`) and the global `looksRev`
 *    (the highest history id, which grows on every save and reset, so it is a safe ETag).
 *  - The history keeps the newest 10 rows per slug plus every row younger than an hour, because the
 *    rate limit (30 saves per hour per person) is counted from those rows.
 */

import type { Context, Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { canonicalJson, lookHash } from '../src/lib/characters/hash';
import { migrateLook } from '../src/lib/characters/migrate';
import {
  GUEST_SLUG,
  NEW_CHARACTER_SLUG,
  compactName,
  rosterFromLooks,
  type Roster
} from '../src/lib/characters/roster';
import { ID_PATTERN, type Look, type SlimIndex, type ValidationIssue } from '../src/lib/characters/types';
import { own } from '../src/lib/characters/util';
import { firstIssueMessage, validateLook } from '../src/lib/characters/validate';
import {
  ACTOR_ADMIN,
  WHEN_PREVIOUS_CHANGED,
  deviceHint,
  eventStatement,
  nowIso,
  type EventInput,
  type PersonRow
} from './db';
import { lookDiff } from './look-diff';
import type { Bindings, D1PreparedStatement } from './env';

type AppContext = Context<{ Bindings: Bindings }>;

export interface LooksDeps {
  /** The signed-in person of the request (device cookie), or null. */
  currentPerson: (c: AppContext) => Promise<PersonRow | null>;
  /** True when the request carries the admin cookie. */
  isAdmin: (c: AppContext) => Promise<boolean>;
  /** parts/index.slim.json, imported at build time (see worker/looks-data.ts). */
  index: SlimIndex;
  /** Repo defaults by slug, from public/room3d/habbo/characters.json. */
  defaults: Readonly<Record<string, Look>>;
}

/** Saves and resets one person may make per hour. */
export const LOOKS_PER_HOUR = 30;
/** History rows kept per slug (younger rows are kept too, for the rate limit). */
export const HISTORY_KEEP = 10;
/** Largest request body read, far above the 4096 byte look cap. */
export const MAX_BODY_BYTES = 16 * 1024;

const HOUR_MS = 60 * 60 * 1000;

interface LookRow {
  slug: string;
  look_json: string;
  schema_version: number;
  rev: number;
  base_hash: string | null;
  updated_at: string;
  updated_by: string;
}

interface HistoryRow {
  id: number;
  slug: string;
  look_json: string;
  saved_at: string;
  saved_by: string;
}

/**
 * Roster slug of a person. Same name matching as the client (roster.ts): a name or alias of the
 * active set gives that slug. Someone not in the roster gets their own slug from the name, so
 * saving a look never touches the guest look; a name that compacts to nothing (or to `guest`)
 * falls back to the person id.
 */
export function slugForPerson(roster: Roster, person: Pick<PersonRow, 'id' | 'name'>): string {
  const compact = compactName(person.name);
  const mapped = roster.bySlugOrAlias.get(compact);
  if (mapped !== undefined && mapped !== GUEST_SLUG) {
    return mapped;
  }
  const fromName = compact.slice(0, 41);
  if (fromName.length > 0 && fromName !== GUEST_SLUG && ID_PATTERN.test(fromName)) {
    return fromName;
  }
  const fromId = `p-${person.id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.replace(/-+$/, '').slice(0, 41);
  return fromId.replace(/-+$/, '');
}

function err(
  c: AppContext,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  extra: Record<string, unknown> = {}
) {
  return c.json({ error: code, message, ...extra }, status);
}

function parseStored(json: string): Look | null {
  try {
    const value: unknown = JSON.parse(json);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Look) : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ new people (T20)

/** `updated_by` of a look the server wrote on its own: the suit look of a new person. */
export const NEW_CHARACTER_WRITER = 'system:new-character';

export interface NewLookDeps {
  index: SlimIndex;
  /** Repo defaults by slug, with `default-new` (characters/default-new.json) among them. */
  defaults: Readonly<Record<string, Look>>;
}

/** The slug and look a new person starts with, or null when the repo has no `default-new` or it does not validate. */
function newCharacterLook(deps: NewLookDeps, person: Pick<PersonRow, 'id' | 'name'>): { slug: string; look: Look } | null {
  const template = own(deps.defaults, NEW_CHARACTER_SLUG);
  if (!template) return null;
  const slug = slugForPerson(rosterFromLooks(deps.defaults), person);
  // A roster person (Matteo, Francesco) keeps the repo default of their slug.
  if (own(deps.defaults, slug)) return null;
  const { $schema: _schema, ...stored } = template as Look & { $schema?: string };
  let result = validateLook({ ...stored, id: slug, name: person.name }, deps.index, { source: 'stored' });
  if (!result.ok) {
    // A sign-in name the look format does not allow ("Marco 🙂"): fall back to the slug.
    result = validateLook({ ...stored, id: slug, name: slug }, deps.index, { source: 'stored' });
  }
  return result.ok ? { slug, look: result.look } : null;
}

/**
 * Statements that save the new-character look (`default-new`) as a person's own saved look, rev 1,
 * with a history row. `INSERT ... WHERE NOT EXISTS`, so a person who already has a saved look for
 * their slug keeps it and running this twice writes nothing the second time. Null when the person
 * has no use for it (a roster person, no `default-new`, or a look that does not validate).
 */
export function newCharacterLookStatements(
  db: Bindings['DB'],
  deps: NewLookDeps,
  person: Pick<PersonRow, 'id' | 'name'>
): D1PreparedStatement[] | null {
  const made = newCharacterLook(deps, person);
  if (!made) return null;
  const json = canonicalJson(made.look);
  const at = nowIso();
  return [
    db
      .prepare(
        `INSERT INTO character_looks (slug, look_json, schema_version, rev, base_hash, updated_at, updated_by)
         SELECT ?1, ?2, ?3, 1, NULL, ?4, ?5
          WHERE NOT EXISTS (SELECT 1 FROM character_looks WHERE slug = ?1)`
      )
      .bind(made.slug, json, made.look.version, at, NEW_CHARACTER_WRITER),
    db
      .prepare(
        `INSERT INTO character_look_history (slug, look_json, saved_at, saved_by)
         SELECT slug, look_json, updated_at, updated_by FROM character_looks
          WHERE slug = ?1 AND rev = 1 AND updated_at = ?2 AND updated_by = ?3 AND look_json = ?4`
      )
      .bind(made.slug, at, NEW_CHARACTER_WRITER, json)
  ];
}

/** The history row for a look written by the backfill: the app did it, for this person. */
function backfillEvent(db: Bindings['DB'], person: Pick<PersonRow, 'id' | 'name'>, slug: string): D1PreparedStatement {
  return eventStatement(
    db,
    {
      personId: person.id,
      actor: 'system',
      personName: person.name,
      action: 'look_seeded',
      detail: { slug, reason: 'backfill', after: { rev: 1 } }
    },
    // The look and its history row were just written, or the backfill found a look and wrote nothing.
    WHEN_PREVIOUS_CHANGED
  );
}

/** Marker of a character made before T20 (migration 0006): `people.default_look`. */
const LEGACY_DEFAULT_LOOK_MARKER = 'berlusconi';

/**
 * Backfill for people made before T20: everybody with the `default_look = 'berlusconi'` marker and
 * no saved look gets the `default-new` look written as their saved look. Idempotent and cheap: it
 * reads the marked people and the slugs that already have a row, and writes only for the missing
 * ones, so a second run (or a second isolate) changes nothing. The marker column is left alone, so
 * rolling the app back still finds it. Returns how many looks it wrote.
 */
export async function backfillNewCharacterLooks(db: Bindings['DB'], deps: NewLookDeps): Promise<number> {
  let marked: Array<Pick<PersonRow, 'id' | 'name'>>;
  let have: Set<string>;
  try {
    const people = await db
      .prepare('SELECT id, name FROM people WHERE default_look = ? AND visitor = 0 ORDER BY created_at, id')
      .bind(LEGACY_DEFAULT_LOOK_MARKER)
      .all<Pick<PersonRow, 'id' | 'name'>>();
    marked = people.results;
    if (marked.length === 0) return 0;
    const rows = await db.prepare('SELECT slug FROM character_looks').all<{ slug: string }>();
    have = new Set(rows.results.map((row) => row.slug));
  } catch {
    // Migration 0004 or 0006 not applied: nothing to backfill, nothing to break.
    return 0;
  }
  const roster = rosterFromLooks(deps.defaults);
  let written = 0;
  for (const person of marked) {
    if (have.has(slugForPerson(roster, person))) continue;
    const statements = newCharacterLookStatements(db, deps, person);
    if (!statements) continue;
    await db.batch([...statements, backfillEvent(db, person, slugForPerson(roster, person))]);
    have.add(slugForPerson(roster, person));
    written += 1;
  }
  return written;
}

/** `5`, `"5"` and `W/"5"` all mean revision 5. Anything else is null. */
export function parseIfMatch(header: string | undefined): number | null {
  if (header === undefined) return null;
  const text = header.trim().replace(/^W\//, '').replace(/^"(.*)"$/, '$1');
  return /^\d{1,9}$/.test(text) ? Number.parseInt(text, 10) : null;
}

/** True when an If-None-Match header lists the ETag (or `*`). */
export function etagMatches(header: string | undefined, etag: string): boolean {
  if (!header) return false;
  return header
    .split(',')
    .map((part) => part.trim().replace(/^W\//, ''))
    .some((part) => part === '*' || part === etag);
}

async function readLookBody(c: AppContext): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const text = await c.req.text();
  if (text.length > MAX_BODY_BYTES) {
    return { ok: false, response: err(c, 400, 'invalid_look', 'This look is far too large.', { errors: [] }) };
  }
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: err(c, 400, 'invalid_json', 'The request body is not valid JSON.') };
  }
}

/** CUSTOM-E4 (6/22): the global looks revision (highest history id), read by the week payload so clients refetch /api/looks only when it moved. */
export async function currentLooksRev(db: Bindings['DB']): Promise<number> {
  try {
    const row = await db
      .prepare('SELECT COALESCE(MAX(id), 0) AS rev FROM character_look_history')
      .first<{ rev: number }>();
    return row?.rev ?? 0;
  } catch {
    // Migration 0004 not applied yet: the week must keep loading, the room just sees no changes.
    return 0;
  }
}

export function registerLooks(app: Hono<{ Bindings: Bindings }>, deps: LooksDeps): void {
  const { index, defaults } = deps;
  const roster = rosterFromLooks(defaults);

  const defaultFor = (slug: string): Look | undefined => own(defaults, slug);

  // T20: people made before the new-character look existed get it on first read of the looks. Once per
  // isolate (the work is idempotent), never in the way of the read itself.
  let backfilled = false;
  async function backfillOnce(db: Bindings['DB']): Promise<void> {
    if (backfilled) return;
    try {
      await backfillNewCharacterLooks(db, { index, defaults });
      backfilled = true;
    } catch {
      // Try again on the next read; the looks API itself must not fail because of it.
    }
  }
  const baseHashFor = (slug: string): string | null => {
    const found = defaultFor(slug);
    return found ? lookHash(found) : null;
  };

  /** Migrate, force the server-owned fields, validate. */
  function prepare(raw: unknown, slug: string, name: string | null) {
    const migrated = migrateLook(raw);
    if (!migrated.ok) {
      const issue: ValidationIssue = { path: 'version', code: 'bad-version', message: migrated.error };
      return { ok: false as const, errors: [issue] };
    }
    const withId = { ...migrated.raw, id: slug };
    let result = validateLook(name === null ? withId : { ...withId, name }, index, { source: 'stored' });
    if (!result.ok && name !== null && result.errors.some((issue) => issue.path === 'name')) {
      // A sign-in name the look format does not allow ("Marco 🙂"): fall back to the slug.
      result = validateLook({ ...withId, name: slug }, index, { source: 'stored' });
    }
    return result;
  }

  async function looksRev(db: Bindings['DB']): Promise<number> {
    const row = await db
      .prepare('SELECT COALESCE(MAX(id), 0) AS rev FROM character_look_history')
      .first<{ rev: number }>();
    return row?.rev ?? 0;
  }

  async function rowFor(db: Bindings['DB'], slug: string): Promise<LookRow | null> {
    return db
      .prepare(
        `SELECT slug, look_json, schema_version, rev, base_hash, updated_at, updated_by
           FROM character_looks WHERE slug = ?`
      )
      .bind(slug)
      .first<LookRow>();
  }

  function staleOf(row: LookRow | null): boolean {
    if (!row || row.base_hash === null) return false;
    const current = baseHashFor(row.slug);
    return current !== null && current !== row.base_hash;
  }

  /** Statements that drop history older than the keep rule for one slug. */
  function pruneStatement(db: Bindings['DB'], slug: string) {
    const cutoff = new Date(Date.now() - HOUR_MS).toISOString();
    return db
      .prepare(
        `DELETE FROM character_look_history
          WHERE slug = ?1 AND saved_at < ?2
            AND id NOT IN (SELECT id FROM character_look_history WHERE slug = ?1 ORDER BY id DESC LIMIT ?3)`
      )
      .bind(slug, cutoff, HISTORY_KEEP);
  }

  /** Top-level look fields that differ between the stored look and the new one (for the history log). */
  function changedFields(oldJson: string | null, next: Look): string[] {
    let before: Record<string, unknown> = {};
    if (oldJson !== null) {
      try {
        const parsed: unknown = JSON.parse(oldJson);
        if (parsed !== null && typeof parsed === 'object') before = parsed as Record<string, unknown>;
      } catch {
        before = {};
      }
    }
    const after = JSON.parse(canonicalJson(next)) as Record<string, unknown>;
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      .sort();
  }

  /** What the history log needs from a route: the event base and any extra detail. */
  interface LookLog {
    event: Omit<EventInput, 'detail'>;
    extra?: Record<string, unknown>;
  }

  function personLog(c: AppContext, person: PersonRow, action: string): LookLog {
    return {
      event: {
        personId: person.id,
        actor: person.id,
        personName: person.name,
        action,
        device: deviceHint(c.req.header('user-agent'))
      }
    };
  }

  function adminLog(c: AppContext, action: string, extra?: Record<string, unknown>): LookLog {
    return {
      event: {
        personId: null,
        actor: ACTOR_ADMIN,
        action,
        device: deviceHint(c.req.header('user-agent'))
      },
      extra
    };
  }

  /**
   * Write a look if the stored rev still equals `expectedRev` (0 = no override yet). The compare and
   * the write are one SQL statement, so two devices racing cannot both win. The history log row is in
   * the same batch and only counts if the write went through. Returns the new rev, or null when the
   * rev did not match.
   */
  async function writeLook(
    db: Bindings['DB'],
    slug: string,
    look: Look,
    expectedRev: number,
    by: string,
    log: LookLog
  ): Promise<number | null> {
    const json = canonicalJson(look);
    const at = nowIso();
    const next = expectedRev + 1;
    const old = await rowFor(db, slug);
    const results = (await db.batch([
      db
        .prepare(
          `INSERT INTO character_looks (slug, look_json, schema_version, rev, base_hash, updated_at, updated_by)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
            WHERE COALESCE((SELECT rev FROM character_looks WHERE slug = ?1), 0) = ?8
           ON CONFLICT(slug) DO UPDATE SET
             look_json = excluded.look_json, schema_version = excluded.schema_version,
             rev = excluded.rev, base_hash = excluded.base_hash,
             updated_at = excluded.updated_at, updated_by = excluded.updated_by`
        )
        .bind(slug, json, look.version, next, baseHashFor(slug), at, by, expectedRev),
      db
        .prepare(
          `INSERT INTO character_look_history (slug, look_json, saved_at, saved_by)
           SELECT slug, look_json, updated_at, updated_by FROM character_looks
            WHERE slug = ?1 AND rev = ?2 AND updated_at = ?3 AND updated_by = ?4 AND look_json = ?5`
        )
        .bind(slug, next, at, by, json),
      eventStatement(
        db,
        {
          ...log.event,
          detail: {
            slug,
            before: { rev: expectedRev },
            after: { rev: next },
            changed: changedFields(old?.look_json ?? null, look),
            diff: lookDiff(old?.look_json ?? defaultFor(slug) ?? null, JSON.parse(canonicalJson(look))),
            ...log.extra
          }
        },
        {
          sql: 'EXISTS (SELECT 1 FROM character_looks WHERE slug = ? AND rev = ? AND updated_at = ? AND updated_by = ?)',
          params: [slug, next, at, by]
        }
      ),
      pruneStatement(db, slug)
    ])) as { meta?: { changes?: number } }[];
    return (results[0]?.meta?.changes ?? 0) > 0 ? next : null;
  }

  /** Remove an override, keeping the removed look in the history (and one row in the history log). */
  async function resetLook(db: Bindings['DB'], slug: string, by: string, log: LookLog): Promise<void> {
    const old = await rowFor(db, slug);
    await db.batch([
      db
        .prepare(
          `INSERT INTO character_look_history (slug, look_json, saved_at, saved_by)
           SELECT slug, look_json, ?2, ?3 FROM character_looks WHERE slug = ?1`
        )
        .bind(slug, nowIso(), `${by}:reset`),
      eventStatement(
        db,
        {
          ...log.event,
          detail: { slug, before: { rev: old?.rev ?? null }, after: { rev: 0 }, ...log.extra }
        },
        { sql: 'EXISTS (SELECT 1 FROM character_looks WHERE slug = ?)', params: [slug] }
      ),
      db.prepare('DELETE FROM character_looks WHERE slug = ?').bind(slug),
      pruneStatement(db, slug)
    ]);
  }

  async function personSavesLastHour(db: Bindings['DB'], personId: string): Promise<number> {
    const since = new Date(Date.now() - HOUR_MS).toISOString();
    const by = `person:${personId}`;
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM character_look_history
          WHERE saved_by IN (?1, ?2) AND saved_at >= ?3`
      )
      .bind(by, `${by}:reset`, since)
      .first<{ n: number }>();
    return row?.n ?? 0;
  }

  function lookView(row: LookRow) {
    return {
      slug: row.slug,
      look: parseStored(row.look_json),
      rev: row.rev,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by,
      stale: staleOf(row)
    };
  }

  // ---------------------------------------------------------------- reads

  app.get('/api/looks', async (c) => {
    if (!(await deps.currentPerson(c)) && !(await deps.isAdmin(c))) {
      return err(c, 401, 'sign_in', 'Sign in to continue.');
    }
    const db = c.env.DB;
    await backfillOnce(db);
    const rev = await looksRev(db);
    const etag = `"looks-${rev}"`;
    c.header('ETag', etag);
    c.header('Cache-Control', 'no-cache');
    if (etagMatches(c.req.header('If-None-Match'), etag)) {
      return c.body(null, 304);
    }
    const rows = await db
      .prepare('SELECT slug, look_json FROM character_looks ORDER BY slug')
      .all<Pick<LookRow, 'slug' | 'look_json'>>();
    const looks: Record<string, Look> = {};
    for (const row of rows.results) {
      const look = parseStored(row.look_json);
      if (look) looks[row.slug] = look;
    }
    return c.json({ rev, looks });
  });

  app.get('/api/me/look', async (c) => {
    const person = await deps.currentPerson(c);
    if (!person) return err(c, 401, 'sign_in', 'Sign in to continue.');
    const slug = slugForPerson(roster, person);
    await backfillOnce(c.env.DB);
    const row = await rowFor(c.env.DB, slug);
    c.header('Cache-Control', 'no-store');
    return c.json({
      slug,
      override: row ? parseStored(row.look_json) : null,
      default: defaultFor(slug) ?? null,
      stale: staleOf(row),
      rev: row?.rev ?? 0
    });
  });

  // ---------------------------------------------------------------- own look

  app.put('/api/me/look', async (c) => {
    const person = await deps.currentPerson(c);
    if (!person) return err(c, 401, 'sign_in', 'Sign in to continue.');

    const header = c.req.header('If-Match');
    if (header === undefined) {
      return err(c, 428, 'precondition_required', 'Send the revision you are replacing as If-Match (0 when you have no saved look).');
    }
    const expected = parseIfMatch(header);
    if (expected === null) {
      return err(c, 400, 'invalid_if_match', 'If-Match must be a revision number.');
    }

    const body = await readLookBody(c);
    if (!body.ok) return body.response;

    const slug = slugForPerson(roster, person);
    const prepared = prepare(body.value, slug, person.name);
    if (!prepared.ok) {
      return err(c, 400, 'invalid_look', firstIssueMessage(prepared) ?? 'This look is not valid.', {
        errors: prepared.errors
      });
    }

    const db = c.env.DB;
    if ((await personSavesLastHour(db, person.id)) >= LOOKS_PER_HOUR) {
      return err(c, 429, 'rate_limited', `You can save at most ${LOOKS_PER_HOUR} times per hour. Try again later.`);
    }

    const rev = await writeLook(db, slug, prepared.look, expected, `person:${person.id}`, personLog(c, person, 'look_saved'));
    if (rev === null) {
      const current = await rowFor(db, slug);
      return err(c, 409, 'conflict', 'Your look was changed somewhere else. Reload it before saving.', {
        rev: current?.rev ?? 0,
        look: current ? parseStored(current.look_json) : null
      });
    }
    return c.json({ slug, look: prepared.look, rev, looksRev: await looksRev(db) });
  });

  app.delete('/api/me/look', async (c) => {
    const person = await deps.currentPerson(c);
    if (!person) return err(c, 401, 'sign_in', 'Sign in to continue.');

    const db = c.env.DB;
    const slug = slugForPerson(roster, person);
    if (!(await rowFor(db, slug))) {
      return err(c, 404, 'no_override', 'You have no saved look; the repo default is already in use.');
    }
    if ((await personSavesLastHour(db, person.id)) >= LOOKS_PER_HOUR) {
      return err(c, 429, 'rate_limited', `You can save at most ${LOOKS_PER_HOUR} times per hour. Try again later.`);
    }
    await resetLook(db, slug, `person:${person.id}`, personLog(c, person, 'look_reset'));
    return c.json({ slug, default: defaultFor(slug) ?? null, rev: 0, looksRev: await looksRev(db) });
  });

  // ---------------------------------------------------------------- admin

  /** The :slug param of an admin route, or a ready 400 response. */
  function adminSlug(c: AppContext): { slug: string } | { response: Response } {
    const slug = c.req.param('slug') ?? '';
    if (!ID_PATTERN.test(slug)) {
      return { response: err(c, 400, 'invalid_slug', 'That is not a valid character id.') };
    }
    return { slug };
  }

  const adminRequired = (c: AppContext) => err(c, 401, 'admin_required', 'Enter the admin code.');

  app.get('/api/admin/looks', async (c) => {
    if (!(await deps.isAdmin(c))) return adminRequired(c);
    const db = c.env.DB;
    const rows = await db
      .prepare(
        `SELECT slug, look_json, schema_version, rev, base_hash, updated_at, updated_by
           FROM character_looks ORDER BY slug`
      )
      .all<LookRow>();
    return c.json({ rev: await looksRev(db), looks: rows.results.map(lookView) });
  });

  app.get('/api/admin/looks/:slug/history', async (c) => {
    if (!(await deps.isAdmin(c))) return adminRequired(c);
    const target = adminSlug(c);
    if ('response' in target) return target.response;
    const rows = await c.env.DB
      .prepare(
        `SELECT id, slug, look_json, saved_at, saved_by FROM character_look_history
          WHERE slug = ? ORDER BY id DESC LIMIT 50`
      )
      .bind(target.slug)
      .all<HistoryRow>();
    return c.json({
      slug: target.slug,
      history: rows.results.map((row) => ({
        id: row.id,
        savedAt: row.saved_at,
        savedBy: row.saved_by,
        reset: row.saved_by.endsWith(':reset'),
        look: parseStored(row.look_json)
      }))
    });
  });

  app.put('/api/admin/looks/:slug', async (c) => {
    if (!(await deps.isAdmin(c))) return adminRequired(c);
    const target = adminSlug(c);
    if ('response' in target) return target.response;

    const body = await readLookBody(c);
    if (!body.ok) return body.response;
    const prepared = prepare(body.value, target.slug, null);
    if (!prepared.ok) {
      return err(c, 400, 'invalid_look', firstIssueMessage(prepared) ?? 'This look is not valid.', {
        errors: prepared.errors
      });
    }

    const db = c.env.DB;
    // The admin replaces whatever is there; an explicit If-Match is still honoured.
    const header = c.req.header('If-Match');
    const explicit = parseIfMatch(header);
    if (header !== undefined && explicit === null) {
      return err(c, 400, 'invalid_if_match', 'If-Match must be a revision number.');
    }
    const expected = explicit ?? (await rowFor(db, target.slug))?.rev ?? 0;
    const rev = await writeLook(db, target.slug, prepared.look, expected, 'admin', adminLog(c, 'look_saved'));
    if (rev === null) {
      const current = await rowFor(db, target.slug);
      return err(c, 409, 'conflict', 'This look was changed in the meantime. Reload it before saving.', {
        rev: current?.rev ?? 0,
        look: current ? parseStored(current.look_json) : null
      });
    }
    return c.json({ slug: target.slug, look: prepared.look, rev, looksRev: await looksRev(db) });
  });

  app.delete('/api/admin/looks/:slug', async (c) => {
    if (!(await deps.isAdmin(c))) return adminRequired(c);
    const target = adminSlug(c);
    if ('response' in target) return target.response;

    const db = c.env.DB;
    if (!(await rowFor(db, target.slug))) {
      return err(c, 404, 'no_override', 'That character has no saved look.');
    }
    await resetLook(db, target.slug, 'admin', adminLog(c, 'look_reset'));
    return c.json({ slug: target.slug, default: defaultFor(target.slug) ?? null, rev: 0, looksRev: await looksRev(db) });
  });

  app.post('/api/admin/looks/:slug/restore/:historyId', async (c) => {
    if (!(await deps.isAdmin(c))) return adminRequired(c);
    const target = adminSlug(c);
    if ('response' in target) return target.response;
    const historyId = Number.parseInt(c.req.param('historyId') ?? '', 10);
    if (!Number.isInteger(historyId) || historyId < 1) {
      return err(c, 400, 'invalid_history', 'That history entry does not exist.');
    }

    const db = c.env.DB;
    const history = await db
      .prepare('SELECT id, slug, look_json, saved_at, saved_by FROM character_look_history WHERE id = ? AND slug = ?')
      .bind(historyId, target.slug)
      .first<HistoryRow>();
    if (!history) {
      return err(c, 404, 'not_found', 'That history entry does not exist.');
    }
    // The part index may have changed since the look was saved: validate again.
    const prepared = prepare(parseStored(history.look_json), target.slug, null);
    if (!prepared.ok) {
      return err(c, 409, 'invalid_history', 'That older look no longer fits the current part library.', {
        errors: prepared.errors
      });
    }
    const expected = (await rowFor(db, target.slug))?.rev ?? 0;
    const rev = await writeLook(
      db,
      target.slug,
      prepared.look,
      expected,
      'admin',
      adminLog(c, 'look_restored', { restoredFromHistory: historyId })
    );
    if (rev === null) {
      return err(c, 409, 'conflict', 'This look was changed in the meantime. Try again.');
    }
    return c.json({ slug: target.slug, look: prepared.look, rev, looksRev: await looksRev(db) });
  });
}
