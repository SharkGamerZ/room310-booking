/**
 * Dev-only lineup of the diorama people for `room3d-lineup.html`.
 *
 * Every named person plus the guest sits on a toy stool behind a white desk
 * slab, in two rows, seen from the front three-quarter side with the same
 * orthographic camera, light rig and post chain as the room view. Not an
 * input of `vite build`; nothing in the app imports it.
 *
 * Query parameters:
 *   keys=a,b,c   only these people (default all), one row
 *   quality=<tier>  high, medium or low
 *   az=<deg>     camera azimuth around the group (default 24)
 *   el=<deg>     camera elevation (default 22)
 */

import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  OrthographicCamera,
  Scene,
  NoToneMapping,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { AVATAR_KEYS } from './avatar';
import { parseQuality, pickInitialTier } from './quality';
import { createDioramaPost } from './diorama-post';
import { applyThemeMaterials } from './materials';
import { createDioramaLights, toonRamp } from './toon';

declare global {
  interface Window {
    __ready?: boolean;
    __error?: string;
  }
}

const params = new URLSearchParams(window.location.search);
const DEG = Math.PI / 180;
const DESK_TOP = 0.75;
const SEAT = 0.48;
const SLOT = 1.0;

const wanted = params.get('keys')?.split(',').filter(Boolean);
const keys = (wanted ?? AVATAR_KEYS.filter((key) => key !== 'guest')) as string[];

async function main(): Promise<void> {
  const canvas = document.getElementById('room');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('missing #room canvas');
  }
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const scene = new Scene();
  scene.background = new Color(0xc8cac4);
  createDioramaLights(scene);

  const stool = new CylinderGeometry(0.22, 0.2, 0.05, 24);
  const stem = new CylinderGeometry(0.03, 0.03, 0.4, 10);
  const slab = new BoxGeometry(1.0, 0.04, 0.55);
  const redMat = new MeshToonMaterial({ color: 0xd6513f, gradientMap: toonRamp() });
  const greyMat = new MeshToonMaterial({ color: 0x4a4d54, gradientMap: toonRamp() });
  const deskMat = new MeshToonMaterial({ color: 0xd9d6cd, gradientMap: toonRamp() });
  const shadowMat = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.12 });
  const shadowGeo = new CylinderGeometry(0.5, 0.5, 0.002, 28);

  const perRow = keys.length;
  const rows = Math.ceil(keys.length / perRow);
  const centre = new Vector3();
  const group = new Group();
  scene.add(group);

  for (let index = 0; index < keys.length; index += 1) {
    const row = Math.floor(index / perRow);
    const inRow = keys.slice(row * perRow, (row + 1) * perRow).length;
    const col = index - row * perRow;
    const x = (col - (inRow - 1) / 2) * SLOT;
    const z = row * 1.5;
    const gltf = await loader.loadAsync(`/room3d/diorama/people/${keys[index]}.glb`);
    const body = cloneSkeleton(gltf.scene);
    applyThemeMaterials(body, 'diorama');
    body.position.set(x, SEAT, z);
    group.add(body);

    const seat = new Mesh(stool, redMat);
    seat.position.set(x, SEAT - 0.03, z);
    const post = new Mesh(stem, greyMat);
    post.position.set(x, SEAT - 0.26, z);
    const desk = new Mesh(slab, deskMat);
    desk.position.set(x, DESK_TOP - 0.02, z + 0.58);
    const shade = new Mesh(shadowGeo, shadowMat);
    shade.position.set(x, 0.002, z + 0.1);
    group.add(seat, post, desk, shade);
  }
  centre.set(0, 0.62, ((rows - 1) * 1.5) / 2);

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  const requested = parseQuality(params.get('quality'));
  const quality =
    requested === 'auto'
      ? pickInitialTier({ width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio })
      : requested;
  const post = createDioramaPost(renderer, { quality });
  const az = Number(params.get('az') ?? '24') * DEG;
  const el = Number(params.get('el') ?? '22') * DEG;
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const width = window.innerWidth;
  const height = window.innerHeight;
  const spanX = (Math.min(keys.length, perRow) - 1) * SLOT + 1.5;
  const spanY = 1.6 + (rows - 1) * 1.1;
  const zoom = Math.min(width / spanX, height / spanY);
  camera.left = -width / 2;
  camera.right = width / 2;
  camera.top = height / 2;
  camera.bottom = -height / 2;
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
  camera.position
    .copy(centre)
    .add(new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(20));
  camera.lookAt(centre);
  camera.updateMatrixWorld(true);

  post.resize(width, height, window.devicePixelRatio || 1);
  post.render(scene, camera);
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  post.render(scene, camera);
  window.__ready = true;
}

main().catch((error: unknown) => {
  window.__error = String(error instanceof Error && error.stack ? error.stack : error);
  console.error(error);
});
