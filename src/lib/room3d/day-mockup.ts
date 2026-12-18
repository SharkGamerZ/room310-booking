/**
 * Dev-only mockup: a working day in room 310, hour by hour.
 *
 * Loaded by `room3d-day.html` at the project root. The page is not an input of
 * `vite build` and nothing in the app imports this module, so none of it
 * reaches the production bundle. It builds the habbo room through the same
 * modules the app uses (`createRoomRenderer`, `buildThemeRoomScene`,
 * `applyThemeMaterials`, `createAvatarLayer`, `createNameChipLayer`) so the
 * stills look exactly like the Pixel view, then adds the day's people from a
 * hard-coded schedule and a few small effects the app does not have yet:
 *
 *   - the sky in the window and a soft tint on the floor near it, by hour;
 *   - monitors lit at occupied seats, dark at empty ones;
 *   - steam over the mugs, coats on the rack, backpacks, a pizza lunch;
 *   - the whiteboard gaining diagram strokes during De Sensi's visits.
 *
 * Query parameters:
 *   hour=8..19   which hour of the day (default 12)
 *   view=0..3    room turn (default 0)
 *   zoom=1..3    camera zoom (default 1)
 *   focus=board  centre the zoomed camera on the whiteboard group
 *   face=key:deg turn one standing person to a yaw in degrees (pose studies)
 *   (the habbo people are always assembled from character parts since T20)
 *   look=<url>   CUSTOM-R1: a look file (characters/_wip/demo.json) worn by one sitter
 *   lookSeat=n   CUSTOM-R1: which seat wears that look (default: the first sitter)
 */

import {
  Box3,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Scene,
  Vector3,
  type Camera,
  type Material
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import type { Occupant } from '../occupancy';
import {
  HABBO_ELEVATION,
  MODEL_HEIGHT,
  roomZoom,
  viewAzimuth,
  type ViewIndex
} from './camera';
import {
  assembledPeopleEnabled,
  createAvatarLayer,
  idleParams,
  idlePose,
  scaleHeadNode,
  type AvatarIdleParams,
  type AvatarKey
} from './avatar';
import { PERSON_BATCH_OPTIONS, batchStaticMeshes } from './batch';
import { IDLE_ACTIVE_MS } from './idle-schedule';
import { createNameChipLayer, type NameAnchor } from './labels';
import { applyThemeMaterials, collectThemeColours } from './materials';
import { createPixelPass } from './pixel-pass';
import { createRoomRenderer } from './renderer';
import { roomSpec } from './spec';
import { buildHabboPalette, ROOM_THEMES } from './theme';
import { buildThemeRoomScene, findWallNodes } from './theme-scene';
import type { PartLibrary } from '../characters/loader';
import type { Look } from '../characters/types';

export const DAY_START = 8;
export const DAY_END = 19;

/** Usual seat of each person (seat 9 stays free except for guests). */
export const USUAL_SEATS: Record<number, string> = {
  1: 'Lorenzo',
  2: 'Andrea',
  3: 'Marco',
  4: 'Francesco',
  5: 'Vladimiro',
  6: 'Matteo',
  7: 'Elia',
  8: 'Chiara',
  10: 'Taha'
};

export type StandingPose = 'stand' | 'mug' | 'point';

export interface StandingSpec {
  key: AvatarKey;
  name: string;
  pose: StandingPose;
  /** Room coordinates, metres (x along the window wall, y towards the door). */
  x: number;
  y: number;
  /** Direction to face, room coordinates; defaults to the door (+y). */
  lookX?: number;
  lookY?: number;
  /** Extra head turn relative to the body, radians; keeps a face readable. */
  headBias?: number;
}

export interface SeatSpec {
  seat: number;
  name: string;
}

export interface HourPlan {
  hour: number;
  seated: SeatSpec[];
  standing: StandingSpec[];
}

function seats(...numbers: number[]): SeatSpec[] {
  return numbers.map((seat) => ({ seat, name: USUAL_SEATS[seat] }));
}

const personAt = (key: AvatarKey, name: string, pose: StandingPose,
  x: number, y: number, lookX: number, lookY: number,
  headBias = 0): StandingSpec => ({
  key, name, pose, x, y, lookX, lookY, headBias
});

/**
 * The day, exactly as the owner described it. Standing positions stayed clear
 * of desks, chairs and the whiteboard: see the comments on the geometry.
 */
export const DAY_PLANS: HourPlan[] = [
  {
    hour: 8,
    seated: seats(1, 10),
    standing: []
  },
  {
    hour: 9,
    seated: seats(1, 5, 6, 8, 10),
    standing: []
  },
  {
    hour: 10,
    seated: seats(2, 3, 4, 6, 7, 8, 10),
    standing: [
      // De Sensi stands at the right end of the whiteboard, in the clear strip
      // between the window wall and the chairs. The pointing arm swings back
      // 120 degrees from his facing, so he faces the room (face on camera) and
      // his right arm reaches back, west, at the board.
      personAt('desensi', 'De Sensi', 'point', 2.05, 0.26, 2.33, 1.22),
      // Lorenzo stands in front of the board, left of him, looking at him.
      personAt('lorenzo', 'Lorenzo', 'stand', 1.1, 0.26, 2.05, 0.26),
      // Vladimiro leaves chair 5 and listens from the far end of the strip,
      // glancing back over his shoulder towards the room.
      personAt('vladimiro', 'Vladimiro', 'stand', 5.7, 0.26, 2.05, 0.26, 1.2)
    ]
  },
  {
    hour: 11,
    seated: seats(1, 2, 3, 5, 6, 7, 8, 10),
    standing: [
      // Francesco left his chair for the 3D printer: he stands in the passage, one
      // step off the object column.
      personAt('francesco', 'Francesco', 'stand', 2.65, 2.25, 2.0, 2.25)
    ]
  },
  {
    hour: 12,
    seated: seats(1, 2, 4, 5, 10),
    standing: [
      // Coffee break in the clear floor between the object column, the drawers
      // column and the door wall: one at the top of the passage, three along
      // the door-side strip, each one turned towards the middle.
      personAt('matteo', 'Matteo', 'mug', 3.5, 3.25, 2.65, 2.99),
      personAt('chiara', 'Chiara', 'mug', 1.8, 3.45, 2.65, 2.99),
      personAt('elia', 'Elia', 'mug', 2.7, 2.05, 2.65, 2.99),
      personAt('marco', 'Marco', 'mug', 2.6, 3.2, 2.65, 2.99)
    ]
  },
  {
    hour: 13,
    seated: seats(1, 10),
    standing: [
      // Lunch: Andrea at the window, looking out, mug in hand.
      personAt('andrea', 'Andrea', 'mug', 3.04, 0.42, 3.04, 0.04)
    ]
  },
  {
    hour: 14,
    seated: seats(1, 2, 3, 4, 5, 6, 7, 8, 10),
    standing: [
      // The two visiting professors talk in the door-side strip: Pontarelli
      // (grey ponytail, lanyard) and De Sensi, who is a head taller, each
      // turned a little towards view 0 so both faces stay readable.
      personAt('pontarelli', 'Pontarelli', 'stand', 2.5, 3.3, 3.4, 3.2),
      personAt('desensi', 'De Sensi', 'stand', 3.4, 3.2, 2.5, 3.3, 0.5)
    ]
  },
  {
    hour: 15,
    seated: seats(1, 2, 3, 5, 7, 8, 10),
    standing: [
      // The whiteboard group in the clear strip along the window wall: Matteo
      // in front of the board looking east at De Sensi, who points back at it,
      // Francesco on his other side under the window glancing back to the room.
      personAt('desensi', 'De Sensi', 'point', 2.4, 0.26, 2.74, 1.2),
      personAt('matteo', 'Matteo', 'stand', 0.9, 0.27, 2.4, 0.26),
      personAt('francesco', 'Francesco', 'stand', 3.35, 0.45, 2.4, 0.26, 1.3)
    ]
  },
  {
    hour: 16,
    seated: [...seats(1, 2, 3, 4, 5, 6, 7, 8, 10), { seat: 9, name: 'Saverio' }],
    standing: []
  },
  {
    hour: 17,
    seated: seats(1, 4, 5, 8, 10),
    standing: [
      // Saverio, on a visit from KAUST, chats to Matteo by the door.
      personAt('saverio', 'Saverio', 'stand', 2.5, 3.3, 3.3, 2.7),
      personAt('matteo', 'Matteo', 'stand', 3.4, 3.2, 2.55, 2.72)
    ]
  },
  {
    hour: 18,
    seated: seats(1, 4, 6, 10),
    standing: []
  },
  {
    hour: 19,
    seated: seats(4),
    standing: []
  }
];

export function planAt(hour: number): HourPlan {
  const clamped = Math.min(DAY_END, Math.max(DAY_START, Math.round(hour)));
  return DAY_PLANS[clamped - DAY_START];
}

export { STANDING_RADIUS, KEEP_OUT, standingBlockers } from './keep-out';

/** Head centre height above the floor, metres, by standing pose. */
const STANDING_HEAD_Y: Record<StandingPose, number> = {
  stand: 1.1,
  mug: 1.1,
  point: 1.2
};

/** Seated heads sit a little lower than standing ones. */
const SEATED_HEAD_Y = 1.08;

/** Half the pixel head width of a seated head; heads this far apart never overlap. */
export const HEAD_RADIUS = 0.28;

/**
 * Half the head width of a standing person at the room's head scale 1.3, hair
 * included (measured on the stills: about 0.7 m across on screen). Standing
 * heads are bigger on screen than the seated ones because nothing hides them.
 */
export const STANDING_HEAD_RADIUS = 0.34;

export interface DayHead {
  id: string;
  name: string;
  standing: boolean;
  /** World head centre, metres, y up. */
  x: number;
  y: number;
  z: number;
}

export interface ProjectedHead extends DayHead {
  /** Screen-plane position in metres; only relative distances matter. */
  screenX: number;
  screenY: number;
  /** Distance towards the view-0 camera; larger is closer. */
  depth: number;
}

/** Every head in an hour plan, standing and seated. */
export function dayHeads(plan: HourPlan): DayHead[] {
  const spec = roomSpec();
  const heads: DayHead[] = [];
  for (const seat of plan.seated) {
    const spot = spec.seats.find((entry) => entry.number === seat.seat);
    if (!spot) {
      continue;
    }
    heads.push({
      id: `seat-${seat.seat}`,
      name: seat.name,
      standing: false,
      x: spot.x,
      y: SEATED_HEAD_Y,
      z: spot.y
    });
  }
  for (const [index, person] of plan.standing.entries()) {
    heads.push({
      id: `standing-${person.key}-${index}`,
      name: person.name,
      standing: true,
      x: person.x,
      y: STANDING_HEAD_Y[person.pose],
      z: person.y
    });
  }
  return heads;
}

/** Project a head into the isometric screen plane and depth used by view 0. */
export function projectDayHead(head: DayHead, view: ViewIndex = 0): ProjectedHead {
  const azimuth = viewAzimuth(view);
  const sinA = Math.sin(azimuth);
  const cosA = Math.cos(azimuth);
  const sinE = Math.sin(HABBO_ELEVATION);
  const cosE = Math.cos(HABBO_ELEVATION);
  return {
    ...head,
    screenX: head.x * sinA - head.z * cosA,
    screenY: -cosA * sinE * head.x + cosE * head.y - sinA * sinE * head.z,
    depth: cosA * cosE * head.x + sinE * head.y + sinA * cosE * head.z
  };
}

/** Pairs of heads closer than the sum of their head radii on screen. */
export function overlappingHeads(
  plan: HourPlan,
  view: ViewIndex = 0
): [string, string, number][] {
  const heads = dayHeads(plan).map((head) => projectDayHead(head, view));
  const overlaps: [string, string, number][] = [];
  for (let i = 0; i < heads.length; i += 1) {
    for (let j = i + 1; j < heads.length; j += 1) {
      const distance = Math.hypot(
        heads[i].screenX - heads[j].screenX,
        heads[i].screenY - heads[j].screenY
      );
      const reach =
        (heads[i].standing ? STANDING_HEAD_RADIUS : HEAD_RADIUS) +
        (heads[j].standing ? STANDING_HEAD_RADIUS : HEAD_RADIUS);
      if (distance < reach) {
        overlaps.push([heads[i].id, heads[j].id, distance]);
      }
    }
  }
  return overlaps;
}

/**
 * Standing heads hidden behind someone closer to the camera: the head sits
 * inside the other person's screen-space torso column.
 */
export function hiddenStandingHeads(
  plan: HourPlan,
  view: ViewIndex = 0
): [string, string][] {
  const heads = dayHeads(plan).map((head) => projectDayHead(head, view));
  const hidden: [string, string][] = [];
  for (const front of heads) {
    for (const behind of heads) {
      if (front === behind || !behind.standing) {
        continue;
      }
      if (front.depth - behind.depth < 0.2) {
        continue;
      }
      const dx = behind.screenX - front.screenX;
      const dy = behind.screenY - front.screenY;
      const bodyHeight = front.y * Math.cos(HABBO_ELEVATION);
      if (Math.abs(dx) < HEAD_RADIUS && dy < 0.08 && dy > -bodyHeight - 0.1) {
        hidden.push([behind.id, front.id]);
      }
    }
  }
  return hidden;
}

/** File stem of a standing pose: `matteo-mug`, `desensi-point`, `lorenzo`. */
export function poseFile(key: AvatarKey, pose: StandingPose): string {
  if (pose === 'mug') {
    return `${key}-mug`;
  }
  if (pose === 'point') {
    return `${key}-point`;
  }
  return key;
}

export interface SkyTint {
  /** Window pane (reads as the sky through the glass). */
  glass: string;
  /** Blinds, a touch of the same light. */
  blind: string;
  /** The sun patch on the floor near the window. */
  floor: string;
}

/**
 * Sky by hour: cool morning light, bright day, warm golden afternoon,
 * sunset orange at 18, dusk blue at 19. The floor tint is the room's floor
 * beige pulled towards the sky, strongest at the window.
 */
export function skyAt(hour: number): SkyTint {
  const h = Math.min(DAY_END, Math.max(DAY_START, Math.round(hour)));
  if (h <= 10) {
    const t = (h - 8) / 2;
    return {
      glass: mixHex('#BFD8E6', '#D2E9F2', t),
      blind: mixHex('#EDF3F4', '#F2F7F6', t),
      floor: mixHex('#C4D2D2', '#D3E0DA', t)
    };
  }
  if (h <= 15) {
    return {
      glass: mixHex('#C6E6F6', '#D8F0FA', (h - 11) / 4),
      blind: '#F4F7F2',
      floor: '#E4DDBE'
    };
  }
  if (h <= 17) {
    const t = (h - 16) / 1;
    return {
      glass: mixHex('#F2DFAE', '#F0CE8A', t),
      blind: mixHex('#F6EED8', '#F2E2BC', t),
      floor: mixHex('#E5C48C', '#E8BE7E', t)
    };
  }
  if (h === 18) {
    return {
      glass: '#F0A168',
      blind: '#F0D3B2',
      floor: '#E0A273'
    };
  }
  return {
    glass: '#5C6E96',
    blind: '#9FA8B8',
    floor: '#8C93A3'
  };
}

/** How many extra coats hang on the rack: more people, more coats. */
export function coatsAt(plan: HourPlan): number {
  const present = plan.seated.length + plan.standing.length;
  return Math.min(6, Math.max(0, present - 3));
}

/** Two extra diagram strokes groups: drawn at 10:00, extended at 15:00. */
export function boardStrokesAt(hour: number): number {
  if (hour >= 15) {
    return 2;
  }
  return hour >= 10 ? 1 : 0;
}

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

export function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const f = Math.min(1, Math.max(0, t));
  const channel = (x: number, y: number): string =>
    Math.round(x + (y - x) * f).toString(16).padStart(2, '0');
  return `#${channel(ar, br)}${channel(ag, bg)}${channel(ab, bb)}`;
}

/** First 6 characters of a person's name, as the app's chips show it. */
function occupantFor(name: string): Occupant {
  return { name, isGuest: name === 'Guest', personId: name.toLowerCase() };
}

/** One low-poly coated hanger on the rack. */
interface Coat {
  group: Group;
}

interface SteamPuff {
  mesh: Mesh;
  phase: number;
  baseX: number;
  baseZ: number;
  baseY: number;
  drift: number;
}

interface StandingSprite {
  spec: StandingSpec;
  body: Object3D;
  params: AvatarIdleParams;
  head: Object3D | null;
  /** Rest rotation.y of the head node, radians. */
  headRest: number;
  /** Extra head turn relative to the body, radians. */
  headBase: number;
  torso: Object3D | null;
  arms: Object3D[];
  /** Rest rotation.x of each arm node, radians. */
  armRest: number[];
  /** Upper-body nodes that slide sideways with the weight shift, with rest x. */
  sway: { node: Object3D; restX: number }[];
  /** Weight-shift phase, radians; one per person so a group never sways in step. */
  swayPhase: number;
  anchor: Vector3;
}

/**
 * The coat rack in the rebuilt room: pole centre on the floor (the glb's base
 * disc spans x 0.45-0.95, z 3.27-3.73). `spec.ts` still has the old rack
 * against the red wall at x 0.04-0.24.
 */
const RACK = new Vector3(0.7, 0, 3.5);

/** A flat, thin box standing on the floor: the mockup's pixel-shadow. */
function floorPatch(
  parent: Group,
  width: number,
  depth: number,
  x: number,
  z: number,
  colour: string,
  height = 0.003,
  y = 0.0025
): Mesh {
  const mesh = new Mesh(
    new BoxGeometry(width, height, depth),
    new MeshBasicMaterial({ color: colour })
  );
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function boxPart(
  parent: Group,
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  colour: string,
  rotation = 0
): Mesh {
  const mesh = new Mesh(
    new BoxGeometry(width, height, depth),
    new MeshBasicMaterial({ color: colour })
  );
  mesh.position.set(x, y, z);
  if (rotation !== 0) {
    mesh.rotation.y = rotation;
  }
  parent.add(mesh);
  return mesh;
}

/**
 * Clone the basic materials of one node whose names pass `wants`, so changing
 * a monitor's screen never repaints every screen in the room.
 */
function cloneMaterials(
  node: Object3D,
  wants: (name: string) => boolean
): MeshBasicMaterial[] {
  const clones: MeshBasicMaterial[] = [];
  node.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || !mesh.material) {
      return;
    }
    const list: MeshBasicMaterial[] = Array.isArray(mesh.material)
      ? (mesh.material as MeshBasicMaterial[])
      : [mesh.material as MeshBasicMaterial];
    const next = list.map((material) => {
      if (!wants(material.name)) {
        return material;
      }
      const clone = material.clone();
      clones.push(clone);
      return clone;
    });
    mesh.material = Array.isArray(mesh.material) ? next : next[0];
  });
  return clones;
}

const SCREEN_NAMES = new Set([
  'habbo-screen',
  'habbo-l-sky',
  'habbo-star',
  'habbo-plant',
  'habbo-chair',
  'habbo-l-teal'
]);

const SCREEN_ON: Record<string, string> = {
  'habbo-screen': '#3E6C8E',
  'habbo-l-teal': '#2E9AA3'
};

const SCREEN_OFF: Record<string, string> = {
  'habbo-screen': '#0D1318',
  'habbo-l-sky': '#222F38',
  'habbo-star': '#222F38',
  'habbo-plant': '#1C282F',
  'habbo-chair': '#222F38',
  'habbo-l-teal': '#1A292F'
};

interface ScreenState {
  material: MeshBasicMaterial;
  on: string;
  off: string;
}

/** Monitors and laptops by seat: lit only where someone actually sits. */
class Screens {
  private readonly nodes = new Map<number, ScreenState[]>();

  constructor(private readonly root: Object3D) {
    for (let seat = 1; seat <= 10; seat += 1) {
      const states: ScreenState[] = [];
      for (const prefix of ['monitor', 'laptop']) {
        const node = root.getObjectByName(`${prefix}-${seat}`);
        if (!node) {
          continue;
        }
        for (const material of cloneMaterials(node, (name) => SCREEN_NAMES.has(name))) {
          if (states.some((state) => state.material === material)) {
            continue;
          }
          states.push({
            material,
            on: SCREEN_ON[material.name] ?? `#${material.color.getHexString()}`,
            off: SCREEN_OFF[material.name] ?? '#1A2026'
          });
        }
      }
      this.nodes.set(seat, states);
    }
  }

  setOccupied(occupied: ReadonlySet<number>): void {
    for (const [seat, states] of this.nodes) {
      const lit = occupied.has(seat);
      for (const state of states) {
        state.material.color.set(lit ? state.on : state.off);
      }
    }
  }
}

/** The sun patch on the floor near the window, six fading strips. */
class WindowLight {
  private readonly strips: Mesh[] = [];
  private readonly materials: MeshBasicMaterial[] = [];
  private readonly windowGlass: MeshBasicMaterial[] = [];
  private readonly blinds: MeshBasicMaterial[] = [];
  private readonly floorMaterials: MeshBasicMaterial[] = [];
  private readonly floorBase = new Color('#CDBF9C');

  constructor(private readonly model: Object3D, parent: Group) {
    const depth = (2.8 - 0.1) / 12;
    for (let i = 0; i < 12; i += 1) {
      const y = 0.1 + i * depth + depth / 2;
      const width = 2.4 - i * 0.06;
      const mesh = floorPatch(parent, width, depth, 3.04, y, '#CDBF9C', 0.003, 0.0025);
      this.strips.push(mesh);
      this.materials.push(mesh.material as MeshBasicMaterial);
    }
    const walls = findWallNodes(model);
    const wall = walls.n;
    if (wall) {
      this.windowGlass = cloneMaterials(wall, (name) => name === 'habbo-glass');
      this.blinds = cloneMaterials(wall, (name) => name === 'habbo-blind');
    }
    for (const name of ['floor', 'floor-recess']) {
      const node = model.getObjectByName(name);
      if (node) {
        this.floorMaterials.push(...cloneMaterials(node, (mat) => mat === 'habbo-floor'));
      }
    }
  }

  setHour(hour: number): void {
    const sky = skyAt(hour);
    for (const material of this.windowGlass) {
      material.color.set(sky.glass);
    }
    for (const material of this.blinds) {
      material.color.set(sky.blind);
    }
    const floors = [0.85, 0.72, 0.6, 0.5, 0.4, 0.32, 0.25, 0.19, 0.14, 0.1, 0.07, 0.04];
    for (let i = 0; i < this.materials.length; i += 1) {
      this.materials[i].color.set(mixHex('#CDBF9C', sky.floor, floors[i]));
    }
    // A whisper of the same light over the whole parquet, so the hour reads
    // even where the window itself is hidden behind the desks.
    for (const material of this.floorMaterials) {
      material.color.copy(this.floorBase).lerp(new Color(sky.floor), 0.22);
    }
  }
}

/** Coats hanging on the rack, revealed one by one as people arrive. */
class CoatRack {
  private readonly coats: Coat[] = [];

  constructor(parent: Group) {
    const colours = ['#2E9AA3', '#BD8536', '#743E82', '#5A7EA3', '#5A7449', '#86404B'];
    const heights = [0.62, 0.58, 0.64, 0.56, 0.6, 0.57];
    // Where on the ring round the pole each extra coat hangs, degrees from +x
    // towards +z. The room's own jackets take the other side of the pole.
    const angles = [20, 62, 104, 146, 188, 230];
    const radius = 0.15;
    for (let i = 0; i < 6; i += 1) {
      const group = new Group();
      const height = heights[i];
      const angle = (angles[i] * Math.PI) / 180;
      group.position.set(
        RACK.x + Math.cos(angle) * radius,
        0,
        RACK.z + Math.sin(angle) * radius
      );
      // The coat's flat side faces away from the pole.
      group.rotation.y = Math.PI / 2 - angle;
      // body + collar + a thin hanger stem up to the hook ring
      boxPart(group, 0.17, height, 0.05, 0, 1.58 - height / 2, 0, colours[i]);
      boxPart(group, 0.11, 0.075, 0.055, 0, 1.58 - 0.01, 0, colours[i]);
      boxPart(group, 0.012, 0.06, 0.012, 0, 1.62, 0, '#4A3222');
      parent.add(group);
      this.coats.push({ group });
    }
    this.setCount(0);
  }

  setCount(count: number): void {
    this.coats.forEach((coat, index) => {
      coat.group.visible = index < count;
    });
  }
}

/** The extra whiteboard diagram strokes drawn during De Sensi's visits. */
class BoardMarks {
  private readonly groups: Group[] = [];

  constructor(parent: Group) {
    const first = new Group();
    const second = new Group();
    // Left of the tray, under the mockup's own diagram: a small flow chart
    // and a couple of underlines, then more around the right end at 15:00.
    this.line(first, 0.3, 1.06, 0.42, 1.06, '#2F5FA8');
    this.line(first, 0.3, 1.1, 0.3, 1.02, '#2F5FA8');
    this.rect(first, 0.47, 1.01, 0.58, 1.1, '#C2413B');
    this.line(first, 0.6, 1.06, 0.71, 1.06, '#2A2E33');
    this.line(first, 0.71, 1.06, 0.76, 1.11, '#C2413B');
    this.line(first, 1.5, 1.05, 1.66, 1.05, '#2F5FA8');
    this.line(second, 0.34, 1.0, 0.6, 1.0, '#2A2E33');
    this.line(second, 0.9, 1.05, 1.05, 1.05, '#C2413B');
    this.rect(second, 1.1, 1.0, 1.21, 1.09, '#2F5FA8');
    this.line(second, 1.26, 1.04, 1.36, 1.12, '#2A2E33');
    this.line(second, 1.36, 1.12, 1.44, 1.02, '#2A2E33');
    this.line(second, 0.8, 1.13, 0.86, 1.22, '#2F5FA8');
    parent.add(first, second);
    this.groups.push(first, second);
    this.setCount(0);
  }

  private line(group: Group, x0: number, y0: number, x1: number, y1: number, colour: string): void {
    const length = Math.hypot(x1 - x0, y1 - y0);
    const geometry = new BoxGeometry(length, 0.013, 0.0022);
    const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: colour }));
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0.1124);
    mesh.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    group.add(mesh);
  }

  private rect(group: Group, x0: number, y0: number, x1: number, y1: number, colour: string): void {
    this.line(group, x0, y0, x1, y0, colour);
    this.line(group, x1, y0, x1, y1, colour);
    this.line(group, x1, y1, x0, y1, colour);
    this.line(group, x0, y1, x0, y0, colour);
  }

  setCount(count: number): void {
    this.groups.forEach((group, index) => {
      group.visible = index < count;
    });
  }
}

/** Pizza lunch on desk C at 13:00. */
class PizzaLunch {
  readonly group = new Group();

  constructor(parent: Group) {
    const g = this.group;
    // pizza box, lid, tape and a small red logo stamp
    boxPart(g, 0.4, 0.035, 0.3, 3.96, 0.75 + 0.0175, 2.56, '#B4885A', 0.16);
    boxPart(g, 0.41, 0.018, 0.31, 3.96, 0.75 + 0.044, 2.56, '#C09A6C', 0.16);
    boxPart(g, 0.06, 0.004, 0.31, 3.96, 0.75 + 0.055, 2.56, '#D1BC8E', 0.16);
    boxPart(g, 0.09, 0.005, 0.09, 3.86, 0.75 + 0.056, 2.44, '#C2413B', 0.16);
    boxPart(g, 0.13, 0.012, 0.08, 3.86, 0.75 + 0.062, 2.44, '#E9E9E1', 0.16);
    // three drinks: cans with a pale top
    const drinks: [number, number, string][] = [
      [4.27, 2.43, '#B4463D'],
      [4.27, 2.54, '#CDA344'],
      [4.27, 2.65, '#4776AE']
    ];
    for (const [x, z, colour] of drinks) {
      const can = new Mesh(
        new CylinderGeometry(0.032, 0.032, 0.105, 8),
        new MeshBasicMaterial({ color: colour })
      );
      can.position.set(x, 0.75 + 0.0525, z);
      g.add(can);
      const top = new Mesh(
        new CylinderGeometry(0.033, 0.033, 0.006, 8),
        new MeshBasicMaterial({ color: '#C9CAC2' })
      );
      top.position.set(x, 0.75 + 0.108, z);
      g.add(top);
    }
    parent.add(g);
    g.visible = false;
  }
}

/** Backpack on the floor beside a chair. */
function backpack(parent: Group, x: number, z: number, colour: string, rotation: number): void {
  const group = new Group();
  group.position.set(x, 0, z);
  group.rotation.y = rotation;
  boxPart(group, 0.22, 0.3, 0.16, 0, 0.16, 0, colour);
  boxPart(group, 0.16, 0.16, 0.05, 0, 0.14, 0.1, colour);
  boxPart(group, 0.16, 0.05, 0.06, 0, 0.31, 0, colour);
  boxPart(group, 0.03, 0.16, 0.04, -0.08, 0.3, -0.06, '#2A2A2E');
  boxPart(group, 0.03, 0.16, 0.04, 0.08, 0.3, -0.06, '#2A2A2E');
  parent.add(group);
}

/** Steam puff geometry: 1.5 cm cubes, one art pixel at the stills' scale. */
const STEAM_SIZE = 0.015;
/** First puff sits this far above the mug rim. */
const STEAM_START = 0.03;
/** A puff fades out over this climb. */
const STEAM_RISE = 0.1;

/**
 * Steam over the mugs: two or three 1.5 cm light-grey puffs that start 3 cm
 * above the rim, rise 10 cm and fade from 0.5 to 0. They never write depth, so
 * the pixel pass sees the surface behind them and draws no outline or solid
 * block around a puff; each one reads as one or two art pixels.
 */
class Steam {
  private readonly puffs: SteamPuff[] = [];
  private readonly group = new Group();

  constructor(parent: Group, sources: readonly Vector3[]) {
    sources.forEach((source, index) => {
      const count = index % 2 === 0 ? 2 : 3;
      for (let i = 0; i < count; i += 1) {
        const material = new MeshBasicMaterial({
          color: '#DCE0DB',
          transparent: true,
          opacity: 0.5,
          depthWrite: false
        });
        const mesh = new Mesh(
          new BoxGeometry(STEAM_SIZE, STEAM_SIZE, STEAM_SIZE),
          material
        );
        mesh.position.set(source.x, source.y + STEAM_START, source.z);
        this.group.add(mesh);
        this.puffs.push({
          mesh,
          phase: i / count,
          baseX: source.x,
          baseZ: source.z,
          baseY: source.y + STEAM_START,
          drift: (i - (count - 1) / 2) * 0.012
        });
      }
    });
    parent.add(this.group);
  }

  tick(seconds: number): void {
    for (const puff of this.puffs) {
      const cycle = (seconds / 2.4 + puff.phase) % 1;
      const sway = Math.sin(seconds * 1.4 + puff.phase * 9) * 0.006;
      const material = puff.mesh.material as MeshBasicMaterial;
      puff.mesh.position.set(
        puff.baseX + puff.drift * cycle + sway,
        puff.baseY + cycle * STEAM_RISE,
        puff.baseZ + sway * 0.7
      );
      material.opacity = 0.5 * (1 - cycle);
    }
  }
}

/**
 * World-space rim centres of the mugs authored in a model.
 *
 * The room glb keeps the desk mugs in `desk-kit`, several per material, and
 * the standing mug poses keep one inside the right arm. The draw range is
 * therefore split into individual objects, and a component has to be a real
 * 3-D mug rather than a flat decal: some clothes reuse the mug materials for a
 * thin white pocket. The top ring's average is the rim centre.
 */
export function mugRims(model: Object3D): Vector3[] {
  const rims: Vector3[] = [];
  model.updateWorldMatrix(true, true);
  model.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || !mesh.geometry) {
      return;
    }
    const materials = (
      Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    ).filter((material): material is Material => Boolean(material));
    const position = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex();
    if (!position || materials.length === 0) {
      return;
    }
    // One material for the whole geometry means one draw range: a built-in
    // geometry's own face groups would otherwise look like separate objects.
    const groups =
      materials.length === 1
        ? [{ start: 0, count: index ? index.count : position.count, materialIndex: 0 }]
        : mesh.geometry.groups.length
          ? mesh.geometry.groups
          : [{ start: 0, count: index ? index.count : position.count, materialIndex: 0 }];
    for (const group of groups) {
      const material = materials[group.materialIndex ?? 0];
      if (!material?.name.startsWith('habbo-mug-')) {
        continue;
      }
      const end = Math.min(
        group.start + group.count,
        index ? index.count : position.count
      );
      const points: Vector3[] = [];
      const localIndex = new Map<number, number>();
      const vertex = (id: number): number => {
        const found = localIndex.get(id);
        if (found !== undefined) {
          return found;
        }
        const next = points.length;
        localIndex.set(id, next);
        points.push(
          new Vector3()
            .fromBufferAttribute(position, id)
            .applyMatrix4(mesh.matrixWorld)
        );
        return next;
      };
      const triangles: [number, number, number][] = [];
      for (let i = group.start; i + 2 < end; i += 3) {
        triangles.push([
          vertex(index ? index.getX(i) : i),
          vertex(index ? index.getX(i + 1) : i + 1),
          vertex(index ? index.getX(i + 2) : i + 2)
        ]);
      }
      for (const cluster of clusterMugTriangles(points, triangles)) {
        const box = new Box3().setFromPoints(cluster);
        if (box.max.y - box.min.y < 0.05 || box.max.z - box.min.z < 0.03) {
          continue;
        }
        let top = -Infinity;
        for (const point of cluster) {
          top = Math.max(top, point.y);
        }
        let x = 0;
        let z = 0;
        let count = 0;
        for (const point of cluster) {
          if (point.y >= top - 0.002) {
            x += point.x;
            z += point.z;
            count += 1;
          }
        }
        rims.push(new Vector3(x / count, top, z / count));
      }
    }
  });
  return rims;
}

/**
 * Split one mug-material draw range into its separate mugs. Triangles connect
 * the vertices they share; flat-shaded faces keep their own vertices, so
 * components whose boxes touch are merged as well. Distinct mugs stand a mug
 * width apart, so their boxes never touch.
 */
function clusterMugTriangles(
  points: readonly Vector3[],
  triangles: readonly [number, number, number][]
): Vector3[][] {
  const parent = points.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) {
      parent[root] = parent[parent[root]];
      root = parent[root];
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) {
      parent[rootA] = rootB;
    }
  };
  for (const [a, b, c] of triangles) {
    union(a, b);
    union(a, c);
  }

  const boxes = new Map<number, Box3>();
  points.forEach((point, index) => {
    const root = find(index);
    const box = boxes.get(root);
    if (box) {
      box.expandByPoint(point);
    } else {
      boxes.set(root, new Box3().setFromPoints([point]));
    }
  });

  const entries = [...boxes.entries()];
  const boxParent = entries.map((_, index) => index);
  const findBox = (index: number): number => {
    let root = index;
    while (boxParent[root] !== root) {
      boxParent[root] = boxParent[boxParent[root]];
      root = boxParent[root];
    }
    return root;
  };
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      if (!boxesTouch(entries[i][1], entries[j][1])) {
        continue;
      }
      const a = findBox(i);
      const b = findBox(j);
      if (a !== b) {
        boxParent[a] = b;
      }
    }
  }

  const componentOfRoot = new Map<number, number>();
  entries.forEach(([root], index) => componentOfRoot.set(root, index));
  const clusters = new Map<number, Vector3[]>();
  points.forEach((point, index) => {
    const component = componentOfRoot.get(find(index));
    if (component === undefined) {
      return;
    }
    const root = findBox(component);
    const cluster = clusters.get(root);
    if (cluster) {
      cluster.push(point);
    } else {
      clusters.set(root, [point]);
    }
  });
  return [...clusters.values()];
}

/** True when two boxes overlap or are no more than `gap` apart on every axis. */
function boxesTouch(a: Box3, b: Box3, gap = 0.004): boolean {
  return (
    a.min.x - gap <= b.max.x &&
    b.min.x - gap <= a.max.x &&
    a.min.y - gap <= b.max.y &&
    b.min.y - gap <= a.max.y &&
    a.min.z - gap <= b.max.z &&
    b.min.z - gap <= a.max.z
  );
}

/** Track the standing poses once for the page's one hour. */
interface DayScene {
  renderer: ReturnType<typeof createRoomRenderer>;
  scene: Scene;
  labels: ReturnType<typeof createNameChipLayer>;
  avatars: ReturnType<typeof createAvatarLayer>;
  room: ReturnType<typeof buildThemeRoomScene>;
  standing: StandingSprite[];
  plan: HourPlan;
}

function yawTo(x: number, z: number, lookX: number, lookZ: number): number {
  return Math.atan2(lookX - x, lookZ - z);
}

/** A standing person slowly moves their weight from one foot to the other. */
export const WEIGHT_SHIFT_PERIOD = 7;
/** Sideways travel of the upper body, metres: about two art pixels, no more. */
export const WEIGHT_SHIFT_AMOUNT = 0.01;

/** Sideways offset of the upper body, metres, `seconds` into the day's idle. */
export function weightShift(seconds: number, phase: number): number {
  const turn = (Math.max(0, seconds) / WEIGHT_SHIFT_PERIOD) * Math.PI * 2 + phase;
  return Math.sin(turn) * WEIGHT_SHIFT_AMOUNT;
}

function applyIdle(
  entry: StandingSprite,
  pose: ReturnType<typeof idlePose>,
  seconds: number
): void {
  const shift = weightShift(seconds, entry.swayPhase);
  for (const part of entry.sway) {
    part.node.position.x = part.restX + shift;
  }
  if (entry.torso) {
    entry.torso.scale.y = pose.torsoScaleY;
  }
  if (entry.head) {
    entry.head.rotation.y = entry.headRest + entry.headBase + pose.headYaw;
  }
  entry.arms.forEach((arm, index) => {
    arm.rotation.x = entry.armRest[index] + (index === 0 ? pose.armLX : pose.armRX);
  });
}

function standingAnchor(entry: StandingSprite): Vector3 {
  const box = new Box3();
  entry.body.updateWorldMatrix(true, true);
  if (entry.head) {
    box.setFromObject(entry.head);
  } else {
    box.setFromObject(entry.body);
  }
  const centre = box.getCenter(new Vector3());
  entry.anchor.set(centre.x, box.max.y, centre.z);
  return entry.anchor;
}

/** CUSTOM-R1: one look file worn by one sitter, for the visual capture. */
async function lookParam(
  params: URLSearchParams
): Promise<{ look: Look; seat: number | null } | null> {
  const value = params.get('look');
  if (!value) {
    return null;
  }
  try {
    let look: Look;
    if (value.trim().startsWith('{')) {
      look = JSON.parse(value) as Look;
    } else {
      const response = await fetch(value, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`${value} ${response.status}`);
      }
      look = (await response.json()) as Look;
    }
    const seat = Number(params.get('lookSeat'));
    return { look, seat: Number.isFinite(seat) && seat > 0 ? seat : null };
  } catch (error) {
    console.warn('room3d-day: look= failed to load', error);
    return null;
  }
}

/** CUSTOM-R1: repo defaults when the assembler is on and no single look was named. */
async function defaultLooks(base: string): Promise<Record<string, Look> | null> {
  try {
    const response = await fetch(`${base}characters.json`);
    if (!response.ok) {
      return null;
    }
    const file = (await response.json()) as { characters?: Record<string, Look> };
    return file.characters ?? null;
  } catch {
    return null;
  }
}

/**
 * One hour of the day, placed on the room. Exported so the page boot and the
 * capture script share a single entry point.
 */
export async function buildDay(
  canvas: HTMLCanvasElement,
  hour: number,
  view: ViewIndex,
  zoom: number,
  focus: string | null
): Promise<DayScene> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const config = ROOM_THEMES.habbo;
  const spec = roomSpec();
  const plan = planAt(hour);

  // T20: people are assembled from looks (the baked glbs are archived).
  const params = new URLSearchParams(window.location.search);
  const assembled = assembledPeopleEnabled();
  const namedLook = assembled ? await lookParam(params) : null;
  const looks = assembled
    ? namedLook
      ? { [namedLook.look.id]: namedLook.look }
      : await defaultLooks(config.base)
    : null;
  let library: PartLibrary | null = null;
  if (assembled && looks) {
    const { createPartLibrary, gltfParser } = await import('../characters/loader');
    library = createPartLibrary({ base: config.base, parse: gltfParser(loader), indexFile: 'index.room.json' });
    await library.ready();
  }

  const gltf = await loader.loadAsync(`${config.base}room.glb`);
  applyThemeMaterials(gltf.scene, 'habbo');
  const palette = buildHabboPalette(collectThemeColours(gltf.scene));
  const room = buildThemeRoomScene(spec, gltf.scene);
  // Booking markers belong to the app's interaction, not to this mockup.
  room.root.traverse((object) => {
    if (/^seat-\d+-(disc|hatch|selected)$/.test(object.name)) {
      object.visible = false;
    }
  });

  const scene = new Scene();
  scene.background = new Color('#C7C9C3');
  scene.add(room.root);

  const renderer = createRoomRenderer(canvas, {
    createPixelPass,
    palette,
    reducedMotion: false,
    elevation: config.elevation,
    pixelPass: true,
    snapPalette: false,
    // ?avatarScale=1 reproduces the old single art grid for before/after shots.
    avatarScale: Number(
      new URLSearchParams(window.location.search).get('avatarScale') ?? config.avatarScale
    )
  });
  const avatars = createAvatarLayer({
    room,
    theme: 'habbo',
    base: config.base,
    loader,
    reducedMotion: false,
    requestFrame: renderer.requestFrame,
    assembled: assembled && looks !== null,
    looks: looks ?? undefined,
    library: library ?? undefined
  });
  const labels = createNameChipLayer(canvas);

  // Room-side life: the window and floor light, coats, board, lunch, screens.
  const lifeGroup = new Group();
  lifeGroup.name = 'day-life';
  room.root.add(lifeGroup);
  const windowLight = new WindowLight(gltf.scene, lifeGroup);
  const coats = new CoatRack(lifeGroup);
  const board = new BoardMarks(lifeGroup);
  const pizza = new PizzaLunch(lifeGroup);
  const screens = new Screens(room.root);
  backpack(lifeGroup, 1.68, 3.06, '#363A40', -0.25);
  backpack(lifeGroup, 4.44, 3.1, '#4C698E', 0.3);

  // Seated people: the app's own avatar layer, so idle and name chips match.
  const occupants = new Map<number, Occupant>();
  const lookSeat = namedLook?.seat ?? plan.seated[0]?.seat ?? null;
  for (const seat of plan.seated) {
    if (namedLook && seat.seat === lookSeat) {
      occupants.set(seat.seat, {
        name: namedLook.look.name,
        isGuest: false,
        personId: namedLook.look.id
      });
    } else {
      occupants.set(seat.seat, occupantFor(seat.name));
    }
  }
  await avatars.sync(occupants);
  const occupiedSeats = new Set(plan.seated.map((seat) => seat.seat));
  screens.setOccupied(occupiedSeats);

  windowLight.setHour(hour);
  coats.setCount(coatsAt(plan));
  board.setCount(boardStrokesAt(hour));
  pizza.group.visible = hour === 13;

  // Standing people: same glb rig, placed by hand, idle pose applied here.
  const standing: StandingSprite[] = [];
  const heldMugs: Vector3[] = [];
  for (const [index, person] of plan.standing.entries()) {
    const file = poseFile(person.key, person.pose);
    const standingLook = looks?.[person.key] ?? null;
    let template: Object3D | null = null;
    if (assembled && standingLook && library) {
      const { assembleCharacter } = await import('../characters/assemble');
      const personModel = await assembleCharacter(standingLook, person.pose, library);
      applyThemeMaterials(personModel.scene, 'habbo');
      batchStaticMeshes(personModel.root, PERSON_BATCH_OPTIONS);
      template = personModel.scene;
    } else {
      // T20: the baked standing glbs are archived; a person without a look is not drawn.
      console.warn(`room3d-day: no look for standing ${file}`);
      continue;
    }
    if (!template) {
      continue;
    }
    const body = cloneSkeleton(template);
    body.name = `standing-${person.key}-${index}`;
    // Same oversized sprite head as the seated room avatars. The head node
    // pivot is the neck, so the sheet's close-ups (no scale) stay realistic.
    scaleHeadNode(body, config.headScale);
    let yaw = yawTo(person.x, person.y, person.lookX ?? person.x, person.lookY ?? person.y + 1);
    // ?face=desensi:-60 turns one person to a yaw (degrees) for pose studies.
    const faceParam = new URLSearchParams(window.location.search).get('face');
    for (const entry of faceParam ? faceParam.split(',') : []) {
      const [faceKey, degrees] = entry.split(':');
      if (faceKey === person.key && Number.isFinite(Number(degrees))) {
        yaw = (Number(degrees) * Math.PI) / 180;
      }
    }
    const root = new Group();
    root.name = `day-standing-${person.key}-${index}`;
    root.position.set(person.x, 0, person.y);
    root.rotation.y = yaw;
    root.add(body);
    room.root.add(root);

    // A soft floor shadow so the person stands on the parquet, not above it.
    const shadow = new Mesh(
      new BoxGeometry(0.3, 0.003, 0.22),
      new MeshBasicMaterial({ color: '#C4B695' })
    );
    shadow.position.set(person.x, 0.0045, person.y);
    shadow.rotation.y = yaw;
    room.root.add(shadow);

    const arms: Object3D[] = [];
    const armRest: number[] = [];
    for (const name of ['arm-l', 'arm-r']) {
      const node = body.getObjectByName(name);
      if (node) {
        arms.push(node);
        armRest.push(node.rotation.x);
      }
    }
    const head = body.getObjectByName('head') ?? null;
    const sway = ['torso', 'head', 'arm-l', 'arm-r'].flatMap((name) => {
      const node = body.getObjectByName(name);
      return node ? [{ node, restX: node.position.x }] : [];
    });
    const params = idleParams(`${person.key}-${person.pose}`);
    const entry: StandingSprite = {
      spec: person,
      body,
      params,
      head,
      headRest: head?.rotation.y ?? 0,
      headBase: person.headBias ?? 0,
      torso: body.getObjectByName('torso') ?? null,
      arms,
      armRest,
      sway,
      swayPhase: params.breathPhase,
      anchor: new Vector3(person.x, 1.3, person.y)
    };
    standing.push(entry);

    if (person.pose === 'mug') {
      // The mug is part of the right-arm mesh: read its real rim instead of
      // assuming where the hand is.
      heldMugs.push(...mugRims(body));
    }
  }

  // Steam: directly over every mug in the room, plus the mugs people hold.
  // Every rim comes from the mug geometry itself, never from a guessed spot.
  const steamSources = [...mugRims(gltf.scene), ...heldMugs];
  const steam = new Steam(lifeGroup, steamSources);

  renderer.setBeforeRender((camera: Camera) => {
    avatars.update(camera);
    const anchors: NameAnchor[] = avatars.nameAnchors();
    standing.forEach((entry, index) => {
      anchors.push({
        id: `day-${entry.spec.key}-${index}`,
        text: entry.spec.name,
        position: standingAnchor(entry).clone()
      });
    });
    labels.update(camera, anchors);
  });
  renderer.startIdle((seconds) => {
    avatars.tick(seconds);
    for (const entry of standing) {
      applyIdle(entry, idlePose(entry.params, seconds), seconds);
    }
    steam.tick(seconds);
    return IDLE_ACTIVE_MS;
  });

  // Camera: the room fits the window; zoom and focus move it over the board.
  // A phone still is tall and narrow and its user zoom stops at 1, while the
  // renderer's phone fit leaves only 1% air per side. Shrink the room around
  // the camera centre so the whole width sits at 94% (3% air each side), still
  // centred vertically instead of cropping the coat rack and the red wall.
  const phone = canvas.clientWidth > 0 && canvas.clientWidth < 600;
  if (phone) {
    const shrink = 0.94 / 0.98;
    const centre = new Vector3(spec.width / 200, MODEL_HEIGHT / 2, spec.depth / 200);
    room.root.scale.setScalar(shrink);
    room.root.position.copy(centre).multiplyScalar(1 - shrink);
  }
  const effectiveZoom = zoom;
  renderer.setScene(scene);
  room.setView(view);
  renderer.setView(view, false);
  renderer.setZoom(effectiveZoom);
  if (focus) {
    centreOn(canvas, renderer, spec, view, config.elevation, effectiveZoom, focusPoint(focus));
  }
  renderer.requestFrame();

  return { renderer, scene, labels, avatars, room, standing, plan };
}

/** Named focus points for the zoomed stills. */
export function focusPoint(name: string): { x: number; y: number; height: number } {
  if (name === 'board' || name === 'whiteboard') {
    return { x: 2.05, y: 0.78, height: 1.34 };
  }
  if (name === 'printer') {
    return { x: 2.15, y: 2.25, height: 0.9 };
  }
  const [x, y] = name.split(',').map(Number);
  if (Number.isFinite(x) && Number.isFinite(y)) {
    return { x, y, height: 0.9 };
  }
  return { x: 3.04, y: 1.9, height: 0.9 };
}

/**
 * Move the camera so a world point sits in the middle of the canvas. The
 * renderer only exposes pixel panning, so this mirrors the projection maths
 * used by the debug page.
 */
export function centreOn(
  canvas: HTMLCanvasElement,
  renderer: ReturnType<typeof createRoomRenderer>,
  spec: ReturnType<typeof roomSpec>,
  view: ViewIndex,
  elevation: number,
  zoom: number,
  point: { x: number; y: number; height: number }
): void {
  if (zoom <= 1) {
    return;
  }
  const width = Math.max(1, canvas.clientWidth || window.innerWidth);
  const height = Math.max(1, canvas.clientHeight || window.innerHeight);
  const baseZoom = roomZoom(spec, width, height, elevation);
  const worldPerPixel = 1 / (baseZoom * zoom * height);
  const target = new Vector3(point.x, point.height, point.y);
  const centre = new Vector3(spec.width / 200, spec.height / 200, spec.depth / 200);
  const azimuth = viewAzimuth(view);
  const sinA = Math.sin(azimuth);
  const cosA = Math.cos(azimuth);
  const sinE = Math.sin(elevation);
  const cosE = Math.cos(elevation);
  const right = new Vector3(sinA, 0, -cosA);
  const up = new Vector3(-cosA * sinE, cosE, -sinA * sinE);
  const delta = target.sub(centre);
  renderer.pan(-delta.dot(right) / worldPerPixel, delta.dot(up) / worldPerPixel);
}

function numberParam(params: URLSearchParams, name: string, fallback: number): number {
  const value = Number(params.get(name));
  return Number.isFinite(value) ? value : fallback;
}

async function main(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const hour = Math.min(DAY_END, Math.max(DAY_START, Math.round(numberParam(params, 'hour', 12))));
  const view = Math.min(3, Math.max(0, Math.round(numberParam(params, 'view', 0)))) as ViewIndex;
  const zoom = Math.min(3, Math.max(1, numberParam(params, 'zoom', 1)));
  const focus = params.get('focus');

  const canvas = document.getElementById('room');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('missing #room canvas');
  }

  const day = await buildDay(canvas, hour, view, zoom, focus);
  document.title = `Room 310 · ${hour}:00`;

  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
  day.room.root.updateMatrixWorld(true);
  day.renderer.requestFrame();
  window.__ready = true;
}

declare global {
  interface Window {
    __ready?: boolean;
    __error?: string;
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  main().catch((error: unknown) => {
    const text = String(error instanceof Error && error.stack ? error.stack : error);
    window.__error = text;
    const notice = document.createElement('p');
    notice.className = 'day-error';
    notice.textContent = text;
    document.getElementById('stage')?.append(notice);
    console.error(error);
  });
}
