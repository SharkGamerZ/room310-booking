/**
 * Dev-only panel renderer for the character baseline and the pixel-diff gate.
 *
 * Loaded by baseline.html as `?glb=<url>&variant=<seated|standing>&panel=<name>`.
 * One page load draws exactly one panel on the plain sheet background through
 * the app's pixel pass and habbo toon materials; baseline.mjs screenshots the
 * canvas. `panel=index` draws nothing and publishes the panel list for the
 * variant, so the driver never keeps a second copy of the layout.
 *
 * The camera maths is the sheet tool's (scripts/room3d/habbo/sheet.ts), copied
 * on purpose: sheet.ts runs its own main() on import and belongs to another
 * task. Idle is off (nothing here animates), the head node gets the habbo
 * runtime scale on room panels only, exactly like the sheet.
 *
 * Panel sizes keep the art pixel crisp: close-ups and body are multiples of 3,
 * room panels multiples of 2. A glb comes from `?glb=`, so the same page can
 * render assembled characters later (their glb or a scene built in the page).
 */

import {
  Box3,
  Color,
  NoToneMapping,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Mesh,
  type Object3D
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { scaleHeadNode } from '../../src/lib/room3d/avatar';
import { artPixelCss, HABBO_ELEVATION, roomZoom } from '../../src/lib/room3d/camera';
import { applyThemeMaterials } from '../../src/lib/room3d/materials';
import { createPixelPass } from '../../src/lib/room3d/pixel-pass';
import { roomSpec } from '../../src/lib/room3d/spec';
import { ROOM_THEMES } from '../../src/lib/room3d/theme';

const BACKGROUND = 0xf2efe6;
/** Close-up art pixel for face and body panels. */
const ART_PX = 3;
/** The app's art pixel at the 1280 x 800 desktop screenshot, DPR 1: two CSS px. */
const ROOM_ART_PX = artPixelCss(1);
const DISTANCE = 10;
const DEG = Math.PI / 180;

/** App canvas at the canonical 1280 x 800 desktop screenshot (see sheet.ts). */
const APP_CANVAS_W = 828;
const APP_CANVAS_H = 580;

const FACE_W = 402;
const FACE_H = 441;
const BODY_W = 342;
const BODY_H = 600;
/** Crop around the seated model at the 1280 x 800 app's pixels per metre. */
const SEATED_ROOM_W = 138;
const SEATED_ROOM_H = 180;
/**
 * Day-mockup crop for standing people: same 2 px art pixel and pixels per
 * metre as the seated crop, but tall enough for a 1.98 m person.
 */
const STANDING_ROOM_W = 172;
const STANDING_ROOM_H = 264;
const HEAD_TARGET_PX = 300;

type Variant = 'seated' | 'standing';

interface Panel {
  /** URL value and output PNG name. */
  name: string;
  kind: 'face' | 'body' | 'room';
  /** Camera azimuth around the model, degrees; 0 = front. */
  azimuth: number;
  /** Camera elevation, degrees. */
  elevation: number;
  width: number;
  height: number;
}

function facePanel(name: string, azimuth: number): Panel {
  return { name, kind: 'face', azimuth, elevation: 0, width: FACE_W, height: FACE_H };
}

function bodyPanel(name: string, azimuth: number): Panel {
  return { name, kind: 'body', azimuth, elevation: 0, width: BODY_W, height: BODY_H };
}

function roomPanel(azimuth: number, width: number, height: number): Panel {
  return {
    name: `room-${azimuth}`,
    kind: 'room',
    azimuth,
    elevation: (HABBO_ELEVATION * 180) / Math.PI,
    width,
    height
  };
}

function panelsFor(variant: Variant): Panel[] {
  const w = variant === 'seated' ? SEATED_ROOM_W : STANDING_ROOM_W;
  const h = variant === 'seated' ? SEATED_ROOM_H : STANDING_ROOM_H;
  return [
    facePanel('face-front', 0),
    facePanel('face-front-left', 45),
    facePanel('face-side-left', 90),
    facePanel('face-back', 180),
    bodyPanel('body-front', 0),
    bodyPanel('body-side-left', 90),
    bodyPanel('body-back', 180),
    roomPanel(45, w, h),
    roomPanel(135, w, h),
    roomPanel(225, w, h),
    roomPanel(315, w, h)
  ];
}

function fail(message: string): never {
  const box = document.createElement('p');
  box.id = 'error';
  box.textContent = message;
  document.body.appendChild(box);
  Object.assign(window, { __baselineError: message, __baselineReady: false });
  throw new Error(message);
}

function cameraDirection(azimuthDeg: number, elevationDeg: number): Vector3 {
  const az = azimuthDeg * DEG;
  const el = elevationDeg * DEG;
  return new Vector3(
    Math.sin(az) * Math.cos(el),
    Math.sin(el),
    Math.cos(az) * Math.cos(el)
  ).normalize();
}

function makeCamera(
  target: Vector3,
  azimuthDeg: number,
  elevationDeg: number,
  width: number,
  height: number,
  pixelsPerMetre: number
): OrthographicCamera {
  const aspect = width / height;
  const camera = new OrthographicCamera(-aspect / 2, aspect / 2, 0.5, -0.5, 0.1, 100);
  camera.position.copy(target).addScaledVector(
    cameraDirection(azimuthDeg, elevationDeg),
    DISTANCE
  );
  camera.up.set(0, 1, 0);
  camera.lookAt(target);
  // The frustum is 1 m tall at zoom 1, so this gives pixelsPerMetre exactly.
  camera.zoom = pixelsPerMetre / height;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

function cameraUp(camera: OrthographicCamera): Vector3 {
  return new Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
}

function cameraRight(camera: OrthographicCamera): Vector3 {
  return new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
}

interface ProjectedRange {
  minUp: number;
  maxUp: number;
  minRight: number;
  maxRight: number;
}

/** True projected extent of every vertex, not the bounding-box corners. */
function projectedRange(object: Object3D, camera: OrthographicCamera): ProjectedRange {
  const up = cameraUp(camera);
  const right = cameraRight(camera);
  const point = new Vector3();
  let minUp = Infinity;
  let maxUp = -Infinity;
  let minRight = Infinity;
  let maxRight = -Infinity;

  object.updateMatrixWorld(true);
  object.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    const position = mesh.geometry.getAttribute('position');
    if (!position) return;
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const u = up.dot(point);
      const r = right.dot(point);
      if (u < minUp) minUp = u;
      if (u > maxUp) maxUp = u;
      if (r < minRight) minRight = r;
      if (r > maxRight) maxRight = r;
    }
  });

  if (!Number.isFinite(minUp)) {
    return { minUp: 0, maxUp: 0, minRight: 0, maxRight: 0 };
  }
  return { minUp, maxUp, minRight, maxRight };
}

function headObject(root: Object3D): Object3D | null {
  const head = root.getObjectByName('head');
  if (!head) return null;
  const box = new Box3().setFromObject(head);
  if (!Number.isFinite(box.min.y) || box.max.y - box.min.y < 0.01) {
    return null;
  }
  return head;
}

function panelCamera(
  panel: Panel,
  root: Object3D,
  box: Box3,
  head: Object3D | null
): OrthographicCamera {
  const centre = box.getCenter(new Vector3());

  if (panel.kind === 'room') {
    const appZoom = roomZoom(roomSpec(), APP_CANVAS_W, APP_CANVAS_H, HABBO_ELEVATION);
    const pixelsPerMetre = APP_CANVAS_H * appZoom;
    return makeCamera(
      centre,
      panel.azimuth,
      panel.elevation,
      panel.width,
      panel.height,
      pixelsPerMetre
    );
  }

  if (panel.kind === 'face') {
    const subject = head ?? root;
    const subjectBox = head ? new Box3().setFromObject(head) : box;
    const subjectCentre = subjectBox.getCenter(new Vector3());
    const probe = makeCamera(
      subjectCentre,
      panel.azimuth,
      panel.elevation,
      panel.width,
      panel.height,
      1
    );
    const range = projectedRange(subject, probe);
    const headHeight = Math.max(0.01, range.maxUp - range.minUp);
    const pixelsPerMetre = HEAD_TARGET_PX / headHeight;
    const up = cameraUp(probe);
    const right = cameraRight(probe);
    const headUp = (range.minUp + range.maxUp) / 2;
    const headRight = (range.minRight + range.maxRight) / 2;
    // Keep the head a hair above the panel centre so the shoulders show.
    const desiredAbove = (panel.height * 0.03) / pixelsPerMetre;
    const target = subjectCentre
      .clone()
      .addScaledVector(up, headUp - up.dot(subjectCentre) - desiredAbove)
      .addScaledVector(right, headRight - right.dot(subjectCentre));
    return makeCamera(
      target,
      panel.azimuth,
      panel.elevation,
      panel.width,
      panel.height,
      pixelsPerMetre
    );
  }

  const pixelsPerMetre = 500 / Math.max(0.01, box.max.y - box.min.y);
  return makeCamera(
    centre,
    panel.azimuth,
    panel.elevation,
    panel.width,
    panel.height,
    pixelsPerMetre
  );
}

async function renderPanel(glb: string, panel: Panel): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = panel.width;
  canvas.height = panel.height;
  canvas.style.width = `${panel.width}px`;
  canvas.style.height = `${panel.height}px`;
  document.body.appendChild(canvas);

  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setPixelRatio(1);
  renderer.setSize(panel.width, panel.height, false);
  renderer.setClearColor(BACKGROUND, 1);

  const pixelPass = createPixelPass(renderer, [0x000000, 0xffffff], {
    snapPalette: false
  });
  pixelPass.resize(panel.width, panel.height, panel.kind === 'room' ? ROOM_ART_PX : ART_PX);

  const scene = new Scene();
  scene.background = new Color(BACKGROUND);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let gltf;
  try {
    gltf = await loader.loadAsync(glb);
  } catch (error) {
    fail(`Could not load ${glb}\n${String(error)}`);
  }
  const root = gltf.scene;
  applyThemeMaterials(root, 'habbo');
  if (panel.kind === 'room') {
    scaleHeadNode(root, ROOM_THEMES.habbo.headScale);
  }

  let meshes = 0;
  root.traverse((object) => {
    if ((object as { isMesh?: boolean }).isMesh) meshes += 1;
  });
  if (meshes === 0) fail(`${glb} has no meshes`);

  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(root);
  if (!Number.isFinite(box.min.x)) fail(`${glb} has an empty bounding box`);

  const head = panel.kind === 'face' ? headObject(root) : null;
  if (panel.kind === 'face' && head === null) {
    fail(`${glb} has no head node to frame`);
  }

  const camera = panelCamera(panel, root, box, head);
  scene.add(root);
  pixelPass.render(scene, camera);

  // Two frames: let the browser present the WebGL frame and cover a late
  // shader compile on the software rasteriser.
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  pixelPass.render(scene, camera);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

async function main(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const glb = params.get('glb') ?? '';
  const variant = params.get('variant') === 'standing' ? 'standing' : 'seated';
  const panelName = params.get('panel') ?? '';
  const panels = panelsFor(variant);

  if (panelName === '') fail('Missing panel query parameter');
  if (panelName === 'index') {
    Object.assign(window, {
      __baselinePanels: panels.map((panel) => ({
        name: panel.name,
        kind: panel.kind,
        width: panel.width,
        height: panel.height
      })),
      __baselineReady: true,
      __baselineError: null
    });
    return;
  }

  if (!/^\/[A-Za-z0-9/_.-]+\.glb$/.test(glb)) fail(`Bad or missing glb: "${glb}"`);
  const panel = panels.find((entry) => entry.name === panelName);
  if (!panel) fail(`Unknown panel "${panelName}"`);

  try {
    await renderPanel(glb, panel);
  } catch (error) {
    fail(`Rendering ${panel.name} failed\n${String(error)}`);
  }

  Object.assign(window, {
    __baselineMeta: { glb, variant, panel: panel.name, width: panel.width, height: panel.height },
    __baselineReady: true,
    __baselineError: null
  });
}

await main();
