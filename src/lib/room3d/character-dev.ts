/**
 * Dev-only character viewer for `room3d-character.html`.
 *
 * Assembles a character from the part library (src/lib/characters/assemble.ts) and draws it
 * through the app's real habbo pixel pass and toon materials, seated and standing, from four
 * azimuths. Not an input of `vite build`; nothing in the app imports it.
 *
 * Query parameters:
 *   character=<slug>   a default look of public/room3d/habbo/characters.json (once it exists)
 *   look=<json>        an inline look (URL-encoded JSON), wins over `character`
 *   (neither)          the three demo parts on the standard head
 *   az=45,135,...      camera azimuths in degrees (default 45,135,225,315, the room views)
 *   px=<n>             art pixel in CSS px (default 3; the room uses 2)
 *   poses=seated,stand which rows to draw (default both; also mug, point)
 *   head=<n>           extra head scale (default 1.3 like the habbo room; 1 for none)
 *   tile=<w>x<h>      tile size (default 240x420, multiples of the art pixel)
 */

import {
  Box3,
  Color,
  NoToneMapping,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { assembleCharacter } from '../characters/assemble';
import { createPartLibrary, gltfParser } from '../characters/loader';
import { POSES, type CharactersFile, type Look, type Pose } from '../characters/types';
import { scaleHeadNode } from './avatar';
import { PERSON_BATCH_OPTIONS, batchStaticMeshes } from './batch';
import { HABBO_ELEVATION } from './camera';
import { applyThemeMaterials } from './materials';
import { createPixelPass } from './pixel-pass';
import { ROOM_THEMES } from './theme';

declare global {
  interface Window {
    __charReady?: boolean;
    __charError?: string;
    __charInfo?: unknown;
  }
}

const BACKGROUND = 0xf2efe6;
const DISTANCE = 10;
const DEG = Math.PI / 180;
const BASE = '/room3d/habbo/';

const params = new URLSearchParams(window.location.search);

/** The reference demo: only the three parts T2 ships. */
const DEMO_LOOK: Look = {
  version: 1,
  id: 'demo',
  name: 'Demo',
  body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: '#e8b592' },
  face: {
    eyes: { style: 'round', color: '#2c201b' },
    brows: { style: 'straight', color: '#3a2a23' },
    mouth: { style: 'smile', color: '#9a4b3c' },
    nose: 'small'
  },
  wear: {
    hair: { id: 'short-crop', colors: { main: '#3a2a23', fade: '#8e684e' } },
    top: { id: 'tee-crew', colors: { main: '#8e8f91' } },
    shoes: { id: 'sneakers-low' }
  }
};

function fail(message: string): never {
  const box = document.createElement('p');
  box.id = 'error';
  box.textContent = message;
  document.body.appendChild(box);
  window.__charError = message;
  window.__charReady = false;
  throw new Error(message);
}

async function pickLook(): Promise<Look> {
  const inline = params.get('look');
  if (inline) {
    try {
      return JSON.parse(inline) as Look;
    } catch {
      return fail('look= is not valid JSON');
    }
  }
  const slug = params.get('character');
  if (slug) {
    const response = await fetch(`${BASE}characters.json`);
    if (!response.ok) {
      return fail(`character=${slug}: ${BASE}characters.json is not built yet`);
    }
    const file = (await response.json()) as CharactersFile;
    const found = file.characters[slug];
    return found ?? fail(`character=${slug} is not in characters.json`);
  }
  return DEMO_LOOK;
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
  const az = azimuthDeg * DEG;
  const el = elevationDeg * DEG;
  camera.position
    .copy(target)
    .addScaledVector(new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize(), DISTANCE);
  camera.up.set(0, 1, 0);
  camera.lookAt(target);
  camera.zoom = pixelsPerMetre / height;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

async function main(): Promise<void> {
  const artPx = Math.max(1, Number(params.get('px') ?? 3));
  const azimuths = (params.get('az') ?? '45,135,225,315').split(',').map(Number);
  const poses = (params.get('poses') ?? 'seated,stand').split(',').filter((pose): pose is Pose => POSES.includes(pose as Pose));
  const headScale = Number(params.get('head') ?? ROOM_THEMES.habbo.headScale);
  const [tileW, tileH] = (params.get('tile') ?? '240x420').split('x').map(Number);
  if (azimuths.some((value) => !Number.isFinite(value)) || poses.length === 0) {
    fail('bad az= or poses=');
  }

  const look = await pickLook();
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const library = createPartLibrary({ base: BASE, parse: gltfParser(loader) });
  await library.ready();

  const output = document.createElement('canvas');
  output.width = tileW * azimuths.length;
  output.height = tileH * poses.length;
  output.id = 'sheet';
  document.body.appendChild(output);
  const context = output.getContext('2d');
  if (!context) {
    fail('no 2D canvas');
  }

  const glCanvas = document.createElement('canvas');
  glCanvas.width = tileW;
  glCanvas.height = tileH;
  glCanvas.style.cssText = 'position:absolute;left:-10000px;top:0';
  document.body.appendChild(glCanvas);
  const renderer = new WebGLRenderer({ canvas: glCanvas, antialias: false, alpha: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setPixelRatio(1);
  renderer.setSize(tileW, tileH, false);
  renderer.setClearColor(BACKGROUND, 1);
  const pixelPass = createPixelPass(renderer, [0x000000, 0xffffff], { snapPalette: false });
  pixelPass.resize(tileW, tileH, artPx);

  const info: { pose: string; tris: number; meshes: number; missing: string[] }[] = [];
  const pixelsPerMetre = tileH / 2.0;
  for (const [row, pose] of poses.entries()) {
    const person = await assembleCharacter(look, pose, library);
    applyThemeMaterials(person.scene, 'habbo');
    batchStaticMeshes(person.root, PERSON_BATCH_OPTIONS);
    scaleHeadNode(person.root, headScale);
    let meshes = 0;
    person.root.traverse((object) => {
      if ((object as { isMesh?: boolean }).isMesh) meshes += 1;
    });
    info.push({ pose, tris: person.tris, meshes, missing: person.missing });

    const scene = new Scene();
    scene.background = new Color(BACKGROUND);
    scene.add(person.scene);
    person.scene.updateMatrixWorld(true);
    const box = new Box3().setFromObject(person.root);
    const centre = box.getCenter(new Vector3());
    for (const [column, azimuth] of azimuths.entries()) {
      const camera = makeCamera(centre, azimuth, (HABBO_ELEVATION * 180) / Math.PI, tileW, tileH, pixelsPerMetre);
      pixelPass.render(scene, camera);
      pixelPass.render(scene, camera);
      context.drawImage(glCanvas, column * tileW, row * tileH);
    }
    scene.remove(person.scene);
    person.dispose();
  }
  pixelPass.dispose();
  renderer.dispose();

  const caption = document.createElement('pre');
  caption.textContent = `${look.id}  ${JSON.stringify(info)}`;
  document.body.appendChild(caption);
  window.__charInfo = info;
  window.__charReady = true;
}

main().catch((error: unknown) => {
  if (window.__charError === undefined) {
    fail(String(error));
  }
});
