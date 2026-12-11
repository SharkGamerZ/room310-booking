/**
 * layout.json of the pre-rendered art (scripts/tv-pi/build-art.mjs and pack_art.py): the camera, the
 * seats, the sprite atlases, the walk routes and the light tints. A port of tv-pi/tvpi/layout.py, with
 * the screen metrics of tv-pi/tvpi/render.py (Metrics.compute).
 */

import type { Point } from './walk';

export interface IdlePart {
  at: [number, number];
  size: [number, number];
  frames: Record<string, [number, number, number, number]>;
}

export interface SeatSprite {
  at: [number, number];
  rect: [number, number, number, number];
  idle?: { body?: IdlePart; screen?: IdlePart };
}

export interface Person {
  atlas: string;
  seats: Record<string, SeatSprite>;
}

export interface WalkerFrame {
  off: [number, number];
  rect: [number, number, number, number];
}

export interface Walker {
  atlas: string;
  frames: Record<string, Record<string, WalkerFrame | undefined>>;
}

export interface PathData {
  look: { x: number; z: number };
  path: { x: number; z: number }[];
  spot: { x: number; z: number };
}

export interface LayoutData {
  schema: number;
  canvas: [number, number];
  scale?: number;
  project: {
    origin: [number, number];
    ex: [number, number];
    ey: [number, number];
    ez: [number, number];
  };
  hours: number[];
  edge: [number, number, number];
  walk_stride: number;
  paths: Record<string, PathData | null>;
  seats: Record<string, { foot: [number, number]; world: [number, number] }>;
  people: Record<string, Person>;
  walkers: Record<string, Walker>;
  occ: { file: string; floor_cm: number; scale: number };
  december?: {
    at: [number, number];
    atlas: string;
    hours: Record<string, [number, number, number, number]>;
  };
  idle?: {
    poses?: string[];
    screen_frames?: number;
    screen_step?: number;
  };
  tree?: { base: number; cx: number; cz: number; lights: [number, number][] };
  tints: Record<string, [number, number, number]>;
  ref_hour?: number;
}

export class Layout {
  readonly data: LayoutData;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly hours: number[];
  readonly edge: [number, number, number];
  readonly walkStride: number;
  readonly paths: Record<string, PathData | null>;
  readonly seats: Record<string, { foot: [number, number]; world: [number, number] }>;
  readonly people: Record<string, Person>;
  readonly walkers: Record<string, Walker>;
  readonly occ: LayoutData['occ'];
  readonly december: LayoutData['december'];
  readonly idlePoses: string[];
  readonly screenFrames: number;
  readonly screenStep: number;
  readonly tree: LayoutData['tree'];

  private readonly origin: [number, number];
  private readonly ex: [number, number];
  private readonly ey: [number, number];
  private readonly ez: [number, number];

  constructor(data: LayoutData) {
    if (data.schema !== 1) throw new Error(`unknown layout schema ${data.schema}`);
    this.data = data;
    this.width = data.canvas[0];
    this.height = data.canvas[1];
    this.scale = Number(data.scale ?? 1);
    const project = data.project;
    this.origin = project.origin;
    this.ex = project.ex;
    this.ey = project.ey;
    this.ez = project.ez;
    this.hours = data.hours;
    this.edge = data.edge;
    this.walkStride = data.walk_stride;
    this.paths = data.paths;
    this.seats = data.seats;
    this.people = data.people;
    this.walkers = data.walkers;
    this.occ = data.occ;
    this.december = data.december;
    const idle = data.idle ?? {};
    this.idlePoses = [...(idle.poses ?? [])];
    this.screenFrames = Number(idle.screen_frames ?? 1);
    this.screenStep = Number(idle.screen_step ?? 0.5);
    this.tree = data.tree;
  }

  static load(data: LayoutData): Layout {
    return new Layout(data);
  }

  /** Metres in the room (x along the window wall, y up, z towards the door) to art pixels. */
  project(x: number, y: number, z: number): [number, number] {
    return [
      this.origin[0] + x * this.ex[0] + y * this.ey[0] + z * this.ez[0],
      this.origin[1] + x * this.ex[1] + y * this.ey[1] + z * this.ez[1]
    ];
  }

  nearestHour(hour: number): number {
    let best = this.hours[0];
    for (const h of this.hours) {
      if (Math.abs(h - hour) < Math.abs(best - hour) || (Math.abs(h - hour) === Math.abs(best - hour) && h < best)) {
        best = h;
      }
    }
    return best;
  }

  tint(hour: number): [number, number, number] {
    const t = this.data.tints[String(this.nearestHour(hour))];
    return [t[0], t[1], t[2]];
  }

  /** The light tint at a fractional hour: the two nearest hours of the art, mixed. */
  tintAt(hour: number): [number, number, number] {
    const low = Math.min(this.hours[this.hours.length - 1], Math.max(this.hours[0], Math.trunc(Math.floor(hour))));
    const high = Math.min(this.hours[this.hours.length - 1], low + 1) === low ? low : low + 1;
    const mix = high === low ? 0 : Math.min(1, Math.max(0, hour - low));
    const a = this.tint(low);
    const b = this.tint(high);
    return [a[0] + (b[0] - a[0]) * mix, a[1] + (b[1] - a[1]) * mix, a[2] + (b[2] - a[2]) * mix];
  }

  idleLayers(key: string, seat: number): { body?: IdlePart; screen?: IdlePart } {
    const person = this.people[key] ?? this.people.guest;
    if (!person) return {};
    const found = person.seats[String(seat)];
    return found?.idle ?? {};
  }

  hasWalker(key: string): boolean {
    return key in this.walkers;
  }

  /** Distance toward the camera of a seat: bigger is nearer, so it is drawn later. */
  seatDepth(seat: number): number {
    const [x, z] = this.seats[String(seat)].world;
    return (x + z) / Math.SQRT2;
  }

  personSprite(key: string, seat: number): (SeatSprite & { atlas: string }) | null {
    const person = this.people[key] ?? this.people.guest;
    if (!person) return null;
    const found = person.seats[String(seat)];
    return found ? { atlas: person.atlas, ...found } : null;
  }

  walkerFrame(key: string, heading: number, pose: string): (WalkerFrame & { atlas: string }) | null {
    const walker = this.walkers[key];
    if (!walker) return null;
    const frames = walker.frames[String(((heading % 8) + 8) % 8)] ?? {};
    const found = frames[pose] ?? frames.stand;
    return found ? { atlas: walker.atlas, ...found } : null;
  }

  pathFor(seat: number | null): PathData | null {
    return this.paths[seat === null ? 'chat' : String(seat)] ?? null;
  }

  pathPoints(seat: number | null): Point[] | null {
    const path = this.pathFor(seat);
    return path ? path.path.map((p) => [p.x, p.z] as Point) : null;
  }
}

// ---- the screen metrics -------------------------------------------------------------------------
/** How large the room is drawn: 1.40 puts the room at about 95 % of the height of the screen. */
export const ROOM_SCALE = 1.4;
/** A walker is hidden by a surface that stands at least this much nearer the camera (metres). */
export const OCCLUDE_MARGIN = 0.12;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Metrics {
  width: number;
  height: number;
  /** 1/1024 of the width or 1/768 of the height, whichever is smaller. */
  u: number;
  /** Art pixels per screen pixel. */
  k: number;
  artW: number;
  artH: number;
  artX: number;
  artY: number;
  box: Box;
}

/** Horizontal placement of the room: 1 = flush right, 0.5 = centred. */
export function alignX(aspect: number): number {
  const t = Math.min(1, Math.max(0, (aspect - 1.45) / (1.78 - 1.45)));
  return 1 - t * (1 - CENTRE_AX);
}
const CENTRE_AX = 0.68;

/**
 * The room on the screen. `bbox` is the room inside the art picture (everything that is not the stage
 * colour); `artScale` is the render scale of the art (2: twice the old 646 x 560 picture).
 */
export function computeMetrics(
  width: number,
  height: number,
  artSize: readonly [number, number],
  bbox: Box | null = null,
  artScale = 1
): Metrics {
  const room = bbox ?? { x: 0, y: 0, w: artSize[0], h: artSize[1] };
  const u = Math.min(width / 1024, height / 768);
  let k = (ROOM_SCALE * u) / artScale;
  k = Math.min(k, height / room.h, width / room.w);
  // An art pixel is 2 art units: at k = 1 the picture is shown without any scaling (pixel-perfect).
  if (k >= 0.94 && k <= 1.06 && room.h <= height && room.w <= width) k = 1;
  // Right-aligned on a 4:3 or 5:4 screen (the room fills the width); centred on a 16:9 one, where the
  // clock (top right) and the day table (bottom left) still clear the room's diamond. In between: a mix.
  const ax = alignX(width / height);
  const ox = Math.round((width - room.w * k) * ax);
  const oy = 0;
  return {
    width,
    height,
    u,
    k,
    artW: Math.round(artSize[0] * k),
    artH: Math.round(artSize[1] * k),
    artX: Math.round(ox - room.x * k),
    artY: Math.round(oy - room.y * k),
    box: { x: ox, y: oy, w: Math.round(room.w * k), h: Math.round(room.h * k) }
  };
}

/**
 * The room's rectangle in the shipped art, measured from the stage colour of bg-h12.png. The browser
 * measures it again when the art loads; tests use this value so they need no PNG decoder.
 */
export const ART_BBOX: Box = { x: 50, y: 68, w: 1192, h: 1038 };
