/**
 * The habbo room's own life: everything that is not furniture or a person.
 *
 * Lazy-loaded by `index.ts` (both themes) so it never counts against the
 * three.js chunk budget. It owns
 *
 *   - the time of day (`daylight.ts`): grade, sun patch, sky;
 *   - the live monitor content (`screens.ts`) and the evening glow on the desks;
 *   - December: snow outside the window and twinkling tree lights;
 *   - the sparkles that go with a person arriving or leaving.
 *
 * Nothing here draws on its own. `tick` runs from the renderer's idle loop and
 * says when it wants the next frame: null when nothing moves, so the room
 * still parks and renders on demand.
 */

import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type Object3D
} from 'three';
import { createDaylight, type Daylight, type LightState } from './daylight';
import { createScreenLayer, rng, SCREEN_MS, type ScreenLayer, type SeatKey } from './screens';
import { isTreeSeason } from './seasonal';
import type { AvatarFx } from './avatar';

/** Snow redraws at 6 fps: slow enough to read as stepped pixel snow. */
export const SNOW_MS = 160;
/** Tree lights twinkle at 2.5 steps a second. */
export const TWINKLE_MS = 400;

const FLAKES = 24;
/** The window glass (room y 5.7-6.3 cm, frame front at 7.5 cm) plane the snow falls in front of, metres. */
const SNOW_X0 = 2.52;
const SNOW_X1 = 3.48;
const SNOW_Y0 = 0.9;
const SNOW_Y1 = 2.33;
const SNOW_Z = 0.068;
/** Flakes are small dashes: an isolated single art pixel is cleaned away by the pixel pass. */
const FLAKE_W = 0.05;
const FLAKE_H = 0.032;

/** Flake position at `seconds`: a slow fall with a sideways sway. Pure. */
export function flakePosition(
  index: number,
  seconds: number
): { x: number; y: number } {
  const random = rng(7000 + index * 31);
  const baseX = SNOW_X0 + random() * (SNOW_X1 - SNOW_X0);
  const speed = 0.05 + random() * 0.07;
  const phase = random();
  const sway = 0.012 + random() * 0.02;
  const height = SNOW_Y1 - SNOW_Y0;
  const fall = (phase * height + Math.max(0, seconds) * speed) % height;
  return {
    x: baseX + Math.sin(seconds * 0.9 + index) * sway,
    y: SNOW_Y1 - fall
  };
}

export const LIGHT_COLOURS = ['#FF5A4D', '#FFD65A', '#6CA8FF', '#FFF6DA', '#7BE08A'];
export const LIGHTS = 18;
const LIGHT_SIZE = 0.03;

/** Tree tiers: bottom height above the pot base, height, radius at the bottom and top. */
const TIERS: [number, number, number, number][] = [
  [0.3, 0.24, 0.33, 0.08],
  [0.46, 0.22, 0.27, 0.06],
  [0.62, 0.2, 0.2, 0.04],
  [0.78, 0.18, 0.13, 0.02]
];

/** Position of tree light `index` around the tree at (cx, base, cz). Pure. */
export function treeLightPosition(
  index: number,
  cx: number,
  base: number,
  cz: number
): Vector3 {
  const tier = TIERS[index % TIERS.length];
  const turn = (index * 2.399963) % (Math.PI * 2);
  const along = 0.2 + (((index * 37) % 11) / 11) * 0.6;
  const radius = tier[2] + (tier[3] - tier[2]) * along;
  return new Vector3(
    cx + Math.cos(turn) * (radius + 0.012),
    base + tier[0] + tier[1] * along,
    cz + Math.sin(turn) * (radius + 0.012)
  );
}

/** Whether tree light `index` is lit at `seconds`: a stepped twinkle. Pure. */
export function lightIsOn(index: number, seconds: number): boolean {
  const period = 1.1 + ((index * 13) % 7) * 0.22;
  const phase = (index * 0.37) % period;
  return ((Math.max(0, seconds) + phase) % period) < period * 0.62;
}

/** A small cube as 8 vertices at `p`, written into `positions` at `slot`. */
function writeCube(positions: Float32Array, slot: number, p: Vector3, size: number): void {
  const h = size / 2;
  let o = slot * 24;
  for (let i = 0; i < 8; i += 1) {
    positions[o] = p.x + (i & 1 ? h : -h);
    positions[o + 1] = p.y + (i & 2 ? h : -h);
    positions[o + 2] = p.z + (i & 4 ? h : -h);
    o += 3;
  }
}

const CUBE_INDEX = [
  0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6
];

/** A cloud of cubes in one draw: positions and colours are rewritten live. */
function cubeCloud(name: string, count: number): {
  mesh: Mesh;
  positions: Float32Array;
  colours: Float32Array;
  geometry: BufferGeometry;
} {
  const positions = new Float32Array(count * 24);
  const colours = new Float32Array(count * 24);
  const indices = new Uint16Array(count * 36);
  for (let i = 0; i < count; i += 1) {
    for (let k = 0; k < 36; k += 1) {
      indices[i * 36 + k] = CUBE_INDEX[k] + i * 8;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  const material = new MeshBasicMaterial({ vertexColors: true, side: 2 });
  material.userData.noGrade = true;
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  return { mesh, positions, colours, geometry };
}

function setCubeColour(colours: Float32Array, slot: number, r: number, g: number, b: number): void {
  for (let i = 0; i < 8; i += 1) {
    colours[slot * 24 + i * 3] = r;
    colours[slot * 24 + i * 3 + 1] = g;
    colours[slot * 24 + i * 3 + 2] = b;
  }
}

function hexLinear(hex: string): [number, number, number] {
  const probe = new MeshBasicMaterial({ color: hex });
  const c = probe.color;
  const out: [number, number, number] = [c.r, c.g, c.b];
  probe.dispose();
  return out;
}

const GLANCE_SECONDS = 2.4;
const GLANCE_EASE = 0.45;
const GLANCE_MAX = (50 * Math.PI) / 180;

function hash(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

function smooth(value: number): number {
  const x = Math.min(1, Math.max(0, value));
  return x * x * (3 - 2 * x);
}

/**
 * Extra head yaw (radians) of an occasional look at the neighbour: every
 * 17-30 s one person turns towards the nearest occupied seat for ~2.4 s.
 * `target` is the yaw in the person's own frame; zero means nobody to look at.
 */
export function glanceYaw(key: string, seconds: number, target: number): number {
  if (target === 0 || seconds <= 0) {
    return 0;
  }
  const h = hash(`glance-${key}`);
  const period = 17 + (h % 13);
  const t = (seconds + ((h >>> 8) % period)) % period;
  if (t >= GLANCE_SECONDS) {
    return 0;
  }
  const clamped = Math.max(-GLANCE_MAX, Math.min(GLANCE_MAX, target));
  return clamped * smooth(t / GLANCE_EASE) * (1 - smooth((t - (GLANCE_SECONDS - GLANCE_EASE)) / GLANCE_EASE));
}

/** Pop-in length, seconds: a Habbo-like overshoot, then settle. */
export const ARRIVE_SECONDS = 0.4;
/** Shrink-out length, seconds. */
export const LEAVE_SECONDS = 0.26;
/** Hover lift in metres and the time it takes, seconds. */
export const HOVER_LIFT = 0.05;
const LIFT_SECONDS = 0.18;

/** Uniform scale of a person that arrives: 0 -> overshoot 1.12 -> 1. */
export function arriveScale(age: number): number {
  const x = Math.min(1, Math.max(0, age / ARRIVE_SECONDS));
  return 1 + 3.2 * Math.pow(x - 1, 3) + 2.2 * Math.pow(x - 1, 2);
}

/** Uniform scale of a person that leaves: 1 -> 0, accelerating. */
export function leaveScale(age: number): number {
  const x = Math.min(1, Math.max(0, age / LEAVE_SECONDS));
  return 1 - x * x;
}

const SPARKLES_PER_EVENT = 7;
const MAX_EVENTS = 8;
export const SPARKLE_SECONDS = 0.9;

interface SparkleEvent {
  origin: Vector3;
  /** Tick seconds when it began; NaN until the next tick. */
  start: number;
  seed: number;
  leave: boolean;
}

/** Offset and size factor of sparkle `k` of an event at fraction `t`. Pure. */
export function sparkleAt(
  seed: number,
  k: number,
  t: number
): { x: number; y: number; z: number; size: number } {
  const random = rng(seed * 101 + k * 17);
  const angle = random() * Math.PI * 2;
  const reach = 0.24 + random() * 0.2;
  const lift = 0.7 + random() * 0.45;
  const delay = random() * 0.25;
  const local = Math.min(1, Math.max(0, (t - delay) / (1 - delay)));
  // A sparkle blooms, then shrinks away; it blinks once on the way.
  const size = local <= 0 || local >= 1 ? 0 : Math.sin(local * Math.PI) * (local > 0.5 && k % 2 === 0 ? 0.65 : 1);
  return {
    x: Math.cos(angle) * reach * local,
    y: 0.2 + lift * local,
    z: Math.sin(angle) * reach * local,
    size
  };
}

export interface RoomLife {
  /** Aim the light at an hour (slider). `immediate` skips the slide. */
  setHour(hour: number, immediate?: boolean): void;
  /** The shown date: December brings snow and tree lights. */
  setDate(date: string): void;
  /** Who sits where now (seat -> person key, or key plus the look's screen): screens, glow, regrade. */
  setSeats(seatKeys: ReadonlyMap<number, SeatKey>): void;
  /** Hooks for the avatar layer: pop-in, shrink-out, hover lift, glances. */
  readonly fx: AvatarFx;
  /** Show or hide things that depend on the turned view (the window). */
  update(): void;
  /**
   * Idle tick. `burst` is true while a short effect needs 30 fps; `ambientMs`
   * is the interval the slow animations want, or null when all is still.
   */
  tick(seconds: number): { burst: boolean; ambientMs: number | null };
  readonly light: LightState;
  dispose(): void;
}

export interface RoomLifeOptions {
  reducedMotion: boolean;
  /** Both themes get the light and the sky; only the habbo glb has live screens. */
  theme?: 'habbo' | 'diorama';
  requestFrame: () => void;
}

export function createRoomLife(root: Object3D, options: RoomLifeOptions): RoomLife {
  const { reducedMotion, requestFrame } = options;
  const group = new Group();
  group.name = 'room-life';
  root.add(group);

  const daylight: Daylight = createDaylight(root, group, options.theme ?? 'habbo');
  const screens: ScreenLayer = createScreenLayer(root, group);
  const wallNorth = root.getObjectByName('wall-n');
  const tree = root.getObjectByName('tree');

  // ---- snow ----
  const flakeGeometry = new BufferGeometry();
  const flakePositions = new Float32Array(FLAKES * 12);
  const flakeIndex = new Uint16Array(FLAKES * 6);
  for (let i = 0; i < FLAKES; i += 1) {
    flakeIndex.set([0, 1, 2, 0, 2, 3].map((v) => v + i * 4), i * 6);
  }
  flakeGeometry.setAttribute('position', new BufferAttribute(flakePositions, 3));
  flakeGeometry.setIndex(new BufferAttribute(flakeIndex, 1));
  const flakeMaterial = new MeshBasicMaterial({ color: '#FFFFFF', side: 2 });
  flakeMaterial.userData.noGrade = true;
  const snow = new Mesh(flakeGeometry, flakeMaterial);
  snow.name = 'snow';
  snow.frustumCulled = false;
  snow.raycast = () => undefined;
  group.add(snow);

  function writeFlakes(seconds: number): void {
    for (let i = 0; i < FLAKES; i += 1) {
      const { x, y } = flakePosition(i, seconds);
      const o = i * 12;
      const hw = (FLAKE_W + 0.016 * (i % 3)) / 2;
      const hh = FLAKE_H / 2;
      const coords = [
        [x - hw, y - hh],
        [x + hw, y - hh],
        [x + hw, y + hh],
        [x - hw, y + hh]
      ];
      coords.forEach(([cx, cy], k) => {
        flakePositions[o + k * 3] = cx;
        flakePositions[o + k * 3 + 1] = cy;
        flakePositions[o + k * 3 + 2] = SNOW_Z;
      });
    }
    (flakeGeometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
  }
  writeFlakes(0);

  // ---- tree lights ----
  const lights = cubeCloud('tree-lights', LIGHTS);
  group.add(lights.mesh);
  const lightLinear = LIGHT_COLOURS.map(hexLinear);
  function placeLights(): void {
    if (!tree) {
      return;
    }
    // Tree pot centre and base come from the glb's own bounding box.
    root.updateMatrixWorld(true);
    const box = new Vector3();
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    tree.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) {
        return;
      }
      mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox;
      if (bb) {
        for (const x of [bb.min.x, bb.max.x]) {
          for (const y of [bb.min.y, bb.max.y]) {
            for (const z of [bb.min.z, bb.max.z]) {
              box.set(x, y, z).applyMatrix4(mesh.matrixWorld);
              min.min(box);
              max.max(box);
            }
          }
        }
      }
    });
    if (!Number.isFinite(min.x)) {
      return;
    }
    const cx = (min.x + max.x) / 2;
    const cz = (min.z + max.z) / 2;
    for (let i = 0; i < LIGHTS; i += 1) {
      writeCube(lights.positions, i, treeLightPosition(i, cx, min.y, cz), LIGHT_SIZE);
    }
    (lights.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
  }
  placeLights();

  function writeLights(seconds: number, glow: number): void {
    for (let i = 0; i < LIGHTS; i += 1) {
      const on = lightIsOn(i, seconds);
      const [r, g, b] = lightLinear[i % lightLinear.length];
      // By day the lights are pale; in the evening they glow in full.
      const level = (on ? 1 : 0.28) * (0.55 + 0.45 * glow);
      setCubeColour(lights.colours, i, r * level, g * level, b * level);
    }
    (lights.geometry.getAttribute('color') as BufferAttribute).needsUpdate = true;
  }
  writeLights(0, 0);

  // ---- desk glow: a cool pool in front of every lit screen ----
  const poolGeometry = new BufferGeometry();
  poolGeometry.setAttribute('position', new BufferAttribute(new Float32Array(10 * 2 * 18), 3));
  const poolMaterial = new MeshBasicMaterial({
    color: '#B4E4FF',
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: 2
  });
  poolMaterial.userData.noGrade = true;
  const pool = new Mesh(poolGeometry, poolMaterial);
  pool.name = 'screen-glow';
  pool.renderOrder = 2;
  pool.frustumCulled = false;
  pool.raycast = () => undefined;
  group.add(pool);

  function paintPools(): void {
    const glow = daylight.state.glow;
    pool.visible = glow > 0.05;
    poolMaterial.opacity = 0.34 * glow;
    const position = poolGeometry.getAttribute('position') as BufferAttribute;
    const array = position.array as Float32Array;
    let count = 0;
    for (const face of screens.faces()) {
      for (const [reach, spread] of [
        [0.55, 0.72],
        [0.3, 0.5]
      ]) {
        const half = (face.width * spread) / 2 + 0.05;
        const z0 = face.centre.z;
        const z1 = face.centre.z + face.side * reach;
        const x0 = face.centre.x - half;
        const x1 = face.centre.x + half;
        const y = 0.75 + 0.0035 + (reach < 0.4 ? 0.0004 : 0);
        for (const [x, z] of [
          [x0, z0],
          [x1, z0],
          [x1, z1],
          [x0, z0],
          [x1, z1],
          [x0, z1]
        ]) {
          array[count * 3] = x;
          array[count * 3 + 1] = y;
          array[count * 3 + 2] = z;
          count += 1;
        }
      }
    }
    poolGeometry.setDrawRange(0, count);
    position.needsUpdate = true;
  }

  // ---- sparkles ----
  const sparkles = cubeCloud('sparkles', MAX_EVENTS * SPARKLES_PER_EVENT);
  group.add(sparkles.mesh);
  const events: SparkleEvent[] = [];
  const spark = hexLinear('#FFE58A');
  const sparkWhite = hexLinear('#FFFFFF');
  let eventSeed = 1;

  function clearSparkles(): void {
    sparkles.positions.fill(0);
    (sparkles.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
  }
  clearSparkles();

  function presence(_seat: number, kind: 'arrive' | 'leave', position: Vector3): void {
    if (reducedMotion) {
      return;
    }
    if (events.length >= MAX_EVENTS) {
      events.shift();
    }
    events.push({
      origin: position.clone(),
      start: Number.NaN,
      seed: eventSeed,
      leave: kind === 'leave'
    });
    eventSeed += 1;
    requestFrame();
  }

  function writeSparkles(seconds: number): boolean {
    const point = new Vector3();
    sparkles.positions.fill(0);
    let slot = 0;
    for (let e = events.length - 1; e >= 0; e -= 1) {
      const event = events[e];
      if (Number.isNaN(event.start)) {
        event.start = seconds;
      }
      const t = (seconds - event.start) / SPARKLE_SECONDS;
      if (t >= 1) {
        events.splice(e, 1);
        continue;
      }
    }
    for (const event of events) {
      const t = (seconds - event.start) / SPARKLE_SECONDS;
      for (let k = 0; k < SPARKLES_PER_EVENT; k += 1) {
        const s = sparkleAt(event.seed, k, event.leave ? 1 - t : t);
        const size = s.size * 0.085;
        if (size <= 0.002) {
          continue;
        }
        point.set(event.origin.x + s.x, event.origin.y + s.y, event.origin.z + s.z);
        writeCube(sparkles.positions, slot, point, size);
        const colour = (k + Math.floor(t * 8)) % 3 === 0 ? sparkWhite : spark;
        setCubeColour(sparkles.colours, slot, colour[0], colour[1], colour[2]);
        slot += 1;
      }
    }
    (sparkles.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (sparkles.geometry.getAttribute('color') as BufferAttribute).needsUpdate = true;
    return events.length > 0;
  }

  // ---- state ----
  let december = false;
  let lastSnow = -1;
  let lastTwinkle = -1;
  let lastSeconds = 0;

  function applyVisibility(): void {
    const windowShown = wallNorth ? wallNorth.visible : true;
    snow.visible = december && windowShown;
    lights.mesh.visible = december && (tree ? tree.visible : false);
  }

  function setHour(hour: number, immediate = false): void {
    daylight.setHour(hour, immediate || reducedMotion);
    paintPools();
    requestFrame();
  }

  function setDate(date: string): void {
    december = isTreeSeason(date);
    applyVisibility();
    requestFrame();
  }

  /** Each seated person looks at the nearest other one within a metre. */
  const glanceTargets = new Map<number, number>();
  function updateGlanceTargets(seats: Iterable<number>): void {
    glanceTargets.clear();
    root.updateMatrixWorld(true);
    const people = [...seats].flatMap((seat) => {
      const node = root.getObjectByName(`avatar-seat-${seat}`);
      return node ? [{ seat, x: node.position.x, z: node.position.z, yaw: node.rotation.y }] : [];
    });
    for (const me of people) {
      let best = Infinity;
      for (const other of people) {
        const distance = Math.hypot(other.x - me.x, other.z - me.z);
        if (other === me || distance >= best || distance > 1.05) {
          continue;
        }
        let yaw = Math.atan2(other.x - me.x, other.z - me.z) - me.yaw;
        yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
        if (Math.abs(yaw) < 2.1) {
          best = distance;
          glanceTargets.set(me.seat, yaw);
        }
      }
    }
  }

  function headBias(seat: number, key: string, seconds: number): number {
    return glanceYaw(key, seconds, glanceTargets.get(seat) ?? 0);
  }

  function setSeats(seatKeys: ReadonlyMap<number, SeatKey>): void {
    updateGlanceTargets(seatKeys.keys());
    screens.setSeats(seatKeys);
    daylight.refresh();
    paintPools();
    requestFrame();
  }

  // ---- people: pop-in, shrink-out, hover lift ----
  interface Pop {
    root: Object3D;
    start: number;
    finish?: () => void;
  }
  const pops: Pop[] = [];
  const liftOf = new Map<number, { lift: number; target: number; base: number }>();

  const fx: AvatarFx = {
    arrive(seat, person) {
      person.scale.setScalar(0.001);
      pops.push({ root: person, start: Number.NaN });
      presence(seat, 'arrive', person.position);
    },
    leave(seat, person, finish) {
      pops.push({ root: person, start: Number.NaN, finish });
      presence(seat, 'leave', person.position);
      requestFrame();
      return true;
    },
    lift(seat) {
      for (let n = 1; n <= 10; n += 1) {
        const person = root.getObjectByName(`avatar-seat-${n}`);
        if (!person) {
          continue;
        }
        const state = liftOf.get(n) ?? { lift: 0, target: 0, base: person.position.y };
        state.target = n === seat ? 1 : 0;
        if (reducedMotion) {
          state.lift = state.target;
          person.position.y = state.base + HOVER_LIFT * state.lift;
        }
        liftOf.set(n, state);
      }
      requestFrame();
    },
    headBias
  };

  /** Advance pops and lifts; true while any is moving. */
  function stepPeople(seconds: number, dt: number): boolean {
    let moving = false;
    for (let i = pops.length - 1; i >= 0; i -= 1) {
      const pop = pops[i];
      if (Number.isNaN(pop.start)) {
        pop.start = seconds;
      }
      const age = seconds - pop.start;
      const length = pop.finish ? LEAVE_SECONDS : ARRIVE_SECONDS;
      if (age >= length) {
        pop.root.scale.setScalar(1);
        pop.finish?.();
        pops.splice(i, 1);
      } else {
        pop.root.scale.setScalar(
          Math.max(0.001, pop.finish ? leaveScale(age) : arriveScale(age))
        );
        moving = true;
      }
    }
    for (const [seat, state] of liftOf) {
      const person = root.getObjectByName(`avatar-seat-${seat}`);
      if (!person) {
        liftOf.delete(seat);
        continue;
      }
      if (state.lift !== state.target) {
        const step = dt / LIFT_SECONDS;
        state.lift =
          state.lift < state.target
            ? Math.min(state.target, state.lift + step)
            : Math.max(state.target, state.lift - step);
        person.position.y = state.base + HOVER_LIFT * smooth(state.lift);
        moving = true;
      }
    }
    return moving;
  }

  function tick(seconds: number): { burst: boolean; ambientMs: number | null } {
    const dt = Math.min(0.2, Math.max(0, seconds - lastSeconds));
    lastSeconds = seconds;
    let burst = stepPeople(seconds, dt);
    let ambient: number | null = null;
    const want = (ms: number): void => {
      ambient = ambient === null ? ms : Math.min(ambient, ms);
    };

    if (daylight.step(dt)) {
      paintPools();
      burst = true;
    }

    if (events.length > 0 && writeSparkles(seconds)) {
      burst = true;
    } else if (events.length === 0 && sparkles.positions.some((v) => v !== 0)) {
      clearSparkles();
    }

    applyVisibility();
    if (snow.visible) {
      if (seconds * 1000 - lastSnow >= SNOW_MS) {
        writeFlakes(seconds);
        lastSnow = seconds * 1000;
      }
      want(SNOW_MS);
    }
    if (lights.mesh.visible) {
      if (seconds * 1000 - lastTwinkle >= TWINKLE_MS * 0.9) {
        writeLights(seconds, daylight.state.glow);
        lastTwinkle = seconds * 1000;
      }
      want(TWINKLE_MS);
    }
    if (screens.tick(seconds) !== null) {
      want(SCREEN_MS);
    }
    return { burst, ambientMs: ambient };
  }

  return {
    setHour,
    setDate,
    setSeats,
    fx,
    update: applyVisibility,
    tick,
    get light() {
      return daylight.state;
    },
    dispose() {
      daylight.dispose();
      screens.dispose();
      for (const mesh of [snow, lights.mesh, pool, sparkles.mesh]) {
        group.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as MeshBasicMaterial).dispose();
      }
      root.remove(group);
      events.length = 0;
      for (const pop of pops.splice(0)) {
        pop.finish?.();
      }
    }
  };
}
