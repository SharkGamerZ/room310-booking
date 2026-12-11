/**
 * Time of day for the habbo room: the hour on the slider drives the light.
 *
 * Everything here is lazy-loaded by `life.ts`. The grade, the sun patch and the
 * window sky repaint work in both themes (the diorama's sky is one baked colour
 * on the north wall's `glow` primitive, repainted the same way).
 * The room is unlit (flat colours), so the light is built from three cheap,
 * pixel-art friendly parts:
 *
 *   - a colour grade: each room material's colour is multiplied by a tint
 *     (warm morning, neutral midday, golden afternoon, blue dusk), so the
 *     whole picture shifts together and stays palette-clean;
 *   - a stepped sun patch: the window panes projected onto the floor and the
 *     desk tops by a sun that moves through the day, drawn as two flat steps
 *     (core and penumbra) with the window's mullion shadow between the panes;
 *   - the sky: the window glass vertices are repainted in three stepped bands.
 *
 * December in Rome is low-sun, so the stylised sun climbs from 18 degrees at
 * 08:00 to 34 at noon and sets by 17:30. At 16 the light turns golden, at 18
 * the room is lamp-lit (warm and dim) under a cool blue window, and the
 * screens and lamps take over.
 */

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  type Material,
  type Object3D
} from 'three';
import { DIORAMA_GLOW_BOOST } from './materials';
import { roomSpec } from './spec';

export interface LightState {
  hour: number;
  /** Sun height above the horizon, radians. */
  sunAlt: number;
  /** Horizontal travel of the light: x lean per metre of depth (z is 1). */
  sunLean: number;
  /** 0..1, how strong the sun patch is. */
  sunStrength: number;
  /** Colour of the sun patch. */
  sunColour: string;
  /** Multiplier of every room colour, per channel. */
  tint: [number, number, number];
  /** Window sky bands, top to bottom. */
  sky: [string, string, string];
  /** 0..1, how much the lamps and screens glow (evening). */
  glow: number;
  /** 0..1, how dark the evening is (stars, brighter flakes). */
  night: number;
}

interface Keyframe {
  hour: number;
  alt: number;
  lean: number;
  strength: number;
  sun: string;
  tint: [number, number, number];
  sky: [string, string, string];
  glow: number;
  night: number;
}

const DEG = Math.PI / 180;

/**
 * One keyframe per slider hour (08-20) with 07 and 21 as margins; hours in
 * between blend linearly. Midday is exactly neutral so the default room look
 * is unchanged.
 */
export const KEYFRAMES: Keyframe[] = [
  { hour: 7, alt: 10, lean: 0.9, strength: 0.0, sun: '#FFD9A0', tint: [0.92, 0.9, 0.96], sky: ['#9FB6D2', '#C9D2DE', '#EBDCCB'], glow: 0.15, night: 0.1 },
  { hour: 8, alt: 18, lean: 0.7, strength: 0.75, sun: '#FFD79A', tint: [1.0, 0.95, 0.9], sky: ['#9DB6CE', '#C3D2DE', '#EDDFCB'], glow: 0, night: 0 },
  { hour: 9, alt: 24, lean: 0.45, strength: 0.9, sun: '#FFE2AE', tint: [1.0, 0.97, 0.93], sky: ['#9CB9D2', '#BED0DD', '#E6E4D8'], glow: 0, night: 0 },
  { hour: 10, alt: 29, lean: 0.25, strength: 1.0, sun: '#FFEDC4', tint: [1.0, 0.99, 0.97], sky: ['#98B7D1', '#B9CEDC', '#DCE5E8'], glow: 0, night: 0 },
  { hour: 12, alt: 34, lean: 0.0, strength: 1.0, sun: '#FFF4D6', tint: [1.0, 1.0, 1.0], sky: ['#94B3CD', '#B4CBDB', '#D3E0E8'], glow: 0, night: 0 },
  { hour: 14, alt: 29, lean: -0.3, strength: 1.0, sun: '#FFEBBE', tint: [1.0, 0.99, 0.96], sky: ['#98B5D0', '#BBCFDC', '#DDE4E4'], glow: 0, night: 0 },
  { hour: 15, alt: 23, lean: -0.5, strength: 0.95, sun: '#FFDFA0', tint: [1.0, 0.96, 0.89], sky: ['#9AB4D2', '#CCD5DC', '#F0E0BE'], glow: 0, night: 0 },
  { hour: 16, alt: 15, lean: -0.75, strength: 0.85, sun: '#FFC77A', tint: [1.0, 0.9, 0.76], sky: ['#8FB0D9', '#EBCB93', '#F7BC7A'], glow: 0.1, night: 0 },
  { hour: 17, alt: 7, lean: -1.0, strength: 0.4, sun: '#FFAE62', tint: [0.93, 0.76, 0.68], sky: ['#6E86BD', '#E59A76', '#F2A367'], glow: 0.45, night: 0.15 },
  // Evening: the room is lamp-lit (warm, dim), only the window is cool blue.
  // The tints stay in the red-heavy half so the room never washes to lavender.
  { hour: 18, alt: 3, lean: -1.1, strength: 0.0, sun: '#FF9C58', tint: [0.86, 0.72, 0.6], sky: ['#34457C', '#5A669E', '#C08A8E'], glow: 0.9, night: 0.55 },
  { hour: 19, alt: 2, lean: -1.1, strength: 0.0, sun: '#FF9C58', tint: [0.78, 0.65, 0.53], sky: ['#233067', '#34437E', '#4B5C9B'], glow: 1.0, night: 0.9 },
  { hour: 21, alt: 2, lean: -1.1, strength: 0.0, sun: '#FF9C58', tint: [0.7, 0.58, 0.48], sky: ['#18214D', '#232F60', '#34417C'], glow: 1.0, night: 1.0 }
];

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgbToHex(rgb: [number, number, number]): string {
  const part = (value: number) =>
    Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0');
  return `#${part(rgb[0])}${part(rgb[1])}${part(rgb[2])}`;
}

export function mixColour(a: string, b: string, t: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([
    x[0] + (y[0] - x[0]) * t,
    x[1] + (y[1] - x[1]) * t,
    x[2] + (y[2] - x[2]) * t
  ]);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Light for a (possibly fractional) hour; clamped to the keyframe range. */
export function lightAt(hour: number): LightState {
  const h = Math.min(21, Math.max(7, Number.isFinite(hour) ? hour : 12));
  let index = 0;
  while (index < KEYFRAMES.length - 2 && h > KEYFRAMES[index + 1].hour) {
    index += 1;
  }
  const a = KEYFRAMES[index];
  const b = KEYFRAMES[index + 1];
  const t = Math.min(1, Math.max(0, (h - a.hour) / (b.hour - a.hour)));
  return {
    hour: h,
    sunAlt: lerp(a.alt, b.alt, t) * DEG,
    sunLean: lerp(a.lean, b.lean, t),
    sunStrength: lerp(a.strength, b.strength, t),
    sunColour: mixColour(a.sun, b.sun, t),
    tint: [
      lerp(a.tint[0], b.tint[0], t),
      lerp(a.tint[1], b.tint[1], t),
      lerp(a.tint[2], b.tint[2], t)
    ],
    sky: [
      mixColour(a.sky[0], b.sky[0], t),
      mixColour(a.sky[1], b.sky[1], t),
      mixColour(a.sky[2], b.sky[2], t)
    ],
    glow: lerp(a.glow, b.glow, t),
    night: lerp(a.night, b.night, t)
  };
}

export type Point2 = [number, number];

/**
 * Sutherland-Hodgman clip of a polygon against an axis-aligned rectangle
 * (x0, z0)-(x1, z1). Works for any convex polygon; returns [] when empty.
 */
export function clipToRect(
  polygon: Point2[],
  x0: number,
  z0: number,
  x1: number,
  z1: number
): Point2[] {
  type Edge = (p: Point2) => boolean;
  type Cut = (a: Point2, b: Point2) => Point2;
  const planes: [Edge, Cut][] = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= z0, (a, b) => [a[0] + ((b[0] - a[0]) * (z0 - a[1])) / (b[1] - a[1]), z0]],
    [(p) => p[1] <= z1, (a, b) => [a[0] + ((b[0] - a[0]) * (z1 - a[1])) / (b[1] - a[1]), z1]]
  ];
  let output = polygon;
  for (const [inside, cut] of planes) {
    const input = output;
    output = [];
    for (let i = 0; i < input.length; i += 1) {
      const current = input[i];
      const previous = input[(i + input.length - 1) % input.length];
      if (inside(current)) {
        if (!inside(previous)) {
          output.push(cut(previous, current));
        }
        output.push(current);
      } else if (inside(previous)) {
        output.push(cut(previous, current));
      }
    }
    if (output.length === 0) {
      return [];
    }
  }
  return output;
}

export interface WindowRect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** The window glass in room metres (wall n at z = 0), from export.py. */
export const WINDOW_PANES: WindowRect[] = [
  { x0: 2.5, x1: 2.995, y0: 0.88, y1: 2.35 },
  { x0: 3.005, x1: 3.5, y0: 0.88, y1: 2.35 }
];
/** Both panes as one: the penumbra ignores the mullion. */
export const WINDOW_WHOLE: WindowRect = { x0: 2.5, x1: 3.5, y0: 0.88, y1: 2.35 };

/**
 * Where a window rectangle lights a horizontal plane at height `plane`:
 * the sun's rays through the window corners, as a parallelogram on the
 * plane. Points of the window below the plane cast no light on it.
 */
export function projectWindow(
  rect: WindowRect,
  plane: number,
  alt: number,
  lean: number,
  grow = 0
): Point2[] {
  const y0 = Math.max(rect.y0 - grow, plane + 0.001);
  const y1 = rect.y1 + grow;
  if (y1 <= y0 || alt <= 0.01) {
    return [];
  }
  const run = 1 / Math.tan(alt);
  const at = (x: number, y: number): Point2 => [
    x + lean * (y - plane) * run,
    (y - plane) * run
  ];
  return [
    at(rect.x0 - grow, y0),
    at(rect.x1 + grow, y0),
    at(rect.x1 + grow, y1),
    at(rect.x0 - grow, y1)
  ];
}

interface Desk {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Interior of the room the floor patch is clipped to, metres. */
const ROOM_X0 = 0.06;
const ROOM_X1 = 5.94;
const ROOM_Z0 = 0.06;
const ROOM_Z1 = 3.74;
const DESK_TOP = 0.75;

export function deskRects(): Desk[] {
  return roomSpec()
    .boxes.filter((box) => box.kind === 'desk')
    .map((box) => ({
      x0: box.x / 100,
      x1: (box.x + box.w) / 100,
      z0: box.y / 100,
      z1: (box.y + box.d) / 100
    }));
}

/**
 * All polygons lit by the sun for one window rectangle: on the floor and on
 * each desk top. Each entry is [height, polygon].
 */
export function litPolygons(
  rect: WindowRect,
  alt: number,
  lean: number,
  desks: readonly Desk[],
  grow = 0
): [number, Point2[]][] {
  const out: [number, Point2[]][] = [];
  const floor = clipToRect(
    projectWindow(rect, 0, alt, lean, grow),
    ROOM_X0,
    ROOM_Z0,
    ROOM_X1,
    ROOM_Z1
  );
  if (floor.length >= 3) {
    out.push([0, floor]);
  }
  const top = projectWindow(rect, DESK_TOP, alt, lean, grow);
  if (top.length >= 3) {
    for (const desk of desks) {
      const clipped = clipToRect(top, desk.x0, desk.z0, desk.x1, desk.z1);
      if (clipped.length >= 3) {
        out.push([DESK_TOP, clipped]);
      }
    }
  }
  return out;
}

const PATCH_LIFT = 0.004;
/** Vertices of the biggest patch buffer: 2 panes x 6 planes x 6 fan corners. */
const MAX_VERTICES = 2 * 6 * 18 + 6 * 18;

function fillGeometry(
  geometry: BufferGeometry,
  polygons: readonly [number, Point2[]][]
): void {
  const position = geometry.getAttribute('position') as BufferAttribute;
  const array = position.array as Float32Array;
  let count = 0;
  for (const [height, polygon] of polygons) {
    for (let i = 1; i < polygon.length - 1; i += 1) {
      for (const point of [polygon[0], polygon[i], polygon[i + 1]]) {
        if (count >= MAX_VERTICES) {
          break;
        }
        array[count * 3] = point[0];
        array[count * 3 + 1] = height + PATCH_LIFT;
        array[count * 3 + 2] = point[1];
        count += 1;
      }
    }
  }
  geometry.setDrawRange(0, count);
  position.needsUpdate = true;
}

function patchMesh(name: string, colour: string, opacity: number): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array(MAX_VERTICES * 3), 3)
  );
  const material = new MeshBasicMaterial({
    color: colour,
    transparent: true,
    opacity,
    depthWrite: false,
    side: 2
  });
  material.userData.noGrade = true;
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  return mesh;
}

/** Materials whose colour the grade must not touch (lights and screens). */
const NO_GRADE =
  /^(habbo-r-(screen|code-[a-d]|led|led-blue|strip-led|tower-led|star)|glow|toy-eye.*|toy-mouth|toy-blush|toy-brow|detail-koi.*|.*-screen|.*-led.*|.*-rgb-.*)$/;

interface GradedMaterial {
  base: Color;
  /** 1 = full tint, lower for people so skin stays readable. */
  strength: number;
}

/** The light slides to a new hour at this many hours per second. */
export const HOUR_SPEED = 14;

export interface Daylight {
  /** Aim at an hour; the light slides there (or jumps with `immediate`). */
  setHour(hour: number, immediate?: boolean): void;
  /** Advance the slide; true while the light is still moving. */
  step(seconds: number): boolean;
  /** Re-grade materials that appeared since (new avatars, props). */
  refresh(): void;
  readonly state: LightState;
  dispose(): void;
}

/** Skin and hair take a gentler share of the tint than furniture. */
const PERSON_TINT = 0.65;

/**
 * The diorama bakes its window sky into the `glow` primitive of the north
 * wall: one linear colour (the habbo sky dimmed to 0.6), drawn through a
 * material whose colour is DIORAMA_GLOW_BOOST. Repainting a vertex to
 * `band / boost` gives the sky band exactly on screen.
 */
const DIORAMA_SKY_LINEAR: [number, number, number] = [0.357, 0.447, 0.479];

export function createDaylight(
  room: Object3D,
  parent: Object3D,
  theme: 'habbo' | 'diorama' = 'habbo'
): Daylight {
  const desks = deskRects();
  const core = patchMesh('sun-core', '#FFF4D6', 0.2);
  const penumbra = patchMesh('sun-penumbra', '#FFF4D6', 0.1);
  // A pale overlay is invisible on a white desk top, so the desks get their
  // own pair, in a deeper gold.
  const deskCore = patchMesh('sun-desk-core', '#FFE9A8', 0.2);
  const deskPenumbra = patchMesh('sun-desk-penumbra', '#FFE9A8', 0.1);
  parent.add(penumbra, core, deskPenumbra, deskCore);

  const graded = new Map<Material, GradedMaterial>();
  const skyAttributes: { attribute: BufferAttribute; indices: number[]; height: number[] }[] = [];
  let state = lightAt(12);
  let skyTarget: Color | null = null;

  const skyLinear =
    theme === 'diorama' ? new Color(...DIORAMA_SKY_LINEAR) : new Color('#C6D8DE');

  function isPerson(object: Object3D): boolean {
    let current: Object3D | null = object;
    while (current) {
      if (current.name.startsWith('avatar-') || current.name.startsWith('prop-')) {
        return true;
      }
      current = current.parent;
    }
    return false;
  }

  function collect(): void {
    room.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || !mesh.material || object.name.startsWith('sun-')) {
        return;
      }
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of list) {
        // Habbo rooms are flat basic materials; the diorama's people are toon
        // materials. Both carry a plain `color` the grade can multiply.
        const basic = material as MeshBasicMaterial;
        const tintable = basic.isMeshBasicMaterial || (material as { isMeshToonMaterial?: boolean }).isMeshToonMaterial;
        if (!tintable || graded.has(basic) || basic.userData.noGrade || basic.transparent) {
          continue;
        }
        if (NO_GRADE.test(basic.name)) {
          basic.userData.noGrade = true;
          continue;
        }
        graded.set(basic, {
          base: basic.color.clone(),
          strength: isPerson(object) ? PERSON_TINT : 1
        });
      }
    });
  }

  /** Find the window glass vertices: they carry the r-sky linear colour. */
  function collectSky(): void {
    const wall = room.getObjectByName('wall-n');
    if (!wall) {
      return;
    }
    wall.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) {
        return;
      }
      const geometry = mesh.geometry as BufferGeometry;
      const colours = geometry.getAttribute('color') as BufferAttribute | undefined;
      const positions = geometry.getAttribute('position') as BufferAttribute | undefined;
      if (!colours || !positions) {
        return;
      }
      const indices: number[] = [];
      const heights: number[] = [];
      for (let i = 0; i < colours.count; i += 1) {
        if (
          Math.abs(colours.getX(i) - skyLinear.r) < 0.004 &&
          Math.abs(colours.getY(i) - skyLinear.g) < 0.004 &&
          Math.abs(colours.getZ(i) - skyLinear.b) < 0.004
        ) {
          indices.push(i);
          heights.push(positions.getY(i));
        }
      }
      if (indices.length > 0) {
        skyAttributes.push({ attribute: colours, indices, height: heights });
      }
    });
  }

  function paintSky(): void {
    if (skyAttributes.length === 0) {
      return;
    }
    const [top, mid, low] = state.sky.map((hex) => new Color(hex));
    // Pre-divide by the tint so the sky keeps its own colours under the grade.
    // The diorama's sky material is not graded but boosted for the bloom.
    const [tr, tg, tb] =
      theme === 'diorama'
        ? [DIORAMA_GLOW_BOOST, DIORAMA_GLOW_BOOST, DIORAMA_GLOW_BOOST]
        : state.tint;
    skyTarget ??= new Color();
    for (const { attribute, indices, height } of skyAttributes) {
      for (let k = 0; k < indices.length; k += 1) {
        const band = height[k] > 1.8 ? top : height[k] > 1.35 ? mid : low;
        skyTarget.copy(band);
        attribute.setXYZ(
          indices[k],
          Math.min(1, skyTarget.r / tr),
          Math.min(1, skyTarget.g / tg),
          Math.min(1, skyTarget.b / tb)
        );
      }
      attribute.needsUpdate = true;
    }
  }

  function applyGrade(): void {
    const [r, g, b] = state.tint;
    for (const [material, entry] of graded) {
      const s = entry.strength;
      (material as MeshBasicMaterial).color.setRGB(
        entry.base.r * (1 + (r - 1) * s),
        entry.base.g * (1 + (g - 1) * s),
        entry.base.b * (1 + (b - 1) * s)
      );
    }
  }

  function paintSun(): void {
    const strength = state.sunStrength;
    const visible = strength > 0.02;
    core.visible = visible;
    penumbra.visible = visible;
    deskCore.visible = visible;
    deskPenumbra.visible = visible;
    if (!visible) {
      return;
    }
    (core.material as MeshBasicMaterial).color.set(state.sunColour);
    (penumbra.material as MeshBasicMaterial).color.set(state.sunColour);
    (core.material as MeshBasicMaterial).opacity = 0.5 * strength;
    (penumbra.material as MeshBasicMaterial).opacity = 0.24 * strength;
    const deskColour = mixColour(state.sunColour, '#FFC24A', 0.45);
    (deskCore.material as MeshBasicMaterial).color.set(deskColour);
    (deskPenumbra.material as MeshBasicMaterial).color.set(deskColour);
    (deskCore.material as MeshBasicMaterial).opacity = 0.56 * strength;
    (deskPenumbra.material as MeshBasicMaterial).opacity = 0.28 * strength;
    const wide: [number, Point2[]][] = litPolygons(
      WINDOW_WHOLE,
      state.sunAlt,
      state.sunLean,
      desks,
      0.07
    );
    const panes: [number, Point2[]][] = WINDOW_PANES.flatMap((pane) =>
      litPolygons(pane, state.sunAlt, state.sunLean, desks)
    );
    fillGeometry(penumbra.geometry, wide.filter(([height]) => height === 0));
    fillGeometry(core.geometry, panes.filter(([height]) => height === 0));
    fillGeometry(deskPenumbra.geometry, wide.filter(([height]) => height > 0));
    fillGeometry(deskCore.geometry, panes.filter(([height]) => height > 0));
  }

  collect();
  collectSky();

  let target: number | null = null;
  let shown: number | null = null;

  function show(hour: number): void {
    shown = hour;
    state = lightAt(hour);
    applyGrade();
    paintSky();
    paintSun();
  }

  function setHour(hour: number, immediate = false): void {
    if (!Number.isFinite(hour)) {
      return;
    }
    target = hour;
    if (immediate || shown === null) {
      show(hour);
    }
  }

  function step(seconds: number): boolean {
    if (target === null || shown === null || shown === target) {
      return false;
    }
    const delta = target - shown;
    const move = Math.min(Math.abs(delta), HOUR_SPEED * Math.max(0, seconds));
    show(move >= Math.abs(delta) ? target : shown + Math.sign(delta) * move);
    return shown !== target;
  }

  function refresh(): void {
    collect();
    applyGrade();
  }

  return {
    setHour,
    step,
    refresh,
    get state() {
      return state;
    },
    dispose() {
      parent.remove(core, penumbra, deskCore, deskPenumbra);
      for (const mesh of [core, penumbra, deskCore, deskPenumbra]) {
        mesh.geometry.dispose();
        (mesh.material as Material).dispose();
      }
      // Hand the colours back: the room may be reused (theme switch remounts).
      for (const [material, entry] of graded) {
        (material as MeshBasicMaterial).color.copy(entry.base);
      }
      graded.clear();
    }
  };
}
