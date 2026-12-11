import {
  REFERENCE_HEIGHT,
  type Body,
  type Build,
  type HeadShape,
  type LegLength
} from './types';

/**
 * TypeScript port of the proportion maths in `person()` (scripts/room3d/habbo/
 * export.py). Lengths are centimetres in the person frame, exactly as the
 * Python side uses them, so a part authored on the 1.75 m reference body can be
 * scaled to any body. The Python side writes the same numbers to
 * scripts/characters/lib/reference-body.json; a test compares both (docs/
 * characters/FORMAT.md section 6 gives the file format).
 */

/** Same value as HEAD_SCALE in export.py (the theme's `headScale` 1.3 is applied later, at runtime). */
export const HEAD_SCALE = 1.24;

/** Raw multipliers a build or head preset stands for; defaults are the legacy defaults. */
export interface BodyShape {
  /** Torso width multiplier (legacy `wide`). */
  wide: number;
  /** Torso depth multiplier (legacy `deep`). */
  deep: number;
  /** Arm width multiplier (legacy `arm_w`). */
  armW: number;
  /** Extra shoulder gap in cm (legacy `arm_out`). */
  armOut: number;
  /** Hand size multiplier (legacy `hand_scale`). */
  handScale: number;
  /** Narrower legs by this many cm per side (legacy `leg_slim`). */
  legSlim: number;
  /** Minimum seated thigh length in cm (legacy `seat_th`). */
  seatTh: number;
}

const DEFAULT_SHAPE: BodyShape = {
  wide: 1,
  deep: 1,
  armW: 1,
  armOut: 0,
  handScale: 1,
  legSlim: 0,
  seatTh: 31
};

/**
 * Build presets. Each one is a legacy person's exact numbers so today's
 * people match: slim is Pontarelli, broad is Taha, curvy is Chiara.
 */
export const BUILD_SHAPES: Record<Build, BodyShape> = {
  average: DEFAULT_SHAPE,
  slim: { ...DEFAULT_SHAPE, wide: 0.96, armW: 0.96 },
  broad: { ...DEFAULT_SHAPE, armW: 1.12, handScale: 1.06 },
  curvy: {
    wide: 0.98,
    deep: 1.1,
    armW: 0.95,
    armOut: 1.55,
    handScale: 0.9,
    legSlim: 0.5,
    seatTh: 35
  }
};

/** Lower head corner rounding in head units (legacy `jaw`, default 8). Soft is Chiara's. */
export const HEAD_JAW: Record<HeadShape, number> = {
  standard: 8,
  soft: 11.5,
  square: 4
};

/** Share of the leg-plus-thigh run that is the leg below the hip (legacy 0.56). */
export const LEG_RATIO: Record<LegLength, number> = {
  short: 0.52,
  average: 0.56,
  long: 0.6
};

/** Forearm height on the desk in cm; short people lower it (Chiara 75.8, default 76.5). */
export function armZ(height: number): number {
  const drop = Math.min(1, Math.max(0, (REFERENCE_HEIGHT - height) / 0.25));
  return 76.5 - 0.7 * drop;
}

export interface BodyFrame {
  seated: boolean;
  /** Height over the reference height. */
  s: number;
  /** Head scale, `s^0.35 * HEAD_SCALE`. */
  shh: number;
  hh: number;
  hw: number;
  hd: number;
  /** Whole figure height of the legacy model, 130 * s. */
  T: number;
  /** Leg plus thigh run below the head. */
  R: number;
  /** Leg length below the hip (standing hip height). */
  legl: number;
  /** Thigh length (seated has the `seatTh` minimum). */
  th: number;
  /** Width and depth scale, `s^0.5`. */
  sw: number;
  tw: number;
  td: number;
  /** Torso bottom and top. */
  t0: number;
  t1: number;
  /** Head bottom and top. */
  h0: number;
  h1: number;
  /** Arm width. */
  aw: number;
  /** Arm pivot x from the centre line (per side). */
  armX: number;
  shoulderZ: number;
  /** Half width of one leg box. */
  legW: number;
  handLen: number;
  armZ: number;
  jaw: number;
  shape: BodyShape;
}

/** The frame for a body, seated (origin on the cushion) or standing (origin on the floor). */
export function bodyFrame(body: Pick<Body, 'height' | 'build' | 'legs' | 'head'>, seated: boolean): BodyFrame {
  const shape = BUILD_SHAPES[body.build];
  const s = body.height / REFERENCE_HEIGHT;
  const shh = s ** 0.35 * HEAD_SCALE;
  const T = 130 * s;
  const hh = 40 * shh;
  const hw = 34 * shh;
  const hd = 31 * shh;
  const R = T - hh - 1;
  const ratio = LEG_RATIO[body.legs];
  const legl = R * ratio;
  let th = R * (1 - ratio);
  if (seated) {
    th = Math.max(th, shape.seatTh);
  }
  const sw = s ** 0.5;
  const tw = 31 * sw * shape.wide;
  const td = 18 * sw * shape.deep;
  const t0 = seated ? 48 : legl;
  const t1 = t0 + th;
  const h0 = t1 + 2.5 * s;
  const h1 = h0 + hh;
  const aw = 7.5 * sw * shape.armW;
  return {
    seated,
    s,
    shh,
    hh,
    hw,
    hd,
    T,
    R,
    legl,
    th,
    sw,
    tw,
    td,
    t0,
    t1,
    h0,
    h1,
    aw,
    armX: tw / 2 + aw / 2 + 0.2 + shape.armOut,
    shoulderZ: t1 - 0.5,
    legW: tw / 2 - 1.5 - shape.legSlim,
    handLen: 7 * shape.handScale,
    armZ: armZ(body.height),
    jaw: HEAD_JAW[body.head],
    shape
  };
}

export const REFERENCE_BODY: Pick<Body, 'height' | 'build' | 'legs' | 'head'> = {
  height: REFERENCE_HEIGHT,
  build: 'average',
  legs: 'average',
  head: 'standard'
};

/**
 * Node scales of an assembled person against the reference body parts are
 * authored on (spec 5.2 step 4). `head` is applied before the theme's own
 * `headScale`. Parts store geometry on the reference body, so these are the
 * runtime factors; `legs.y` stretches the leg run, `torso.y` the torso length.
 */
export interface BodyScales {
  head: number;
  torso: { x: number; y: number; z: number };
  arm: { w: number; x: number; z: number };
  legs: { x: number; y: number; z: number };
}

export function bodyScales(body: Pick<Body, 'height' | 'build' | 'legs' | 'head'>, seated: boolean): BodyScales {
  const frame = bodyFrame(body, seated);
  const ref = bodyFrame(REFERENCE_BODY, seated);
  return {
    head: frame.shh / HEAD_SCALE,
    torso: { x: frame.tw / ref.tw, y: frame.th / ref.th, z: frame.td / ref.td },
    arm: { w: frame.aw / ref.aw, x: frame.armX - ref.armX, z: frame.shoulderZ - ref.shoulderZ },
    legs: { x: frame.legW / ref.legW, y: seated ? frame.th / ref.th : frame.legl / ref.legl, z: frame.td / ref.td }
  };
}

// ---------------------------------------------------------------- presets

export type BodyShapeFields = Pick<Body, 'height' | 'build' | 'legs' | 'head'>;

/** A named starting point for the editor's Body tab: height, build, leg length and head shape (never skin). */
export interface BodyPreset {
  id: string;
  name: string;
  body: BodyShapeFields;
}

/**
 * Body presets. The first five are bodies of today's people (average is Lorenzo, slim Pontarelli,
 * broad Taha, curvy Chiara, tall De Sensi), so they reproduce the legacy numbers exactly; the last
 * three combine the new leg length and head shape options.
 */
export const BODY_PRESETS: readonly BodyPreset[] = [
  { id: 'average', name: 'Average', body: { height: 1.75, build: 'average', legs: 'average', head: 'standard' } },
  { id: 'slim', name: 'Slim', body: { height: 1.8, build: 'slim', legs: 'average', head: 'standard' } },
  { id: 'broad', name: 'Broad', body: { height: 1.78, build: 'broad', legs: 'average', head: 'standard' } },
  { id: 'curvy', name: 'Curvy', body: { height: 1.5, build: 'curvy', legs: 'average', head: 'soft' } },
  { id: 'tall', name: 'Tall', body: { height: 1.98, build: 'average', legs: 'average', head: 'standard' } },
  { id: 'petite', name: 'Petite', body: { height: 1.55, build: 'slim', legs: 'average', head: 'soft' } },
  { id: 'athletic', name: 'Athletic', body: { height: 1.85, build: 'broad', legs: 'long', head: 'square' } },
  { id: 'compact', name: 'Compact', body: { height: 1.45, build: 'average', legs: 'short', head: 'soft' } }
];

export function bodyPreset(id: string): BodyPreset | undefined {
  return BODY_PRESETS.find((preset) => preset.id === id);
}

/** The preset a body matches exactly (height, build, legs and head), or undefined for a custom body. */
export function matchBodyPreset(body: BodyShapeFields): BodyPreset | undefined {
  return BODY_PRESETS.find(
    (preset) =>
      Math.abs(preset.body.height - body.height) < 0.0005 &&
      preset.body.build === body.build &&
      preset.body.legs === body.legs &&
      preset.body.head === body.head
  );
}

/** A body with a preset's shape applied; skin and every other field are kept. */
export function applyBodyPreset<B extends BodyShapeFields>(body: B, id: string): B {
  const preset = bodyPreset(id);
  return preset ? { ...body, ...preset.body } : body;
}
