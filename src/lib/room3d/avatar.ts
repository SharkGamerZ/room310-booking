/**
 * Theme avatars: loading, placement and the procedural idle loop.
 *
 * Each person is a separate glb, authored seated with its origin on the seat
 * cushion under the hips and facing +Z. The app clones it onto the chair
 * position from the room spec and turns it with the seat facing, which points
 * at the desk. Idle motion runs on the `torso`, `head`, `arm-l` and `arm-r`
 * child nodes, never on a skeleton, so it stays cheap for the 12 fps loop and
 * deterministic from the person key.
 */

import {
  Box3,
  Camera,
  Group,
  Material,
  Mesh,
  Object3D,
  Vector3
} from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Occupant } from '../occupancy';
import { personFirstName, type NameAnchor } from './labels';
import { applyThemeMaterials } from './materials';
import { PERSON_BATCH_OPTIONS, batchStaticMeshes } from './batch';
import type { IdleActivity } from './idle-schedule';
import {
  SEAT_HEIGHT,
  disposeObject,
  type RoomScene,
  type SeatAnchor
} from './scene';
import { themeConfig, type RoomTheme } from './theme';
import { renderHash } from '../characters/hash';
import { rosterFromLooks, slugFromName } from '../characters/roster';
import type { AssembledCharacter } from '../characters/assemble';
import type { PartLibrary } from '../characters/loader';
import type { Look, ScreenKind } from '../characters/types';

/** Person glb keys from the asset contract. */
export const AVATAR_KEYS = [
  'lorenzo',
  'matteo',
  'chiara',
  'ciz',
  'vladimiro',
  'elia',
  'marco',
  'andrea',
  'taha',
  'desensi',
  'pontarelli',
  'saverio',
  'guest'
] as const;

export type AvatarKey = (typeof AVATAR_KEYS)[number];

const KNOWN_KEYS = new Set<string>(AVATAR_KEYS);

/** Names that do not equal their file key. */
const ALIASES: Record<string, AvatarKey> = {
  francesco: 'ciz',
  ciz: 'ciz'
};

/**
 * File key for an occupant. Lowercase, accents and punctuation removed, then
 * matched against the known people; guests and unknown names use `guest`.
 * "De Sensi" -> desensi, "Francesco" -> ciz.
 */
export function avatarKey(
  name: string | null | undefined,
  isGuest = false
): AvatarKey {
  if (isGuest) {
    return 'guest';
  }
  const compact = (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (!compact) {
    return 'guest';
  }
  const key = ALIASES[compact] ?? compact;
  return KNOWN_KEYS.has(key) ? (key as AvatarKey) : 'guest';
}

/**
 * CUSTOM-R1 / T20: the habbo people are assembled from character parts. The per-person glbs
 * (`people/`, `standing/`) now live in `archive/legacy-people/` and the app no longer loads them,
 * so there is no switch left: the room always assembles.
 */
export const USE_ASSEMBLED_PEOPLE = true;

export function assembledPeopleEnabled(): boolean {
  return USE_ASSEMBLED_PEOPLE;
}

/** The looks a room can draw, either a plain map or the R3 store. */
export interface AvatarLooksSource {
  effectiveLooks(): Readonly<Record<string, Look>>;
  subscribe?(run: (value: unknown) => void): () => void;
  /** CUSTOM-R1: the store's `changedSlugs`, when it has one. */
  changed?(before: Readonly<Record<string, Look>>, after: Readonly<Record<string, Look>>): string[];
}

export type AvatarLooks = AvatarLooksSource | Readonly<Record<string, Look>>;

/** Cache key of an assembled person: the same look always assembles the same tree. */
export function lookTemplateKey(look: Look, slug = look.id): string {
  return `${slug}:${renderHash(look)}`;
}

/**
 * Slugs whose drawn person differs between two looks maps. The R3 store
 * exposes the same rule as `changedSlugs`; the room uses it to rebuild only
 * the seats whose look really changed.
 */
export function changedLookSlugs(
  before: Readonly<Record<string, Look>>,
  after: Readonly<Record<string, Look>>
): string[] {
  const slugs = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: string[] = [];
  for (const slug of slugs) {
    const a = Object.prototype.hasOwnProperty.call(before, slug) ? before[slug] : undefined;
    const b = Object.prototype.hasOwnProperty.call(after, slug) ? after[slug] : undefined;
    if (!a || !b || renderHash(a) !== renderHash(b)) {
      out.push(slug);
    }
  }
  return out.sort();
}

/**
 * Slot key for an occupant: the roster slug when there is a look for it,
 * otherwise today's hard-coded avatar key so the legacy glb still loads.
 */
export function avatarSlotKey(
  name: string | null | undefined,
  isGuest = false,
  looks?: Readonly<Record<string, Look>> | null
): string {
  if (looks) {
    const slug = slugFromName(rosterFromLooks(looks), name, isGuest);
    if (Object.prototype.hasOwnProperty.call(looks, slug)) {
      return slug;
    }
  }
  return avatarKey(name, isGuest);
}

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export interface HeadTurn {
  /** Seconds into the head-turn cycle. */
  at: number;
  /** Target yaw in radians, within +-8 degrees. */
  angle: number;
}

export interface AvatarIdleParams {
  key: string;
  /** Breathing period, 3-4 s. */
  breathPeriod: number;
  /** Breathing phase offset, radians. */
  breathPhase: number;
  /** Deterministic head-turn schedule; gaps are 4-9 s. */
  headTurns: HeadTurn[];
  /** Length of one full head schedule, seconds. */
  headCycle: number;
  /** How long one head turn takes, seconds. */
  headTurnDuration: number;
  /** Typing burst cycle, seconds. */
  typingCycle: number;
  typingPhase: number;
  /** Arm jitter amplitude, radians. */
  typingAmount: number;
}

function hashKey(key: string): number {
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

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
 * All idle phases and the head-turn schedule for one person. Same key, same
 * numbers, so two visitors never see a different room and tests are stable.
 */
export function idleParams(key: string): AvatarIdleParams {
  const random = mulberry32(hashKey(key));
  const breathPeriod = 3 + random();
  const breathPhase = random() * TAU;

  const headTurns: HeadTurn[] = [];
  let at = 0.6 + random() * 1.4;
  for (let index = 0; index < 12; index += 1) {
    headTurns.push({ at, angle: (random() * 2 - 1) * 8 * DEG });
    at += 4 + random() * 5;
  }
  // Close the cycle facing forward, so the loop never snaps the head back.
  headTurns.push({ at, angle: 0 });

  const typingCycle = 6 + random() * 6;

  return {
    key,
    breathPeriod,
    breathPhase,
    headTurns,
    headCycle: at + 0.7 + 1,
    headTurnDuration: 0.7,
    typingCycle,
    typingPhase: random() * typingCycle,
    typingAmount: (2 + random()) * DEG
  };
}

export interface AvatarIdlePose {
  /** Multiplier for the torso scale.y: 1 +- 0.015. */
  torsoScaleY: number;
  /** Head yaw offset, radians. */
  headYaw: number;
  /** Extra arm rotations around x, radians. */
  armLX: number;
  armRX: number;
}

function smoothstep(value: number): number {
  const x = Math.min(1, Math.max(0, value));
  return x * x * (3 - 2 * x);
}

/** Procedural pose at time `seconds` for one person. */
export function idlePose(
  params: AvatarIdleParams,
  seconds: number
): AvatarIdlePose {
  const time = Math.max(0, seconds);
  const torsoScaleY =
    1 + 0.015 * Math.sin((time / params.breathPeriod) * TAU + params.breathPhase);

  const headTime = ((time % params.headCycle) + params.headCycle) % params.headCycle;
  let headYaw = 0;
  let previousAngle = 0;
  for (const turn of params.headTurns) {
    if (headTime < turn.at) {
      break;
    }
    if (headTime < turn.at + params.headTurnDuration) {
      const progress = smoothstep(
        (headTime - turn.at) / params.headTurnDuration
      );
      headYaw = previousAngle + (turn.angle - previousAngle) * progress;
      break;
    }
    previousAngle = turn.angle;
    headYaw = turn.angle;
  }

  const typingTime =
    ((time + params.typingPhase) % params.typingCycle + params.typingCycle) %
    params.typingCycle;
  let armLX = 0;
  let armRX = 0;
  if (typingTime < 2.2) {
    const envelope = Math.sin((typingTime / 2.2) * Math.PI);
    armRX =
      Math.sin((time + params.typingPhase) * 19) *
      params.typingAmount *
      envelope;
    armLX =
      Math.sin((time + params.typingPhase + 0.9) * 17) *
      params.typingAmount *
      0.8 *
      envelope;
  }

  return { torsoScaleY, headYaw, armLX, armRX };
}

/** Put a cloned person on its chair and turn it toward the desk. */
export function placeSeatedAvatar(avatar: Object3D, anchor: SeatAnchor): void {
  avatar.position.set(
    anchor.position.x,
    anchor.height ?? SEAT_HEIGHT,
    anchor.position.z
  );
  avatar.rotation.y = anchor.facing;
}

/**
 * Scale a person's `head` node around its neck pivot. The node origin is the
 * neck, so the head grows up and sideways without moving the torso, name chip
 * anchor or the monitor-ghosting box. Scale 1 and invalid values leave the
 * node alone; a rig without a head returns null.
 */
export function scaleHeadNode(root: Object3D, scale: number): Object3D | null {
  const head = root.getObjectByName('head');
  if (!head) {
    return null;
  }
  if (Number.isFinite(scale) && scale > 0) {
    head.scale.multiplyScalar(scale);
  }
  return head;
}

interface RigPart {
  node: Object3D;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  scaleY: number;
}

interface AvatarRig {
  torso: RigPart | null;
  head: RigPart | null;
  armL: RigPart | null;
  armR: RigPart | null;
}

const REST_POSE: AvatarIdlePose = {
  torsoScaleY: 1,
  headYaw: 0,
  armLX: 0,
  armRX: 0
};

function rigPart(root: Object3D, name: string): RigPart | null {
  const node = root.getObjectByName(name);
  if (!node) {
    return null;
  }
  return {
    node,
    rotationX: node.rotation.x,
    rotationY: node.rotation.y,
    rotationZ: node.rotation.z,
    scaleY: node.scale.y
  };
}

function captureRig(root: Object3D): AvatarRig {
  return {
    torso: rigPart(root, 'torso'),
    head: rigPart(root, 'head'),
    armL: rigPart(root, 'arm-l'),
    armR: rigPart(root, 'arm-r')
  };
}

function applyPose(rig: AvatarRig, pose: AvatarIdlePose): void {
  if (rig.torso) {
    rig.torso.node.scale.y = rig.torso.scaleY * pose.torsoScaleY;
  }
  if (rig.head) {
    rig.head.node.rotation.set(
      rig.head.rotationX,
      rig.head.rotationY + pose.headYaw,
      rig.head.rotationZ
    );
  }
  if (rig.armL) {
    rig.armL.node.rotation.set(
      rig.armL.rotationX + pose.armLX,
      rig.armL.rotationY,
      rig.armL.rotationZ
    );
  }
  if (rig.armR) {
    rig.armR.node.rotation.set(
      rig.armR.rotationX + pose.armRX,
      rig.armR.rotationY,
      rig.armR.rotationZ
    );
  }
}

function cloneMaterials(root: Object3D): void {
  const cache = new Map<Material, Material>();
  function convert(source: Material): Material {
    const cached = cache.get(source);
    if (cached) {
      return cached;
    }
    const next = source.clone();
    cache.set(source, next);
    return next;
  }
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || !mesh.material) {
      return;
    }
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(convert);
    } else {
      mesh.material = convert(mesh.material);
    }
  });
}

function disposeClone(root: Object3D): void {
  const materials = new Set<Material>();
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || !mesh.material) {
      return;
    }
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of list) materials.add(material);
  });
  root.clear();
  for (const material of materials) material.dispose();
}

interface AvatarEntry {
  seat: number;
  /** Roster slug, or the legacy avatar key when no look exists. */
  slug: string;
  /** Cache key of the template this clone came from. */
  templateKey: string;
  /** Screen kind from the look, when it declares one. */
  screen?: ScreenKind;
  /** First name shown on the chip above the head. */
  text: string;
  root: Group;
  rig: AvatarRig;
  params: AvatarIdleParams;
  /** Top of the head in world space, refreshed every camera update. */
  headTop: Vector3;
  /** Head yaw of the last tick: a change means a head turn is under way. */
  lastHeadYaw: number;
}

interface GhostMaterialState {
  material: Material & {
    transparent: boolean;
    opacity: number;
    depthWrite: boolean;
    needsUpdate: boolean;
  };
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
}

interface GhostNode {
  object: Object3D;
  materials: GhostMaterialState[];
  ghosted: boolean;
  /** Opacity while a head is behind it. */
  ghostOpacity: number;
  /** Fraction of the projected box ignored on each side when testing heads. */
  inset: number;
  /** Share of a head's projected box the (inset) node must hide to ghost. */
  cover: number;
}

/**
 * The habbo coat rack fades lightly, and only when a head sits behind its
 * core: its bounding box is loose.
 */
const COAT_RACK_GHOST = { opacity: 0.62, inset: 0.24, cover: 0.3 } as const;

/**
 * A monitor or laptop also fades when it hides this share of a head's projected box, not only
 * when the head centre sits behind it: a screen that covers half a face but not its centre point
 * used to stay solid.
 */
export const HEAD_COVER_FRACTION = 0.2;

/**
 * Optional extras the lazy room life plugs in (pop-in, shrink-out, hover lift,
 * glances): the layer only calls these hooks, so the code stays out of the
 * three.js chunk.
 */
export interface AvatarFx {
  /** A person appeared after the first sync. */
  arrive(seat: number, root: Object3D): void;
  /** A person left; return true to keep `root` until `finish` is called. */
  leave(seat: number, root: Object3D, finish: () => void): boolean;
  /** Lift one seated person (hover), or nobody with null. */
  lift(seat: number | null): void;
  /** Head yaw to add on top of the idle pose. */
  headBias(seat: number, key: string, seconds: number): number;
}

export interface AvatarLayerOptions {
  room: RoomScene;
  theme: RoomTheme;
  base: string;
  loader: GLTFLoader;
  reducedMotion: boolean;
  requestFrame: () => void;
  /** CUSTOM-R1: assemble habbo people from parts instead of the per-person glbs. */
  assembled?: boolean;
  /** CUSTOM-R1: look per roster slug, from the R3 store or a plain map. */
  looks?: AvatarLooks;
  /** CUSTOM-R1: share a part library (the day mockup assembles standing poses too). */
  library?: PartLibrary;
  /** CUSTOM-R1: pre-fill the part cache through `library.seed` before the first assembly. */
  seed?: (library: PartLibrary) => void | Promise<void>;
  /** CUSTOM-R1 test seam: replace the assembled template factory. */
  assemblePerson?: (look: Look, library: PartLibrary | null) => Promise<AssembledCharacter>;
  /** CUSTOM-R1: seat keys (and look screens) after every completed sync. */
  onSeats?: (
    keys: ReadonlyMap<number, string>,
    screens: ReadonlyMap<number, ScreenKind | undefined>
  ) => void | Promise<void>;
}

export interface AvatarLayer {
  /** Load and place everyone in `occupants`, removing stale avatars. */
  sync(occupants: Map<number, Occupant>): Promise<void>;
  /** CUSTOM-R1: replace the looks map (the store subscription uses this too). */
  setLooks(next: Readonly<Record<string, Look>>): Promise<void>;
  /** CUSTOM-R1: the seat keys currently drawn. */
  seatKeys(): Map<number, string>;
  /**
   * Apply the idle pose for this many seconds. No-op with reduced motion.
   * Reports how lively the room is: `active` while anyone types or turns
   * their head, `calm` with breathing only, `none` with nobody to animate.
   */
  tick(seconds: number): IdleActivity;
  /** Ghost the monitors and laptops that cover a head in this camera view. */
  update(camera: Camera): void;
  /** One name chip anchor per seated person, above the head. */
  nameAnchors(): NameAnchor[];
  /** True when an avatar is actually on that seat (assets present). */
  has(seat: number): boolean;
  /** Plug in (or remove) the lazy extras. */
  setFx(next: AvatarFx | null): void;
  /** Hover lift of one seated person, through the extras. */
  setLift(seat: number | null): void;
  /**
   * Art tools (scripts/tv-pi): hold every seated person in this idle pose, also for people added
   * later; null goes back to the rest pose. The idle loop is not involved, so it works with
   * reduced motion.
   */
  holdPose(pose: AvatarIdlePose | null): void;
  dispose(): void;
}

/**
 * Tall room nodes that can stand between the camera and a seated head: the
 * coat rack with its jackets in the south-west corner.
 */
export const GHOST_EXTRA_NODES = ['coat-rack'] as const;

/** Every monitor-<seat> and laptop-<seat> node of the room, plus the extras. */
function collectGhostNodes(root: Object3D): Object3D[] {
  const nodes: Object3D[] = [];
  for (const name of GHOST_EXTRA_NODES) {
    const node = root.getObjectByName(name);
    if (node) {
      nodes.push(node);
    }
  }
  for (let seat = 1; seat <= 10; seat += 1) {
    for (const prefix of ['monitor', 'laptop']) {
      const node = root.getObjectByName(`${prefix}-${seat}`);
      if (node) {
        nodes.push(node);
      }
    }
  }
  return nodes;
}

function prepareGhosts(root: Object3D): GhostNode[] {
  const ghosts: GhostNode[] = [];
  for (const node of collectGhostNodes(root)) {
    const materials = new Map<Material, GhostMaterialState>();
    node.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || !mesh.material) {
        return;
      }
      const convert = (source: Material): Material => {
        const cached = materials.get(source);
        if (cached) {
          return cached.material;
        }
        const material = source.clone() as GhostMaterialState['material'];
        materials.set(source, {
          material,
          transparent: material.transparent,
          opacity: material.opacity,
          depthWrite: material.depthWrite
        });
        return material;
      };
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(convert);
      } else {
        mesh.material = convert(mesh.material);
      }
    });
    if (materials.size > 0) {
      const rack = node.name === 'coat-rack';
      ghosts.push({
        object: node,
        materials: [...materials.values()],
        ghosted: false,
        ghostOpacity: rack ? COAT_RACK_GHOST.opacity : 0.35,
        inset: rack ? COAT_RACK_GHOST.inset : 0,
        cover: rack ? COAT_RACK_GHOST.cover : HEAD_COVER_FRACTION
      });
    }
  }
  return ghosts;
}

interface ScreenPoint {
  x: number;
  y: number;
  z: number;
  /** Projected box of the head, when the rig has a head node. */
  rect: ScreenRect | null;
}

interface ScreenRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  centerZ: number;
}

function projectBox(
  box: Box3,
  camera: Camera,
  point: Vector3
): ScreenRect | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        point.set(x, y, z).project(camera);
        if (
          !Number.isFinite(point.x) ||
          !Number.isFinite(point.y) ||
          !Number.isFinite(point.z)
        ) {
          return null;
        }
        minX = Math.min(minX, point.x);
        maxX = Math.max(maxX, point.x);
        minY = Math.min(minY, point.y);
        maxY = Math.max(maxY, point.y);
        minZ = Math.min(minZ, point.z);
        maxZ = Math.max(maxZ, point.z);
      }
    }
  }

  return { minX, maxX, minY, maxY, centerZ: (minZ + maxZ) / 2 };
}

/** Share of `inner`'s area that `outer` covers on screen, 0 to 1. */
export function coveredFraction(
  inner: Pick<ScreenRect, 'minX' | 'maxX' | 'minY' | 'maxY'>,
  outer: Pick<ScreenRect, 'minX' | 'maxX' | 'minY' | 'maxY'>
): number {
  const area = (inner.maxX - inner.minX) * (inner.maxY - inner.minY);
  if (!(area > 0)) {
    return 0;
  }
  const width = Math.min(inner.maxX, outer.maxX) - Math.max(inner.minX, outer.minX);
  const height = Math.min(inner.maxY, outer.maxY) - Math.max(inner.minY, outer.minY);
  return width > 0 && height > 0 ? (width * height) / area : 0;
}

function looksMap(source: AvatarLooks | undefined): Record<string, Look> | null {
  if (!source) {
    return null;
  }
  if (typeof (source as AvatarLooksSource).effectiveLooks === 'function') {
    return { ...(source as AvatarLooksSource).effectiveLooks() };
  }
  return { ...(source as Readonly<Record<string, Look>>) };
}

interface LoadedTemplate {
  object: Object3D;
  dispose?: () => void;
}

interface TemplateRecord {
  cacheKey: string;
  slug: string;
  object: Object3D | null;
  dispose: (() => void) | null;
  users: number;
  retired: boolean;
  promise: Promise<LoadedTemplate | null>;
}

interface WantedAvatar {
  slug: string;
  text: string;
  look: Look | null;
  cacheKey: string;
  screen?: ScreenKind;
}

export function createAvatarLayer(options: AvatarLayerOptions): AvatarLayer {
  const { room, theme, base, loader, reducedMotion, requestFrame } = options;
  const assembled = options.assembled === true;
  const avatars = new Map<number, AvatarEntry>();
  const templates = new Map<string, TemplateRecord>();
  const ghosts = prepareGhosts(room.root);
  const headBox = new Box3();
  const corner = new Vector3();
  const ghostBox = new Box3();
  const point = new Vector3();
  let generation = 0;
  let disposed = false;
  let fx: AvatarFx | null = null;
  let libraryPromise: Promise<PartLibrary> | null = null;
  let looksState = assembled ? looksMap(options.looks) : null;
  let currentOccupants: Map<number, Occupant> | null = null;
  let unsubscribe: (() => void) | null = null;
  /** The first sync fills the room at once; later changes animate. */
  let populated = false;
  let heldPose: AvatarIdlePose | null = null;

  function getLibrary(): Promise<PartLibrary> {
    if (!libraryPromise) {
      libraryPromise = (async () => {
        let library = options.library;
        if (!library) {
          const { createPartLibrary, gltfParser } = await import('../characters/loader');
          library = createPartLibrary({ base, parse: gltfParser(loader), indexFile: 'index.room.json' });
        }
        await library.ready();
        await options.seed?.(library);
        return library;
      })();
    }
    return libraryPromise;
  }

  function disposeTemplate(record: TemplateRecord): void {
    if (record.dispose) {
      record.dispose();
    } else if (record.object) {
      disposeObject(record.object);
    }
    record.object = null;
    record.dispose = null;
  }

  function pruneTemplates(keep?: ReadonlySet<string>): void {
    for (const [key, record] of templates) {
      if (record.users > 0 || (keep && keep.has(key))) {
        continue;
      }
      if (record.retired || !keep) {
        disposeTemplate(record);
        templates.delete(key);
      }
    }
  }

  function releaseTemplate(cacheKey: string): void {
    const record = templates.get(cacheKey);
    if (!record) {
      return;
    }
    record.users = Math.max(0, record.users - 1);
    if (record.users === 0 && record.retired) {
      disposeTemplate(record);
      templates.delete(cacheKey);
    }
  }

  function addTemplate(want: WantedAvatar): TemplateRecord {
    const cached = templates.get(want.cacheKey);
    if (cached) {
      return cached;
    }
    const record = {
      cacheKey: want.cacheKey,
      slug: want.slug,
      object: null,
      dispose: null,
      users: 0,
      retired: false,
      promise: Promise.resolve(null)
    } as TemplateRecord;
    record.promise = (async (): Promise<LoadedTemplate | null> => {
      try {
        if (want.look) {
          const library = options.assemblePerson ? null : await getLibrary();
          const person = options.assemblePerson
            ? await options.assemblePerson(want.look, library)
            : await (await import('../characters/assemble')).assembleCharacter(
                want.look,
                'seated',
                library as PartLibrary
              );
          applyThemeMaterials(person.scene, 'habbo');
          batchStaticMeshes(person.root, PERSON_BATCH_OPTIONS);
          return { object: person.scene, dispose: () => person.dispose() };
        }
        // Baked glb path (tests only). T20: every person has a look, the baked glbs are
        // archived (archive/legacy-people) and not asked for by the app.
        const gltf = await loader.loadAsync(`${base}people/${want.slug}.glb`);
        const template = gltf.scene;
        applyThemeMaterials(template, theme);
        // One mesh per flat-colour rig part instead of one per material: the
        // pixel pass draws every person twice per frame.
        batchStaticMeshes(
          template.getObjectByName(`person-${want.slug}`) ?? template,
          PERSON_BATCH_OPTIONS
        );
        return { object: template };
      } catch {
        // Assets are produced separately; a missing person must not fail the room.
        return null;
      }
    })();
    void record.promise.then((loaded) => {
      if (!loaded) {
        return;
      }
      record.object = loaded.object;
      record.dispose = loaded.dispose ?? null;
      if (record.retired && record.users === 0) {
        disposeTemplate(record);
        templates.delete(record.cacheKey);
      }
    });
    templates.set(want.cacheKey, record);
    return record;
  }

  function removeEntry(seat: number, animate = false): void {
    const entry = avatars.get(seat);
    if (!entry) {
      return;
    }
    avatars.delete(seat);
    const finish = (): void => {
      room.root.remove(entry.root);
      disposeClone(entry.root);
      releaseTemplate(entry.templateKey);
    };
    if (!(animate && !reducedMotion && !disposed && fx?.leave(seat, entry.root, finish))) {
      finish();
    }
  }

  function seatScreens(): Map<number, ScreenKind | undefined> {
    const screens = new Map<number, ScreenKind | undefined>();
    for (const entry of avatars.values()) {
      screens.set(entry.seat, entry.screen);
    }
    return screens;
  }

  function seatKeys(): Map<number, string> {
    const keys = new Map<number, string>();
    for (const entry of avatars.values()) {
      keys.set(entry.seat, entry.slug);
    }
    return keys;
  }

  async function notifySeats(): Promise<void> {
    await options.onSeats?.(seatKeys(), seatScreens());
  }

  async function applyLookChanges(changed: ReadonlySet<string>): Promise<void> {
    if (disposed || changed.size === 0) {
      return;
    }
    for (const record of templates.values()) {
      if (changed.has(record.slug)) {
        record.retired = true;
      }
    }
    for (const seat of [...avatars.keys()]) {
      const entry = avatars.get(seat);
      if (entry && changed.has(entry.slug)) {
        removeEntry(seat, false);
      }
    }
    pruneTemplates();
    if (currentOccupants) {
      await sync(currentOccupants);
    }
  }

  async function setLooks(next: Readonly<Record<string, Look>>): Promise<void> {
    if (disposed) {
      return;
    }
    const before = looksState ?? {};
    looksState = { ...next };
    await applyLookChanges(new Set(changedLookSlugs(before, looksState)));
  }

  if (assembled && options.looks) {
    const source = options.looks as AvatarLooksSource;
    if (typeof source.subscribe === 'function') {
      unsubscribe = source.subscribe(() => {
        if (disposed) {
          return;
        }
        const next = looksMap(options.looks);
        const before = looksState ?? {};
        looksState = next;
        if (next) {
          const changed =
            source.changed?.(before, next) ?? changedLookSlugs(before, next);
          void applyLookChanges(new Set(changed));
        }
      });
    }
  }

  async function sync(occupants: Map<number, Occupant>): Promise<void> {
    if (disposed) {
      return;
    }
    currentOccupants = new Map(occupants);
    const run = ++generation;

    const looks = readLooksState();
    const roster = looks ? rosterFromLooks(looks) : null;
    const wanted = new Map<number, WantedAvatar>();
    for (const [seat, occupant] of occupants) {
      const rosterSlug = roster
        ? slugFromName(roster, occupant.name, occupant.isGuest)
        : null;
      const look =
        looks && rosterSlug && Object.prototype.hasOwnProperty.call(looks, rosterSlug)
          ? looks[rosterSlug]
          : null;
      wanted.set(seat, {
        slug: look ? (rosterSlug as string) : avatarKey(occupant.name, occupant.isGuest),
        text: personFirstName(occupant.name),
        look,
        cacheKey: look
          ? lookTemplateKey(look, rosterSlug as string)
          : `legacy:${avatarKey(occupant.name, occupant.isGuest)}`,
        screen: look?.screen
      });
    }

    for (const seat of [...avatars.keys()]) {
      const existing = avatars.get(seat);
      const want = wanted.get(seat);
      if (!existing || !want || want.cacheKey !== existing.templateKey) {
        // A changed look swaps at once; a different person keeps the pop-out.
        removeEntry(seat, populated && want?.slug === existing?.slug);
      }
    }

    const cacheKeys = [...new Set([...wanted.values()].map((entry) => entry.cacheKey))];
    const loaded = new Map<string, LoadedTemplate | null>();
    await Promise.all(
      cacheKeys.map(async (cacheKey) => {
        const want = [...wanted.values()].find((entry) => entry.cacheKey === cacheKey);
        if (!want) {
          return;
        }
        const record = templates.get(cacheKey) ?? addTemplate(want);
        loaded.set(cacheKey, await record.promise);
      })
    );
    if (disposed || run !== generation) {
      return;
    }

    for (const [seat, entry] of wanted) {
      const existing = avatars.get(seat);
      if (existing && existing.templateKey === entry.cacheKey) {
        existing.text = entry.text;
        existing.screen = entry.screen;
        continue;
      }
      const template = loaded.get(entry.cacheKey) ?? null;
      const record = templates.get(entry.cacheKey);
      if (!template || !record) {
        removeEntry(seat);
        continue;
      }
      const root = new Group();
      root.name = `avatar-seat-${seat}`;
      const body = cloneSkeleton(template.object);
      body.name = `person-${entry.slug}`;
      cloneMaterials(body);
      scaleHeadNode(body, themeConfig(theme).headScale);
      root.add(body);

      const anchor = room.seatAnchor(seat);
      placeSeatedAvatar(root, anchor);

      const params = idleParams(entry.slug);
      const rig = captureRig(body);
      applyPose(rig, heldPose ?? REST_POSE);
      room.root.add(root);
      record.users += 1;
      if (populated && !reducedMotion) {
        fx?.arrive(seat, root);
      }
      avatars.set(seat, {
        seat,
        slug: entry.slug,
        templateKey: entry.cacheKey,
        screen: entry.screen,
        text: entry.text,
        root,
        rig,
        params,
        headTop: new Vector3(anchor.position.x, anchor.height ?? SEAT_HEIGHT, anchor.position.z),
        lastHeadYaw: 0
      });
    }

    pruneTemplates(new Set(cacheKeys));
    populated = true;
    await notifySeats();
    requestFrame();
  }

  function readLooksState(): Readonly<Record<string, Look>> | null {
    if (options.looks && typeof (options.looks as AvatarLooksSource).effectiveLooks === 'function') {
      return (options.looks as AvatarLooksSource).effectiveLooks();
    }
    return looksState;
  }

  function tick(seconds: number): IdleActivity {
    if (reducedMotion || disposed || avatars.size === 0) {
      return 'none';
    }
    let active = false;
    for (const entry of avatars.values()) {
      const pose = idlePose(entry.params, seconds);
      pose.headYaw += fx?.headBias(entry.seat, entry.slug, seconds) ?? 0;
      applyPose(entry.rig, pose);
      if (
        pose.armLX !== 0 ||
        pose.armRX !== 0 ||
        pose.headYaw !== entry.lastHeadYaw
      ) {
        active = true;
      }
      entry.lastHeadYaw = pose.headYaw;
    }
    return active ? 'active' : 'calm';
  }

  function setGhosted(ghost: GhostNode, value: boolean): void {
    if (ghost.ghosted === value) {
      return;
    }
    ghost.ghosted = value;
    for (const state of ghost.materials) {
      const material = state.material;
      material.transparent = value ? true : state.transparent;
      material.opacity = value ? ghost.ghostOpacity : state.opacity;
      material.depthWrite = value ? false : state.depthWrite;
      material.needsUpdate = true;
    }
    requestFrame();
  }

  function update(camera: Camera): void {
    if (disposed) {
      return;
    }
    const heads: ScreenPoint[] = [];
    for (const entry of avatars.values()) {
      entry.root.updateMatrixWorld(true);
      const head = entry.rig.head?.node;
      let headRect: ScreenRect | null = null;
      if (head) {
        headBox.setFromObject(head);
        headBox.getCenter(point);
        headRect = projectBox(headBox, camera, corner);
      } else {
        headBox.setFromObject(entry.root);
        headBox.getCenter(point);
        point.y = headBox.max.y - 0.08;
      }
      const projected = point.clone().project(camera);
      entry.headTop.set(point.x, headBox.max.y, point.z);
      heads.push({ x: projected.x, y: projected.y, z: projected.z, rect: headRect });
    }

    for (const ghost of ghosts) {
      ghost.object.updateWorldMatrix(true, true);
      ghostBox.setFromObject(ghost.object);
      const rect = projectBox(ghostBox, camera, point);
      const padX = rect ? (rect.maxX - rect.minX) * ghost.inset : 0;
      const padY = rect ? (rect.maxY - rect.minY) * ghost.inset : 0;
      const centreBehind =
        rect !== null &&
        heads.some(
          (head) =>
            head.x >= rect.minX + padX &&
            head.x <= rect.maxX - padX &&
            head.y >= rect.minY + padY &&
            head.y <= rect.maxY - padY &&
            head.z > rect.centerZ
        );
      const core =
        rect === null
          ? null
          : {
              minX: rect.minX + padX,
              maxX: rect.maxX - padX,
              minY: rect.minY + padY,
              maxY: rect.maxY - padY
            };
      const faceCovered =
        rect !== null &&
        core !== null &&
        heads.some(
          (head) =>
            head.rect !== null &&
            head.z > rect.centerZ &&
            coveredFraction(head.rect, core) >= ghost.cover
        );
      const covered = centreBehind || faceCovered;
      setGhosted(ghost, covered);
    }
  }

  function nameAnchors(): NameAnchor[] {
    const anchors: NameAnchor[] = [];
    for (const entry of avatars.values()) {
      anchors.push({
        id: `seat-${entry.seat}`,
        text: entry.text,
        position: entry.headTop.clone()
      });
    }
    return anchors;
  }

  function has(seat: number): boolean {
    return avatars.has(seat);
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    generation += 1;
    unsubscribe?.();
    unsubscribe = null;
    for (const seat of [...avatars.keys()]) {
      removeEntry(seat);
    }
    for (const record of templates.values()) {
      record.retired = true;
      void record.promise.then((loaded) => {
        if (record.users === 0) {
          if (record.dispose) {
            record.dispose();
          } else if (loaded) {
            disposeObject(loaded.object);
          }
          templates.delete(record.cacheKey);
        }
      });
    }
    pruneTemplates();
  }

  return {
    sync,
    setLooks,
    seatKeys,
    tick,
    update,
    nameAnchors,
    has,
    setFx: (next) => {
      fx = next;
    },
    setLift: (seat) => fx?.lift(seat),
    holdPose: (pose) => {
      heldPose = pose;
      for (const entry of avatars.values()) {
        applyPose(entry.rig, pose ?? REST_POSE);
      }
    },
    dispose
  };
}
