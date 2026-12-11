/**
 * Geometry of the style B floor plan (1 unit = 1 cm, same origin as layout.ts:
 * inner top-left corner, window wall at y = 42). The room, desks, window, door,
 * cupboards and passage objects are at their real measured positions.
 *
 * Seat tiles sit over their chairs. Seats 1,2 / 6,7 keep the chair centres of
 * layout.ts; on the right side seats 3,4,5 (and 8,9,10 below) are spread to
 * one even pitch from the middle of desk C to the right wall.
 *
 * `wide` has the window at the top. `phone` is the same plan rotated 90
 * degrees counter-clockwise: window on the left, door recess on the right,
 * every label upright.
 */
import { desks, room, seats } from './layout';
import type { WindowOpening } from './sun';

export type PlanMode = 'wide' | 'phone';

export interface PlanRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlanGeometry {
  mode: PlanMode;
  viewBox: { x: number; y: number; w: number; h: number };
  floor: string;
  wall: string;
  window: PlanRect;
  leftWall: PlanRect;
  door: PlanRect;
  recess: PlanRect;
  cupboards: PlanRect[];
  desks: PlanRect[];
  objects: PlanRect[];
  seats: Array<PlanRect & { n: number }>;
  plank: { x: number; y: number; w: number; h: number; path: string };
}

const WALL = 10;
const TOP = room.y;
/** Inner width of the plan room (the real 6.0 m). */
export const PLAN_ROOM_W = room.width;
const ROOM_W = PLAN_ROOM_W;
const BOTTOM = TOP + room.height;

/** Phone only: how far a seat tile grows towards the wall, in plan units. */
const PHONE_GROW = 8;
const ROOM_DEPTH = room.height;

export const TILE_W = 70;
export const TILE_H = 92;
const TOP_ROW_Y = 54;
const BOTTOM_ROW_Y = 316;

const deskC = desks.find((d) => d.id === 'C')!;
/** Centre of seat 3 (middle of desk C) and the even pitch for seats 3, 4, 5. */
const RIGHT_FIRST = deskC.x + deskC.width / 2;
const RIGHT_LAST = ROOM_W - 5 - TILE_W / 2;
export const RIGHT_PITCH = (RIGHT_LAST - RIGHT_FIRST) / 2;

function seatCentre(n: number): number {
  const col = (n - 1) % 5;
  if (col >= 2) return RIGHT_FIRST + (col - 2) * RIGHT_PITCH;
  const seat = seats.find((s) => s.number === n)!;
  return seat.x + seat.width / 2;
}

export const planSeats: Array<PlanRect & { n: number }> = Array.from({ length: 10 }, (_, index) => ({
  n: index + 1,
  x: seatCentre(index + 1) - TILE_W / 2,
  y: index < 5 ? TOP_ROW_Y : BOTTOM_ROW_Y,
  w: TILE_W,
  h: TILE_H
}));

const DESK_RECTS: PlanRect[] = desks.map((desk) => ({ x: desk.x, y: desk.y, w: desk.width, h: desk.height }));

const OBJECTS: PlanRect[] = [
  // plumjuice cart, side desk with the tree, 3D printer, small side desk
  { x: 165, y: 127, w: 60, h: 60 },
  { x: 165, y: 192, w: 60, h: 50 },
  { x: 165, y: 247, w: 60, h: 40 },
  { x: 165, y: 287, w: 60, h: 30 },
  // drawers, grecale, maestrale, drawers
  { x: 312, y: 152, w: 50, h: 45 },
  { x: 312, y: 197, w: 50, h: 35 },
  { x: 312, y: 232, w: 50, h: 35 },
  { x: 312, y: 267, w: 50, h: 45 }
];

const DOOR_X = room.door.x;
const DOOR_LEAF_X = room.doorLeaf.x;

const CUPBOARDS: PlanRect[] = room.cupboards.map((c) => ({ x: c.x, y: c.y, w: c.width, h: c.height }));

/** The window opening on the top wall, in unrotated plan coordinates. */
export const windowOpening: WindowOpening = {
  x0: room.window.x,
  x1: room.window.x + room.window.width,
  y: TOP
};

const INNER: Array<[number, number]> = [
  [0, TOP],
  [ROOM_W, TOP],
  [ROOM_W, BOTTOM],
  [DOOR_X + room.door.width, BOTTOM],
  [DOOR_X + room.door.width, room.door.y + room.door.height],
  [DOOR_X, room.door.y + room.door.height],
  [DOOR_X, BOTTOM],
  [0, BOTTOM]
];
const OUTER: Array<[number, number]> = [
  [-WALL, TOP - WALL],
  [ROOM_W + WALL, TOP - WALL],
  [ROOM_W + WALL, BOTTOM + WALL],
  [DOOR_X + room.door.width + WALL, BOTTOM + WALL],
  [DOOR_X + room.door.width + WALL, room.door.y + room.door.height],
  [DOOR_X - WALL, room.door.y + room.door.height],
  [DOOR_X - WALL, BOTTOM + WALL],
  [-WALL, BOTTOM + WALL]
];

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** A point of the wide plan in the coordinates of a mode (phone: rotated 90 degrees counter-clockwise). */
export function planPoint(x: number, y: number, mode: PlanMode): { x: number; y: number } {
  return mode === 'wide' ? { x, y } : { x: y - TOP, y: ROOM_W - x };
}

function rect(r: PlanRect, mode: PlanMode): PlanRect {
  return mode === 'wide'
    ? { ...r }
    : { x: r.y - TOP, y: ROOM_W - (r.x + r.w), w: r.h, h: r.w };
}

function points(list: Array<[number, number]>, mode: PlanMode): string {
  return list
    .map(([x, y]) => {
      const p = planPoint(x, y, mode);
      return `${round(p.x)},${round(p.y)}`;
    })
    .join(' ');
}

function build(mode: PlanMode): PlanGeometry {
  const wide = mode === 'wide';
  const r = (value: PlanRect) => rect(value, mode);
  return {
    mode,
    viewBox: wide
      ? { x: -12, y: 30, w: ROOM_W + 24, h: 474 }
      : { x: -12, y: -12, w: 474, h: ROOM_W + 24 },
    floor: points(INNER, mode),
    wall: `M${points(OUTER, mode)}Z M${points(INNER, mode)}Z`,
    window: r({ x: windowOpening.x0, y: TOP - WALL, w: room.window.width, h: WALL }),
    leftWall: r({ x: -WALL, y: TOP - WALL, w: WALL, h: room.height + 2 * WALL }),
    door: r({ x: DOOR_LEAF_X, y: room.doorLeaf.y, w: room.doorLeaf.width, h: room.doorLeaf.height }),
    recess: r({ x: DOOR_X, y: room.door.y, w: room.door.width, h: room.door.height }),
    cupboards: CUPBOARDS.map(r),
    desks: DESK_RECTS.map(r),
    objects: OBJECTS.map(r),
    seats: planSeats.map((seat) => {
      const tile = { n: seat.n, ...r(seat) };
      if (wide) return tile;
      // Phone: a name has to fit the tile width, and the gap to the wall is wider than the gap to the desk,
      // so the tile grows towards the wall (the desk side stays where it is).
      return tile.x + tile.w / 2 < ROOM_DEPTH / 2
        ? { ...tile, x: tile.x - PHONE_GROW, w: tile.w + PHONE_GROW }
        : { ...tile, w: tile.w + PHONE_GROW };
    }),
    plank: wide
      ? { x: 0, y: TOP, w: ROOM_W, h: 19, path: `M0 18.5H${ROOM_W}` }
      : { x: 0, y: 0, w: 19, h: ROOM_W, path: `M18.5 0V${ROOM_W}` }
  };
}

export const planGeometry: Record<PlanMode, PlanGeometry> = {
  wide: build('wide'),
  phone: build('phone')
};

/**
 * The page sizes the plan from a reference box: 624 units wide on desktop
 * (any height) and 474 x 624 inside the phone stage. `referenceFit` is the
 * factor from the page's scale to the scale that makes this plan fill the
 * same box, so a plan with another aspect still lands in the space it is given.
 */
export function referenceFit(mode: PlanMode): number {
  const vb = planGeometry[mode].viewBox;
  return mode === 'wide' ? 624 / vb.w : Math.min(474 / vb.w, 624 / vb.h);
}
