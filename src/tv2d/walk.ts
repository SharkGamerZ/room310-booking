/**
 * One visit as a timeline: a port of visitPose in src/lib/room3d/walk.ts and tv-pi/tvpi/walk.py.
 *
 * World metres, x along the window wall, z towards the door. A pose says where the visitor is, which of
 * the 8 pre-drawn headings and poses to show, and how big (they pop in and shrink out at the door).
 */

export type Point = readonly [number, number];

export const WALK_SPEED = 0.85;
export const STRIDE = 0.5;
export const DOOR_FX = 0.35;
export const TURN_SECONDS = 0.6;
export const LOOK_AHEAD = 0.35;
export const TALK_PERIOD = 6.0;
export const TALK_SECONDS = 2.2;
export const TALK_OFFSET = 0.6;

export type PoseState = 'arriving' | 'walking-in' | 'standing' | 'walking-out' | 'leaving' | 'gone';
export type PoseFrame = 'stand' | 'talk' | 'w0' | 'w1' | 'w2';

export interface Pose {
  state: PoseState;
  x: number;
  z: number;
  heading: number;
  frame: PoseFrame;
  scale: number;
}

export function pathLength(path: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  }
  return total;
}

export function pointAlong(path: readonly Point[], distance: number): Point {
  if (path.length === 0) return [0, 0];
  let left = Math.max(0, distance);
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1];
    const b = path[i];
    const segment = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left <= segment && segment > 0) {
      const t = left / segment;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    left -= segment;
  }
  return path[path.length - 1];
}

export function headingTo(a: Point, b: Point): number {
  return Math.atan2(b[0] - a[0], b[1] - a[1]);
}

export function shortestAngle(a: number, b: number): number {
  let delta = (b - a) % (2 * Math.PI);
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (delta < -Math.PI) delta += 2 * Math.PI;
  return delta;
}

export function smooth(value: number): number {
  const x = Math.min(1, Math.max(0, value));
  return x * x * (3 - 2 * x);
}

export function easeOutBack(value: number): number {
  const x = Math.min(1, Math.max(0, value));
  return 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;
}

export function headingAt(path: readonly Point[], distance: number): number {
  const here = pointAlong(path, distance);
  const ahead = pointAlong(path, distance + LOOK_AHEAD);
  if (Math.hypot(ahead[0] - here[0], ahead[1] - here[1]) < 1e-6) {
    const before = pointAlong(path, Math.max(0, pathLength(path) - 0.2));
    return headingTo(before, pointAlong(path, pathLength(path)));
  }
  return headingTo(here, ahead);
}

/** Which of the 8 pre-drawn headings (45 degrees apart, 0 faces the door) is nearest. */
export function headingIndex(yaw: number): number {
  return ((Math.round(yaw / (Math.PI / 4)) % 8) + 8) % 8;
}

export function walkFrame(phase: number): PoseFrame {
  const swing = Math.sin(phase);
  if (swing > 0.35) return 'w1';
  if (swing < -0.35) return 'w2';
  return 'w0';
}

function pose(state: PoseState, x: number, z: number, heading: number, frame: PoseFrame, scale: number): Pose {
  return { state, x, z, heading, frame, scale };
}

/** A visit to a stop (a seat's neighbour, or the open floor) from the door and back. */
export class Visit {
  readonly key: string;
  readonly pathIn: Point[];
  readonly pathOut: Point[];
  readonly look: Point;
  readonly stay: number;
  readonly speed: number;
  readonly lengthIn: number;
  readonly lengthOut: number;
  readonly stop: Point;
  readonly walkIn: number;
  readonly walkOut: number;

  constructor(key: string, pathIn: readonly Point[], look: Point, stay: number, speed = WALK_SPEED) {
    this.key = key;
    this.pathIn = pathIn.map((p) => [p[0], p[1]] as Point);
    this.pathOut = [...this.pathIn].reverse();
    this.look = look;
    this.stay = stay;
    this.speed = speed;
    this.lengthIn = pathLength(this.pathIn);
    this.lengthOut = pathLength(this.pathOut);
    this.stop = this.pathIn[this.pathIn.length - 1] ?? [0, 0];
    this.walkIn = this.lengthIn / speed;
    this.walkOut = this.lengthOut / speed;
  }

  get duration(): number {
    return DOOR_FX + this.walkIn + this.stay + this.walkOut + DOOR_FX;
  }

  footDepth(p: Pose): number {
    return (p.x + p.z) / Math.SQRT2;
  }

  pose(t: number): Pose {
    const start = this.pathIn[0] ?? [0, 0];
    if (t < 0) return pose('gone', start[0], start[1], 0, 'stand', 0);

    if (t < DOOR_FX) {
      const yaw = headingAt(this.pathIn, 0);
      return pose('arriving', start[0], start[1], headingIndex(yaw), 'stand', easeOutBack(t / DOOR_FX));
    }

    let local = t - DOOR_FX;
    if (local < this.walkIn) {
      const distance = local * this.speed;
      const at = pointAlong(this.pathIn, distance);
      const yaw = headingAt(this.pathIn, distance);
      return pose('walking-in', at[0], at[1], headingIndex(yaw), walkFrame((distance / STRIDE) * Math.PI), 1);
    }

    local -= this.walkIn;
    if (local < this.stay) {
      const arrive = headingAt(this.pathIn, this.lengthIn);
      const look = headingTo(this.stop, this.look);
      const yaw = arrive + shortestAngle(arrive, look) * smooth(local / TURN_SECONDS);
      const talking = (local + TALK_OFFSET) % TALK_PERIOD < TALK_SECONDS && local > TURN_SECONDS;
      return pose('standing', this.stop[0], this.stop[1], headingIndex(yaw), talking ? 'talk' : 'stand', 1);
    }

    local -= this.stay;
    if (local < this.walkOut) {
      const distance = local * this.speed;
      const at = pointAlong(this.pathOut, distance);
      const look = headingTo(this.stop, this.look);
      const out = headingAt(this.pathOut, distance);
      const yaw = look + shortestAngle(look, out) * smooth(distance / 0.5);
      return pose('walking-out', at[0], at[1], headingIndex(yaw), walkFrame((distance / STRIDE) * Math.PI), 1);
    }

    local -= this.walkOut;
    const end = this.pathOut[this.pathOut.length - 1] ?? [0, 0];
    const yaw = headingAt(this.pathOut, this.lengthOut);
    if (local < DOOR_FX) {
      return pose('leaving', end[0], end[1], headingIndex(yaw), 'stand', Math.max(0, 1 - (local / DOOR_FX) ** 2));
    }
    return pose('gone', end[0], end[1], 0, 'stand', 0);
  }

  /** Seconds until the picture can change next: a frame time while moving, the gesture while standing. */
  nextChange(t: number, fps: number): number | null {
    if (t >= this.duration) return null;
    const frame = 1 / fps;
    const local = t - DOOR_FX;
    const standFrom = DOOR_FX + this.walkIn;
    const standTo = standFrom + this.stay;
    const moving = t < standFrom + TURN_SECONDS || t >= standTo;
    if (moving || local < 0) return frame;
    // Standing and turned: only the gesture switches.
    const s = t - standFrom;
    const cycle = (s + TALK_OFFSET) % TALK_PERIOD;
    const until = cycle < TALK_SECONDS ? TALK_SECONDS - cycle : TALK_PERIOD - cycle;
    return Math.max(frame, Math.min(until, standTo - t));
  }
}
