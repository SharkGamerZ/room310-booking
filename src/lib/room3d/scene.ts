/**
 * Assembling the room scene from the room spec and the generated furniture.
 *
 * Coordinates: `roomSpec()` is in centimetres with x to the right and y
 * towards the door (south), z up. The scene uses metres with y up:
 *
 *   scene x = spec x / 100
 *   scene y = spec z / 100
 *   scene z = spec y / 100
 *
 * So the north (window) wall is at z = 0, the south (door) wall at z = 3.8,
 * west at x = 0 and east at x = 6. Assets are authored in metres, stand on
 * y = 0 and face -Y in Blender, which becomes +Z (south) in three.js; their
 * `rotation.y` therefore turns 0 = south, PI/2 = east, PI = north and
 * -PI/2 = west.
 *
 * Everything is drawn with unlit materials in the palette's lit tone: the
 * pixel pass in renderer.ts supplies the two-step toon shading and snaps the
 * result back to `docs/art/palette.json`.
 */

import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  RingGeometry,
  SRGBColorSpace,
  Vector3,
  type Material,
  type Texture
} from 'three';
import paletteJson from '../../../docs/art/palette.json';
import type { SeatViewState } from '../seat-view';
import { backWalls, type ViewIndex, type WallSide } from './camera';
import type { Box, RoomSpec, SeatSpec } from './spec';

/** Palette groups are the only colour source; indices are documented in STYLE.md. */
const PALETTE = paletteJson.colours;
const GROUPS: Record<string, number[]> = paletteJson.groups;

function colour(index: number): number {
  return Number.parseInt(PALETTE[index].slice(1), 16);
}

function unit(index: number): Color {
  return new Color(colour(index));
}

/** Lit tone of the palette group used by each glb material. */
const ASSET_COLOUR: Record<string, number> = {
  floor: GROUPS.floor[2],
  'wall-white': GROUPS['wall-white'][2],
  'wall-red': GROUPS['wall-red'][2],
  desk: GROUPS.desk[2],
  'chair-red': GROUPS['chair-red'][2],
  'chair-black': GROUPS['chair-black'][2],
  metal: GROUPS.metal[2],
  'plastic-dark': GROUPS['plastic-dark'][2],
  screen: GROUPS.screen[2],
  wood: GROUPS.wood[2],
  plant: GROUPS.plant[2],
  skin: GROUPS.skin[2],
  hair: GROUPS.hair[0],
  cloth: GROUPS.cloth[8]
};

/** Which chairs are red, matching the scan (black mesh for 4, 5, 9, 10). */
const BLACK_CHAIRS = new Set([4, 5, 9, 10]);

/** Seats with an ultra-wide monitor (owner, 2026-12-04). 7 and 9 have none. */
const ULTRAWIDE_SEATS = new Set([1, 2, 3, 4, 5, 6, 8, 10]);

/** Seat 4 and 5 sit 75 cm apart on the 158 cm desk D; ease the monitors apart. */
const MONITOR_X_OFFSET: Record<number, number> = { 4: -0.02, 5: 0.02 };

const WALL_THICKNESS = 0.1;
const FRONT_WALL_HEIGHT = 0.15;
const TILE_WIDTH = 0.6;
const TILE_DEPTH = 0.3;
const TILE_GAP = 0.03;
const FLOOR_TILE_Y = 0.0;
const FLOOR_SEED = 0x310;

/** Chair seat height from src/lib/layout.ts (`heights.seat`, 45 cm). */
export const SEAT_HEIGHT = 0.45;

/** Seated avatar origin above the theme chair cushion, metres. */
export const SEAT_CUSHION_HEIGHT = 0.48;

/**
 * Tap target footprint, metres. Kept as wide as the old seat disc so a tap
 * anywhere on the chair footprint still resolves to its seat.
 */
export const SEAT_DISC_X = 0.38;
export const SEAT_DISC_Z = 0.32;

/** Small floor ring around the chair base, metres. */
export const SEAT_RING_RADIUS = 0.3;

export type SeatDiscState = SeatViewState | 'unavailable';

export interface SeatAnchor {
  /** Seat centre on the floor, metres, y = 0. */
  position: Vector3;
  /** Rotation around y in radians: 0 = facing +Z (south). */
  facing: number;
  /** Cushion top under the hips, metres. Defaults to SEAT_HEIGHT. */
  height?: number;
}

export interface RoomScene {
  root: Group;
  setView(k: ViewIndex): void;
  setSeatState(n: number, state: SeatDiscState, selected: boolean): void;
  /** Occupied seats hide their marker; the avatar carries the state instead. */
  setOccupied(n: number, occupied: boolean): void;
  seatAnchor(n: number): SeatAnchor;
  /** Date-driven details (the December tree); theme models only. */
  setDate?(date: string): void;
  /** Release every geometry, material and texture owned by this scene. */
  dispose(): void;
}

/** Seat groups, floor rings and hotspots, shared by both room builders. */
export interface SeatLayer {
  setSeatState(n: number, state: SeatDiscState, selected: boolean): void;
  setOccupied(n: number, occupied: boolean): void;
  seatAnchor(n: number): SeatAnchor;
}

/** Ring colour per seat state, using the app's own state colours. */
const SEAT_STATE_COLOUR: Record<SeatDiscState, number> = {
  free: 0x267259,
  taken: 0x8b969f,
  mine: 0x16705b,
  fixed: 0x8c5d17,
  'mine-fixed': 0x16705b,
  released: 0x2d7350,
  partial: 0x2d7350,
  unavailable: 0x71828b
};

interface SeatVisual {
  ring: Mesh;
  ringMaterial: MeshBasicMaterial;
  selectedRing: Mesh;
  hatch: Mesh;
  state: SeatDiscState;
  selected: boolean;
  occupied: boolean;
}

const FACING_ANGLE: Record<'n' | 'e' | 's' | 'w', number> = {
  n: Math.PI,
  e: Math.PI / 2,
  s: 0,
  w: -Math.PI / 2
};

/** Anchor from the room spec, used by the furniture fallback and by tests. */
export function specSeatAnchor(seat: SeatSpec): SeatAnchor {
  return {
    position: new Vector3(seat.x / 100, 0, seat.y / 100),
    facing: FACING_ANGLE[seat.facing],
    height: SEAT_HEIGHT
  };
}

/** Seeded PRNG, so the floor looks the same on every load and in tests. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Flat up-facing quads for the floor, one per tile, in a single geometry.
 * A few tiles take the shadow tone; the rest are the lit beige. The grout is
 * the top of the slab below, visible in the 3 cm gaps.
 */
function buildFloorGeometry(width: number, depth: number): BufferGeometry {
  const positions: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  const random = mulberry32(FLOOR_SEED);

  const columns = Math.ceil(width / TILE_WIDTH);
  const rows = Math.ceil(depth / TILE_DEPTH);
  const tileColour = unit(GROUPS.floor[2]);
  const shadowColour = unit(GROUPS.floor[1]);
  let vertex = 0;

  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x0 = column * TILE_WIDTH;
      const z0 = row * TILE_DEPTH;
      const x1 = Math.min(width, x0 + TILE_WIDTH);
      const z1 = Math.min(depth, z0 + TILE_DEPTH);
      const left = x0 + TILE_GAP / 2;
      const right = x1 - TILE_GAP / 2;
      const near = z0 + TILE_GAP / 2;
      const far = z1 - TILE_GAP / 2;
      if (right - left <= 0 || far - near <= 0) {
        continue;
      }

      // About one tile in five is in the floor shadow tone; two draws make the
      // sparse pattern less regular than a single threshold.
      const cluster = random();
      const jitter = random();
      const shade = cluster * 0.72 + jitter * 0.28 < 0.24;
      const tint = shade ? shadowColour : tileColour;

      positions.push(
        left,
        FLOOR_TILE_Y,
        near,
        right,
        FLOOR_TILE_Y,
        near,
        right,
        FLOOR_TILE_Y,
        far,
        left,
        FLOOR_TILE_Y,
        far
      );
      for (let corner = 0; corner < 4; corner += 1) {
        colours.push(tint.r, tint.g, tint.b);
      }
      // Up-facing winding (x cross z points down, so reverse the quad).
      indices.push(vertex, vertex + 2, vertex + 1, vertex, vertex + 3, vertex + 2);
      vertex += 4;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  geometry.setIndex(indices);
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) {
    normals[i] = 1;
  }
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  return geometry;
}

/**
 * Diagonal hatch clipped to an ellipse, built as thin flat quads. A booked
 * seat gets this instead of a texture, so the scene stays DOM-free in tests.
 */
function buildHatchGeometry(a: number, b: number): BufferGeometry {
  const positions: number[] = [];
  const step = 0.045;
  const halfWidth = 0.008;
  const invA2 = 1 / (a * a);
  const invB2 = 1 / (b * b);
  const quadratic = 0.5 * (invA2 + invB2);
  const limit = Math.sqrt(2) * Math.max(a, b);
  const diagonal = Math.SQRT1_2;
  const normalX = Math.SQRT1_2;
  const normalZ = -Math.SQRT1_2;

  for (let offset = -limit; offset <= limit; offset += step) {
    const constant = 0.5 * offset * offset * (invA2 + invB2) - 1;
    const linear = offset * (invA2 - invB2);
    const discriminant = linear * linear - 4 * quadratic * constant;
    if (discriminant <= 0) {
      continue;
    }
    const root = Math.sqrt(discriminant);
    const t0 = (-linear - root) / (2 * quadratic);
    const t1 = (-linear + root) / (2 * quadratic);

    const p0x = offset * normalX + t0 * diagonal;
    const p0z = offset * normalZ + t0 * diagonal;
    const p1x = offset * normalX + t1 * diagonal;
    const p1z = offset * normalZ + t1 * diagonal;
    const hx = halfWidth * normalX;
    const hz = halfWidth * normalZ;

    const ax = p0x - hx;
    const az = p0z - hz;
    const bx = p1x - hx;
    const bz = p1z - hz;
    const cx = p1x + hx;
    const cz = p1z + hz;
    const dx = p0x + hx;
    const dz = p0z + hz;

    // Clockwise seen from +Y, so the quads are front-facing from above.
    positions.push(ax, 0, az, cx, 0, cz, bx, 0, bz);
    positions.push(ax, 0, az, dx, 0, dz, cx, 0, cz);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const TEXTURE_KEYS = [
  'map',
  'alphaMap',
  'emissiveMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'lightMap',
  'envMap',
  'specularMap',
  'bumpMap',
  'displacementMap'
] as const;

/**
 * Dispose every geometry, material and texture below `root`, then detach it.
 * The theme switch calls this on the old room so GPU memory does not grow with
 * each Pixel/3D toggle.
 */
export function disposeObject(root: Object3D): void {
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();

  root.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh && mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    const material = mesh.material;
    const list = Array.isArray(material) ? material : material ? [material] : [];
    for (const item of list) {
      if (!item || materials.has(item)) {
        continue;
      }
      materials.add(item);
      const record = item as unknown as Record<string, unknown>;
      for (const key of TEXTURE_KEYS) {
        const texture = record[key];
        if (texture && (texture as Texture).isTexture) {
          textures.add(texture as Texture);
        }
      }
    }
  });

  root.clear();
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) texture.dispose();
}

/**
 * Small floor rings and seat hotspot groups. Both the furniture fallback and
 * the theme room.glb use the same layer, so tap, hover and selection behave the
 * same whichever model is on screen. Theme scenes pass the chair-based anchors;
 * without them the room spec positions are used.
 */
export function createSeatLayer(
  parent: Group,
  spec: RoomSpec,
  anchors?: ReadonlyMap<number, SeatAnchor>
): SeatLayer {
  const seats = new Map<number, SeatVisual>();

  const ringGeometry = new RingGeometry(0.74, 1, 40);
  ringGeometry.rotateX(-Math.PI / 2);
  const selectedRingGeometry = new RingGeometry(1.1, 1.22, 40);
  selectedRingGeometry.rotateX(-Math.PI / 2);
  const hitGeometry = new CircleGeometry(1, 40);
  hitGeometry.rotateX(-Math.PI / 2);
  const hatchGeometry = buildHatchGeometry(0.17, 0.15);

  const selectedMaterial = new MeshBasicMaterial({
    color: colour(GROUPS.cloth[8]),
    depthWrite: false
  });
  const hatchMaterial = new MeshBasicMaterial({
    color: colour(GROUPS.metal[1]),
    depthWrite: false
  });
  // The large keep-the-tap-target disc is not drawn, only raycast.
  const hitMaterial = new MeshBasicMaterial({
    visible: false,
    side: DoubleSide
  });

  function apply(n: number): void {
    const visual = seats.get(n);
    if (!visual) {
      return;
    }
    const marker = !visual.occupied;
    visual.ringMaterial.color.setHex(
      SEAT_STATE_COLOUR[visual.state],
      SRGBColorSpace
    );
    visual.ring.visible = marker;
    visual.hatch.visible = marker && visual.state === 'taken';
    visual.selectedRing.visible = marker && visual.selected;
  }

  for (const seat of spec.seats) {
    const anchor = anchors?.get(seat.number) ?? specSeatAnchor(seat);
    const group = new Group();
    group.name = `seat-${seat.number}`;
    group.position.set(anchor.position.x, 0, anchor.position.z);
    parent.add(group);

    const ringMaterial = new MeshBasicMaterial({
      color: SEAT_STATE_COLOUR.free,
      depthWrite: false
    });
    const ring = new Mesh(ringGeometry, ringMaterial);
    ring.name = `seat-${seat.number}-disc`;
    ring.position.y = 0.006;
    ring.scale.setScalar(SEAT_RING_RADIUS);
    group.add(ring);

    const hatch = new Mesh(hatchGeometry, hatchMaterial);
    hatch.name = `seat-${seat.number}-hatch`;
    hatch.position.y = 0.0075;
    hatch.visible = false;
    group.add(hatch);

    const selectedRing = new Mesh(selectedRingGeometry, selectedMaterial);
    selectedRing.name = `seat-${seat.number}-selected`;
    selectedRing.position.y = 0.009;
    selectedRing.scale.setScalar(SEAT_RING_RADIUS);
    selectedRing.visible = false;
    group.add(selectedRing);

    const hit = new Mesh(hitGeometry, hitMaterial);
    hit.name = `seat-${seat.number}-hit`;
    hit.position.y = 0.004;
    hit.scale.set(SEAT_DISC_X, 1, SEAT_DISC_Z);
    group.add(hit);

    seats.set(seat.number, {
      ring,
      ringMaterial,
      selectedRing,
      hatch,
      state: 'free',
      selected: false,
      occupied: false
    });
  }

  function setSeatState(n: number, state: SeatDiscState, selected: boolean): void {
    const visual = seats.get(n);
    if (!visual) {
      return;
    }
    visual.state = state;
    visual.selected = selected;
    apply(n);
  }

  function setOccupied(n: number, occupied: boolean): void {
    const visual = seats.get(n);
    if (!visual) {
      return;
    }
    visual.occupied = occupied;
    apply(n);
  }

  function seatAnchor(n: number): SeatAnchor {
    const seat = spec.seats.find((candidate) => candidate.number === n);
    if (!seat) {
      throw new Error(`roomSpec has no seat ${n}`);
    }
    const anchor = anchors?.get(n) ?? specSeatAnchor(seat);
    return {
      position: anchor.position.clone(),
      facing: anchor.facing,
      height: anchor.height ?? SEAT_HEIGHT
    };
  }

  for (const seat of spec.seats) {
    setSeatState(seat.number, 'free', false);
  }

  return { setSeatState, setOccupied, seatAnchor };
}

export function buildRoomScene(
  spec: RoomSpec,
  assets: Record<string, Object3D>
): RoomScene {
  const root = new Group();
  root.name = 'room';

  const solidCache = new Map<number, MeshBasicMaterial>();
  function solid(index: number): MeshBasicMaterial {
    const cached = solidCache.get(index);
    if (cached) {
      return cached;
    }
    const material = new MeshBasicMaterial({ color: colour(index) });
    solidCache.set(index, material);
    return material;
  }

  const capMaterial = solid(GROUPS['wall-white'][1]);
  const materialBySource = new WeakMap<Material, Material>();

  function assetMaterial(material: Material): Material {
    if ((material as MeshBasicMaterial).isMeshBasicMaterial) {
      return material;
    }
    const cached = materialBySource.get(material);
    if (cached) {
      return cached;
    }
    const source = material as Material & { map?: Texture | null };
    let next: MeshBasicMaterial;
    if (material.name === 'whiteboard' && source.map) {
      next = new MeshBasicMaterial({
        map: source.map,
        color: 0xffffff,
        side: material.side,
        transparent: material.transparent,
        alphaTest: material.alphaTest
      });
    } else {
      next = new MeshBasicMaterial({
        color: colour(ASSET_COLOUR[material.name] ?? GROUPS.desk[2]),
        side: material.side,
        transparent: material.transparent,
        alphaTest: material.alphaTest
      });
    }
    next.name = material.name;
    materialBySource.set(material, next);
    return next;
  }

  /** Asset footprints, used to shrink a model into its spec box if needed. */
  const sizeCache = new Map<string, Vector3 | null>();
  function assetSize(kind: string): Vector3 | null {
    if (sizeCache.has(kind)) {
      return sizeCache.get(kind) ?? null;
    }
    const template = assets[kind];
    if (!template) {
      sizeCache.set(kind, null);
      return null;
    }
    const bounds = new Box3().setFromObject(template);
    const size = new Vector3();
    bounds.getSize(size);
    if (
      !Number.isFinite(size.x) ||
      !Number.isFinite(size.y) ||
      !Number.isFinite(size.z) ||
      size.x <= 0 ||
      size.z <= 0
    ) {
      sizeCache.set(kind, null);
      return null;
    }
    sizeCache.set(kind, size);
    return size;
  }

  function cloneAsset(kind: string, name: string): Object3D {
    const template = assets[kind];
    if (!template) {
      // Placeholder keeps the scene usable if one glb node is missing.
      const empty = new Group();
      empty.name = name;
      return empty;
    }
    const clone = template.clone(true);
    clone.name = name;
    clone.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) {
        return;
      }
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(assetMaterial);
      } else if (mesh.material) {
        mesh.material = assetMaterial(mesh.material);
      }
    });
    return clone;
  }

  function boxRotation(box: Box): number {
    // Desk C is measured 80 x 160 and is the only desk turned sideways.
    if (box.kind === 'desk') {
      return box.w < box.d ? Math.PI / 2 : 0;
    }
    // The printer is 60 x 40 and fills its 60 x 40 side desk; turning it would
    // overhang the desks either side, so its screen looks along the passage
    // rather than exactly east.
    if (box.kind === 'printer') {
      return 0;
    }
    return box.facing ? FACING_ANGLE[box.facing] : 0;
  }

  /**
   * Put one glb node at a spec box. If the generated footprint is a little
   * larger than the measured box (drawers, FPGA, cupboards, the narrower side
   * desks), shrink x and z to fit; height is always left as modelled.
   */
  function placeBox(box: Box, name = box.id, kind = box.kind): Object3D {
    const object = cloneAsset(kind, name);
    const rotation = boxRotation(box);
    object.position.set(
      (box.x + box.w / 2) / 100,
      box.z / 100,
      (box.y + box.d / 2) / 100
    );
    object.rotation.y = rotation;

    const size = assetSize(kind);
    if (size) {
      const turned = Math.abs(Math.sin(rotation)) > 0.5;
      const allowedX = (turned ? box.d : box.w) / 100;
      const allowedZ = (turned ? box.w : box.d) / 100;
      object.scale.x = Math.min(1, allowedX / size.x);
      object.scale.z = Math.min(1, allowedZ / size.z);
    }
    return object;
  }

  // ---------------------------------------------------------------- floor

  const floor = new Group();
  floor.name = 'floor';
  root.add(floor);

  const grout = new Mesh(
    new BoxGeometry(spec.width / 100, 0.02, spec.depth / 100),
    solid(GROUPS.floor[0])
  );
  grout.name = 'floor-grout';
  grout.position.set(spec.width / 200, -0.02, spec.depth / 200);
  floor.add(grout);

  const tiles = new Mesh(
    buildFloorGeometry(spec.width / 100, spec.depth / 100),
    new MeshBasicMaterial({ vertexColors: true })
  );
  tiles.name = 'floor-tiles';
  floor.add(tiles);

  // ---------------------------------------------------------------- walls

  function wallSegment(
    parent: Group,
    name: string,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    wallColour: number
  ): Mesh {
    const geometry = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
    const wallMaterial = solid(wallColour);
    // BoxGeometry material order: +x, -x, +y (top cap), -y, +z, -z.
    const mesh = new Mesh(geometry, [
      wallMaterial,
      wallMaterial,
      capMaterial,
      wallMaterial,
      wallMaterial,
      wallMaterial
    ]);
    mesh.name = name;
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    parent.add(mesh);
    return mesh;
  }

  const fullWalls = {} as Record<WallSide, Group>;
  const lowWalls = {} as Record<WallSide, Group>;

  for (const side of ['n', 'e', 's', 'w'] as const) {
    const wall = spec.walls.find((candidate) => candidate.side === side);
    if (!wall) {
      throw new Error(`roomSpec has no ${side} wall`);
    }
    const wallColour =
      wall.colour === 'red' ? GROUPS['wall-red'][2] : GROUPS['wall-white'][2];

    const full = new Group();
    full.name = `wall-${side}-full`;
    const low = new Group();
    low.name = `wall-${side}-low`;
    root.add(full, low);
    fullWalls[side] = full;
    lowWalls[side] = low;

    const width = spec.width / 100;
    const depth = spec.depth / 100;
    const height = spec.height / 100;

    if (side === 'n') {
      const opening = wall.openings.find((item) => item.kind === 'window');
      const from = opening ? opening.from / 100 : width / 2;
      const to = opening ? opening.to / 100 : width / 2;
      const bottom = opening ? opening.bottom / 100 : 0;
      const top = opening ? opening.top / 100 : height;
      wallSegment(full, 'wall-n-left', -WALL_THICKNESS, from, 0, height, -WALL_THICKNESS, 0, wallColour);
      wallSegment(full, 'wall-n-right', to, width + WALL_THICKNESS, 0, height, -WALL_THICKNESS, 0, wallColour);
      wallSegment(full, 'wall-n-sill', from, to, 0, bottom, -WALL_THICKNESS, 0, wallColour);
      wallSegment(full, 'wall-n-head', from, to, top, height, -WALL_THICKNESS, 0, wallColour);
      wallSegment(low, 'wall-n-low', -WALL_THICKNESS, width + WALL_THICKNESS, 0, FRONT_WALL_HEIGHT, -WALL_THICKNESS, 0, wallColour);
    } else if (side === 's') {
      const opening = wall.openings.find((item) => item.kind === 'door');
      const from = opening ? opening.from / 100 : width / 2;
      const to = opening ? opening.to / 100 : width / 2;
      const top = opening ? opening.top / 100 : height;
      wallSegment(full, 'wall-s-left', -WALL_THICKNESS, from, 0, height, depth, depth + WALL_THICKNESS, wallColour);
      wallSegment(full, 'wall-s-right', to, width + WALL_THICKNESS, 0, height, depth, depth + WALL_THICKNESS, wallColour);
      wallSegment(full, 'wall-s-head', from, to, top, height, depth, depth + WALL_THICKNESS, wallColour);
      wallSegment(low, 'wall-s-left-low', -WALL_THICKNESS, from, 0, FRONT_WALL_HEIGHT, depth, depth + WALL_THICKNESS, wallColour);
      wallSegment(low, 'wall-s-right-low', to, width + WALL_THICKNESS, 0, FRONT_WALL_HEIGHT, depth, depth + WALL_THICKNESS, wallColour);
    } else if (side === 'e') {
      wallSegment(full, 'wall-e', width, width + WALL_THICKNESS, 0, height, 0, depth, wallColour);
      wallSegment(low, 'wall-e-low', width, width + WALL_THICKNESS, 0, FRONT_WALL_HEIGHT, 0, depth, wallColour);
    } else {
      wallSegment(full, 'wall-w', -WALL_THICKNESS, 0, 0, height, 0, depth, wallColour);
      wallSegment(low, 'wall-w-low', -WALL_THICKNESS, 0, 0, FRONT_WALL_HEIGHT, 0, depth, wallColour);
    }
  }

  // White protection panels at 75-110 cm on both side walls.
  const panelThickness = 0.018;
  const panelHeight = 0.35;
  for (const [side, x0, x1] of [
    ['w', 0, panelThickness],
    ['e', spec.width / 100 - panelThickness, spec.width / 100]
  ] as const) {
    const panel = new Mesh(
      new BoxGeometry(x1 - x0, panelHeight, 3.78),
      solid(GROUPS.metal[2])
    );
    panel.name = `protection-${side}`;
    panel.position.set(
      (x0 + x1) / 2,
      0.75 + panelHeight / 2,
      0.01 + 3.78 / 2
    );
    fullWalls[side].add(panel);
  }

  // Window blinds and the whiteboard live on the north wall and disappear
  // with it when that wall is cut in front.
  const blinds = cloneAsset('window-blinds', 'window-blinds');
  const northWall = spec.walls.find((wall) => wall.side === 'n');
  const windowOpening = northWall?.openings.find((item) => item.kind === 'window');
  if (windowOpening) {
    blinds.position.set(
      (windowOpening.from + windowOpening.to) / 200,
      windowOpening.bottom / 100,
      0.025
    );
  }
  fullWalls.n.add(blinds);

  for (const box of spec.boxes) {
    if (box.kind === 'whiteboard') {
      fullWalls.n.add(placeBox(box));
    } else if (box.kind === 'cupboard') {
      fullWalls.s.add(placeBox(box));
    }
  }

  // The door recess outside the south wall: floor, side walls, end wall and
  // the glass door. It only shows when the south wall is a back wall.
  const recessBox = spec.boxes.find((box) => box.kind === 'door-recess');
  const recess = new Group();
  recess.name = 'door-recess';
  root.add(recess);

  if (recessBox) {
    const x0 = recessBox.x / 100;
    const x1 = (recessBox.x + recessBox.w) / 100;
    const z0 = recessBox.y / 100;
    const z1 = (recessBox.y + recessBox.d) / 100;
    const wallColour = GROUPS['wall-white'][2];

    const recessFloor = new Mesh(
      new BoxGeometry(x1 - x0, 0.02, z1 - z0),
      solid(GROUPS.floor[1])
    );
    recessFloor.name = 'door-recess-floor';
    recessFloor.position.set((x0 + x1) / 2, -0.01, (z0 + z1) / 2);
    recess.add(recessFloor);

    const doorWidth = 0.9;
    const doorHeight = 2.05;
    const recessHeight = doorHeight;
    const doorLeft = (x0 + x1) / 2 - doorWidth / 2;
    const doorRight = doorLeft + doorWidth;
    // The recess walls stop at the door head, so they stay hidden behind the
    // full south wall in views 2 and 3 instead of rising over the room.
    wallSegment(recess, 'door-recess-w', x0 - WALL_THICKNESS, x0, 0, recessHeight, z0, z1, wallColour);
    wallSegment(recess, 'door-recess-e', x1, x1 + WALL_THICKNESS, 0, recessHeight, z0, z1, wallColour);
    wallSegment(recess, 'door-end-left', x0, doorLeft, 0, recessHeight, z1, z1 + WALL_THICKNESS, wallColour);
    wallSegment(recess, 'door-end-right', doorRight, x1, 0, recessHeight, z1, z1 + WALL_THICKNESS, wallColour);

    const door = cloneAsset('door', 'door');
    door.position.set((x0 + x1) / 2, 0, z1 + WALL_THICKNESS / 2);
    door.rotation.y = FACING_ANGLE.n;
    recess.add(door);
  }

  // ------------------------------------------------------------- furniture

  for (const box of spec.boxes) {
    if (
      box.kind === 'chair' ||
      box.kind === 'door-recess' ||
      box.kind === 'whiteboard' ||
      box.kind === 'cupboard'
    ) {
      continue;
    }
    root.add(placeBox(box));
  }

  const deskById = new Map<string, Box>();
  for (const box of spec.boxes) {
    if (box.kind === 'desk') {
      deskById.set(box.id.replace(/^desk-/, ''), box);
    }
  }

  function deskTop(box: Box): number {
    return (box.z + box.h) / 100;
  }

  for (const seat of spec.seats) {
    const desk = deskById.get(seat.desk);
    if (!desk) {
      continue;
    }
    const deskFrontZ =
      seat.facing === 's' ? desk.y / 100 : (desk.y + desk.d) / 100;
    const intoDesk = seat.facing === 's' ? 1 : -1;
    const deskY = deskTop(desk);
    const nudge = seat.number % 2 === 0 ? 0.012 : 0;

    if (ULTRAWIDE_SEATS.has(seat.number)) {
      const monitor = cloneAsset('monitor-ultrawide', `monitor-${seat.number}`);
      monitor.position.set(
        seat.x / 100 + (MONITOR_X_OFFSET[seat.number] ?? 0),
        deskY,
        deskFrontZ + intoDesk * (0.35 + nudge)
      );
      monitor.rotation.y = seat.facing === 's' ? Math.PI : 0;
      root.add(monitor);
    }

    const keyboard = cloneAsset('keyboard', `keyboard-${seat.number}`);
    keyboard.position.set(
      seat.x / 100,
      deskY,
      deskFrontZ + intoDesk * 0.15
    );
    keyboard.rotation.y = seat.facing === 's' ? Math.PI : 0;
    root.add(keyboard);
  }

  // ------------------------------------------------------------ seat rings

  const seatLayer = createSeatLayer(root, spec);

  for (const seat of spec.seats) {
    const group = root.getObjectByName(`seat-${seat.number}`);
    if (!group) {
      continue;
    }
    const chairKind = BLACK_CHAIRS.has(seat.number) ? 'chair-black' : 'chair';
    const chair = cloneAsset(chairKind, `chair-${seat.number}`);
    chair.rotation.y = FACING_ANGLE[seat.facing];
    group.add(chair);
  }

  // ---------------------------------------------------------------- views

  function setView(k: ViewIndex): void {
    const back = backWalls(k);
    for (const side of ['n', 'e', 's', 'w'] as const) {
      const isBack = back.includes(side);
      fullWalls[side].visible = isBack;
      lowWalls[side].visible = !isBack;
    }
    recess.visible = back.includes('s');
  }

  setView(0);

  return {
    root,
    setView,
    setSeatState: seatLayer.setSeatState,
    setOccupied: seatLayer.setOccupied,
    seatAnchor: seatLayer.seatAnchor,
    dispose: () => disposeObject(root)
  };
}
