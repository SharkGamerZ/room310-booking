import type { Look, WornItem } from './types';

/**
 * Canonical JSON: keys sorted at every level, no whitespace. Two looks that
 * mean the same thing give the same string, which is what the byte cap and the
 * hashes use.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
}

/** UTF-8 byte length of a string, without TextEncoder so it runs anywhere. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      index += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function normalizeItem(item: WornItem): WornItem {
  const out: WornItem = { id: item.id };
  if (item.colors && Object.keys(item.colors).length > 0) {
    out.colors = { ...item.colors };
  }
  if (item.options && Object.keys(item.options).length > 0) {
    out.options = { ...item.options };
  }
  if (item.pattern) {
    out.pattern = {
      id: item.pattern.id,
      ...(item.pattern.colors && Object.keys(item.pattern.colors).length > 0
        ? { colors: { ...item.pattern.colors } }
        : {})
    };
  }
  return out;
}

/**
 * The stored form of a look: `$schema` dropped, empty optional lists and maps
 * removed. `github` stays (the validator decides where it is allowed).
 */
export function normalizeLook(look: Look): Look {
  const wear: Look['wear'] = {};
  for (const [slot, item] of Object.entries(look.wear) as [keyof Look['wear'], WornItem][]) {
    if (item) {
      wear[slot] = normalizeItem(item);
    }
  }
  const out: Look = {
    version: look.version,
    id: look.id,
    name: look.name,
    body: { ...look.body },
    face: {
      eyes: { ...look.face.eyes },
      brows: { ...look.face.brows },
      mouth: { ...look.face.mouth },
      nose: look.face.nose
    },
    wear
  };
  if (look.aliases && look.aliases.length > 0) {
    out.aliases = [...look.aliases];
  }
  if (look.github) {
    out.github = look.github;
  }
  if (look.consent !== undefined) {
    out.consent = look.consent;
  }
  if (look.face.extras && look.face.extras.length > 0) {
    out.face.extras = [...look.face.extras];
  }
  if (look.tattoos && look.tattoos.length > 0) {
    out.tattoos = look.tattoos.map((tattoo) => ({ ...tattoo }));
  }
  if (look.mug) {
    out.mug = { ...look.mug };
  }
  if (look.screen) {
    out.screen = look.screen;
  }
  return out;
}

/** cyrb53: a fast 53-bit string hash. Not cryptographic; used for cache keys and change detection. */
export function hashString(text: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const value = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return value.toString(16).padStart(14, '0');
}

/** Hash of the whole stored look. Used as `base_hash` for repo defaults. */
export function lookHash(look: Look): string {
  return hashString(canonicalJson(normalizeLook(look)));
}

/**
 * Hash of what changes the 3D person: body, face, wear, tattoos, mug. The
 * name, aliases, github handle and screen kind do not rebuild an avatar.
 */
export function renderHash(look: Look): string {
  const normal = normalizeLook(look);
  return hashString(
    canonicalJson({
      body: normal.body,
      face: normal.face,
      wear: normal.wear,
      tattoos: normal.tattoos ?? [],
      mug: normal.mug ?? null
    })
  );
}
