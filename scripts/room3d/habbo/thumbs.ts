/**
 * Dev-only thumbnail renderer for the habbo part library (task E3).
 *
 * `?ids=a,b,c` (default: every non-deprecated part of the index) draws one square
 * picture per part: the part on a neutral figure (plain tee, plain trousers,
 * sneakers, a short dark haircut where the part sits on a head), framed so the part
 * is the subject, through the app's pixel pass and habbo toon materials on a flat
 * background. One page load draws everything and publishes `window.__thumbResult`
 * (PNG data URLs, no screenshots). The driver is scripts/characters/render-thumbs.mjs,
 * which keys out the background, packs the atlas and writes thumbs.png / thumbs.json.
 *
 * Nothing here depends on the date or the order of the ids: the same part always draws
 * the same pixels, so a rerun of one category leaves every other thumbnail untouched.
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
  type Object3D
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { assembleCharacter } from '../../../src/lib/characters/assemble';
import { createPartLibrary, gltfParser } from '../../../src/lib/characters/loader';
import type { Look, SlimIndex, SlimPart, Slot } from '../../../src/lib/characters/types';
import { scaleHeadNode } from '../../../src/lib/room3d/avatar';
import { PERSON_BATCH_OPTIONS, batchStaticMeshes } from '../../../src/lib/room3d/batch';
import { applyThemeMaterials } from '../../../src/lib/room3d/materials';
import { createPixelPass } from '../../../src/lib/room3d/pixel-pass';
import { ROOM_THEMES } from '../../../src/lib/room3d/theme';

const BASE = '/room3d/habbo/';
/** Flat background; the driver keys out exactly the colour found in the corner of every picture. */
const BACKGROUND = 0xf2efe6;
const DISTANCE = 10;
const DEG = Math.PI / 180;

const params = new URLSearchParams(window.location.search);
/** Picture size in pixels (square) and the art pixel (a thumbnail is a sprite, not a screenshot). */
const SIZE = Number(params.get('size') ?? 128);
const ART_PX = Number(params.get('art') ?? 2);

function fail(message: string): never {
  const box = document.createElement('p');
  box.id = 'error';
  box.textContent = message;
  document.body.appendChild(box);
  Object.assign(window, { __sheetError: message, __sheetReady: false });
  throw new Error(message);
}

// ---------------------------------------------------------------- the neutral figure

const NEUTRAL = {
  skin: '#e8b592',
  tee: { id: 'tee-crew', colors: { main: '#b9bab4' } },
  trousers: { id: 'pants-plain', colors: { main: '#4d5566' } },
  shoes: { id: 'sneakers-low', colors: { main: '#e3e3db', sole: '#9a9b95' } },
  hair: { id: 'short-dark', colors: { main: '#3a2a22' } }
} as const;

function neutralLook(index: SlimIndex, part: SlimPart | null): Look {
  const wear: Look['wear'] = {};
  const has = (id: string): boolean => Object.prototype.hasOwnProperty.call(index.parts, id);
  if (has(NEUTRAL.tee.id)) wear.top = { ...NEUTRAL.tee };
  if (has(NEUTRAL.trousers.id)) wear.bottom = { ...NEUTRAL.trousers };
  if (has(NEUTRAL.shoes.id)) wear.shoes = { ...NEUTRAL.shoes };
  // Hair is the backdrop of everything on the head except hair and the bare head shapes themselves.
  const onHead = ['beard', 'moustache', 'hat', 'headband', 'eyewear', 'earring', 'piercing'];
  if (part && onHead.includes(part.category) && has(NEUTRAL.hair.id)) wear.hair = { ...NEUTRAL.hair };

  const look: Look = {
    version: 1,
    id: part ? `thumb-${part.id}` : 'thumb-neutral',
    name: 'Thumbnail',
    body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: NEUTRAL.skin },
    face: {
      eyes: { style: 'round', color: '#3b2a20' },
      brows: { style: 'straight', color: '#2e201a' },
      mouth: { style: 'smile', color: '#9a4b3c' },
      nose: 'small',
      extras: []
    },
    wear
  };
  if (!part) return look;

  if (part.category === 'head') {
    look.body.head = part.id as Look['body']['head'];
  } else if (part.category === 'tattoo') {
    look.tattoos = [{ id: part.id, side: 'left', color: '#2b2f4a' }];
  } else {
    const slot: Slot | undefined = part.slots[0];
    if (!slot) fail(`${part.id} has no slot to wear it in`);
    // The part replaces what the neutral figure wears in its slots (a dress takes the trousers too).
    delete wear[slot];
    for (const taken of part.occupies ?? []) delete wear[taken];
    wear[slot] = { id: part.id };
  }
  return look;
}

// ---------------------------------------------------------------- framing

type FrameKind = 'head' | 'torso' | 'waist' | 'chest' | 'neck' | 'legs' | 'feet' | 'back' | 'arm';

const FRAME_OF: Record<string, FrameKind> = {
  hair: 'head',
  beard: 'head',
  moustache: 'head',
  hat: 'head',
  headband: 'head',
  eyewear: 'head',
  earring: 'head',
  piercing: 'head',
  head: 'head',
  top: 'torso',
  outer: 'torso',
  belt: 'waist',
  pin: 'chest',
  neck: 'neck',
  bottom: 'legs',
  shoes: 'feet',
  bag: 'back',
  wrist: 'arm',
  tattoo: 'arm'
};

interface Measures {
  /** Whole figure, metres. */
  bottom: number;
  top: number;
  centreX: number;
  centreZ: number;
  head: Box3;
  torso: Box3;
  legs: Box3;
  armL: Box3;
  armR: Box3;
}

function boxOf(root: Object3D, name: string): Box3 {
  const node = root.getObjectByName(name);
  const box = node ? new Box3().setFromObject(node) : new Box3();
  if (box.isEmpty()) fail(`the neutral figure has no ${name} to frame`);
  return box;
}

function measure(root: Object3D): Measures {
  root.updateMatrixWorld(true);
  const whole = new Box3().setFromObject(root);
  const centre = whole.getCenter(new Vector3());
  return {
    bottom: whole.min.y,
    top: whole.max.y,
    centreX: centre.x,
    centreZ: centre.z,
    head: boxOf(root, 'head'),
    torso: boxOf(root, 'torso'),
    legs: boxOf(root, 'legs'),
    armL: boxOf(root, 'arm-l'),
    armR: boxOf(root, 'arm-r')
  };
}

interface Frame {
  azimuth: number;
  elevation: number;
  /** World point at the picture centre and the height of the picture in metres. */
  target: Vector3;
  span: number;
}

/**
 * One frame per category, from the neutral figure's own measures so a taller or
 * smaller figure would frame the same way. Tuned by looking at the pictures.
 */
function frameFor(kind: FrameKind, part: SlimPart, m: Measures): Frame {
  // Landmarks of the neutral figure (its head is drawn at the room's head scale, so fractions of the
  // whole height would put the camera on the face): the rig nodes' own boxes.
  const at = (y: number): Vector3 => new Vector3(m.centreX, y, m.centreZ);
  const headH = m.head.max.y - m.head.min.y;
  const headC = m.head.getCenter(new Vector3());
  const torsoH = m.torso.max.y - m.torso.min.y;
  const torsoC = m.torso.getCenter(new Vector3());
  const legsH = m.legs.max.y - m.legs.min.y;
  switch (kind) {
    case 'head':
      return { azimuth: 28, elevation: 12, target: new Vector3(headC.x, headC.y + headH * 0.12, headC.z), span: headH * 1.75 };
    case 'torso':
      return { azimuth: 24, elevation: 6, target: at(torsoC.y), span: torsoH * 1.4 };
    case 'waist':
      return { azimuth: 24, elevation: 6, target: at(m.torso.min.y + torsoH * 0.25), span: torsoH * 0.85 };
    case 'chest':
      return { azimuth: 20, elevation: 6, target: at(torsoC.y + torsoH * 0.12), span: torsoH * 0.8 };
    case 'neck':
      return { azimuth: 24, elevation: 8, target: at(m.torso.max.y - torsoH * 0.28), span: torsoH * 0.85 };
    case 'legs':
      return { azimuth: 24, elevation: 4, target: at(m.legs.min.y + legsH * 0.5), span: legsH * 1.2 };
    case 'feet':
      return { azimuth: 40, elevation: 20, target: at(m.legs.min.y + legsH * 0.27), span: legsH * 0.85 };
    case 'back':
      return { azimuth: 152, elevation: 8, target: at(torsoC.y), span: torsoH * 1.6 };
    case 'arm': {
      const left = part.slots[0]?.endsWith('-l') || part.category === 'tattoo';
      const arm = left ? m.armL : m.armR;
      const c = arm.getCenter(new Vector3());
      // The near arm is the one the camera sees without the torso in front of it.
      return {
        azimuth: left ? 68 : -68,
        elevation: 8,
        target: new Vector3(c.x, arm.min.y + (arm.max.y - arm.min.y) * 0.3, c.z),
        span: (arm.max.y - arm.min.y) * 1.0
      };
    }
  }
}

function makeCamera(frame: Frame): OrthographicCamera {
  const az = frame.azimuth * DEG;
  const el = frame.elevation * DEG;
  const direction = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
  const camera = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 100);
  camera.position.copy(frame.target).addScaledVector(direction, DISTANCE);
  camera.up.set(0, 1, 0);
  camera.lookAt(frame.target);
  // The frustum is 1 m tall at zoom 1: zoom 1 / span puts `span` metres in the picture height.
  camera.zoom = 1 / frame.span;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

// ---------------------------------------------------------------- drawing

function createStage() {
  const glCanvas = document.createElement('canvas');
  glCanvas.width = SIZE;
  glCanvas.height = SIZE;
  glCanvas.style.cssText = 'position:absolute;left:-10000px;top:0';
  document.body.appendChild(glCanvas);
  const renderer = new WebGLRenderer({ canvas: glCanvas, antialias: false, alpha: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setPixelRatio(1);
  renderer.setClearColor(BACKGROUND, 1);
  renderer.setSize(SIZE, SIZE, false);
  const pixelPass = createPixelPass(renderer, [0x000000, 0xffffff], { snapPalette: false });
  pixelPass.resize(SIZE, SIZE, ART_PX);
  const out = document.createElement('canvas');
  out.width = SIZE;
  out.height = SIZE;
  const context = out.getContext('2d');
  if (!context) return fail('no 2D canvas');
  return {
    draw(object: Object3D, camera: OrthographicCamera): string {
      const scene = new Scene();
      scene.background = new Color(BACKGROUND);
      scene.add(object);
      // Two renders: the second covers a late shader compile on the software rasteriser.
      pixelPass.render(scene, camera);
      pixelPass.render(scene, camera);
      context.clearRect(0, 0, SIZE, SIZE);
      context.drawImage(glCanvas, 0, 0);
      scene.remove(object);
      return out.toDataURL('image/png');
    },
    /** The colour the pixel pass gives an empty frame: what the driver makes transparent. */
    background(): [number, number, number] {
      pixelPass.render(new Scene(), makeCamera({ azimuth: 0, elevation: 0, target: new Vector3(), span: 1 }));
      pixelPass.render(new Scene(), makeCamera({ azimuth: 0, elevation: 0, target: new Vector3(), span: 1 }));
      context.clearRect(0, 0, SIZE, SIZE);
      context.drawImage(glCanvas, 0, 0);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    },
    dispose(): void {
      pixelPass.dispose();
      renderer.dispose();
      glCanvas.remove();
    }
  };
}

async function main(): Promise<void> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const library = createPartLibrary({ base: BASE, parse: gltfParser(loader) });
  const index = await library.ready();

  const wanted = params.get('ids');
  const all = Object.values(index.parts)
    .filter((part) => !part.deprecated)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const parts = wanted === null ? all : all.filter((part) => wanted.split(',').includes(part.id));

  const stage = createStage();
  const thumbs: Record<string, string> = {};
  const missing: string[] = [];
  const background = stage.background();
  try {
    // The bare neutral figure sets the measures every frame is derived from.
    const bare = await assembleCharacter(neutralLook(index, null), 'stand', library);
    applyThemeMaterials(bare.scene, 'habbo');
    batchStaticMeshes(bare.root, PERSON_BATCH_OPTIONS);
    scaleHeadNode(bare.root, ROOM_THEMES.habbo.headScale);
    const measures = measure(bare.scene);
    bare.dispose();

    for (const part of parts) {
      const kind = FRAME_OF[part.category];
      if (!kind) fail(`${part.id}: category ${part.category} has no thumbnail frame`);
      const person = await assembleCharacter(neutralLook(index, part), 'stand', library);
      for (const id of person.missing) missing.push(`${part.id}:${id}`);
      applyThemeMaterials(person.scene, 'habbo');
      batchStaticMeshes(person.root, PERSON_BATCH_OPTIONS);
      scaleHeadNode(person.root, ROOM_THEMES.habbo.headScale);
      person.scene.updateMatrixWorld(true);
      thumbs[part.id] = stage.draw(person.scene, makeCamera(frameFor(kind, part, measures)));
      person.dispose();
    }
  } catch (error) {
    if (!(window as { __sheetError?: unknown }).__sheetError) fail(`Rendering failed\n${String(error)}`);
    throw error;
  } finally {
    stage.dispose();
  }

  Object.assign(window, {
    __thumbResult: {
      size: SIZE,
      art: ART_PX,
      background,
      ids: parts.map((part) => part.id),
      categories: Object.fromEntries(parts.map((part) => [part.id, part.category])),
      thumbs,
      missing
    },
    __sheetReady: true,
    __sheetError: null
  });
}

await main();
