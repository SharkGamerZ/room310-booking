/**
 * Dev page for scripts/tv-pi/build-art.mjs: the habbo room at the wall display's fixed view
 * (view 0, 646 x 560 CSS px, pixel ratio 1), driven by the build script through `window.tvArt`.
 * It draws one still at a time (empty room at an hour, one seated person, one walker in an exact
 * pose) and answers where things are on screen and what hides what. Nothing here ships.
 */
import {
  Color,
  FloatType,
  MeshDepthMaterial,
  NearestFilter,
  OrthographicCamera,
  RGBAFormat,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
  type Mesh,
  type Scene
} from 'three';
import type { Occupant } from '../../src/lib/occupancy';
import { mountRoom, type RoomHandle } from '../../src/lib/room3d/index';
import { createVisitorLayer, type VisitorLayer } from '../../src/lib/room3d/visitor-layer';
import { idleParams } from '../../src/lib/room3d/avatar';
import { roomSpec } from '../../src/lib/room3d/spec';
import { LIGHTS, treeLightPosition } from '../../src/lib/room3d/life';
import { planVisit, visitPose, type VisitPose, type Point } from '../../src/lib/room3d/walk';
import { WALK_SPEED, STRIDE } from '../../src/lib/room3d/walk';

const WIDTH = 646;
const HEIGHT = 560;

let room: RoomHandle | null = null;
let visitors: VisitorLayer | null = null;
let scene: Scene | null = null;
let camera: OrthographicCamera | null = null;
let walkerSerial = 0;

const frames = (count = 3): Promise<void> =>
  new Promise((resolve) => {
    const step = (left: number): void => {
      if (left <= 0) resolve();
      else requestAnimationFrame(() => step(left - 1));
    };
    step(count);
  });

const settle = async (): Promise<void> => {
  await frames(3);
  await new Promise((resolve) => setTimeout(resolve, 120));
  await frames(2);
};

function toBase64(bytes: Uint8Array): string {
  let text = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    text += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(text);
}

async function init(date: string): Promise<void> {
  const canvas = document.getElementById('room') as HTMLCanvasElement;
  room = await mountRoom(canvas, {
    theme: 'habbo',
    view: 0,
    zoom: 1,
    quality: 'low',
    // ?dpr=2 draws on a grid twice as fine (the art pixel is 2 device px); the page is still 646 x 560 CSS px.
    maxPixelRatio: Number(new URLSearchParams(location.search).get('dpr') ?? 1) || 1,
    controlReservePx: 0,
    reducedMotion: true,
    extras: (context) => {
      scene = context.scene;
      // The last camera a render used: the fixed view everything is measured against.
      context.scene.onBeforeRender = (_renderer, _scene, used) => {
        camera = used as OrthographicCamera;
      };
      visitors = createVisitorLayer(context);
      return visitors;
    }
  });
  room.setDate(date);
  room.setHour(12);
  await room.setOccupants(new Map());
  await settle();
}

async function bg(hour: number): Promise<void> {
  if (!room) throw new Error('init first');
  visitors?.clear();
  room.setHour(hour);
  await room.setOccupants(new Map());
  await settle();
}

/** The idle pose of one frame (rest when omitted) and the second of the live screens (0 when omitted). */
interface SeatedFrame {
  torsoScaleY?: number;
  headYaw?: number;
  armLX?: number;
  armRX?: number;
  screenSeconds?: number;
}

async function seated(
  name: string,
  isGuest: boolean,
  seat: number,
  hour: number,
  frame: SeatedFrame = {}
): Promise<void> {
  if (!room) throw new Error('init first');
  visitors?.clear();
  room.setHour(hour);
  const occupant: Occupant = { name, isGuest, personId: isGuest ? null : name.toLowerCase() };
  await room.setOccupants(new Map([[seat, occupant]]));
  room.holdPose(
    { torsoScaleY: frame.torsoScaleY ?? 1, headYaw: frame.headYaw ?? 0, armLX: frame.armLX ?? 0, armRX: frame.armRX ?? 0 },
    frame.screenSeconds ?? 0
  );
  await settle();
}

/** Same person, another idle pose and/or second of the live screens (no new avatar: much faster). */
async function repose(frame: SeatedFrame): Promise<void> {
  if (!room) throw new Error('init first');
  room.holdPose(
    { torsoScaleY: frame.torsoScaleY ?? 1, headYaw: frame.headYaw ?? 0, armLX: frame.armLX ?? 0, armRX: frame.armRX ?? 0 },
    frame.screenSeconds ?? 0
  );
  await settle();
}

/** The December tree as the room's life places its lights: pot centre and base from the glb. */
function tree(): { cx: number; base: number; cz: number; lights: Array<[number, number]> } | null {
  if (!scene) return null;
  const node = scene.getObjectByName('tree');
  if (!node) return null;
  node.updateWorldMatrix(true, true);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const corner = new Vector3();
  node.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    if (!box) return;
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          corner.set(x, y, z).applyMatrix4(mesh.matrixWorld);
          min.min(corner);
          max.max(corner);
        }
      }
    }
  });
  if (!Number.isFinite(min.x)) return null;
  const cx = (min.x + max.x) / 2;
  const cz = (min.z + max.z) / 2;
  const lights: Array<[number, number]> = [];
  for (let i = 0; i < LIGHTS; i += 1) {
    const at = treeLightPosition(i, cx, min.y, cz);
    lights.push(project(at.x, at.y, at.z) ?? [0, 0]);
  }
  return { cx, base: min.y, cz, lights };
}

interface WalkerSpec {
  key: string;
  x: number;
  z: number;
  yaw: number;
  /** Walk cycle phase in radians; null stands (legs together). */
  phase: number | null;
  /** true: the talking gesture is up. */
  gesture?: boolean;
}

async function walker(spec: WalkerSpec): Promise<void> {
  if (!room || !visitors) throw new Error('init first');
  visitors.clear();
  const id = `art-${walkerSerial++}`;
  const plan = { pathIn: [{ x: spec.x, z: spec.z }, { x: spec.x, z: spec.z }], pathOut: [], look: { x: spec.x, z: spec.z + 1 }, stay: 1e6, speed: WALK_SPEED };
  const started = await visitors.start({ id, key: spec.key, name: spec.key, plan });
  if (!started) throw new Error(`no standing glb for ${spec.key}`);
  const walking = spec.phase !== null;
  const typing = idleParams(`${spec.key}-visit`).typingPhase;
  const pose: VisitPose = {
    state: walking ? 'walking-in' : 'standing',
    x: spec.x,
    z: spec.z,
    yaw: spec.yaw,
    walking,
    phase: spec.phase ?? 0,
    scale: 1,
    // Inside the first 2.2 s of the 6 s cycle the right hand is up: aim for the middle.
    standFor: spec.gesture ? (((1.1 - typing) % 6) + 6) % 6 : (((4.2 - typing) % 6) + 6) % 6
  };
  visitors.hold(id, pose, 0);
  await settle();
}

/** Where a world point lands in the canvas, pixels (the camera of the last render). */
function project(x: number, y: number, z: number): [number, number] | null {
  if (!camera) return null;
  const point = new Vector3(x, y, z).project(camera);
  return [((point.x + 1) / 2) * WIDTH, ((1 - point.y) / 2) * HEIGHT];
}

/** What hides what: per pixel the footprint distance a = (x + z) / sqrt 2 of the nearest surface, in 4 cm steps, and its height. */
function depthMap(): { g: string; h: string; scale: number } {
  if (!scene || !camera || !room) throw new Error('init first');
  visitors?.clear();
  const renderer = new WebGLRenderer({ antialias: false });
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.setPixelRatio(1);
  const target = new WebGLRenderTarget(WIDTH, HEIGHT, {
    type: FloatType,
    format: RGBAFormat,
    minFilter: NearestFilter,
    magFilter: NearestFilter
  });
  const own = camera.clone();
  own.updateMatrixWorld(true);
  own.updateProjectionMatrix();
  const background = scene.background;
  const override = scene.overrideMaterial;
  scene.background = null;
  scene.overrideMaterial = new MeshDepthMaterial();
  // MeshDepthMaterial writes 1 - z: black is the far plane, so cleared pixels read 0.
  renderer.setClearColor(new Color(0, 0, 0), 1);
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.render(scene, own);
  const floats = new Float32Array(WIDTH * HEIGHT * 4);
  renderer.readRenderTargetPixels(target, 0, 0, WIDTH, HEIGHT, floats);
  renderer.setRenderTarget(null);
  scene.background = background;
  scene.overrideMaterial = override;

  const SCALE = 25;
  const a = new Uint8Array(WIDTH * HEIGHT);
  const h = new Uint8Array(WIDTH * HEIGHT);
  const unproject = new Vector3();
  for (let row = 0; row < HEIGHT; row += 1) {
    for (let col = 0; col < WIDTH; col += 1) {
      // readRenderTargetPixels rows run bottom to top.
      const written = floats[((HEIGHT - 1 - row) * WIDTH + col) * 4];
      const index = row * WIDTH + col;
      if (written <= 0.0001) continue; // nothing there
      const depth = 1 - written;
      unproject.set(((col + 0.5) / WIDTH) * 2 - 1, 1 - ((row + 0.5) / HEIGHT) * 2, depth * 2 - 1).unproject(own);
      const footprint = (unproject.x + unproject.z) / Math.SQRT2;
      a[index] = Math.max(0, Math.min(255, Math.round(footprint * SCALE)));
      h[index] = Math.max(0, Math.min(255, Math.round(unproject.y * 100)));
    }
  }
  target.dispose();
  renderer.dispose();
  return { g: toBase64(a), h: toBase64(h), scale: SCALE };
}

function plans(): Record<string, { path: Point[]; look: Point; spot: Point } | null> {
  const out: Record<string, { path: Point[]; look: Point; spot: Point } | null> = {};
  for (const seat of roomSpec().seats) {
    const plan = planVisit({ x: seat.x / 100, z: seat.y / 100 }, 30);
    out[String(seat.number)] = plan
      ? { path: plan.pathIn, look: plan.look, spot: plan.pathIn[plan.pathIn.length - 1] }
      : null;
  }
  const chat = planVisit(null, 30);
  out.chat = chat ? { path: chat.pathIn, look: chat.look, spot: chat.pathIn[chat.pathIn.length - 1] } : null;
  return out;
}

Object.assign(window, {
  tvArt: {
    size: { width: WIDTH, height: HEIGHT },
    init,
    bg,
    seated,
    repose,
    tree,
    walker,
    depthMap,
    plans,
    setDate: (date: string) => room?.setDate(date),
    seats: () => roomSpec().seats.map((seat) => ({ number: seat.number, x: seat.x / 100, z: seat.y / 100 })),
    project,
    stride: STRIDE,
    visitPose
  }
});
Object.assign(window, { __tvArtReady: true });
