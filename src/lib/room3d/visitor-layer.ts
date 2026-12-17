/**
 * Walking visitors for the wall display: a standing person (assembled from the look of
 * `<key>` in room3d/habbo/characters.json, pose `stand`) appears in the door recess, walks to a spot, stands
 * and talks for a while, walks back and shrinks out of the door.
 *
 * It plugs into `mountRoom({ extras })` (index.ts): `tick` runs from the room's
 * idle loop and answers how soon it wants the next frame (50 ms while a visitor
 * walks, 100 ms while one stands, null when nobody is here, so the room parks).
 * Where the person is and how the legs swing comes from walk.ts (pure, tested);
 * this file only moves the rig. The legs of the standing person are split down the
 * middle into a left and a right group that swing from the hip.
 */

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Box3,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Vector3,
  type Material
} from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { applyThemeMaterials } from './materials';
import { idleParams, idlePose, scaleHeadNode, type AvatarIdleParams } from './avatar';
import type { PartLibrary } from '../characters/loader';
import { renderHash } from '../characters/hash';
import type { Look } from '../characters/types';
import type { NameAnchor } from './labels';
import type { RoomExtras, RoomExtrasContext } from './index';
import { themeConfig } from './theme';
import { visitPose, planDuration, type VisitPlan, type VisitPose } from './walk';

/** Ticks while a visitor walks (20 fps) and while one stands (10 fps). */
export const WALK_TICK_MS = 50;
export const STAND_TICK_MS = 100;

const LEG_SWING = 0.55;
const ARM_SWING = 0.5;
const BOB = 0.02;

export interface VisitorStart {
  /** Unique id of the visit (the name chip id). */
  id: string;
  /** Avatar key: the standing glb file stem. */
  key: string;
  /**
   * The look to draw (the sprite baker passes the look the site shows); without it the repo default of
   * `key` from room3d/habbo/characters.json is used. The template is then cached under the look's hash.
   */
  look?: Look;
  /** Text on the name chip. */
  name: string;
  plan: VisitPlan;
}

export interface VisitorLayer extends RoomExtras {
  /** Load the person and start the visit; false when the glb is missing. */
  start(visit: VisitorStart): Promise<boolean>;
  /** Ids of the visits that are on the floor right now. */
  active(): string[];
  /** Called with the id when a visit has finished and its rig is gone. */
  onDone(callback: (id: string) => void): void;
  /**
   * Art tools (scripts/tv-pi): show a visitor in an exact pose and keep it there, no clock.
   * `seconds` feeds the idle breathing and head turn. False when the id is not on the floor.
   */
  hold(id: string, pose: VisitPose, seconds?: number): boolean;
  /** Art tools: remove every visitor without calling the done callbacks. */
  clear(): void;
}

interface LegPair {
  left: Object3D;
  right: Object3D;
  extras: BufferGeometry[];
}

/** Split the one legs node into a left and a right swing group, pivoting at the hip. */
function splitLegs(body: Object3D): LegPair | null {
  const legs = body.getObjectByName('legs');
  if (!legs || !legs.parent) return null;

  const meshes: Mesh[] = [];
  legs.traverse((object) => {
    if ((object as Mesh).isMesh) meshes.push(object as Mesh);
  });
  if (meshes.length === 0) return null;

  // Hip height: the top of the legs in the body's frame.
  const box = new Box3().setFromObject(legs);
  const hipY = box.max.y - 0.04;
  const parent = legs.parent;
  const pivots = [new Group(), new Group()];
  pivots[0].name = 'leg-l';
  pivots[1].name = 'leg-r';
  for (const pivot of pivots) {
    pivot.position.set(0, hipY, 0);
    parent.add(pivot);
  }
  const made: BufferGeometry[] = [];
  // The legs group of an assembled person carries its own placement and scale: bake it, with the
  // mesh's, into each half (the halves hang from pivots at the body's level).
  body.updateMatrixWorld(true);
  const toBody = new Matrix4().copy(parent.matrixWorld).invert();
  const corner = new Vector3();

  for (const mesh of meshes) {
    const source = mesh.geometry;
    const position = source.getAttribute('position');
    const index = source.getIndex();
    const triangleCount = index ? index.count / 3 : position.count / 3;
    const frame = new Matrix4().multiplyMatrices(toBody, mesh.matrixWorld);
    const lists: number[][] = [[], []];
    for (let t = 0; t < triangleCount; t += 1) {
      const ids = [0, 1, 2].map((c) => (index ? index.getX(t * 3 + c) : t * 3 + c));
      let cx = 0;
      for (const id of ids) {
        corner.fromBufferAttribute(position, id).applyMatrix4(frame);
        cx += corner.x / 3;
      }
      // Left leg is on +x (arm-l hangs at +x too).
      lists[cx >= 0 ? 0 : 1].push(...ids);
    }
    lists.forEach((ids, side) => {
      if (ids.length === 0) return;
      const geometry = source.clone();
      geometry.setIndex(new BufferAttribute(new Uint32Array(ids), 1));
      made.push(geometry);
      const half = new Mesh(geometry, mesh.material);
      half.name = `${mesh.name || 'legs'}-${side === 0 ? 'l' : 'r'}`;
      frame.decompose(half.position, half.quaternion, half.scale);
      half.position.y -= hipY;
      pivots[side].add(half);
    });
  }
  legs.removeFromParent();
  return { left: pivots[0], right: pivots[1], extras: made };
}

interface Walker {
  visit: VisitorStart;
  root: Group;
  body: Object3D;
  legs: LegPair | null;
  armL: Object3D | null;
  armR: Object3D | null;
  head: Object3D | null;
  torso: Object3D | null;
  armLRest: number;
  armRRest: number;
  headRest: number;
  torsoScale: number;
  params: AvatarIdleParams;
  shadow: Mesh;
  /** Idle clock value when the visit began; null until the first tick. */
  t0: number | null;
  /** Head top above the root, metres. */
  headTop: number;
  anchor: Vector3;
  pose: VisitPose | null;
  /** Art tools: a pose to keep instead of following the plan. */
  held: { pose: VisitPose; seconds: number } | null;
}

export function createVisitorLayer(context: RoomExtrasContext): VisitorLayer {
  const { root: roomRoot, loader, base, theme, requestFrame } = context;
  const templates = new Map<string, Promise<Object3D | null>>();
  const walkers: Walker[] = [];
  const doneCallbacks: Array<(id: string) => void> = [];
  const shadowGeometry = new BoxGeometry(0.3, 0.003, 0.22);
  const shadowMaterial = new MeshBasicMaterial({ color: '#C4B695' });
  let disposed = false;

  // T20: the visitors are assembled from their looks (habbo); other themes keep a baked glb.
  let assets: Promise<{
    looks: Record<string, Look>;
    library: PartLibrary;
    assembleCharacter: typeof import('../characters/assemble').assembleCharacter;
  } | null> | null = null;

  function loadAssets(): NonNullable<typeof assets> {
    assets ??= (async () => {
      try {
        const response = await fetch(`${base}characters.json`);
        if (!response.ok) return null;
        const file = (await response.json()) as { characters?: Record<string, Look> };
        const [{ createPartLibrary, gltfParser }, { assembleCharacter }] = await Promise.all([
          import('../characters/loader'),
          import('../characters/assemble')
        ]);
        const library = createPartLibrary({ base, parse: gltfParser(loader), indexFile: 'index.room.json' });
        await library.ready();
        return { looks: file.characters ?? {}, library, assembleCharacter };
      } catch {
        return null;
      }
    })();
    return assets;
  }

  function loadTemplate(key: string, given?: Look): Promise<Object3D | null> {
    const cacheKey = given ? `${key}#${renderHash(given)}` : key;
    const cached = templates.get(cacheKey);
    if (cached) return cached;
    const promise = (async () => {
      try {
        if (theme === 'habbo') {
          const loaded = await loadAssets();
          const look = given ?? (loaded && Object.prototype.hasOwnProperty.call(loaded.looks, key)
            ? loaded.looks[key]
            : null);
          if (!loaded || !look) return null;
          const person = await loaded.assembleCharacter(look, 'stand', loaded.library);
          applyThemeMaterials(person.scene, theme);
          return person.scene;
        }
        const gltf = await loader.loadAsync(`${base}standing/${key}.glb`);
        applyThemeMaterials(gltf.scene, theme);
        return gltf.scene;
      } catch {
        return null;
      }
    })();
    templates.set(cacheKey, promise);
    return promise;
  }

  function release(walker: Walker): void {
    roomRoot.remove(walker.root);
    walker.root.clear();
    for (const geometry of walker.legs?.extras ?? []) geometry.dispose();
  }

  async function start(visit: VisitorStart): Promise<boolean> {
    if (disposed) return false;
    const template = await loadTemplate(visit.key, visit.look);
    if (!template || disposed) return false;

    const body = cloneSkeleton(template);
    body.name = `visitor-${visit.key}`;
    scaleHeadNode(body, themeConfig(theme).headScale);
    const legs = splitLegs(body);

    const group = new Group();
    group.name = `visitor-root-${visit.id}`;
    group.add(body);
    const shadow = new Mesh(shadowGeometry, shadowMaterial);
    shadow.position.y = 0.0045;
    group.add(shadow);
    group.visible = false; // shown by the first tick, once the pose is known
    roomRoot.add(group);

    const head = body.getObjectByName('head') ?? null;
    const headBox = new Box3().setFromObject(head ?? body);
    const torso = body.getObjectByName('torso') ?? null;
    const armL = body.getObjectByName('arm-l') ?? null;
    const armR = body.getObjectByName('arm-r') ?? null;
    walkers.push({
      visit,
      root: group,
      body,
      legs,
      armL,
      armR,
      head,
      torso,
      armLRest: armL?.rotation.x ?? 0,
      armRRest: armR?.rotation.x ?? 0,
      headRest: head?.rotation.y ?? 0,
      torsoScale: torso?.scale.y ?? 1,
      params: idleParams(`${visit.key}-visit`),
      shadow,
      t0: null,
      headTop: headBox.max.y,
      anchor: new Vector3(),
      pose: null,
      held: null
    });
    requestFrame();
    return true;
  }

  function apply(walker: Walker, pose: VisitPose, seconds: number): void {
    walker.pose = pose;
    const { root, body, legs } = walker;
    root.visible = pose.state !== 'gone';
    root.position.set(pose.x, 0, pose.z);
    root.rotation.y = pose.yaw;
    root.scale.setScalar(Math.max(0.001, pose.scale));

    if (pose.walking) {
      const swing = Math.sin(pose.phase);
      body.position.y = Math.abs(Math.cos(pose.phase)) * BOB;
      if (legs) {
        legs.left.rotation.x = swing * LEG_SWING;
        legs.right.rotation.x = -swing * LEG_SWING;
      }
      if (walker.armL) walker.armL.rotation.x = walker.armLRest - swing * ARM_SWING;
      if (walker.armR) walker.armR.rotation.x = walker.armRRest + swing * ARM_SWING;
      if (walker.torso) walker.torso.scale.y = walker.torsoScale;
      if (walker.head) walker.head.rotation.y = walker.headRest;
      return;
    }

    // Standing (or popping in or out): legs together, breathing, a head turn now
    // and then, and a talking gesture with the right hand every few seconds.
    body.position.y = 0;
    if (legs) {
      legs.left.rotation.x = 0;
      legs.right.rotation.x = 0;
    }
    const idle = idlePose(walker.params, seconds);
    if (walker.torso) walker.torso.scale.y = walker.torsoScale * idle.torsoScaleY;
    if (walker.head) walker.head.rotation.y = walker.headRest + idle.headYaw;
    if (walker.armL) walker.armL.rotation.x = walker.armLRest;
    if (walker.armR) {
      let gesture = 0;
      if (pose.state === 'standing') {
        const cycle = (pose.standFor + walker.params.typingPhase) % 6;
        if (cycle < 2.2) {
          gesture = Math.sin((cycle / 2.2) * Math.PI) * (-0.8 + Math.sin(seconds * 7) * 0.18);
        }
      }
      walker.armR.rotation.x = walker.armRRest + gesture;
    }
  }

  function tick(seconds: number): number | null {
    if (walkers.length === 0) return null;
    let wants = STAND_TICK_MS;
    for (let k = walkers.length - 1; k >= 0; k -= 1) {
      const walker = walkers[k];
      if (walker.held) {
        apply(walker, walker.held.pose, walker.held.seconds);
        continue;
      }
      if (walker.t0 === null) walker.t0 = seconds;
      const t = seconds - walker.t0;
      const pose = visitPose(walker.visit.plan, t);
      if (t > planDuration(walker.visit.plan) + 0.05) {
        walkers.splice(k, 1);
        release(walker);
        for (const callback of doneCallbacks) callback(walker.visit.id);
        continue;
      }
      apply(walker, pose, seconds);
      if (pose.state !== 'standing') wants = WALK_TICK_MS;
    }
    return walkers.length === 0 ? null : wants;
  }

  function hold(id: string, pose: VisitPose, seconds = 0): boolean {
    const walker = walkers.find((entry) => entry.visit.id === id);
    if (!walker) return false;
    walker.held = { pose, seconds };
    apply(walker, pose, seconds);
    requestFrame();
    return true;
  }

  function clear(): void {
    for (const walker of walkers.splice(0)) release(walker);
    requestFrame();
  }

  function nameAnchors(): NameAnchor[] {
    const anchors: NameAnchor[] = [];
    for (const walker of walkers) {
      const pose = walker.pose;
      // The chip shows once the person is nearly full size, and goes before the shrink-out.
      if (!pose || pose.scale < 0.9 || pose.state === 'gone') continue;
      anchors.push({
        id: `visitor-${walker.visit.id}`,
        text: walker.visit.name,
        position: walker.anchor.set(pose.x, walker.headTop * pose.scale, pose.z)
      });
    }
    return anchors;
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const walker of walkers.splice(0)) release(walker);
    shadowGeometry.dispose();
    shadowMaterial.dispose();
    for (const promise of templates.values()) {
      void promise.then((template) => {
        if (!template) return;
        const materials = new Set<Material>();
        template.traverse((object) => {
          const mesh = object as Mesh;
          if (!mesh.isMesh) return;
          mesh.geometry.dispose();
          for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            materials.add(material);
          }
        });
        for (const material of materials) material.dispose();
      });
    }
    templates.clear();
    doneCallbacks.length = 0;
  }

  return {
    start,
    active: () => walkers.map((walker) => walker.visit.id),
    onDone: (callback) => {
      doneCallbacks.push(callback);
    },
    hold,
    clear,
    tick,
    nameAnchors,
    dispose
  };
}
