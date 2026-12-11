import type { CharactersFile, Look, SlimIndex } from '../src/lib/characters/types';
import slim from '../public/room3d/habbo/parts/index.slim.json'; // CUSTOM-E4 (2/22)
import library from '../public/room3d/habbo/characters.json'; // CUSTOM-E4 (3/22)

/**
 * Build-time data the looks API validates against. This is the one seam between
 * the worker and the generated character files (CUSTOM-E4: wired to the real files):
 *
 *  - `LOOKS_INDEX`: public/room3d/habbo/parts/index.slim.json, the copy the app serves (the same
 *    bytes as parts/index.slim.json, which scripts/characters/check_parts.py gates).
 *  - `LOOKS_DEFAULTS`: the `characters` map of public/room3d/habbo/characters.json (written by
 *    scripts/characters/build-library.mjs): every repo default of the active set, by slug.
 *
 * `registerLooks` takes both as arguments, so tests inject fixtures.
 */
export const LOOKS_INDEX: SlimIndex = slim as unknown as SlimIndex; // CUSTOM-E4 (4/22)

export const LOOKS_DEFAULTS: Readonly<Record<string, Look>> = (library as unknown as CharactersFile).characters; // CUSTOM-E4 (5/22)
