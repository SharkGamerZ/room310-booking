/**
 * Dev-only lineup of every named person, seated, through the app's pixel pass.
 *
 * Loaded by lineup.html. For each scale and azimuth the page renders one strip
 * with all people side by side along the camera's right axis, so they share
 * one art-pixel grid exactly like neighbours in the room do. Each strip is
 * returned as a PNG data URL; lineup-capture.mjs saves them and
 * lineup_compose.py adds the photo crops and the enlargements.
 *
 * The scales mirror the real app (src/lib/room3d/renderer.ts): an art pixel
 * is always two device pixels (artPixelCss), and the room zoom comes from
 * roomZoom() for the canvas size. "coarse" is the character sheet's row D
 * setting (three-pixel art pixels at the desktop zoom), which is about what a
 * DPR 1 phone shows.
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
import { scaleHeadNode } from '../../../src/lib/room3d/avatar';
import { HABBO_ELEVATION, roomZoom } from '../../../src/lib/room3d/camera';
import { applyThemeMaterials } from '../../../src/lib/room3d/materials';
import { createPixelPass } from '../../../src/lib/room3d/pixel-pass';
import { roomSpec } from '../../../src/lib/room3d/spec';
import { ROOM_THEMES } from '../../../src/lib/room3d/theme';

/** Light floor tone of the habbo room, so contrast matches the app. */
const BACKGROUND = 0xddcfb0;
const DEG = Math.PI / 180;
const DISTANCE = 10;
/** Slot width per person along the camera's right axis, metres. */
const SLOT_M = 1.0;
/** Height of the upper-body band captured, metres. */
const BAND_M = 1.2;
/** Air above the tallest head, metres. */
const TOP_AIR_M = 0.06;

export const LINEUP_PEOPLE: [string, string][] = [
  ['lorenzo', 'Lorenzo'],
  ['matteo', 'Matteo'],
  ['chiara', 'Chiara'],
  ['francesco', 'Francesco'],
  ['vladimiro', 'Vladimiro'],
  ['elia', 'Elia'],
  ['marco', 'Marco'],
  ['andrea', 'Andrea'],
  ['taha', 'Taha'],
  ['desensi', 'De Sensi'],
  ['pontarelli', 'Pontarelli'],
  ['saverio', 'Saverio']
];

interface Scale {
  name: string;
  caption: string;
  /** Device pixels per metre at the app's default zoom. */
  pixelsPerMetre: number;
  /** Device pixels per art pixel. */
  artPx: number;
  /** Nearest-neighbour enlargement in the composed sheet. */
  enlarge: number;
}

function appPixelsPerMetre(cssW: number, cssH: number, dpr: number): number {
  return cssH * roomZoom(roomSpec(), cssW, cssH, HABBO_ELEVATION) * dpr;
}

const DESKTOP = appPixelsPerMetre(828, 580, 1);
const PHONE = appPixelsPerMetre(390, 339, 3);

const SCALES: Scale[] = [
  {
    name: 'desktop',
    caption: `desktop 1280x800 @1x · ${(DESKTOP / 2).toFixed(0)} art px/m`,
    pixelsPerMetre: DESKTOP,
    artPx: 2,
    enlarge: 4
  },
  {
    name: 'coarse',
    caption: `sheet row D / phone @1x · ${(DESKTOP / 3).toFixed(0)} art px/m`,
    pixelsPerMetre: DESKTOP,
    artPx: 3,
    enlarge: 4
  },
  {
    name: 'phone',
    caption: `phone 390x844 @3x (device px) · ${(PHONE / 2).toFixed(0)} art px/m`,
    pixelsPerMetre: PHONE,
    artPx: 2,
    enlarge: 2
  }
];

const AZIMUTHS = [45, 315];

/** The app's avatar grid refinement; ?avatarScale=1 reproduces the old single grid. */
const AVATAR_SCALE = Number(
  new URLSearchParams(location.search).get('avatarScale') ?? ROOM_THEMES.habbo.avatarScale
);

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
  width: number,
  height: number,
  pixelsPerMetre: number
): OrthographicCamera {
  const aspect = width / height;
  const camera = new OrthographicCamera(-aspect / 2, aspect / 2, 0.5, -0.5, 0.1, 100);
  camera.position
    .copy(target)
    .addScaledVector(cameraDirection(azimuthDeg, (HABBO_ELEVATION * 180) / Math.PI), DISTANCE);
  camera.up.set(0, 1, 0);
  camera.lookAt(target);
  camera.zoom = pixelsPerMetre / height;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

function maxProjectedUp(object: Object3D, up: Vector3): number {
  const point = new Vector3();
  let max = -Infinity;
  object.updateMatrixWorld(true);
  object.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    const position = mesh.geometry.getAttribute('position');
    if (!position) return;
    for (let i = 0; i < position.count; i += 1) {
      point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      max = Math.max(max, up.dot(point));
    }
  });
  return max;
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder); // the glbs are meshopt-compressed (scripts/room3d/compress-glb.mjs)
const cache = new Map<string, Promise<Object3D>>();

function load(key: string): Promise<Object3D> {
  let entry = cache.get(key);
  if (!entry) {
    entry = loader.loadAsync(`/archive/legacy-people/people/${key}.glb`).then((g) => g.scene);
    cache.set(key, entry);
  }
  return entry;
}

interface Strip {
  scale: string;
  caption: string;
  azimuth: number;
  enlarge: number;
  width: number;
  height: number;
  slotPx: number;
  /** Centre x of each person's slot, canvas pixels. */
  centres: number[];
  png: string;
}

async function renderStrip(scale: Scale, azimuth: number): Promise<Strip> {
  const n = LINEUP_PEOPLE.length;
  const artW = Math.round((n * SLOT_M * scale.pixelsPerMetre) / scale.artPx);
  const artH = Math.round((BAND_M * scale.pixelsPerMetre) / scale.artPx);
  const width = artW * scale.artPx;
  const height = artH * scale.artPx;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    preserveDrawingBuffer: true
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.setClearColor(BACKGROUND, 1);
  const pixelPass = createPixelPass(renderer, [0x000000, 0xffffff], {
    snapPalette: false,
    avatarScale: AVATAR_SCALE
  });
  pixelPass.resize(width, height, scale.artPx);

  const scene = new Scene();
  scene.background = new Color(BACKGROUND);

  // Probe camera at the origin for the basis; the basis does not depend on
  // the target, only on the direction.
  const probe = makeCamera(new Vector3(), azimuth, width, height, scale.pixelsPerMetre);
  const right = new Vector3().setFromMatrixColumn(probe.matrixWorld, 0).normalize();
  const up = new Vector3().setFromMatrixColumn(probe.matrixWorld, 1).normalize();

  let top = -Infinity;
  for (let i = 0; i < n; i += 1) {
    const [key] = LINEUP_PEOPLE[i];
    const root = (await load(key)).clone(true);
    applyThemeMaterials(root, 'habbo');
    scaleHeadNode(root, ROOM_THEMES.habbo.headScale);
    root.updateMatrixWorld(true);
    // Centre the model's footprint on its slot.
    const box = new Box3().setFromObject(root);
    const centre = box.getCenter(new Vector3());
    const t = (i - (n - 1) / 2) * SLOT_M;
    root.position.x += t * right.x - centre.x;
    root.position.z += t * right.z - centre.z;
    scene.add(root);
    const head = root.getObjectByName('head') ?? root;
    top = Math.max(top, maxProjectedUp(head, up));
  }

  const bandCentre = top + TOP_AIR_M - BAND_M / 2;
  const camera = makeCamera(
    up.clone().multiplyScalar(bandCentre),
    azimuth,
    width,
    height,
    scale.pixelsPerMetre
  );
  pixelPass.render(scene, camera);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  pixelPass.render(scene, camera);
  const png = canvas.toDataURL('image/png');

  const slotPx = SLOT_M * scale.pixelsPerMetre;
  const centres = LINEUP_PEOPLE.map((_, i) => width / 2 + (i - (n - 1) / 2) * slotPx);
  pixelPass.dispose();
  renderer.dispose();
  renderer.forceContextLoss();

  return {
    scale: scale.name,
    caption: scale.caption,
    azimuth,
    enlarge: scale.enlarge,
    width,
    height,
    slotPx,
    centres,
    png
  };
}

async function main(): Promise<void> {
  const strips: Strip[] = [];
  try {
    for (const scale of SCALES) {
      for (const azimuth of AZIMUTHS) {
        strips.push(await renderStrip(scale, azimuth));
      }
    }
  } catch (error) {
    Object.assign(window, { __lineupError: String(error) });
    throw error;
  }
  Object.assign(window, {
    __lineup: { people: LINEUP_PEOPLE, strips },
    __lineupReady: true
  });
}

await main();
