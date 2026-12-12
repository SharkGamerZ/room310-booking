/**
 * Dev-only panel renderer for the bottoms and shoes review (round 2026-12-12, stream W15). A copy of
 * hair-audit.ts that adds a `body` view (the whole figure, seated or standing, at a larger art pixel) and
 * frames the standing room crop on the standing figure.
 *
 * The page loads the part library once and publishes `window.__audit(jobs)`. The driver
 * (scripts/characters/render-lower-audit.mjs) calls it per batch of jobs. A job is one assembled
 * look (a neutral seated body plus the part under test) and a list of views; every view is drawn
 * through the app's real pixel pass with the habbo materials and the room head scale, and comes
 * back as a PNG data URL.
 *
 * View kinds: `room` is the app's room crop (same art pixel and zoom as the 1280 x 800 desktop),
 * `close` is a head close-up at a fixed frame (the frame comes from the bare reference head, so a
 * tall hairstyle is not shrunk to fit and two styles can be compared at the same scale).
 */

import {
  Box3,
  BoxGeometry,
  Color,
  Mesh,
  NoToneMapping,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Object3D
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { assembleCharacter } from '../../../src/lib/characters/assemble';
import { createPartLibrary, gltfParser } from '../../../src/lib/characters/loader';
import type { Look } from '../../../src/lib/characters/types';
import { scaleHeadNode } from '../../../src/lib/room3d/avatar';
import { PERSON_BATCH_OPTIONS, batchStaticMeshes } from '../../../src/lib/room3d/batch';
import { artPixelCss, HABBO_ELEVATION, roomZoom } from '../../../src/lib/room3d/camera';
import { applyThemeMaterials } from '../../../src/lib/room3d/materials';
import { createPixelPass } from '../../../src/lib/room3d/pixel-pass';
import { roomSpec } from '../../../src/lib/room3d/spec';
import { ROOM_THEMES } from '../../../src/lib/room3d/theme';

const BASE = '/room3d/habbo/';
const BACKGROUND = 0xf2efe6;
const DISTANCE = 10;
const DEG = Math.PI / 180;
const ROOM_ART_PX = artPixelCss(1);
const CLOSE_ART_PX = 3;
const APP_CANVAS_W = 828;
const APP_CANVAS_H = 580;
const ROOM_W = 138;
const ROOM_H = 180;
const CLOSE_W = 300;
const CLOSE_H = 330;
const ROOM_ELEVATION = (HABBO_ELEVATION * 180) / Math.PI;

interface View {
  name: string;
  kind: 'room' | 'close' | 'body' | 'feet';
  azimuth: number;
  /** Close-ups only: camera elevation, degrees (default the room's). */
  elevation?: number;
  /** Pose of the person; the room people sit, so the default is seated. */
  pose?: 'seated' | 'stand';
  /** Seated only: add the office chair (cushion, back, arm rests) so clipping into it shows. */
  chair?: boolean;
}

interface Job {
  id: string;
  look: Look;
  views: View[];
}

function fail(message: string): never {
  const box = document.createElement('p');
  box.id = 'error';
  box.textContent = message;
  document.body.appendChild(box);
  Object.assign(window, { __sheetError: message, __sheetReady: false });
  throw new Error(message);
}

function makeCamera(
  target: Vector3,
  azimuthDeg: number,
  elevationDeg: number,
  width: number,
  height: number,
  pixelsPerMetre: number
): OrthographicCamera {
  const az = azimuthDeg * DEG;
  const el = elevationDeg * DEG;
  const direction = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
  const aspect = width / height;
  const camera = new OrthographicCamera(-aspect / 2, aspect / 2, 0.5, -0.5, 0.1, 100);
  camera.position.copy(target).addScaledVector(direction, DISTANCE);
  camera.up.set(0, 1, 0);
  camera.lookAt(target);
  camera.zoom = pixelsPerMetre / height;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

function nodeBox(root: Object3D, name: string): Box3 {
  const node = root.getObjectByName(name);
  const box = node ? new Box3().setFromObject(node) : new Box3();
  if (box.isEmpty()) fail(`the reference figure has no ${name}`);
  return box;
}

function createStage() {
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
    draw(object: Object3D, camera: OrthographicCamera, width: number, height: number, artPx: number): string {
      renderer.setSize(width, height, false);
      pixelPass.resize(width, height, artPx);
      const scene = new Scene();
      scene.background = new Color(BACKGROUND);
      scene.add(object);
      pixelPass.render(scene, camera);
      pixelPass.render(scene, camera);
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const context = out.getContext('2d');
      if (!context) return fail('no 2D canvas');
      context.drawImage(glCanvas, 0, 0);
      scene.remove(object);
      return out.toDataURL('image/png');
    }
  };
}

async function main(): Promise<void> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const library = createPartLibrary({ base: BASE, parse: gltfParser(loader) });
  await library.ready();
  const stage = createStage();

  const load = async (look: Look, pose: 'seated' | 'stand') => {
    const person = await assembleCharacter(look, pose === 'seated' ? 'seated' : 'stand', library);
    applyThemeMaterials(person.scene, 'habbo');
    batchStaticMeshes(person.root, PERSON_BATCH_OPTIONS);
    scaleHeadNode(person.root, ROOM_THEMES.habbo.headScale);
    person.scene.updateMatrixWorld(true);
    return person;
  };

  // The frame comes from a bare reference figure, so every style is drawn at the same scale and spot.
  const referenceLook: Look = {
    version: 1,
    id: 'audit-reference',
    name: 'Reference',
    body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: '#e8b592' },
    face: {
      eyes: { style: 'round', color: '#3b2a20' },
      brows: { style: 'straight', color: '#2e201a' },
      mouth: { style: 'smile', color: '#9a4b3c' },
      nose: 'small',
      extras: []
    },
    wear: {
      top: { id: 'tee-crew', colors: { main: '#b9bab4' } },
      bottom: { id: 'pants-plain', colors: { main: '#4d5566' } },
      shoes: { id: 'sneakers-low', colors: { main: '#e3e3db', sole: '#9a9b95' } },
      hair: { id: 'bald' }
    }
  };
  const reference = await load(referenceLook, 'seated');
  const refWhole = new Box3().setFromObject(reference.scene);
  const refCentre = refWhole.getCenter(new Vector3());
  const refHead = nodeBox(reference.scene, 'head');
  const headH = refHead.max.y - refHead.min.y;
  const headC = refHead.getCenter(new Vector3());
  const refSeatH = refWhole.max.y - refWhole.min.y;
  reference.dispose();
  const referenceStand = await load(referenceLook, 'stand');
  const standWhole = new Box3().setFromObject(referenceStand.scene);
  const standCentre = standWhole.getCenter(new Vector3());
  const standH = standWhole.max.y - standWhole.min.y;
  referenceStand.dispose();
  const appZoom = roomZoom(roomSpec(), APP_CANVAS_W, APP_CANVAS_H, HABBO_ELEVATION);
  const roomPpm = APP_CANVAS_H * appZoom;
  const closeSpan = headH * 1.9;

  /** The chair of scripts/room3d/habbo/export.py (chair_red), in the seated person's frame: x to the side,
   * z to the front, y up from the hip plane (48 cm). Boxes are [x0, x1, front0, front1, z0, z1] in cm. */
  const CHAIR_BOXES: [number[], string][] = [
    [[-23, 23, -20, 22, 44, 51], '#8f3e34'],
    [[-19, 19, -16, 18, 40.5, 44], '#262729'],
    [[-21, 21, -29, -22.5, 55, 99], '#8f3e34'],
    [[-24 - 3, -24 + 3, -15, 10, 64, 67], '#2a2b2d'],
    [[24 - 3, 24 + 3, -15, 10, 64, 67], '#2a2b2d'],
    [[-24 - 1.5, -24 + 1.5, -7, -3, 44, 64], '#2a2b2d'],
    [[24 - 1.5, 24 + 1.5, -7, -3, 44, 64], '#2a2b2d']
  ];
  const addChair = (scene: Object3D) => {
    let template: Mesh | null = null;
    scene.traverse((node) => {
      const mesh = node as Mesh;
      if (!template && mesh.isMesh && !Array.isArray(mesh.material)) template = mesh;
    });
    if (!template) return;
    for (const [[x0, x1, f0, f1, z0, z1], colour] of CHAIR_BOXES) {
      const material = (template as Mesh).material as import('three').MeshStandardMaterial;
      const own = material.clone();
      own.color.set(colour);
      const box = new Mesh(new BoxGeometry((x1 - x0) / 100, (z1 - z0) / 100, (f1 - f0) / 100), own);
      box.position.set((x0 + x1) / 200, ((z0 + z1) / 2 - 48) / 100, (f0 + f1) / 200);
      scene.add(box);
    }
  };

  const audit = async (jobs: Job[]) => {
    const result: Record<string, { panels: Record<string, string>; missing: string[]; tris: number }> = {};
    for (const job of jobs) {
      const panels: Record<string, string> = {};
      let missing: string[] = [];
      let tris = 0;
      for (const view of job.views) {
        const person = await load(job.look, view.pose ?? 'seated');
        missing = person.missing;
        tris = person.tris;
        const standing = view.pose === 'stand';
        if (view.chair && !standing) {
          addChair(person.scene);
          person.scene.updateMatrixWorld(true);
        }
        if (view.kind === 'room') {
          const camera = makeCamera(standing ? standCentre : refCentre, view.azimuth, ROOM_ELEVATION, ROOM_W, ROOM_H, roomPpm);
          panels[view.name] = stage.draw(person.scene, camera, ROOM_W, ROOM_H, ROOM_ART_PX);
        } else if (view.kind === 'body') {
          const target = standing ? standCentre : refCentre;
          const span = (standing ? standH : refSeatH) * 1.08;
          const camera = makeCamera(target, view.azimuth, view.elevation ?? ROOM_ELEVATION, CLOSE_W, CLOSE_H, CLOSE_H / span);
          panels[view.name] = stage.draw(person.scene, camera, CLOSE_W, CLOSE_H, CLOSE_ART_PX);
        } else if (view.kind === 'feet') {
          const whole = standing ? standWhole : refWhole;
          const centre = standing ? standCentre : refCentre;
          const target = new Vector3(centre.x, whole.min.y + 0.17, centre.z);
          const camera = makeCamera(target, view.azimuth, view.elevation ?? ROOM_ELEVATION, CLOSE_W, CLOSE_H, CLOSE_H / 0.62);
          panels[view.name] = stage.draw(person.scene, camera, CLOSE_W, CLOSE_H, CLOSE_ART_PX);
        } else {
          const target = new Vector3(headC.x, headC.y + headH * 0.14, headC.z);
          const camera = makeCamera(target, view.azimuth, view.elevation ?? ROOM_ELEVATION, CLOSE_W, CLOSE_H, CLOSE_H / closeSpan);
          panels[view.name] = stage.draw(person.scene, camera, CLOSE_W, CLOSE_H, CLOSE_ART_PX);
        }
        person.dispose();
      }
      result[job.id] = { panels, missing, tris };
    }
    return result;
  };

  Object.assign(window, { __audit: audit, __sheetReady: true, __sheetError: null });
}

await main();
