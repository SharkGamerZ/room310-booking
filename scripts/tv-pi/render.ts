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
  RGBAFormat,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
  type Mesh
} from 'three';
import type { Occupant } from '../../src/lib/occupancy';
import { roomSpec } from '../../src/lib/room3d/spec';
import { LIGHTS, treeLightPosition } from '../../src/lib/room3d/life';
import { planVisit, visitPose, type Point } from '../../src/lib/room3d/walk';
import { STRIDE } from '../../src/lib/room3d/walk';
import { createStage, STAGE_HEIGHT, STAGE_WIDTH, type SeatedFrame, type Stage, type WalkerSpec } from '../../src/lib/tvbake/stage';

const WIDTH = STAGE_WIDTH;
const HEIGHT = STAGE_HEIGHT;

let stage: Stage | null = null;

function toBase64(bytes: Uint8Array): string {
  let text = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    text += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(text);
}

const need = (): Stage => {
  if (!stage) throw new Error('init first');
  return stage;
};

async function init(date: string): Promise<void> {
  const canvas = document.getElementById('room') as HTMLCanvasElement;
  // ?dpr=2 draws on a grid twice as fine (the art pixel is 2 device px); the page is still 646 x 560 CSS px.
  const pixelRatio = Number(new URLSearchParams(location.search).get('dpr') ?? 1) || 1;
  stage = await createStage({ canvas, pixelRatio });
  stage.setDate(date);
  stage.room.setHour(12);
  await stage.room.setOccupants(new Map());
  await stage.settle();
}

async function bg(hour: number): Promise<void> {
  await need().bg(hour);
}

async function seated(
  name: string,
  isGuest: boolean,
  seat: number,
  hour: number,
  frame: SeatedFrame = {}
): Promise<void> {
  const occupant: Occupant = { name, isGuest, personId: isGuest ? null : name.toLowerCase() };
  await need().seated(occupant, seat, hour, frame);
}

/** Same person, another idle pose and/or second of the live screens (no new avatar: much faster). */
async function repose(frame: SeatedFrame): Promise<void> {
  await need().repose(frame);
}

/** The December tree as the room's life places its lights: pot centre and base from the glb. */
function tree(): { cx: number; base: number; cz: number; lights: Array<[number, number]> } | null {
  const node = need().scene().getObjectByName('tree');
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
    lights.push(need().project(at.x, at.y, at.z) ?? [0, 0]);
  }
  return { cx, base: min.y, cz, lights };
}

async function walker(spec: WalkerSpec): Promise<void> {
  await need().walker(spec);
}

/** Where a world point lands in the canvas, pixels (the camera of the last render). */
function project(x: number, y: number, z: number): [number, number] | null {
  return need().project(x, y, z);
}

/** What hides what: per pixel the footprint distance a = (x + z) / sqrt 2 of the nearest surface, in 4 cm steps, and its height. */
function depthMap(): { g: string; h: string; scale: number } {
  const { visitors, room } = need();
  const scene = need().scene();
  const camera = need().camera();
  if (!camera || !room) throw new Error('init first');
  visitors.clear();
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
    setDate: (date: string) => need().setDate(date),
    seats: () => roomSpec().seats.map((seat) => ({ number: seat.number, x: seat.x / 100, z: seat.y / 100 })),
    project,
    stride: STRIDE,
    visitPose
  }
});
Object.assign(window, { __tvArtReady: true });
