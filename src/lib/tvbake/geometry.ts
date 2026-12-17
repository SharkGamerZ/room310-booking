/**
 * What a baked sprite is: the shared facts of the website (which draws it), the Worker (which checks and stores
 * it) and the office screen (which lays it out). Pure; no DOM, no three.js.
 *
 * A baked person is two PNG atlases drawn once, in a visitor's browser, from the look the site shows:
 *
 *   seat  the person seated on each of the 10 seats, cut out of the empty room (transparent around them);
 *         one cell per seat, stacked top to bottom
 *   walk  the person in 8 headings x 4 poses (stand, w0, w1, w2), one equal cell each, a heading per column
 *
 * The cells are fixed (BAKE_GEOMETRY, generated from public/tv-pi/layout.json by scripts/tv-pi/bake-geometry.mjs),
 * so the size of a PNG tells whether it is one: the Worker accepts nothing else. A baked person has no idle
 * frames (breathing, head turns, live monitor): it is drawn still.
 */
import { hashString, renderHash } from '../characters/hash';
import type { Look } from '../characters/types';
import { BAKE_GEOMETRY } from './geometry.data';

/** Bump when the room art, the camera or the cut-out changes: every baked sprite is then drawn again. */
export const BAKE_VERSION = 1;

export type BakeKind = 'seat' | 'walk';

export interface BakeGeometry {
  /** The art picture (width, height) all positions are in. */
  canvas: [number, number];
  /** Render scale of the art (2: the 646 x 560 room drawn on a grid twice as fine). */
  scale: number;
  /** Per seat number: where the cell sits in the art picture (`at`) and in the atlas (`rect`). */
  seats: Record<string, { at: [number, number]; rect: [number, number, number, number] }>;
  seatAtlas: [number, number];
  walk: {
    /** Where the foot of a walker at WALK_REF is in the art picture: the baker checks its camera against it. */
    foot: [number, number];
    /** Top left of the cell in the art picture when the walker stands at WALK_REF. */
    at: [number, number];
    cell: [number, number];
    headings: number;
    poses: string[];
    atlas: [number, number];
  };
}

export { BAKE_GEOMETRY };

/** Where the walkers stand for the cut-out (metres): the same spot as scripts/tv-pi/build-art.mjs. */
export const WALK_REF = { x: 3.0, z: 3.0 };

/** Largest PNG accepted per kind, bytes (a real one is 60-150 KB; this keeps a D1 row far below its limit). */
export const MAX_PNG_BYTES: Record<BakeKind, number> = { seat: 600_000, walk: 300_000 };

/** The seat numbers of the room. */
export const BAKE_SEATS = Object.keys(BAKE_GEOMETRY.seats)
  .map(Number)
  .sort((a, b) => a - b);

export function expectedSize(kind: BakeKind): [number, number] {
  return kind === 'seat' ? BAKE_GEOMETRY.seatAtlas : BAKE_GEOMETRY.walk.atlas;
}

/** The key of a baked look: a hash of what the site draws (body, face, wear, tattoos, mug) and the bake version. */
export function bakeHash(look: Look): string {
  return hashString(`bake${BAKE_VERSION}:${renderHash(look)}`);
}

export const BAKE_HASH_PATTERN = /^[0-9a-f]{14}$/;

export function isBakeKind(value: string): value is BakeKind {
  return value === 'seat' || value === 'walk';
}
