/**
 * The life of the display: what moves, when. Pure and deterministic, no canvas, no clock of its own.
 * A port of tv-pi/tvpi/anim.py: seeded idle loops, arrivals and leaves, the light of the day, and
 * December's snow and tree lights (the same numbers as src/lib/room3d/life.ts).
 */

import { DOOR_FX, Visit, type Point, type Pose } from './walk';

// ---- the room's own life (December) -------------------------------------------------------------
export const SNOW_MS = 160; // the snow steps 6 times a second, like the web room
export const TWINKLE_MS = 400; // the tree lights 2.5 times a second
export const FLAKES = 24;
// The glass of the window the snow falls past, metres (src/lib/room3d/life.ts).
export const SNOW_X0 = 2.52;
export const SNOW_X1 = 3.48;
export const SNOW_Y0 = 0.9;
export const SNOW_Y1 = 2.33;
export const SNOW_Z = 0.068;
export const FLAKE_W = 0.05;
export const FLAKE_H = 0.032; // metres
export const LIGHTS = 18;
export const LIGHT_COLOURS: readonly (readonly [number, number, number])[] = [
  [255, 90, 77],
  [255, 214, 90],
  [108, 168, 255],
  [255, 246, 218],
  [123, 224, 138]
];
export const LIGHT_SIZE = 0.03;

/** Tree tiers: bottom height above the pot base, height, radius at the bottom and at the top. */
export const TIERS: readonly (readonly [number, number, number, number])[] = [
  [0.3, 0.24, 0.33, 0.08],
  [0.46, 0.22, 0.27, 0.06],
  [0.62, 0.2, 0.2, 0.04],
  [0.78, 0.18, 0.13, 0.02]
];

export function flakePosition(index: number, seconds: number): [number, number] {
  const random = seededRandom(7000 + index * 31);
  const baseX = SNOW_X0 + random() * (SNOW_X1 - SNOW_X0);
  const speed = 0.05 + random() * 0.07;
  const phase = random();
  const sway = 0.012 + random() * 0.02;
  const height = SNOW_Y1 - SNOW_Y0;
  const fall = (phase * height + Math.max(0, seconds) * speed) % height;
  return [baseX + Math.sin(seconds * 0.9 + index) * sway, SNOW_Y1 - fall];
}

export function lightIsOn(index: number, seconds: number): boolean {
  const period = 1.1 + ((index * 13) % 7) * 0.22;
  const phase = (index * 0.37) % period;
  return ((Math.max(0, seconds) + phase) % period) < period * 0.62;
}

export function treeLightTurn(index: number): number {
  return (index * 2.399963) % (Math.PI * 2);
}

export function treeLightPosition(index: number, cx: number, base: number, cz: number): [number, number, number] {
  const tier = TIERS[index % TIERS.length];
  const turn = treeLightTurn(index);
  const along = 0.2 + (((index * 37) % 11) / 11) * 0.6;
  const radius = tier[2] + (tier[3] - tier[2]) * along;
  return [cx + Math.cos(turn) * (radius + 0.012), base + tier[0] + tier[1] * along, cz + Math.sin(turn) * (radius + 0.012)];
}

/** The camera looks from +x +z: a light on the far side of the tree is hidden by it. */
export function treeLightFacesCamera(index: number): boolean {
  const turn = treeLightTurn(index);
  return Math.cos(turn) + Math.sin(turn) > -0.25;
}

/** The snow only changes at these steps: the frame index of `seconds`. */
export function snowStep(seconds: number): number {
  return Math.trunc((Math.max(0, seconds) * 1000) / SNOW_MS);
}

export function twinkleStep(seconds: number): number {
  return Math.trunc((Math.max(0, seconds) * 1000) / TWINKLE_MS);
}

// ---- the light of the day -----------------------------------------------------------------------
export const FIRST_HOUR_ART = 7;
export const LAST_HOUR_ART = 19;

/** The hour of the picture to show, kept inside the hours the art has. */
export function lightHour(seconds: number): number {
  return Math.min(LAST_HOUR_ART, Math.max(FIRST_HOUR_ART, seconds / 3600));
}

function smooth(value: number): number {
  const x = Math.min(1, Math.max(0, value));
  return x * x * (3 - 2 * x);
}

/** How lit the lamps and tree lights are: full at night, gone by day, a slow fade at both ends. */
export function glowAt(hour: number): number {
  if (hour < 7 || hour >= 18) return 1;
  if (hour < 9) return 1 - smooth((hour - 7) / 2);
  if (hour < 15) return 0;
  return smooth((hour - 15) / 3);
}

// ---- seeded numbers -----------------------------------------------------------------------------
/** FNV-1a over UTF-16 code units, the same as the TypeScript charCodeAt loop. */
export function hashText(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

/** Mulberry32. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- people at their desks ----------------------------------------------------------------------
/**
 * The idle loop of one seated person: which body frame and which monitor frame at any time.
 *
 * Body frames, by priority: a typing burst (the hands alternate), a glance to one side, the inhale
 * half of a breath, else rest. Every number comes from the seed, so two people never move in step.
 */
export class IdleTrack {
  readonly seed: string;
  readonly breathPeriod: number;
  readonly breathPhase: number;
  readonly glanceCycle: number;
  readonly glanceOffset: number;
  readonly glanceLength: number;
  readonly typeCycle: number;
  readonly typeOffset: number;
  readonly typeLength = 2.2;
  readonly typeStep: number;
  readonly screenOffset: number;

  constructor(seed: string) {
    this.seed = seed;
    const random = seededRandom(hashText(`idle-${seed}`));
    this.breathPeriod = 3.0 + random(); // 3 to 4 s, like the web room
    this.breathPhase = random();
    this.glanceCycle = 12.0 + random() * 10.0; // a glance every 12 to 22 s
    this.glanceOffset = random() * this.glanceCycle;
    this.glanceLength = 1.4 + random() * 1.0;
    this.typeCycle = 6.0 + random() * 6.0; // a typing burst every 6 to 12 s
    this.typeOffset = random() * this.typeCycle;
    this.typeStep = 0.16 + random() * 0.08; // seconds per hand position
    this.screenOffset = random() * 6.0;
  }

  private typing(t: number): number {
    return (t + this.typeOffset) % this.typeCycle;
  }

  private glance(t: number): number {
    return (t + this.glanceOffset) % this.glanceCycle;
  }

  private breath(t: number): number {
    return (t / this.breathPeriod + this.breathPhase) % 1;
  }

  /** 'ta' or 'tb' (typing), 'hl' or 'hr' (glance), 'in' (inhale) or 'rest'. */
  bodyAt(t: number): string {
    t = Math.max(0, t);
    const typing = this.typing(t);
    if (typing < this.typeLength) {
      return Math.trunc(typing / this.typeStep) % 2 === 0 ? 'ta' : 'tb';
    }
    if (this.glance(t) < this.glanceLength) {
      const turn = Math.trunc((t + this.glanceOffset) / this.glanceCycle);
      return hashText(`${this.seed}-glance-${turn}`) & 1 ? 'hl' : 'hr';
    }
    return this.breath(t) < 0.5 ? 'in' : 'rest';
  }

  /** The monitor frame (0 is the rest sprite): the loop advances every `step` seconds. */
  screenAt(t: number, frames: number, step: number): number {
    if (frames <= 1) return 0;
    return Math.trunc((Math.max(0, t) + this.screenOffset) / step) % frames;
  }

  /** Seconds until the body or the monitor can show another frame (never less than 1 ms). */
  nextChange(t: number, screenStep = 0.5): number {
    t = Math.max(0, t);
    const wait = [screenStep - ((t + this.screenOffset) % screenStep)];
    const typing = this.typing(t);
    if (typing < this.typeLength) {
      wait.push(this.typeStep - (typing % this.typeStep));
      wait.push(this.typeLength - typing);
    } else {
      wait.push(this.typeCycle - typing);
    }
    const glance = this.glance(t);
    wait.push(glance < this.glanceLength ? this.glanceLength - glance : this.glanceCycle - glance);
    const breath = this.breath(t);
    wait.push((breath < 0.5 ? 0.5 - breath : 1.0 - breath) * this.breathPeriod);
    return Math.max(0.001, Math.min(...wait));
  }
}

export function trackFor(key: string, seat: number): IdleTrack {
  return new IdleTrack(`${key}-${seat}`);
}

// ---- arrivals and leaves ------------------------------------------------------------------------
export const STAGGER_SECONDS = 1.8; // between the starts of two walks of the same moment
export const SEAT_SWAP_SECONDS = 1.2; // a newcomer waits this long for the person leaving the same seat
export const MAX_WALKS = 4; // per moment; a bigger crowd sits down or disappears at once

export interface Entry {
  seat: number;
  name: string;
  sprite: string;
  from: number;
  to: number;
}

export interface Transition {
  kind: 'arrive' | 'leave';
  seat: number;
  entry: Entry;
  /** Seconds after the moment it was triggered. */
  delay: number;
  /** False: appears / disappears at once (too many at the same moment, or no art for it). */
  animated: boolean;
}

export function presentMap(entries: readonly Entry[]): Map<number, Entry> {
  return new Map(entries.map((entry) => [entry.seat, entry]));
}

/** What walks when the people at the desks change from `old` to `new` ({seat: stretch}). */
export function planTransitions(old: ReadonlyMap<number, Entry>, next: ReadonlyMap<number, Entry>): Transition[] {
  const leaving = [...old.entries()]
    .filter(([seat, entry]) => !next.has(seat) || next.get(seat)!.name !== entry.name)
    .sort(([a], [b]) => a - b);
  const arriving = [...next.entries()]
    .filter(([seat, entry]) => !old.has(seat) || old.get(seat)!.name !== entry.name)
    .sort(([a], [b]) => a - b);
  const leaveSeats = new Set(leaving.map(([seat]) => seat));
  const plan: Transition[] = [];
  leaving.forEach(([seat, entry], i) => {
    plan.push({ kind: 'leave', seat, entry, delay: i * STAGGER_SECONDS, animated: i < MAX_WALKS });
  });
  arriving.forEach(([seat, entry], i) => {
    let delay = i * STAGGER_SECONDS;
    if (leaveSeats.has(seat)) {
      const leaveIndex = leaving.findIndex(([s]) => s === seat);
      delay = Math.max(delay, leaveIndex * STAGGER_SECONDS + SEAT_SWAP_SECONDS);
    }
    plan.push({ kind: 'arrive', seat, entry, delay, animated: i < MAX_WALKS });
  });
  return plan;
}

export const EVENING_STAGGER_SECONDS = 1.3; // between two people leaving at LEAVE_HOUR

/**
 * Everyone in the room walks out at LEAVE_HOUR: nobody is skipped (no MAX_WALKS cut-off), seat order with a
 * little per-person jitter, so it reads as people leaving one after another and not as one wave.
 */
export function planEveningLeave(old: ReadonlyMap<number, Entry>): Transition[] {
  return [...old.entries()]
    .sort(([a], [b]) => a - b)
    .map(([seat, entry], i) => ({
      kind: 'leave' as const,
      seat,
      entry,
      delay: i * EVENING_STAGGER_SECONDS + (hashText(entry.name) % 60) / 100,
      animated: true
    }));
}

/** One person walking between the door and a seat: a Visit played one way only. */
export class Entrance {
  readonly kind: 'arrive' | 'leave';
  readonly key: string;
  readonly visit: Visit;
  readonly start: number;
  readonly duration: number;

  constructor(kind: 'arrive' | 'leave', key: string, pathIn: readonly Point[], look: Point) {
    this.kind = kind;
    this.key = key;
    this.visit = new Visit(key, pathIn, look, 0);
    if (kind === 'arrive') {
      this.start = 0;
      this.duration = DOOR_FX + this.visit.walkIn;
    } else {
      this.start = DOOR_FX + this.visit.walkIn;
      this.duration = this.visit.walkOut + DOOR_FX;
    }
  }

  pose(t: number): Pose {
    return this.visit.pose(this.start + t);
  }

  nextChange(t: number, fps: number): number | null {
    if (t >= this.duration) return null;
    return 1 / fps;
  }
}
