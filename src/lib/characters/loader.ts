import type { Object3D } from 'three';
import type { Category, SlimIndex } from './types';
import { own } from './util';

/**
 * The part library loader (spec 5.6 and 5.7). It fetches the slim index and the roster pack
 * manifest, serves part glbs from the roster pack (one request for every default look) and falls
 * back to single files for parts outside it (looks saved in D1, editor browsing), and keeps every
 * parsed part in memory.
 *
 * It does not import three.js at run time: the caller supplies the glb parser (a GLTFLoader with
 * the meshopt decoder, see `gltfParser`), so the module costs nothing in the main bundle and tests
 * can run it with plain functions.
 *
 * Pack format (T2, docs/characters/PARTS-SDK.md section 7): `pack.seated.bin` is the part glbs
 * one after another byte for byte, `pack.stand.bin` the same for the standing-only files, and
 * `pack.json` holds the offsets. A part is sliced out and parsed on its own. Since the pack-size fix the pack files
 * are gzip streams (manifest `encoding: 'gzip'`): Cloudflare does not compress an octet-stream, so the pack is
 * deflated at build time and gunzipped here with the browser's DecompressionStream (see `gunzip`).
 */

/** Which glb of a part: shared and seated nodes, or the standing-only nodes. */
export type PartKind = 'seated' | 'stand';

/** One slice of a pack file. */
export interface PackFile {
  file: string;
  offset: number;
  bytes: number;
  hash?: string;
}

export interface PackManifest {
  version: number;
  parts: Record<string, { category: Category; files: { seated?: PackFile; stand?: PackFile }; nodes?: string[] }>;
  /** `encoding: 'gzip'`: the file is a gzip stream; `bytes` and the part offsets describe the unpacked stream. */
  seated: { file: string; encoding?: 'gzip'; bytes?: number; hash?: string };
  stand: { file: string; encoding?: 'gzip'; bytes?: number; hash?: string };
}

/** Parses one glb and returns its scene (or null for a broken file). */
export type GlbParser = (buffer: ArrayBuffer) => Promise<Object3D | null>;

export interface PartLibraryOptions {
  /** Asset folder of the theme, with a trailing slash: `/room3d/habbo/`. */
  base: string;
  parse: GlbParser;
  /** Slim index to use instead of fetching `parts/index.slim.json` (tests, the editor). */
  index?: SlimIndex;
  /**
   * Index file to fetch under `parts/`, default `index.slim.json`. The room page asks for
   * `index.room.json` (only the parts its looks wear) and falls back to the full index on demand.
   */
  indexFile?: string;
  /** Fetch bytes; null for a missing file. Default: global fetch. */
  fetchBuffer?: (url: string) => Promise<ArrayBuffer | null>;
  /** Fetch JSON; null for a missing file. Default: global fetch. */
  fetchJson?: <T>(url: string) => Promise<T | null>;
  /** Skip the pack manifest and always load single files. */
  usePack?: boolean;
  /** Called once per part that could not be loaded. Default: console.warn. */
  onMissing?: (id: string, kind: PartKind, reason: string) => void;
}

export interface PartLibrary {
  readonly base: string;
  /** The slim index (after `ready`). */
  readonly index: SlimIndex;
  /** Resolves when the slim index (and the pack manifest, when present) are loaded. */
  ready(): Promise<SlimIndex>;
  /**
   * Make sure the index knows every id, fetching the full `index.slim.json` once when the room
   * index misses one. Resolves to the index after the merge (never re-fetches, even on failure).
   */
  ensureParts(ids: Iterable<string>): Promise<SlimIndex>;
  /** A parsed part scene, or null when the part or file does not exist. Cached. */
  loadPart(id: string, kind: PartKind): Promise<Object3D | null>;
  /** Whether a part has a standing glb as far as the library knows (pack manifest, else its category). */
  hasStand(id: string): boolean;
  /** Put an already parsed scene in the cache (the editor's thumbnails, tests). */
  seed(id: string, kind: PartKind, scene: Object3D): void;
  /** Number of network or pack reads so far, for tests and the perf notes. */
  readonly requests: { pack: number; single: number };
}

/**
 * Categories whose standing geometry exists at all. Head-only parts (hair, hats, glasses,
 * piercings, jewellery) never have a `.stand.glb`, so the loader does not ask for one. Parts of
 * the roster pack are answered from the manifest instead.
 */
const STAND_CATEGORIES: ReadonlySet<string> = new Set(['top', 'outer', 'bottom', 'shoes', 'wrist', 'bag', 'belt', 'tattoo']);

/** URL path of a part glb under `<base>parts/`. */
export function partPath(category: string, id: string, kind: PartKind): string {
  return `parts/${category}/${id}${kind === 'stand' ? '.stand' : ''}.glb`;
}

/** The full slim index; the room index (`index.room.json`) falls back to it on demand. */
const FULL_INDEX_FILE = 'index.slim.json';

async function defaultFetchBuffer(url: string): Promise<ArrayBuffer | null> {
  const response = await fetch(url);
  return response.ok ? response.arrayBuffer() : null;
}

/**
 * Gunzip with the platform's DecompressionStream (no library; Chrome 80, Safari 16.4, Firefox 113, Node 18).
 * A buffer that does not start with the gzip magic is returned as it is (a server or test that already unpacked
 * it); null when the platform cannot gunzip or the stream is corrupt, so the caller falls back to single files.
 */
export async function gunzip(buffer: ArrayBuffer): Promise<ArrayBuffer | null> {
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (head.length < 2 || head[0] !== 0x1f || head[1] !== 0x8b) {
    return buffer;
  }
  if (typeof DecompressionStream === 'undefined') {
    return null;
  }
  try {
    const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).arrayBuffer();
  } catch {
    return null;
  }
}

async function defaultFetchJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url);
  if (!response.ok) {
    return null;
  }
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** A glb parser for the loader from a three GLTFLoader that already has the meshopt decoder set. */
export function gltfParser(loader: {
  parseAsync(data: ArrayBuffer, path: string): Promise<{ scene: Object3D }>;
}): GlbParser {
  return async (buffer) => {
    try {
      return (await loader.parseAsync(buffer, '')).scene;
    } catch {
      return null;
    }
  };
}

export function createPartLibrary(options: PartLibraryOptions): PartLibrary {
  const base = options.base.endsWith('/') ? options.base : `${options.base}/`;
  const fetchBuffer = options.fetchBuffer ?? defaultFetchBuffer;
  const fetchJson = options.fetchJson ?? defaultFetchJson;
  const warn =
    options.onMissing ??
    ((id: string, kind: PartKind, reason: string) => {
      console.warn(`characters: part ${id} (${kind}) not loaded: ${reason}`);
    });

  const indexFile = options.indexFile ?? FULL_INDEX_FILE;
  const indexUrl = `${base}parts/${indexFile}`;
  const fullIndexUrl = `${base}parts/${FULL_INDEX_FILE}`;
  // With the full index already loaded (or injected) there is nothing left to fetch.
  const canFetchFullIndex = indexFile !== FULL_INDEX_FILE;
  const parts = new Map<string, Promise<Object3D | null>>();
  const packBuffers = new Map<PartKind, Promise<ArrayBuffer | null>>();
  const warned = new Set<string>();
  const requests = { pack: 0, single: 0 };
  let index: SlimIndex | null = options.index ?? null;
  let pack: PackManifest | null = null;
  let readyPromise: Promise<SlimIndex> | null = null;
  let fullIndexPromise: Promise<void> | null = null;

  function report(id: string, kind: PartKind, reason: string): void {
    const key = `${id}:${kind}`;
    if (!warned.has(key)) {
      warned.add(key);
      warn(id, kind, reason);
    }
  }

  function ready(): Promise<SlimIndex> {
    if (!readyPromise) {
      readyPromise = (async () => {
        const [slim, manifest] = await Promise.all([
          index ? Promise.resolve(index) : fetchJson<SlimIndex>(indexUrl),
          options.usePack === false ? Promise.resolve(null) : fetchJson<PackManifest>(`${base}parts/pack.json`)
        ]);
        if (!slim) {
          throw new Error(`part index missing: ${indexUrl}`);
        }
        index = slim;
        pack = manifest && manifest.version === 1 ? manifest : null;
        return slim;
      })();
    }
    return readyPromise;
  }

  /** Resolve an alias so an old saved id is checked against its replacement. */
  function resolvedId(id: string): string {
    return own(index?.aliases, id) ?? id;
  }

  /**
   * Fetch the full index once and merge it into the loaded index in place, so every caller that
   * already holds `library.index` sees the new parts too. A failed fetch is not retried.
   */
  function fetchFullIndex(): Promise<void> {
    if (!fullIndexPromise) {
      fullIndexPromise = (async () => {
        const full = await fetchJson<SlimIndex>(fullIndexUrl);
        if (!full || !index) {
          return;
        }
        for (const [id, part] of Object.entries(full.parts)) {
          if (!own(index.parts, id)) {
            index.parts[id] = part;
          }
        }
        if (full.aliases) {
          index.aliases = { ...full.aliases, ...index.aliases };
        }
      })().catch(() => undefined);
    }
    return fullIndexPromise;
  }

  async function ensureParts(ids: Iterable<string>): Promise<SlimIndex> {
    const loaded = await ready();
    if (canFetchFullIndex) {
      for (const id of ids) {
        if (!own(loaded.parts, resolvedId(id))) {
          await fetchFullIndex();
          break;
        }
      }
    }
    return loaded;
  }

  function packBuffer(kind: PartKind): Promise<ArrayBuffer | null> {
    let cached = packBuffers.get(kind);
    if (!cached) {
      const file = pack?.[kind]?.file;
      const gzipped = pack?.[kind]?.encoding === 'gzip';
      requests.pack += 1;
      cached = file
        ? fetchBuffer(`${base}parts/${file}`)
            .then((buffer) => (buffer && gzipped ? gunzip(buffer) : buffer))
            .catch(() => null)
        : Promise.resolve(null);
      packBuffers.set(kind, cached);
    }
    return cached;
  }

  async function readPart(id: string, kind: PartKind): Promise<Object3D | null> {
    await ready();
    let entry = own(index?.parts, id);
    if (!entry && canFetchFullIndex) {
      // A saved look may wear any library part, not only the ones in the room index.
      await fetchFullIndex();
      entry = own(index?.parts, id);
    }
    if (!entry) {
      report(id, kind, 'not in the part index');
      return null;
    }
    const slice = own(pack?.parts, id)?.files[kind];
    if (slice) {
      const whole = await packBuffer(kind);
      if (whole && slice.offset + slice.bytes <= whole.byteLength) {
        const scene = await options.parse(whole.slice(slice.offset, slice.offset + slice.bytes));
        if (scene) {
          return scene;
        }
      }
      // A stale or missing pack: fall through to the single file.
    } else if (pack && own(pack.parts, id) && kind === 'stand') {
      return null;
    }
    if (kind === 'stand' && !STAND_CATEGORIES.has(entry.category)) {
      return null;
    }
    requests.single += 1;
    const buffer = await fetchBuffer(`${base}${partPath(entry.category, id, kind)}`).catch(() => null);
    if (!buffer) {
      if (kind === 'seated') {
        report(id, kind, 'file not found');
      }
      return null;
    }
    const scene = await options.parse(buffer);
    if (!scene) {
      report(id, kind, 'file is not a valid glb');
    }
    return scene;
  }

  function loadPart(id: string, kind: PartKind): Promise<Object3D | null> {
    const key = `${id}:${kind}`;
    let cached = parts.get(key);
    if (!cached) {
      cached = readPart(id, kind).catch((error: unknown) => {
        report(id, kind, String(error));
        return null;
      });
      parts.set(key, cached);
    }
    return cached;
  }

  return {
    base,
    get index(): SlimIndex {
      if (!index) {
        throw new Error('part library not ready: await ready() first');
      }
      return index;
    },
    ready,
    ensureParts,
    loadPart,
    hasStand(id: string): boolean {
      const inPack = own(pack?.parts, id);
      if (inPack) {
        return inPack.files.stand !== undefined;
      }
      const entry = own(index?.parts, id);
      return entry !== undefined && STAND_CATEGORIES.has(entry.category);
    },
    seed(id, kind, scene) {
      parts.set(`${id}:${kind}`, Promise.resolve(scene));
    },
    requests
  };
}
