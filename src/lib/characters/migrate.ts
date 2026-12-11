import { own } from './util';
import { CURRENT_VERSION, MIN_SUPPORTED_VERSION, SLOTS, type Look, type SlimIndex, type Slot, type WornItem } from './types';

/**
 * Format upgrades and render-time tolerance. Nothing here throws on a bad
 * look: the room must never fail because of a look (spec 4.1), so these
 * functions report problems as warnings and keep going.
 */

type Raw = Record<string, unknown>;

/**
 * One step per version: `MIGRATIONS[n]` turns a version n file into version
 * n + 1 (and sets `version`). Empty while 1 is the only version.
 */
export const MIGRATIONS: Record<number, (raw: Raw) => Raw> = {};

export type MigrateResult =
  | { ok: true; raw: Raw; from: number; migrated: boolean }
  | { ok: false; error: string };

/**
 * Upgrade an old file in memory to CURRENT_VERSION. Returns the raw object
 * (still unvalidated: pass it to `validateLook`). A file newer than this build
 * or older than MIN_SUPPORTED_VERSION gives an error.
 */
export function migrateLook(input: unknown): MigrateResult {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'A character must be a JSON object.' };
  }
  let raw = input as Raw;
  const from = raw.version;
  if (typeof from !== 'number' || !Number.isInteger(from)) {
    return { ok: false, error: '"version" must be a whole number.' };
  }
  if (from < MIN_SUPPORTED_VERSION) {
    return { ok: false, error: `Format version ${from} is too old; the oldest supported is ${MIN_SUPPORTED_VERSION}.` };
  }
  if (from > CURRENT_VERSION) {
    return { ok: false, error: `Format version ${from} is newer than this app understands (${CURRENT_VERSION}).` };
  }
  let version = from;
  while (version < CURRENT_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) {
      return { ok: false, error: `No upgrade path from format version ${version}.` };
    }
    raw = step(raw);
    version += 1;
  }
  return { ok: true, raw, from, migrated: from !== CURRENT_VERSION };
}

export interface ResolveWarning {
  slot: Slot;
  id: string;
  reason: 'unknown-part' | 'wrong-slot';
}

export interface ResolvedLook {
  look: Look;
  warnings: ResolveWarning[];
}

/**
 * Prepare a look for rendering: apply `parts/aliases.json` renames and drop
 * every item whose part is unknown (removed) or cannot sit in its slot. The
 * rest of the look still renders. Deprecated parts are kept.
 */
export function resolveLook(look: Look, index: SlimIndex, aliases: Readonly<Record<string, string>> = {}): ResolvedLook {
  const wear: Look['wear'] = {};
  const warnings: ResolveWarning[] = [];
  const merged = { ...index.aliases, ...aliases };
  for (const slot of SLOTS) {
    const item = look.wear[slot];
    if (!item) {
      continue;
    }
    const id = followAlias(item.id, merged);
    const part = own(index.parts, id);
    if (!part) {
      warnings.push({ slot, id: item.id, reason: 'unknown-part' });
      continue;
    }
    if (!part.slots.includes(slot)) {
      warnings.push({ slot, id: item.id, reason: 'wrong-slot' });
      continue;
    }
    wear[slot] = id === item.id ? item : ({ ...item, id } as WornItem);
  }
  return { look: { ...look, wear }, warnings };
}

function followAlias(id: string, aliases: Readonly<Record<string, string>>): string {
  let current = id;
  // Bounded walk: an alias cycle must not hang the room.
  for (let step = 0; step < 8 && own(aliases, current) !== undefined; step += 1) {
    current = own(aliases, current) as string;
  }
  return current;
}
