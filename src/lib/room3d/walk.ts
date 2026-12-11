/**
 * Walking in the habbo room: path planning and the timeline of one visit.
 *
 * Pure maths, no three.js: a grid over the floor (cells of 10 cm) marks where a
 * standing person fits (keep-out.ts), A* finds the way from the door to a spot,
 * a line-of-sight pass pulls the path straight, and `visitPose` turns a plan and
 * a time into a position, a heading and a walk phase. The wall display's visitor
 * layer (visitor-layer.ts) only places a rig where this says.
 *
 * Coordinates: metres, x along the window wall, z towards the door (day-mockup
 * calls z "y"). The door is in the south wall at x 2.43-3.58; the recess behind
 * it is 80 cm deep.
 */

import { standingBlockers } from './keep-out';

export interface Point {
  x: number;
  z: number;
}

/** Where a visitor appears and disappears: in the door recess, one step outside the room. */
export const DOOR_OUTSIDE: Point = { x: 3.0, z: 4.3 };
/** First floor point inside the room, in line with the door. */
export const DOOR_INSIDE: Point = { x: 3.0, z: 3.3 };

/** The doorway through the south wall (keep-out.ts closes the wall for the grid). */
const DOORWAY = { x0: 2.6, x1: 3.4, z0: 3.3, z1: 4.4 };

const CELL = 0.1;
const GRID_W = 61; // x 0.0 .. 6.0
const GRID_H = 47; // z 0.0 .. 4.6

/**
 * Clearance of a walking person, metres. Smaller than the standing footprint
 * (STANDING_RADIUS): the keep-out rectangles are already padded, the passages
 * between chairs and walls are narrow, and in the iso view a hand that brushes
 * a chair back does not read as a clip.
 */
export const WALK_RADIUS = 0.1;
/** Clearance of the spot where a visitor stops: a little more room to stand in. */
export const STOP_RADIUS = 0.13;

export function isWalkable(x: number, z: number, radius: number = WALK_RADIUS): boolean {
  const inDoorway = x >= DOORWAY.x0 && x <= DOORWAY.x1 && z >= DOORWAY.z0 && z <= DOORWAY.z1;
  if (inDoorway) return true;
  if (x < 0 || x > 6 || z < 0 || z > 3.8) return false;
  return standingBlockers(x, z, radius).length === 0;
}

function cellOf(point: Point): { i: number; j: number } {
  return {
    i: Math.min(GRID_W - 1, Math.max(0, Math.round(point.x / CELL))),
    j: Math.min(GRID_H - 1, Math.max(0, Math.round(point.z / CELL)))
  };
}

/** The nearest walkable grid cell to a point (itself when it is free). */
function snapToWalkable(point: Point): { i: number; j: number } | null {
  const start = cellOf(point);
  if (isWalkable(start.i * CELL, start.j * CELL)) return start;
  for (let ring = 1; ring <= 6; ring += 1) {
    for (let di = -ring; di <= ring; di += 1) {
      for (let dj = -ring; dj <= ring; dj += 1) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
        const i = start.i + di;
        const j = start.j + dj;
        if (i < 0 || j < 0 || i >= GRID_W || j >= GRID_H) continue;
        if (isWalkable(i * CELL, j * CELL)) return { i, j };
      }
    }
  }
  return null;
}

/** True when the straight segment stays on free floor (checked every 5 cm). */
export function lineIsFree(a: Point, b: Point): boolean {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(length / 0.05));
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    if (!isWalkable(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
  }
  return true;
}

export function pathLength(path: readonly Point[]): number {
  let total = 0;
  for (let k = 1; k < path.length; k += 1) {
    total += Math.hypot(path[k].x - path[k - 1].x, path[k].z - path[k - 1].z);
  }
  return total;
}

const NEIGHBOURS: ReadonlyArray<[number, number, number]> = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2]
];

interface Field {
  /** Walking distance in cells from the start (Infinity where unreachable). */
  dist: Float64Array;
  came: Int32Array;
  startKey: number;
}

const fields = new Map<number, Field>();

/** Dijkstra over the whole grid from one start cell; memoised (the door is the usual start). */
function fieldFrom(start: { i: number; j: number }): Field {
  const startKey = start.j * GRID_W + start.i;
  const cached = fields.get(startKey);
  if (cached) return cached;

  const size = GRID_W * GRID_H;
  const dist = new Float64Array(size).fill(Number.POSITIVE_INFINITY);
  const came = new Int32Array(size).fill(-1);
  const done = new Uint8Array(size);
  const free = new Int8Array(size); // 0 unknown, 1 free, -1 blocked
  const isFree = (i: number, j: number): boolean => {
    const k = j * GRID_W + i;
    if (free[k] === 0) free[k] = isWalkable(i * CELL, j * CELL) ? 1 : -1;
    return free[k] === 1;
  };

  // Binary heap of [distance, key].
  const heap: Array<[number, number]> = [];
  const push = (item: [number, number]): void => {
    heap.push(item);
    let n = heap.length - 1;
    while (n > 0) {
      const parent = (n - 1) >> 1;
      if (heap[parent][0] <= heap[n][0]) break;
      [heap[parent], heap[n]] = [heap[n], heap[parent]];
      n = parent;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop() as [number, number];
    if (heap.length > 0) {
      heap[0] = last;
      let n = 0;
      for (;;) {
        const l = 2 * n + 1;
        const r = l + 1;
        let m = n;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === n) break;
        [heap[m], heap[n]] = [heap[n], heap[m]];
        n = m;
      }
    }
    return top;
  };

  dist[startKey] = 0;
  push([0, startKey]);
  while (heap.length > 0) {
    const [d, k] = pop();
    if (done[k]) continue;
    done[k] = 1;
    const ci = k % GRID_W;
    const cj = Math.floor(k / GRID_W);
    for (const [di, dj, cost] of NEIGHBOURS) {
      const ni = ci + di;
      const nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= GRID_W || nj >= GRID_H || !isFree(ni, nj)) continue;
      // No cutting a corner of a blocked cell on a diagonal step.
      if (di !== 0 && dj !== 0 && (!isFree(ci + di, cj) || !isFree(ci, cj + dj))) continue;
      const nk = nj * GRID_W + ni;
      const g = d + cost;
      if (g < dist[nk]) {
        dist[nk] = g;
        came[nk] = k;
        push([g, nk]);
      }
    }
  }

  const field = { dist, came, startKey };
  if (fields.size >= 8) fields.delete(fields.keys().next().value as number);
  fields.set(startKey, field);
  return field;
}

/**
 * Shortest walkable path from `from` to `to` (both snapped to free floor), as
 * corner points including both ends; null when no way exists.
 */
export function planPath(from: Point, to: Point): Point[] | null {
  const start = snapToWalkable(from);
  const goal = snapToWalkable(to);
  if (!start || !goal) return null;
  const field = fieldFrom(start);
  const goalKey = goal.j * GRID_W + goal.i;
  if (!Number.isFinite(field.dist[goalKey])) return null;

  const cells: Point[] = [];
  for (let k = goalKey; k !== -1; k = field.came[k]) {
    cells.push({ x: (k % GRID_W) * CELL, z: Math.floor(k / GRID_W) * CELL });
  }
  cells.reverse();

  // Pull the path straight: keep a corner only where the straight hop would be blocked.
  const corners: Point[] = [cells[0]];
  let anchor = 0;
  for (let k = 2; k < cells.length; k += 1) {
    if (!lineIsFree(cells[anchor], cells[k])) {
      corners.push(cells[k - 1]);
      anchor = k - 1;
    }
  }
  if (cells.length > 1) corners.push(cells[cells.length - 1]);

  // The real end points replace the snapped cell centres where the straight
  // hop to them is free, so a visitor stops exactly where the plan says.
  const out = [...corners];
  if (isWalkable(from.x, from.z) && lineIsFree(from, out[0])) out.unshift({ ...from });
  if (isWalkable(to.x, to.z) && lineIsFree(out[out.length - 1], to)) out.push({ ...to });
  return out;
}

/** Heading (radians, rotation.y of a rig that faces +z) from one point to another. */
export function headingTo(from: Point, to: Point): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}

function shortestAngle(from: number, to: number): number {
  const full = Math.PI * 2;
  let delta = (to - from) % full;
  if (delta > Math.PI) delta -= full;
  if (delta < -Math.PI) delta += full;
  return delta;
}

/** Position on a path after walking `distance` metres (clamped to the ends). */
export function pointAlong(path: readonly Point[], distance: number): Point {
  if (path.length === 0) return { x: 0, z: 0 };
  let left = Math.max(0, distance);
  for (let k = 1; k < path.length; k += 1) {
    const segment = Math.hypot(path[k].x - path[k - 1].x, path[k].z - path[k - 1].z);
    if (left <= segment && segment > 0) {
      const t = left / segment;
      return {
        x: path[k - 1].x + (path[k].x - path[k - 1].x) * t,
        z: path[k - 1].z + (path[k].z - path[k - 1].z) * t
      };
    }
    left -= segment;
  }
  return { ...path[path.length - 1] };
}

/**
 * Spot to stand at near a seat, and where to look from there. Candidates ring
 * the chair at 40-90 cm; the nearest one the visitor can reach wins, with the
 * chair's own side (behind it, looking over the person's shoulder) preferred
 * on a tie.
 */
export function stopNearSeat(
  seat: Point,
  from: Point = DOOR_INSIDE
): { spot: Point; look: Point; path: Point[] } | null {
  const start = snapToWalkable(from);
  if (!start) return null;
  const field = fieldFrom(start);
  let best: { spot: Point; cost: number } | null = null;
  for (const radius of [0.45, 0.55, 0.65, 0.8, 0.95, 1.15, 1.35]) {
    for (let angle = 0; angle < 360; angle += 20) {
      const rad = (angle * Math.PI) / 180;
      const spot = { x: seat.x + Math.sin(rad) * radius, z: seat.z + Math.cos(rad) * radius };
      if (!isWalkable(spot.x, spot.z, STOP_RADIUS)) continue;
      const cell = cellOf(spot);
      const walk = field.dist[cell.j * GRID_W + cell.i];
      if (!Number.isFinite(walk)) continue;
      // Near beats far; a small penalty per metre of radius keeps the stop close to the chair.
      const cost = walk * CELL + radius * 4;
      if (!best || cost < best.cost) best = { spot, cost };
    }
  }
  if (!best) return null;
  const path = planPath(from, best.spot);
  return path ? { spot: best.spot, look: seat, path } : null;
}

/** Where a chat takes place when nobody is in the room: the open floor by the passage. */
export const CHAT_SPOT: Point = { x: 2.7, z: 2.2 };

export interface VisitPlan {
  /** Door to the stop. */
  pathIn: Point[];
  /** Stop to the door. */
  pathOut: Point[];
  /** Where to look while standing there. */
  look: Point;
  /** Seconds standing at the stop. */
  stay: number;
  /** Metres per second. */
  speed: number;
}

export const WALK_SPEED = 0.85;
export const STRIDE = 0.5; // metres per half cycle (one leg forward)
/** Pop-in and shrink-out at the door, seconds. */
export const DOOR_FX = 0.35;
const TURN_SECONDS = 0.6;
/** How far ahead of the feet the heading looks, so corners are turned, not snapped. */
const LOOK_AHEAD = 0.35;

export function planDuration(plan: VisitPlan): number {
  return (
    DOOR_FX +
    pathLength(plan.pathIn) / plan.speed +
    plan.stay +
    pathLength(plan.pathOut) / plan.speed +
    DOOR_FX
  );
}

export type VisitState = 'arriving' | 'walking-in' | 'standing' | 'walking-out' | 'leaving' | 'gone';

export interface VisitPose {
  state: VisitState;
  x: number;
  z: number;
  yaw: number;
  /** True while the legs move. */
  walking: boolean;
  /** Walk cycle phase in radians (a full cycle = two strides). */
  phase: number;
  /** Uniform scale: pops in and shrinks out at the door. */
  scale: number;
  /** Seconds since the person stopped (standing and, with the turn, a little after). */
  standFor: number;
}

function headingAt(path: readonly Point[], distance: number): number {
  const here = pointAlong(path, distance);
  const ahead = pointAlong(path, distance + LOOK_AHEAD);
  if (Math.hypot(ahead.x - here.x, ahead.z - here.z) < 1e-6) {
    // At the very end: keep the last segment's direction.
    const before = pointAlong(path, Math.max(0, pathLength(path) - 0.2));
    const end = pointAlong(path, pathLength(path));
    return headingTo(before, end);
  }
  return headingTo(here, ahead);
}

/** Pose of a visit `t` seconds after it began. Pure. */
export function visitPose(plan: VisitPlan, t: number): VisitPose {
  const lengthIn = pathLength(plan.pathIn);
  const lengthOut = pathLength(plan.pathOut);
  const walkIn = lengthIn / plan.speed;
  const walkOut = lengthOut / plan.speed;
  const startIn = plan.pathIn[0] ?? DOOR_OUTSIDE;
  const stop = plan.pathIn[plan.pathIn.length - 1] ?? startIn;

  if (t < 0) {
    return { state: 'gone', x: startIn.x, z: startIn.z, yaw: 0, walking: false, phase: 0, scale: 0, standFor: 0 };
  }

  // 1. pop in at the door
  if (t < DOOR_FX) {
    const yaw = headingAt(plan.pathIn, 0);
    return {
      state: 'arriving',
      x: startIn.x,
      z: startIn.z,
      yaw,
      walking: false,
      phase: 0,
      scale: easeOutBack(t / DOOR_FX),
      standFor: 0
    };
  }

  // 2. walk to the stop
  let local = t - DOOR_FX;
  if (local < walkIn) {
    const distance = local * plan.speed;
    const at = pointAlong(plan.pathIn, distance);
    return {
      state: 'walking-in',
      x: at.x,
      z: at.z,
      yaw: headingAt(plan.pathIn, distance),
      walking: true,
      phase: (distance / STRIDE) * Math.PI,
      scale: 1,
      standFor: 0
    };
  }

  // 3. stand and look
  local -= walkIn;
  if (local < plan.stay) {
    const arriveYaw = headingAt(plan.pathIn, lengthIn);
    const lookYaw = headingTo(stop, plan.look);
    const k = smooth(local / TURN_SECONDS);
    return {
      state: 'standing',
      x: stop.x,
      z: stop.z,
      yaw: arriveYaw + shortestAngle(arriveYaw, lookYaw) * k,
      walking: false,
      phase: 0,
      scale: 1,
      standFor: local
    };
  }

  // 4. walk back to the door
  local -= plan.stay;
  if (local < walkOut) {
    const distance = local * plan.speed;
    const at = pointAlong(plan.pathOut, distance);
    const lookYaw = headingTo(stop, plan.look);
    const outYaw = headingAt(plan.pathOut, distance);
    // The first half metre turns from the stop's look to the way out.
    const k = smooth(distance / 0.5);
    return {
      state: 'walking-out',
      x: at.x,
      z: at.z,
      yaw: lookYaw + shortestAngle(lookYaw, outYaw) * k,
      walking: true,
      phase: (distance / STRIDE) * Math.PI,
      scale: 1,
      standFor: 0
    };
  }

  // 5. shrink out at the door
  local -= walkOut;
  const end = plan.pathOut[plan.pathOut.length - 1] ?? stop;
  if (local < DOOR_FX) {
    return {
      state: 'leaving',
      x: end.x,
      z: end.z,
      yaw: headingAt(plan.pathOut, lengthOut),
      walking: false,
      phase: 0,
      scale: Math.max(0, 1 - (local / DOOR_FX) ** 2),
      standFor: 0
    };
  }
  return { state: 'gone', x: end.x, z: end.z, yaw: 0, walking: false, phase: 0, scale: 0, standFor: 0 };
}

function smooth(value: number): number {
  const x = Math.min(1, Math.max(0, value));
  return x * x * (3 - 2 * x);
}

/** 0 -> overshoot -> 1, like the arrivals of seated people. */
function easeOutBack(value: number): number {
  const x = Math.min(1, Math.max(0, value));
  return 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2);
}

/** Build the plan of one visit to a seat (or to the chat spot when seat is null). */
export function planVisit(
  seat: Point | null,
  stay: number,
  speed = WALK_SPEED
): VisitPlan | null {
  const target = seat ? stopNearSeat(seat, DOOR_OUTSIDE) : null;
  const spot = target ? target.spot : CHAT_SPOT;
  const look = target ? target.look : { x: spot.x - 0.9, z: spot.z + 0.2 };
  const pathIn = target ? target.path : planPath(DOOR_OUTSIDE, spot);
  if (!pathIn || pathIn.length < 2) return null;
  return { pathIn, pathOut: [...pathIn].reverse(), look, stay, speed };
}
