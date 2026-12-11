import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assembleCharacter } from './assemble';
import { demoLook, nodeLibrary } from './assemble.fixture';
import { createPartLibrary, gunzip, partPath } from './loader';
import type { Look, SlimIndex } from './types';

/** The roster pack holds the parts worn by the active set (characters/room310), so the pack tests wear one of its looks. */
function rosterLook(): Look {
  return JSON.parse(readFileSync(new URL('../../../characters/room310/chiara.json', import.meta.url), 'utf8')) as Look;
}

describe('partPath', () => {
  it('builds the file names of the part contract', () => {
    expect(partPath('top', 'tee-crew', 'seated')).toBe('parts/top/tee-crew.glb');
    expect(partPath('top', 'tee-crew', 'stand')).toBe('parts/top/tee-crew.stand.glb');
  });
});

describe('gunzip', () => {
  const asBuffer = (bytes: Buffer) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

  it('unpacks a gzip stream and passes other bytes through', async () => {
    const { gzipSync } = await import('node:zlib');
    const text = Buffer.from('a part pack is a gzip stream of glbs'.repeat(40));
    const unpacked = await gunzip(asBuffer(gzipSync(text)));
    expect(Buffer.from(unpacked as ArrayBuffer).equals(text)).toBe(true);
    const plain = asBuffer(text);
    expect(await gunzip(plain)).toBe(plain);
  });

  it('answers null for a corrupt gzip stream', async () => {
    expect(await gunzip(asBuffer(Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3, 1, 2, 3])))).toBeNull();
  });

  it('the roster pack on disk is gzip and its manifest says so', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../../public/room3d/habbo/parts/pack.json', import.meta.url), 'utf8')
    ) as { seated: { encoding?: string; gzip: number; bytes: number } };
    expect(manifest.seated.encoding).toBe('gzip');
    expect(manifest.seated.gzip).toBeLessThan(manifest.seated.bytes * 0.7);
  });
});

describe('part library', () => {
  it('loads every roster part from the roster pack in one seated request', async () => {
    const library = nodeLibrary();
    const person = await assembleCharacter(rosterLook(), 'seated', library);
    expect(person.missing).toEqual([]);
    expect(library.requests).toEqual({ pack: 1, single: 0 });
    person.dispose();
  });

  it('adds one standing pack request for the standing poses', async () => {
    const library = nodeLibrary();
    const seated = await assembleCharacter(rosterLook(), 'seated', library);
    const stand = await assembleCharacter(rosterLook(), 'stand', library);
    expect(library.requests).toEqual({ pack: 2, single: 0 });
    seated.dispose();
    stand.dispose();
  });

  it('falls back to single files when there is no pack and gives the same person', async () => {
    const packed = await assembleCharacter(demoLook(), 'stand', nodeLibrary());
    const library = nodeLibrary({ usePack: false });
    const single = await assembleCharacter(demoLook(), 'stand', library);
    // hair and head have no standing glb: 4 seated files + 2 standing files, hair and head never ask
    expect(library.requests.pack).toBe(0);
    expect(library.requests.single).toBe(4 + 2);
    expect(single.tris).toBe(packed.tris);
    packed.dispose();
    single.dispose();
  });

  it('caches parsed parts: a second assembly makes no request', async () => {
    const library = nodeLibrary({ usePack: false });
    const first = await assembleCharacter(demoLook(), 'seated', library);
    const before = { ...library.requests };
    const second = await assembleCharacter(demoLook({ id: 'other' }), 'seated', library);
    expect(library.requests).toEqual(before);
    expect(second.root.name).toBe('person-other');
    first.dispose();
    second.dispose();
  });

  it('answers hasStand from the manifest for pack parts and the category otherwise', async () => {
    const library = nodeLibrary();
    await library.ready();
    expect(library.hasStand('tee-crew')).toBe(true);
    expect(library.hasStand('short-crop')).toBe(false);
    expect(library.hasStand('standard')).toBe(false);
    const withoutPack = nodeLibrary({ usePack: false });
    await withoutPack.ready();
    expect(withoutPack.hasStand('tee-crew')).toBe(true);
    expect(withoutPack.hasStand('short-crop')).toBe(false);
  });

  it('returns null and warns once for a part that is not in the index or has no file', async () => {
    const warnings: string[] = [];
    const library = nodeLibrary({ onMissing: (id, kind) => warnings.push(`${id}:${kind}`) });
    await library.ready();
    expect(await library.loadPart('nope', 'seated')).toBeNull();
    expect(await library.loadPart('nope', 'seated')).toBeNull();
    expect(warnings).toEqual(['nope:seated']);
  });

  it('survives a broken pack by loading the single file', async () => {
    const library = nodeLibrary({
      fetchBuffer: async (url) => {
        if (url.endsWith('.bin')) {
          return new ArrayBuffer(8);
        }
        const { readFileSync, existsSync } = await import('node:fs');
        const { HABBO_DIR, HABBO_BASE } = await import('./assemble.fixture');
        const file = `${HABBO_DIR}/${url.slice(HABBO_BASE.length)}`;
        if (!existsSync(file)) return null;
        const bytes = readFileSync(file);
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      }
    });
    const person = await assembleCharacter(demoLook(), 'seated', library);
    expect(person.missing).toEqual([]);
    expect(person.tris).toBeGreaterThan(1000);
    person.dispose();
  });

  it('works with an injected index and a seeded part', async () => {
    const index: SlimIndex = { version: 1, baseTris: { seated: 0, stand: 0 }, parts: {} };
    const library = createPartLibrary({ base: '/x', index, parse: async () => null, usePack: false });
    expect((await library.ready()).version).toBe(1);
    expect(library.base).toBe('/x/');
  });

  it('throws a clear error when the index cannot be fetched', async () => {
    const library = createPartLibrary({
      base: '/room3d/habbo/',
      parse: async () => null,
      fetchJson: async () => null,
      usePack: false
    });
    await expect(library.ready()).rejects.toThrow(/part index missing/);
  });
});
