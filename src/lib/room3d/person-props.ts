/**
 * Person-specific desk items that follow their owner (owner, 2026-12-09).
 *
 * Marco's desk pad and mouse, Andrea's kit (dragon mat, sticker laptop, RGB
 * mouse, bluetooth keyboard, his mess), Chiara's LOQ laptop and Matteo's
 * laptop with his blue bottle appear only while that person sits in the room
 * at the shown hour, at whatever seat they are booked. Marco's laptop on the
 * drawers-column pedestal appears only when he sits at seat 3 (it drives the
 * seat 3 monitor).
 *
 * Assets: `public/room3d/<theme>/props/manifest.json` plus one small glb per
 * item (scripts/room3d/habbo/export.py). A `seat` prop's origin is the seat's
 * desk anchor: the desk front edge in front of the sitter, at desk-top height,
 * +X the sitter's right, -Z into the desk. A `room` prop is authored in room
 * coordinates and lists the seats where it shows.
 *
 * Matteo's laptop screen uses the `detail-koi` material: a 4 x 2 sprite sheet
 * of his koi-pond wallpaper, stepped at the idle tick rate.
 */

import { Group, type Material, type Mesh, type Object3D, type Texture } from 'three';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyThemeMaterials } from './materials';
import { disposeObject } from './scene';
import type { RoomTheme } from './theme';

/** Desk-top height of every desk, metres. */
export const DESK_TOP = 0.75;

export interface DeskAnchor {
  /** Room x of the anchor, metres. */
  x: number;
  /** Room z (south) of the desk front edge, metres. */
  z: number;
  /** Way the sitter faces: into the desk. */
  facing: 'north' | 'south';
}

/**
 * Desk anchors per seat, the same numbers as DESK_ANCHORS in export.py:
 * seats 1-5 sit north of their desk and face south, 6-10 face north.
 */
export const DESK_ANCHORS: Readonly<Record<number, DeskAnchor>> = {
  1: { x: 0.45, z: 1.1, facing: 'south' },
  2: { x: 1.25, z: 1.1, facing: 'south' },
  3: { x: 4.02, z: 1.2, facing: 'south' },
  4: { x: 4.82, z: 1.2, facing: 'south' },
  5: { x: 5.6, z: 1.2, facing: 'south' },
  6: { x: 0.45, z: 2.7, facing: 'north' },
  7: { x: 1.25, z: 2.7, facing: 'north' },
  8: { x: 4.02, z: 2.8, facing: 'north' },
  9: { x: 4.85, z: 2.8, facing: 'north' },
  10: { x: 5.6, z: 2.8, facing: 'north' }
};

export type PropFrame = 'seat' | 'room';

export interface PropEntry {
  /** Path under `props/`, e.g. `matteo/laptop.glb`. */
  file: string;
  frame: PropFrame;
  /** Room-framed props: the seats where they show. */
  seats?: number[];
}

export interface KoiSheet {
  material: string;
  cols: number;
  rows: number;
  fps: number;
}

export interface PropsManifest {
  people: Record<string, PropEntry[]>;
  koi?: KoiSheet;
}

export interface PropPlacement {
  seat: number;
  person: string;
  file: string;
  frame: PropFrame;
}

export interface PropTransform {
  position: [number, number, number];
  rotationY: number;
}

/**
 * Which props to show for the people in the room: `seatKeys` maps a seat to
 * the person key sitting there (see avatarKey). Unknown people and guests have
 * no props; a room prop shows only at its listed seats.
 */
export function propPlacements(
  seatKeys: ReadonlyMap<number, string>,
  manifest: PropsManifest
): PropPlacement[] {
  const placements: PropPlacement[] = [];
  const seats = [...seatKeys.keys()].sort((a, b) => a - b);
  for (const seat of seats) {
    const person = seatKeys.get(seat);
    if (!person) {
      continue;
    }
    for (const entry of manifest.people[person] ?? []) {
      if (entry.frame === 'room') {
        if (!(entry.seats ?? []).includes(seat)) {
          continue;
        }
      } else if (!DESK_ANCHORS[seat]) {
        continue;
      }
      placements.push({ seat, person, file: entry.file, frame: entry.frame });
    }
  }
  return placements;
}

/** Where a prop's root goes: the seat's desk anchor, or the room origin. */
export function propTransform(placement: Pick<PropPlacement, 'seat' | 'frame'>): PropTransform {
  if (placement.frame === 'room') {
    return { position: [0, 0, 0], rotationY: 0 };
  }
  const anchor = DESK_ANCHORS[placement.seat];
  if (!anchor) {
    return { position: [0, 0, 0], rotationY: 0 };
  }
  // The prop's -Z points into the desk: north for seats facing north
  // (no turn), south for seats facing south (half a turn, which also puts +X
  // on the sitter's right, towards the west).
  return {
    position: [anchor.x, DESK_TOP, anchor.z],
    rotationY: anchor.facing === 'south' ? Math.PI : 0
  };
}

/** UV offset of the koi sheet frame shown at `seconds`. */
export function koiFrameOffset(
  seconds: number,
  sheet: Pick<KoiSheet, 'cols' | 'rows' | 'fps'> = { cols: 4, rows: 2, fps: 4 }
): { x: number; y: number } {
  const frames = Math.max(1, sheet.cols * sheet.rows);
  const raw = Number.isFinite(seconds) ? Math.floor(Math.max(0, seconds) * sheet.fps) : 0;
  const frame = raw % frames;
  return {
    x: (frame % sheet.cols) / sheet.cols,
    y: Math.floor(frame / sheet.cols) / sheet.rows
  };
}

export interface PropLayerOptions {
  root: Object3D;
  theme: RoomTheme;
  base: string;
  loader: GLTFLoader;
  requestFrame: () => void;
}

export interface PropLayer {
  /** Show the props of the people in `seatKeys` (seat -> person key). */
  sync(seatKeys: ReadonlyMap<number, string>): Promise<void>;
  /** Step the animated koi screen; true while one is on show. */
  tick(seconds: number): boolean;
  /** Placed prop roots, keyed `seat|file` (tests and debugging). */
  placed(): string[];
  dispose(): void;
}

export function createPropLayer(options: PropLayerOptions): PropLayer {
  const { root, theme, base, loader, requestFrame } = options;
  const templates = new Map<string, Promise<Object3D | null>>();
  const placed = new Map<string, Group>();
  let manifestPromise: Promise<PropsManifest | null> | null = null;
  let koi: KoiSheet | null = null;
  const koiMaps = new Set<Texture>();
  let generation = 0;
  let disposed = false;

  function loadManifest(): Promise<PropsManifest | null> {
    if (!manifestPromise) {
      manifestPromise = (async () => {
        try {
          const response = await fetch(`${base}props/manifest.json`);
          if (!response.ok) {
            return null;
          }
          const manifest = (await response.json()) as PropsManifest;
          koi = manifest.koi ?? null;
          return manifest;
        } catch {
          // A theme without props (diorama) simply shows none.
          return null;
        }
      })();
    }
    return manifestPromise;
  }

  function loadTemplate(file: string): Promise<Object3D | null> {
    const cached = templates.get(file);
    if (cached) {
      return cached;
    }
    const promise = (async () => {
      try {
        const gltf = await loader.loadAsync(`${base}props/${file}`);
        applyThemeMaterials(gltf.scene, theme, { lit: theme === 'diorama' });
        return gltf.scene;
      } catch {
        return null;
      }
    })();
    templates.set(file, promise);
    return promise;
  }

  function collectKoi(object: Object3D): void {
    if (!koi) {
      return;
    }
    object.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) {
        return;
      }
      const list: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of list) {
        const map = (material as Material & { map?: Texture | null }).map;
        if (material.name === koi?.material && map) {
          koiMaps.add(map);
        }
      }
    });
  }

  function remove(key: string): void {
    const group = placed.get(key);
    if (!group) {
      return;
    }
    root.remove(group);
    placed.delete(key);
  }

  async function sync(seatKeys: ReadonlyMap<number, string>): Promise<void> {
    if (disposed) {
      return;
    }
    const run = ++generation;
    const manifest = await loadManifest();
    if (disposed || run !== generation) {
      return;
    }
    const wanted = manifest ? propPlacements(seatKeys, manifest) : [];
    const keys = new Set(wanted.map((item) => `${item.seat}|${item.file}`));
    for (const key of [...placed.keys()]) {
      if (!keys.has(key)) {
        remove(key);
      }
    }
    const loaded = new Map<string, Object3D | null>();
    await Promise.all(
      [...new Set(wanted.map((item) => item.file))].map(async (file) => {
        loaded.set(file, await loadTemplate(file));
      })
    );
    if (disposed || run !== generation) {
      return;
    }
    for (const item of wanted) {
      const key = `${item.seat}|${item.file}`;
      const template = loaded.get(item.file);
      if (placed.has(key) || !template) {
        continue;
      }
      const group = new Group();
      group.name = `prop-seat-${item.seat}-${item.file.replace(/\.glb$/, '').replace('/', '-')}`;
      group.add(template.clone(true));
      const transform = propTransform(item);
      group.position.set(...transform.position);
      group.rotation.y = transform.rotationY;
      collectKoi(group);
      root.add(group);
      placed.set(key, group);
    }
    requestFrame();
  }

  function tick(seconds: number): boolean {
    if (!koi || koiMaps.size === 0) {
      return false;
    }
    const offset = koiFrameOffset(seconds, koi);
    for (const map of koiMaps) {
      if (map.offset.x !== offset.x || map.offset.y !== offset.y) {
        map.offset.set(offset.x, offset.y);
      }
    }
    return true;
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    generation += 1;
    for (const key of [...placed.keys()]) {
      remove(key);
    }
    for (const promise of templates.values()) {
      void promise.then((template) => {
        if (template) {
          disposeObject(template);
        }
      });
    }
    templates.clear();
    koiMaps.clear();
  }

  return { sync, tick, placed: () => [...placed.keys()], dispose };
}
