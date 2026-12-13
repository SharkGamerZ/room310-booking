import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assembleCharacter, lookPartIds } from './assemble';
import { HABBO_BASE, HABBO_DIR, nodeLibrary } from './assemble.fixture';
import type { PartLibrary } from './loader';
import type { Look, SlimIndex } from './types';

/**
 * The room page reads the small `parts/index.room.json` (only the parts the built-in looks wear)
 * and falls back to the full `parts/index.slim.json` once when a saved look wears anything else.
 */

function roomLibrary(overrides: Parameters<typeof nodeLibrary>[0] = {}): {
  library: PartLibrary;
  fetches: string[];
} {
  const fetches: string[] = [];
  const library = nodeLibrary({
    indexFile: 'index.room.json',
    fetchJson: async <T>(url: string) => {
      fetches.push(url);
      const file = path.join(HABBO_DIR, url.slice(HABBO_BASE.length));
      return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null;
    },
    ...overrides
  });
  return { library, fetches };
}

function fullIndexFetches(fetches: readonly string[]): number {
  return fetches.filter((url) => url.endsWith('/parts/index.slim.json')).length;
}

function rosterLook(): Look {
  return JSON.parse(readFileSync(new URL('../../../characters/room310/chiara.json', import.meta.url), 'utf8')) as Look;
}

/** Every look the room can draw without the library: the roster of characters.json plus `default-new`. */
function builtInLooks(): Look[] {
  const file = JSON.parse(
    readFileSync(new URL('../../../public/room3d/habbo/characters.json', import.meta.url), 'utf8')
  ) as { characters: Record<string, Look> };
  return Object.values(file.characters);
}

describe('the room part index', () => {
  it('loads the worn parts of a built-in look without fetching the full index', async () => {
    const { library, fetches } = roomLibrary();
    const person = await assembleCharacter(rosterLook(), 'seated', library);
    expect(person.missing).toEqual([]);
    expect(library.requests).toEqual({ pack: 1, single: 0 });
    expect(fetches).toContain(`${HABBO_BASE}parts/index.room.json`);
    expect(fullIndexFetches(fetches)).toBe(0);
    person.dispose();
  });

  it('fetches the full index once and loads a part the room index misses', async () => {
    const { library, fetches } = roomLibrary();
    await library.ready();
    expect(library.index.parts['fun-beanie']).toBeUndefined();
    expect(await library.loadPart('fun-beanie', 'seated')).not.toBeNull();
    expect(fullIndexFetches(fetches)).toBe(1);
    expect(library.index.parts['fun-beanie']).toBeDefined();
  });

  it('assembles a saved look that wears a part outside the room index', async () => {
    const { library, fetches } = roomLibrary();
    const look: Look = { ...rosterLook(), id: 'saved', wear: { ...rosterLook().wear } };
    look.wear.hat = { id: 'fun-beanie' };
    const person = await assembleCharacter(look, 'seated', library);
    expect(person.missing).toEqual([]);
    expect(fullIndexFetches(fetches)).toBe(1);
    person.dispose();
  });

  it('fetches the full index once for two missing parts at the same time', async () => {
    const { library, fetches } = roomLibrary({ usePack: false });
    await library.ready();
    const [beanie, crown] = await Promise.all([
      library.loadPart('fun-beanie', 'seated'),
      library.loadPart('fun-crown', 'seated')
    ]);
    expect(beanie).not.toBeNull();
    expect(crown).not.toBeNull();
    expect(fullIndexFetches(fetches)).toBe(1);
  });

  it('keeps the warn path for a part that is in neither index', async () => {
    const warnings: string[] = [];
    const { library, fetches } = roomLibrary({ onMissing: (id, kind) => warnings.push(`${id}:${kind}`) });
    await library.ready();
    expect(await library.loadPart('nope', 'seated')).toBeNull();
    expect(await library.loadPart('nope', 'seated')).toBeNull();
    expect(warnings).toEqual(['nope:seated']);
    expect(fullIndexFetches(fetches)).toBe(1);
  });
});

describe('the generated room index', () => {
  const roomIndex = JSON.parse(
    readFileSync(new URL('../../../public/room3d/habbo/parts/index.room.json', import.meta.url), 'utf8')
  ) as SlimIndex;
  const fullIndex = JSON.parse(
    readFileSync(new URL('../../../public/room3d/habbo/parts/index.slim.json', import.meta.url), 'utf8')
  ) as SlimIndex;
  const pack = JSON.parse(
    readFileSync(new URL('../../../public/room3d/habbo/parts/pack.json', import.meta.url), 'utf8')
  ) as { parts: Record<string, unknown> };

  it('lists every part of the packs plus the tattoos the looks wear, with the full index version and baseTris', () => {
    const tattoos = new Set(builtInLooks().flatMap((look) => (look.tattoos ?? []).map((t) => t.id)));
    expect(Object.keys(roomIndex.parts).sort()).toEqual([...new Set([...Object.keys(pack.parts), ...tattoos])].sort());
    expect(roomIndex.version).toBe(fullIndex.version);
    expect(roomIndex.baseTris).toEqual(fullIndex.baseTris);
    for (const [id, entry] of Object.entries(roomIndex.parts)) {
      expect(entry).toEqual(fullIndex.parts[id]);
    }
  });
});

describe('every built-in look against the room index', () => {
  const roomIndex = JSON.parse(
    readFileSync(new URL('../../../public/room3d/habbo/parts/index.room.json', import.meta.url), 'utf8')
  ) as SlimIndex;

  it('has the head, every worn part and every tattoo of every built-in look', () => {
    const looks = builtInLooks();
    expect(looks.length).toBeGreaterThanOrEqual(13);
    const missing: string[] = [];
    for (const look of looks) {
      for (const id of lookPartIds(look)) {
        if (!Object.hasOwn(roomIndex.parts, id)) missing.push(`${look.id}: ${id}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('assembles all built-in looks without fetching the full index, thumbs or the library', async () => {
    const buffers: string[] = [];
    const { library, fetches } = roomLibrary({
      fetchBuffer: async (url) => {
        buffers.push(url);
        const file = path.join(HABBO_DIR, url.slice(HABBO_BASE.length));
        if (!existsSync(file)) return null;
        const bytes = readFileSync(file);
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      }
    });
    for (const look of builtInLooks()) {
      const person = await assembleCharacter(look, 'seated', library);
      expect(person.missing, look.id).toEqual([]);
      person.dispose();
    }
    expect(fullIndexFetches(fetches)).toBe(0);
    expect(fetches.filter((url) => url.includes('thumbs'))).toEqual([]);
    expect(fetches.sort()).toEqual([`${HABBO_BASE}parts/index.room.json`, `${HABBO_BASE}parts/pack.json`]);
    // the seated pack, plus the one tattoo glb that is a single file (the pack is not changed for it)
    expect(buffers.map((url) => url.split('?')[0]).sort()).toEqual([
      `${HABBO_BASE}parts/pack.seated.bin`,
      `${HABBO_BASE}parts/tattoo/forearm-ink.glb`
    ]);
  });
});
