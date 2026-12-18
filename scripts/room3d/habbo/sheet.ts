/**
 * Dev-only panel renderer for the habbo character sheet.
 *
 * Two modes, both through the app's pixel pass and habbo toon materials on a
 * plain light background:
 *
 * 1. Legacy, `?key=<person>&panel=<name>` (the archived baked glbs in
 *    archive/legacy-people, kept for the baseline tools): one page load draws exactly one crop of a hand-built glb, then
 *    sheet-capture.mjs screenshots the canvas. `panel=index` renders nothing
 *    and only publishes the panel list.
 * 2. Character, no `panel`: `?character=<slug | json>` (an assembled look) or
 *    `?key=<person>` (the same panels from the archived legacy glbs), plus
 *    `layout=sheet` (default: one composed sheet) or `layout=baseline` (the
 *    panel folders of docs/characters/baseline, for pixel-diff). One load draws
 *    everything and publishes `window.__sheetResult` (PNG data URLs); the driver
 *    is scripts/characters/render-sheet.mjs. See the section at the end of this
 *    file.
 *
 * The panel sizes are chosen so the art pixel stays crisp at capture size:
 * every width and height is a multiple of 3 (close-ups) and the room crop a
 * multiple of 2 (the app's art pixel). Captions are not drawn here; the
 * composer pastes them under each captured PNG.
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
import { assembleCharacter } from '../../../src/lib/characters/assemble';
import { createPartLibrary, gltfParser, type PartLibrary } from '../../../src/lib/characters/loader';
import type { CharactersFile, Look, Pose } from '../../../src/lib/characters/types';
import { scaleHeadNode } from '../../../src/lib/room3d/avatar';
import { PERSON_BATCH_OPTIONS, batchStaticMeshes } from '../../../src/lib/room3d/batch';
import { artPixelCss, HABBO_ELEVATION, roomZoom } from '../../../src/lib/room3d/camera';
import { applyThemeMaterials } from '../../../src/lib/room3d/materials';
import { createPixelPass } from '../../../src/lib/room3d/pixel-pass';
import { roomSpec } from '../../../src/lib/room3d/spec';
import { ROOM_THEMES } from '../../../src/lib/room3d/theme';

const BACKGROUND = 0xf2efe6;
/** Close-up art pixel: rows B and C are drawn at a fixed sprite resolution. */
const ART_PX = 3;
/**
 * Row D uses the app's own art pixel at the 1280 x 800 screenshot (DPR 1):
 * two CSS px. It used to reuse the close-up 3 px, which drew the room people
 * 1.5 times coarser than any desktop shows them (29 instead of 44 art pixels
 * per metre), so the sheet undersold how readable they are in the room.
 */
const ROOM_ART_PX = artPixelCss(1);
const DISTANCE = 10;
const DEG = Math.PI / 180;

/**
 * App canvas at the canonical 1280 x 800 desktop screenshot: the 1180 px
 * content column, 280 px sidebar and 24 px gap, with the 24 px map padding
 * and the stage height clamp at 580 px. The short side sets the room zoom.
 */
const APP_CANVAS_W = 828;
const APP_CANVAS_H = 580;

const FACE_W = 402;
const FACE_H = 441;
const BODY_W = 342;
const BODY_H = 600;
/** Crop around the seated model at the 1280 x 800 app's pixels per metre. */
const ROOM_W = 138;
const ROOM_H = 180;
const HEAD_TARGET_PX = 300;

const DISPLAY_NAMES: Record<string, string> = {
  lorenzo: 'Lorenzo',
  matteo: 'Matteo',
  chiara: 'Chiara',
  francesco: 'Francesco',
  vladimiro: 'Vladimiro',
  elia: 'Elia',
  marco: 'Marco',
  andrea: 'Andrea',
  taha: 'Taha',
  desensi: 'De Sensi',
  pontarelli: 'Pontarelli',
  saverio: 'Saverio',
  guest: 'Guest'
};

interface Panel {
  /** URL value and output PNG name. */
  name: string;
  row: 'face' | 'body' | 'room';
  caption: string;
  kind: 'face' | 'body' | 'room';
  /** Camera azimuth around the model, degrees; 0 = front. */
  azimuth: number;
  /** Camera elevation, degrees. */
  elevation: number;
  width: number;
  height: number;
}

function facePanel(
  name: string,
  azimuth: number,
  elevation: number,
  caption: string
): Panel {
  return {
    name,
    row: 'face',
    caption,
    kind: 'face',
    azimuth,
    elevation,
    width: FACE_W,
    height: FACE_H
  };
}

function bodyPanel(name: string, azimuth: number, caption: string): Panel {
  return {
    name,
    row: 'body',
    caption,
    kind: 'body',
    azimuth,
    elevation: 0,
    width: BODY_W,
    height: BODY_H
  };
}

function roomPanel(azimuth: number): Panel {
  return {
    name: `room-${azimuth}`,
    row: 'room',
    caption: `azimuth ${azimuth}°`,
    kind: 'room',
    azimuth,
    elevation: (HABBO_ELEVATION * 180) / Math.PI,
    width: ROOM_W,
    height: ROOM_H
  };
}

/**
 * Row B order comes first: the six eye-level angles, then the two raised
 * views the brief asks for. Row C repeats the six angles over the whole body.
 */
const PANELS: Panel[] = [
  facePanel('face-front', 0, 0, 'front'),
  facePanel('face-front-left', 45, 0, '3/4 front left'),
  facePanel('face-side-left', 90, 0, 'side left'),
  facePanel('face-back-3q', 135, 0, '3/4 back'),
  facePanel('face-back', 180, 0, 'back'),
  facePanel('face-front-right', -45, 0, '3/4 front right'),
  facePanel('face-front-left-30', 45, 30, '3/4 front left · 30° elevation'),
  facePanel('face-front-right-30', -45, 30, '3/4 front right · 30° elevation'),
  bodyPanel('body-front', 0, 'front'),
  bodyPanel('body-front-left', 45, '3/4 front left'),
  bodyPanel('body-side-left', 90, 'side left'),
  bodyPanel('body-back-3q', 135, '3/4 back'),
  bodyPanel('body-back', 180, 'back'),
  bodyPanel('body-front-right', -45, '3/4 front right'),
  roomPanel(45),
  roomPanel(135),
  roomPanel(225),
  roomPanel(315)
];

function displayName(key: string): string {
  if (DISPLAY_NAMES[key]) return DISPLAY_NAMES[key];
  return key.length === 0 ? key : key[0].toUpperCase() + key.slice(1);
}

function fail(message: string): never {
  const box = document.createElement('p');
  box.id = 'error';
  box.textContent = message;
  document.body.appendChild(box);
  Object.assign(window, { __sheetError: message, __sheetReady: false });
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
  const camera = new OrthographicCamera(
    -aspect / 2,
    aspect / 2,
    0.5,
    -0.5,
    0.1,
    100
  );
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

/**
 * True projected extent of every vertex, not the bounding-box corners. A box
 * around a round head overestimates the height at a 30-degree elevation by
 * about a fifth, which made the raised close-ups too small.
 */
function projectedRange(
  object: Object3D,
  camera: OrthographicCamera
): ProjectedRange {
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
    const appZoom = roomZoom(
      roomSpec(),
      APP_CANVAS_W,
      APP_CANVAS_H,
      HABBO_ELEVATION
    );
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
    // First point at the head so the projected extent can be measured on the
    // real camera basis, then solve the scale that puts the head at 300 px.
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

async function renderPanel(key: string, panel: Panel): Promise<void> {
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
  pixelPass.resize(
    panel.width,
    panel.height,
    panel.kind === 'room' ? ROOM_ART_PX : ART_PX
  );

  const scene = new Scene();
  scene.background = new Color(BACKGROUND);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder); // the glbs are meshopt-compressed (scripts/room3d/compress-glb.mjs)
  const url =
    panel.kind === 'room'
      ? `/archive/legacy-people/people/${key}.glb`
      : `/archive/legacy-people/standing/${key}.glb`;
  let gltf;
  try {
    gltf = await loader.loadAsync(url);
  } catch (error) {
    fail(`Could not load ${url}\n${String(error)}`);
  }
  const root = gltf.scene;
  applyThemeMaterials(root, 'habbo');
  // Row D is the app's room view: same runtime head proportions. Rows B and C
  // are the realistic close-ups, so the standing glb stays at scale 1 there.
  if (panel.kind === 'room') {
    scaleHeadNode(root, ROOM_THEMES.habbo.headScale);
  }

  let meshes = 0;
  root.traverse((object) => {
    if ((object as { isMesh?: boolean }).isMesh) meshes += 1;
  });
  if (meshes === 0) fail(`${url} has no meshes`);

  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(root);
  if (!Number.isFinite(box.min.x)) fail(`${url} has an empty bounding box`);

  const head = panel.kind === 'face' ? headObject(root) : null;
  if (panel.kind === 'face' && head === null) {
    fail(`${url} has no head node to frame`);
  }

  const camera = panelCamera(panel, root, box, head);
  scene.add(root);
  pixelPass.render(scene, camera);

  // Let the browser present the WebGL frame before the screenshot is taken;
  // two frames also cover a late shader compile on the software rasteriser.
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  pixelPass.render(scene, camera);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

// ---------------------------------------------------------------------------
// Character mode: one page load draws a whole character (assembled from the
// part library, or a legacy glb person) and publishes PNG data URLs.
// ---------------------------------------------------------------------------

const BASE = '/room3d/habbo/';
/** Standing room crop: the day-mockup size, the same as docs/characters/baseline. */
const STAND_ROOM_W = 172;
const STAND_ROOM_H = 264;

/** What one panel is drawn from: seated or standing (or mug, point), with the room head scale or not. */
interface Loaded {
  object: Object3D;
  tris: number;
  meshes: number;
  missing: string[];
}

interface Source {
  /** `roomHead` applies the habbo runtime head scale (room panels only, like the baseline). */
  load(pose: Pose, roomHead: boolean): Promise<Loaded>;
}

function countMeshes(root: Object3D): { meshes: number; tris: number } {
  let meshes = 0;
  let tris = 0;
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    meshes += 1;
    const geometry = mesh.geometry;
    tris += (geometry.index ?? geometry.getAttribute('position')).count / 3;
  });
  return { meshes, tris: Math.round(tris) };
}

function newLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

/** A hand-built legacy person: seated = people/<key>.glb, any standing pose = standing/<key>.glb. */
function glbSource(key: string): Source {
  const loader = newLoader();
  return {
    async load(pose, roomHead) {
      const url =
        pose === 'seated'
          ? `${BASE}people/${key}.glb`
          : pose === 'stand'
            ? `${BASE}standing/${key}.glb`
            : `${BASE}standing/${key}-${pose}.glb`;
      let gltf;
      try {
        gltf = await loader.loadAsync(url);
      } catch (error) {
        return fail(`Could not load ${url}\n${String(error)}`);
      }
      applyThemeMaterials(gltf.scene, 'habbo');
      if (roomHead) scaleHeadNode(gltf.scene, ROOM_THEMES.habbo.headScale);
      return { object: gltf.scene, ...countMeshes(gltf.scene), missing: [] };
    }
  };
}

/** An assembled look: the same steps as the app (material theme, batching, head scale). */
function lookSource(look: Look, library: PartLibrary): Source {
  return {
    async load(pose, roomHead) {
      const person = await assembleCharacter(look, pose, library);
      applyThemeMaterials(person.scene, 'habbo');
      batchStaticMeshes(person.root, PERSON_BATCH_OPTIONS);
      if (roomHead) scaleHeadNode(person.root, ROOM_THEMES.habbo.headScale);
      return { object: person.scene, ...countMeshes(person.root), tris: person.tris, missing: person.missing };
    }
  };
}

async function pickLook(character: string): Promise<Look> {
  if (character.startsWith('{')) {
    try {
      return JSON.parse(character) as Look;
    } catch {
      return fail('character= is not valid JSON');
    }
  }
  const response = await fetch(`${BASE}characters.json`);
  if (!response.ok) {
    return fail(`character=${character}: ${BASE}characters.json is not built yet; pass the look as JSON`);
  }
  const file = (await response.json()) as CharactersFile;
  return file.characters[character] ?? fail(`character=${character} is not in characters.json`);
}

/** Shared renderer: one WebGL context, resized per panel, read back into 2D canvases. */
interface Stage {
  draw(loaded: Loaded, panel: Panel): HTMLCanvasElement;
  dispose(): void;
}

function createStage(): Stage {
  const glCanvas = document.createElement('canvas');
  glCanvas.width = 8;
  glCanvas.height = 8;
  glCanvas.style.cssText = 'position:absolute;left:-10000px;top:0';
  document.body.appendChild(glCanvas);
  const renderer = new WebGLRenderer({ canvas: glCanvas, antialias: false, alpha: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setPixelRatio(1);
  renderer.setClearColor(BACKGROUND, 1);
  const pixelPass = createPixelPass(renderer, [0x000000, 0xffffff], { snapPalette: false });
  return {
    draw(loaded, panel) {
      renderer.setSize(panel.width, panel.height, false);
      pixelPass.resize(panel.width, panel.height, panel.kind === 'room' ? ROOM_ART_PX : ART_PX);
      const scene = new Scene();
      scene.background = new Color(BACKGROUND);
      loaded.object.updateMatrixWorld(true);
      const box = new Box3().setFromObject(loaded.object);
      if (!Number.isFinite(box.min.x)) fail('the character has an empty bounding box');
      const head = panel.kind === 'face' ? headObject(loaded.object) : null;
      if (panel.kind === 'face' && head === null) fail('the character has no head node to frame');
      const camera = panelCamera(panel, loaded.object, box, head);
      scene.add(loaded.object);
      // Two renders: the second covers a late shader compile on the software rasteriser.
      pixelPass.render(scene, camera);
      pixelPass.render(scene, camera);
      const out = document.createElement('canvas');
      out.width = panel.width;
      out.height = panel.height;
      const context = out.getContext('2d');
      if (!context) return fail('no 2D canvas');
      context.drawImage(glCanvas, 0, 0);
      scene.remove(loaded.object);
      return out;
    },
    dispose() {
      pixelPass.dispose();
      renderer.dispose();
      glCanvas.remove();
    }
  };
}

/** Caches one loaded object per pose and head scale (the head scale multiplies, so never reuse across). */
function cachedSource(source: Source): Source {
  const cache = new Map<string, Promise<Loaded>>();
  return {
    load(pose, roomHead) {
      const id = `${pose}:${roomHead}`;
      let found = cache.get(id);
      if (!found) {
        found = source.load(pose, roomHead);
        cache.set(id, found);
      }
      return found;
    }
  };
}

function plainPanel(
  name: string,
  kind: 'face' | 'body' | 'room',
  azimuth: number,
  elevation: number,
  width: number,
  height: number
): Panel {
  return { name, row: kind, caption: name, kind, azimuth, elevation, width, height };
}

const ROOM_ELEVATION = (HABBO_ELEVATION * 180) / Math.PI;

function roomCrop(azimuth: number, width: number, height: number): Panel {
  return plainPanel(`room-${azimuth}`, 'room', azimuth, ROOM_ELEVATION, width, height);
}

const ROOM_AZIMUTHS = [45, 135, 225, 315];

/** The panel set of docs/characters/baseline for one variant (what pixel-diff compares). */
function baselineSet(variant: 'seated' | 'standing'): Panel[] {
  const w = variant === 'seated' ? ROOM_W : STAND_ROOM_W;
  const h = variant === 'seated' ? ROOM_H : STAND_ROOM_H;
  return [
    plainPanel('face-front', 'face', 0, 0, FACE_W, FACE_H),
    plainPanel('face-front-left', 'face', 45, 0, FACE_W, FACE_H),
    plainPanel('face-side-left', 'face', 90, 0, FACE_W, FACE_H),
    plainPanel('face-back', 'face', 180, 0, FACE_W, FACE_H),
    plainPanel('body-front', 'body', 0, 0, BODY_W, BODY_H),
    plainPanel('body-side-left', 'body', 90, 0, BODY_W, BODY_H),
    plainPanel('body-back', 'body', 180, 0, BODY_W, BODY_H),
    ...ROOM_AZIMUTHS.map((azimuth) => roomCrop(azimuth, w, h))
  ];
}

interface Job {
  /** Key in the result `panels` map and the caption id. */
  id: string;
  pose: Pose;
  panel: Panel;
}

/** The contributor sheet: close-ups and body views standing, room crops seated and standing. */
const SHEET_FACES: [string, number, number, string][] = [
  ['face-front', 0, 0, 'front'],
  ['face-front-left', 45, 0, '3/4 left'],
  ['face-side-left', 90, 0, 'side'],
  ['face-back', 180, 0, 'back'],
  ['face-front-left-30', 45, 30, '3/4 left, 30° up'],
  ['face-front-right-30', -45, 30, '3/4 right, 30° up']
];
const SHEET_BODIES: [string, number, string][] = [
  ['body-front', 0, 'front'],
  ['body-front-left', 45, '3/4 left'],
  ['body-side-left', 90, 'side'],
  ['body-back-3q', 135, '3/4 back'],
  ['body-back', 180, 'back'],
  ['body-front-right', -45, '3/4 right']
];

interface DrawnPanel {
  canvas: HTMLCanvasElement;
  caption: string;
}

const PAPER = '#f7f4ec';
const INK = '#232320';
const MUTED = '#69675f';
const RULE = '#e2ddd0';
const BORDER = '#d6d0c2';
const FONT = 'ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace';
const MARGIN = 48;
const GAP = 24;

function pngOf(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png');
}

interface PoseInfo {
  pose: string;
  tris: number;
  meshes: number;
  missing: string[];
}

function composeSheet(
  look: { id: string; name: string },
  faces: DrawnPanel[],
  bodies: DrawnPanel[],
  rooms: { seated: DrawnPanel[]; standing: DrawnPanel[] },
  info: PoseInfo[]
): HTMLCanvasElement {
  const rowWidth = (items: DrawnPanel[], scale: number): number =>
    items.reduce((sum, item) => sum + item.canvas.width * scale, 0) + GAP * Math.max(0, items.length - 1);
  const ROOM_SCALE = 3;
  const widths = [
    rowWidth(faces, 1),
    rowWidth(bodies, 1),
    rowWidth(rooms.seated, ROOM_SCALE),
    rowWidth(rooms.standing, ROOM_SCALE),
    rowWidth([...rooms.seated, ...rooms.standing], 1)
  ];
  const width = Math.max(...widths) + MARGIN * 2;

  // Pass 1 measures the height, pass 2 draws: both walk the same rows.
  const rows: { title: string; items: DrawnPanel[]; scale: number }[] = [
    { title: 'Close-ups (3 px art pixel)', items: faces, scale: 1 },
    { title: 'Body, standing (3 px art pixel)', items: bodies, scale: 1 },
    { title: 'In the room at the app’s size (2 px art pixel): seated, then standing', items: [...rooms.seated, ...rooms.standing], scale: 1 },
    { title: 'Room view x3, seated', items: rooms.seated, scale: ROOM_SCALE },
    { title: 'Room view x3, standing', items: rooms.standing, scale: ROOM_SCALE }
  ];
  const HEADER = 120;
  const SECTION = 44;
  const CAPTION = 28;
  let height = HEADER;
  for (const row of rows) {
    const tallest = Math.max(...row.items.map((item) => item.canvas.height * row.scale));
    height += SECTION + tallest + CAPTION + GAP;
  }
  height += MARGIN - GAP;

  const sheet = document.createElement('canvas');
  sheet.width = width;
  sheet.height = height;
  const context = sheet.getContext('2d');
  if (!context) return fail('no 2D canvas');
  context.fillStyle = PAPER;
  context.fillRect(0, 0, width, height);
  context.imageSmoothingEnabled = false;
  context.textBaseline = 'top';

  context.fillStyle = INK;
  context.font = `bold 34px ${FONT}`;
  context.fillText(`${look.name}  (${look.id})`, MARGIN, MARGIN - 8);
  context.fillStyle = MUTED;
  context.font = `15px ${FONT}`;
  const summary = info
    .map((entry) => `${entry.pose}: ${entry.tris} tris, ${entry.meshes} meshes`)
    .join('   ');
  context.fillText(summary, MARGIN, MARGIN + 36);
  const missing = [...new Set(info.flatMap((entry) => entry.missing))];
  if (missing.length > 0) {
    context.fillStyle = '#9a2f1f';
    context.fillText(`MISSING PARTS: ${missing.join(', ')}`, MARGIN, MARGIN + 56);
  }

  let y = HEADER;
  for (const row of rows) {
    context.fillStyle = INK;
    context.font = `bold 18px ${FONT}`;
    context.fillText(row.title, MARGIN, y);
    y += SECTION;
    const tallest = Math.max(...row.items.map((item) => item.canvas.height * row.scale));
    let x = MARGIN;
    for (const item of row.items) {
      const w = item.canvas.width * row.scale;
      const h = item.canvas.height * row.scale;
      context.drawImage(item.canvas, x, y, w, h);
      context.strokeStyle = BORDER;
      context.lineWidth = 2;
      context.strokeRect(x - 1, y - 1, w + 2, h + 2);
      context.fillStyle = MUTED;
      context.font = `14px ${FONT}`;
      context.textAlign = 'center';
      context.fillText(item.caption, x + w / 2, y + tallest + 8);
      context.textAlign = 'left';
      x += w + GAP;
    }
    y += tallest + CAPTION + GAP;
    if (row !== rows[rows.length - 1]) {
      context.strokeStyle = RULE;
      context.beginPath();
      context.moveTo(MARGIN, y - GAP / 2);
      context.lineTo(width - MARGIN, y - GAP / 2);
      context.stroke();
    }
  }
  return sheet;
}

async function characterMain(params: URLSearchParams): Promise<void> {
  const layout = params.get('layout') ?? 'sheet';
  if (layout !== 'sheet' && layout !== 'baseline') fail(`Unknown layout "${layout}"`);
  const character = params.get('character');
  const key = params.get('key');

  let id: string;
  let name: string;
  let source: Source;
  if (character) {
    const look = await pickLook(character);
    id = look.id;
    name = look.name ?? look.id;
    const loader = newLoader();
    const library = createPartLibrary({ base: BASE, parse: gltfParser(loader) });
    await library.ready();
    source = lookSource(look, library);
  } else if (key && /^[a-z0-9-]+$/.test(key)) {
    id = key;
    name = displayName(key);
    source = glbSource(key);
  } else {
    return fail('Missing or bad character= (a slug or a JSON look) or key= (a legacy person)');
  }
  const cached = cachedSource(source);

  const stage = createStage();
  const panels: Record<string, string> = {};
  const info: PoseInfo[] = [];
  const noted = new Set<string>();
  const note = (pose: Pose, loaded: Loaded): void => {
    if (noted.has(pose)) return;
    noted.add(pose);
    info.push({ pose, tris: loaded.tris, meshes: loaded.meshes, missing: loaded.missing });
  };

  const drawJob = async (job: Job): Promise<HTMLCanvasElement> => {
    const loaded = await cached.load(job.pose, job.panel.kind === 'room');
    note(job.pose, loaded);
    return stage.draw(loaded, job.panel);
  };

  let composite: string | null = null;
  try {
    if (layout === 'baseline') {
      // variants=seated,standing (default); mug and point are standing poses with their own folders.
      const variants = (params.get('variants') ?? 'seated,standing').split(',');
      for (const variant of variants) {
        const pose: Pose = variant === 'seated' ? 'seated' : variant === 'mug' ? 'mug' : variant === 'point' ? 'point' : 'stand';
        const folder = variant === 'seated' ? 'seated' : variant === 'standing' ? 'standing' : `standing-${variant}`;
        if (!['seated', 'standing', 'mug', 'point'].includes(variant)) fail(`Unknown variant "${variant}"`);
        for (const panel of baselineSet(variant === 'seated' ? 'seated' : 'standing')) {
          panels[`${folder}/${panel.name}`] = pngOf(await drawJob({ id: panel.name, pose, panel }));
        }
      }
    } else {
      const faces: DrawnPanel[] = [];
      for (const [panelName, azimuth, elevation, caption] of SHEET_FACES) {
        const canvas = await drawJob({
          id: panelName,
          pose: 'stand',
          panel: plainPanel(panelName, 'face', azimuth, elevation, FACE_W, FACE_H)
        });
        panels[panelName] = pngOf(canvas);
        faces.push({ canvas, caption });
      }
      const bodies: DrawnPanel[] = [];
      for (const [panelName, azimuth, caption] of SHEET_BODIES) {
        const canvas = await drawJob({
          id: panelName,
          pose: 'stand',
          panel: plainPanel(panelName, 'body', azimuth, 0, BODY_W, BODY_H)
        });
        panels[panelName] = pngOf(canvas);
        bodies.push({ canvas, caption });
      }
      const rooms = { seated: [] as DrawnPanel[], standing: [] as DrawnPanel[] };
      for (const azimuth of ROOM_AZIMUTHS) {
        const seated = await drawJob({ id: `seated-room-${azimuth}`, pose: 'seated', panel: roomCrop(azimuth, ROOM_W, ROOM_H) });
        panels[`seated-room-${azimuth}`] = pngOf(seated);
        rooms.seated.push({ canvas: seated, caption: `seated ${azimuth}°` });
        const standing = await drawJob({ id: `standing-room-${azimuth}`, pose: 'stand', panel: roomCrop(azimuth, STAND_ROOM_W, STAND_ROOM_H) });
        panels[`standing-room-${azimuth}`] = pngOf(standing);
        rooms.standing.push({ canvas: standing, caption: `standing ${azimuth}°` });
      }
      info.sort((a, b) => (a.pose === 'seated' ? -1 : b.pose === 'seated' ? 1 : 0));
      composite = pngOf(composeSheet({ id, name }, faces, bodies, rooms, info));
    }
  } catch (error) {
    // fail() already published its message; anything else gets one here.
    if (!(window as { __sheetError?: unknown }).__sheetError) fail(`Rendering failed\n${String(error)}`);
    throw error;
  } finally {
    stage.dispose();
  }

  if (composite) {
    // For a person opening the page by hand; the driver reads __sheetResult instead.
    const image = document.createElement('img');
    image.id = 'sheet';
    image.src = composite;
    document.body.style.overflow = 'auto';
    document.body.appendChild(image);
  }
  const missing = [...new Set(info.flatMap((entry) => entry.missing))];
  Object.assign(window, {
    __sheetResult: { id, name, layout, composite, panels, info, missing },
    __sheetReady: true,
    __sheetError: null
  });
}

async function main(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('panel')) {
    await characterMain(params);
    return;
  }
  const key = params.get('key') ?? '';
  const panelName = params.get('panel') ?? '';
  if (!/^[a-z0-9-]+$/.test(key)) fail(`Bad or missing key: "${key}"`);
  if (panelName === '') fail('Missing panel query parameter');

  const name = displayName(key);
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const date = `${now.getFullYear()}-${month}-${day}`;
  const base = {
    key,
    name,
    date
  };

  if (panelName === 'index') {
    Object.assign(window, {
      __sheetMeta: base,
      __sheetPanels: PANELS.map((panel) => ({
        name: panel.name,
        row: panel.row,
        caption: panel.caption,
        width: panel.width,
        height: panel.height
      })),
      __sheetReady: true,
      __sheetError: null
    });
    return;
  }

  const panel = PANELS.find((entry) => entry.name === panelName);
  if (!panel) fail(`Unknown panel "${panelName}"`);

  try {
    await renderPanel(key, panel);
  } catch (error) {
    fail(`Rendering ${panel.name} failed\n${String(error)}`);
  }

  const meta = {
    ...base,
    panel: panel.name,
    row: panel.row,
    caption: panel.caption,
    width: panel.width,
    height: panel.height
  };
  Object.assign(window, {
    __sheetMeta: meta,
    __sheetReady: true,
    __sheetError: null
  });
}

await main();
