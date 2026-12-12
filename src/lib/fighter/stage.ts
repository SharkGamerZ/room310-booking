/**
 * The little 3D stage of the "choose your fighter" screen: one figure on a round platform,
 * turning slowly, drawn through the room's own habbo pixel pass so it looks like the people
 * in the room. Loaded lazily (dynamic import from FighterStage.svelte), never by the main
 * bundle. The same framing renders the small pictures in public/fighters/ (see
 * scripts/fighter/portrait.ts), so a tile and the live stage show the same character.
 *
 * One WebGL context for the whole screen: the grid uses the pictures, only the tapped
 * fighter is live. Pauses while the tab is hidden; with `spin: false` (reduced motion) it
 * only redraws when you drag.
 */

import {
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  NoToneMapping,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
  type Object3D
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { scaleHeadNode } from '../room3d/avatar';
import type { Look } from '../characters/types';
import type { PartLibrary } from '../characters/loader';
import { applyThemeMaterials } from '../room3d/materials';
import { createPixelPass, type PixelPass } from '../room3d/pixel-pass';
import { ROOM_THEMES } from '../room3d/theme';
import { LOOKS_URL, NEW_CHARACTER_SLUG, ROOM_BASE, type FighterFigure } from './keys';

/** Visible height of the stage in metres: the tallest person plus the platform and some air. */
export const FRAME_HEIGHT = 2.06;
/** World y of the frame centre. */
const FRAME_CENTRE_Y = 0.87;
const ELEVATION = (9 * Math.PI) / 180;
/** The 3/4 view a still picture and the first frame use, radians. */
export const PORTRAIT_ANGLE = 0.52;
const SPIN_SPEED = 0.55;
const FRAME_MS = 1000 / 30;
const PLATFORM_RADIUS = 0.52;

export interface StageOptions {
  canvas: HTMLCanvasElement;
  /** Flat backdrop, 0xRRGGBB: the panel colour behind the canvas. */
  background: number;
  /** Platform colour, 0xRRGGBB, or null for no platform. */
  platform: number | null;
  /** Turn on its own. False for reduced motion: drag only. */
  spin: boolean;
}

export interface Stage {
  show(figure: FighterFigure): Promise<void>;
  /** Backdrop and platform colours (theme or person colour changed). */
  setColors(background: number, platform: number | null): void;
  resize(cssWidth: number, cssHeight: number): void;
  /** Draw once at this angle (radians) and stop the loop: for the picture renderer. */
  still(angle: number): void;
  dispose(): void;
}

const templates = new Map<string, Promise<Object3D>>();

interface LookAssets {
  looks: Record<string, Look>;
  library: PartLibrary;
}
let assets: Promise<LookAssets> | null = null;

/** The repo defaults (characters.json) and the part library, loaded once for the whole screen. */
function lookAssets(): Promise<LookAssets> {
  assets ??= (async () => {
    const response = await fetch(LOOKS_URL);
    if (!response.ok) throw new Error(`${LOOKS_URL}: ${response.status}`);
    const file = (await response.json()) as { characters?: Record<string, Look> };
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const { createPartLibrary, gltfParser } = await import('../characters/loader');
    const library = createPartLibrary({ base: ROOM_BASE, parse: gltfParser(loader), indexFile: 'index.room.json' });
    await library.ready();
    return { looks: file.characters ?? {}, library };
  })();
  assets.catch(() => {
    assets = null;
  });
  return assets;
}

async function loadTemplate(figure: FighterFigure): Promise<Object3D> {
  if (figure.kind === 'initials') throw new Error('nothing to draw for an initials-only fighter');
  const cached = templates.get(figure.key);
  if (cached) return cached;
  const pending = (async () => {
    // T20: every figure is assembled from a look, standing: a roster person's repo default, or
    // the new-character look (the suit) for everybody else.
    const { looks, library } = await lookAssets();
    const slug = figure.kind === 'look' ? figure.key : NEW_CHARACTER_SLUG;
    const look = Object.prototype.hasOwnProperty.call(looks, slug) ? looks[slug] : null;
    if (!look) throw new Error(`no look "${slug}" in ${LOOKS_URL}`);
    const { assembleCharacter } = await import('../characters/assemble');
    const root: Object3D = (await assembleCharacter(look, 'stand', library)).scene;
    applyThemeMaterials(root, 'habbo');
    // The same slightly big sprite head as the room.
    scaleHeadNode(root, ROOM_THEMES.habbo.headScale);
    return root;
  })();
  templates.set(figure.key, pending);
  pending.catch(() => templates.delete(figure.key));
  return pending;
}

function platformMesh(color: number): Mesh {
  const mesh = new Mesh(
    new CylinderGeometry(PLATFORM_RADIUS, PLATFORM_RADIUS * 1.04, 0.07, 28),
    new MeshStandardMaterial({ color })
  );
  mesh.name = 'platform';
  mesh.position.y = -0.035;
  applyThemeMaterials(mesh, 'habbo');
  return mesh;
}

export function createStage(options: StageOptions): Stage {
  const { canvas } = options;
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setPixelRatio(1);

  const pixelPass: PixelPass = createPixelPass(renderer, [0x000000, 0xffffff], {
    snapPalette: false,
    avatarScale: ROOM_THEMES.habbo.avatarScale
  });
  const scene = new Scene();
  scene.background = new Color(options.background);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
  const turntable = new Group();
  scene.add(turntable);

  let platform: Mesh | null = null;
  let figureRoot: Object3D | null = null;
  let angle = PORTRAIT_ANGLE;
  let cssW = 0;
  let cssH = 0;
  let raf = 0;
  let last = 0;
  let acc = 0;
  let pausedUntil = 0;
  let dragging: { x: number; angle: number } | null = null;
  let disposed = false;
  let stillMode = false;
  let showToken = 0;

  function setPlatform(color: number | null): void {
    if (platform) {
      turntable.remove(platform);
      platform.geometry.dispose();
      (platform.material as MeshStandardMaterial).dispose();
      platform = null;
    }
    if (color !== null) {
      platform = platformMesh(color);
      turntable.add(platform);
    }
  }
  setPlatform(options.platform);

  function frame(): void {
    const aspect = cssW / Math.max(1, cssH);
    const half = FRAME_HEIGHT / 2;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.top = half;
    camera.bottom = -half;
    const distance = 12;
    camera.position.set(0, FRAME_CENTRE_Y + Math.sin(ELEVATION) * distance, Math.cos(ELEVATION) * distance);
    camera.up.set(0, 1, 0);
    camera.lookAt(0, FRAME_CENTRE_Y, 0);
    camera.updateProjectionMatrix();
  }

  function draw(): void {
    if (disposed || cssW === 0) return;
    turntable.rotation.y = angle;
    pixelPass.render(scene, camera);
  }

  function tick(now: number): void {
    raf = requestAnimationFrame(tick);
    if (document.hidden || disposed) return;
    const dt = last === 0 ? 0 : now - last;
    last = now;
    acc += dt;
    if (acc < FRAME_MS) return;
    const step = acc / 1000;
    acc = 0;
    if (options.spin && dragging === null && now > pausedUntil) {
      angle += SPIN_SPEED * step;
    }
    draw();
  }

  function start(): void {
    if (raf === 0 && !stillMode) raf = requestAnimationFrame(tick);
  }

  function onDown(event: PointerEvent): void {
    dragging = { x: event.clientX, angle };
    canvas.setPointerCapture(event.pointerId);
  }
  function onMove(event: PointerEvent): void {
    if (!dragging) return;
    angle = dragging.angle + (event.clientX - dragging.x) * 0.012;
    if (!options.spin) draw();
  }
  function onUp(): void {
    if (!dragging) return;
    dragging = null;
    pausedUntil = performance.now() + 1800;
  }
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  return {
    async show(figure) {
      const token = (showToken += 1);
      const template = await loadTemplate(figure);
      if (disposed || token !== showToken) return;
      if (figureRoot) turntable.remove(figureRoot);
      figureRoot = template.clone(true);
      turntable.add(figureRoot);
      angle = PORTRAIT_ANGLE;
      draw();
      start();
    },
    setColors(background, platformColor) {
      scene.background = new Color(background);
      setPlatform(platformColor);
      draw();
    },
    resize(width, height) {
      cssW = Math.max(1, Math.round(width));
      cssH = Math.max(1, Math.round(height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const artCss = cssH >= 280 ? 3 : 2;
      const pxW = Math.round(cssW * dpr);
      const pxH = Math.round(cssH * dpr);
      renderer.setSize(pxW, pxH, false);
      pixelPass.resize(pxW, pxH, artCss * dpr);
      frame();
      draw();
    },
    still(at) {
      stillMode = true;
      cancelAnimationFrame(raf);
      raf = 0;
      angle = at;
      draw();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      setPlatform(null);
      pixelPass.dispose();
      renderer.dispose();
    }
  };
}
