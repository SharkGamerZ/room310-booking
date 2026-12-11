import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createPartLibrary, gltfParser, type PartLibrary, type PartLibraryOptions } from './loader';
import type { Look } from './types';

/**
 * Test support: a part library that reads `public/room3d/habbo` from disk and parses the real
 * meshopt-compressed part glbs with three's GLTFLoader, so assembly tests run in node without WebGL.
 */

export const HABBO_DIR = fileURLToPath(new URL('../../../public/room3d/habbo', import.meta.url));
/** T20: the baked per-person glbs (people/, standing/) were archived; the face-parity tests still read them. */
export const LEGACY_PEOPLE_DIR = fileURLToPath(new URL('../../../archive/legacy-people', import.meta.url));
export const HABBO_BASE = '/room3d/habbo/';

function diskPath(url: string): string {
  return path.join(HABBO_DIR, url.slice(HABBO_BASE.length));
}

export function nodeLibrary(overrides: Partial<PartLibraryOptions> = {}): PartLibrary {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return createPartLibrary({
    base: HABBO_BASE,
    parse: gltfParser(loader),
    fetchBuffer: async (url) => {
      const file = diskPath(url);
      if (!existsSync(file)) {
        return null;
      }
      const bytes = readFileSync(file);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    },
    fetchJson: async <T>(url: string) => {
      const file = diskPath(url);
      return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null;
    },
    onMissing: () => undefined,
    ...overrides
  });
}

/** A look that wears only the three demo parts (hair, tee, sneakers) on the standard head. */
export function demoLook(overrides: Partial<Look> = {}): Look {
  return {
    version: 1,
    id: 'demo',
    name: 'Demo',
    body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: '#e8b592' },
    face: {
      eyes: { style: 'round', color: '#2c201b' },
      brows: { style: 'straight', color: '#3a2a23' },
      mouth: { style: 'smile', color: '#9a4b3c' },
      nose: 'small'
    },
    wear: {
      hair: { id: 'short-crop', colors: { main: '#3a2a23', fade: '#8e684e' } },
      top: { id: 'tee-crew', colors: { main: '#8e8f91' } },
      shoes: { id: 'sneakers-low' }
    },
    ...overrides
  };
}
