import {
  Box3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Mesh,
  MeshBasicMaterial,
  NoToneMapping,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Object3D
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { assembleCharacter, type AssembledCharacter } from '../characters/assemble';
import { createPartLibrary, gltfParser, type PartLibrary } from '../characters/loader';
import type { Look, Pose } from '../characters/types';
import { PERSON_BATCH_OPTIONS, batchStaticMeshes } from './batch';
import { HABBO_ELEVATION } from './camera';
import { applyThemeMaterials } from './materials';
import { createPixelPass, type PixelPass } from './pixel-pass';
import { ROOM_THEMES } from './theme';

/**
 * One character on a plain floor, drawn through the room's habbo pixel pass.
 *
 * This is the lazy half of CharacterPreview.svelte: the component imports it
 * with `import('./preview-mount')`, so three.js and the assembler never enter
 * the main chunk. The dev page room3d-preview.html and the editor both use
 * this same controller.
 */

export type PreviewPose = Extract<Pose, 'seated' | 'stand'>;
export type PreviewArtPixel = 2 | 3;

export interface PreviewMountOptions {
  look: Look;
  pose?: PreviewPose;
  /** Art pixel size in CSS pixels: 2 is room size, 3 is the close-up. */
  artPixel?: PreviewArtPixel;
  /** Default true; ignored while `prefers-reduced-motion: reduce` is on. */
  autoRotate?: boolean;
  /** Starting turntable angle in degrees (0 = front, 45 = room view). */
  azimuth?: number;
  /** Habbo room head scale, 1.3 by default. */
  headScale?: number;
  /** Drag to turn. Default true. */
  interactive?: boolean;
}

export interface PreviewInfo {
  tris: number;
  missing: string[];
  pose: PreviewPose;
  artPixel: PreviewArtPixel;
  reducedMotion: boolean;
}

export interface CharacterPreview {
  readonly info: PreviewInfo;
  readonly reducedMotion: boolean;
  setLook(look: Look): Promise<void>;
  setPose(pose: PreviewPose): Promise<void>;
  setArtPixel(artPixel: PreviewArtPixel): void;
  setAutoRotate(autoRotate: boolean): void;
  setAzimuth(degrees: number): void;
  rotateBy(degrees: number): void;
  resize(): void;
  dispose(): void;
}

const BACKGROUND = 0xf2efe6;
const FLOOR = 0xd9d1c0;
const DISTANCE = 10;
const DEG = Math.PI / 180;
const VIEW_HEIGHT_METRES = 2.0;
const AUTO_ROTATE_DEG_PER_SECOND = 14;
const DRAG_DEG_PER_PIXEL = 0.55;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function normaliseAzimuth(degrees: number): number {
  const wrapped = degrees % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

let sharedLibrary: PartLibrary | null = null;

/** The part library is shared by every preview on the page (it caches parsed parts). */
function partLibrary(): PartLibrary {
  if (!sharedLibrary) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    sharedLibrary = createPartLibrary({
      base: ROOM_THEMES.habbo.base,
      parse: gltfParser(loader)
    });
  }
  return sharedLibrary;
}

function scaleHead(root: Object3D, scale: number): void {
  if (!Number.isFinite(scale) || scale <= 0) {
    return;
  }
  const head = root.getObjectByName('head');
  if (head) {
    head.scale.multiplyScalar(scale);
  }
}

function makeCamera(target: Vector3, azimuthDeg: number, width: number, height: number): OrthographicCamera {
  const aspect = width / height;
  const camera = new OrthographicCamera(-aspect / 2, aspect / 2, 0.5, -0.5, 0.1, 100);
  const azimuth = azimuthDeg * DEG;
  const elevation = HABBO_ELEVATION;
  camera.position
    .copy(target)
    .addScaledVector(
      new Vector3(
        Math.sin(azimuth) * Math.cos(elevation),
        Math.sin(elevation),
        Math.cos(azimuth) * Math.cos(elevation)
      ).normalize(),
      DISTANCE
    );
  camera.up.set(0, 1, 0);
  camera.lookAt(target);
  camera.zoom = 1 / VIEW_HEIGHT_METRES;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

export async function mountCharacterPreview(
  canvas: HTMLCanvasElement,
  options: PreviewMountOptions
): Promise<CharacterPreview> {
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.setPixelRatio(1);
  renderer.setClearColor(BACKGROUND, 1);

  const scene = new Scene();
  scene.background = new Color(BACKGROUND);

  const floorGeometry = new PlaneGeometry(20, 20);
  const floorMaterial = new MeshBasicMaterial({ color: FLOOR });
  const floor = new Mesh(floorGeometry, floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const stageGeometry = new CircleGeometry(0.64, 32);
  const stageMaterial = new MeshBasicMaterial({ color: 0xc9bfaa });
  const stage = new Mesh(stageGeometry, stageMaterial);
  stage.rotation.x = -Math.PI / 2;
  scene.add(stage);

  // A plain stool, so the seated toggle does not look like a person floating.
  // It is the only piece of furniture; the room itself is never loaded here.
  const stoolGeometry = new CylinderGeometry(0.19, 0.21, 0.46, 16);
  const stoolMaterial = new MeshBasicMaterial({ color: 0x8a7458 });
  const stool = new Mesh(stoolGeometry, stoolMaterial);
  scene.add(stool);

  const pixelPass: PixelPass = createPixelPass(renderer, [0x000000, 0xffffff], { snapPalette: false });

  let pose: PreviewPose = options.pose ?? 'seated';
  let artPixel: PreviewArtPixel = options.artPixel === 3 ? 3 : 2;
  let azimuth = normaliseAzimuth(options.azimuth ?? 45);
  let autoRotate = options.autoRotate ?? true;
  const reducedMotion = prefersReducedMotion();
  if (reducedMotion) {
    autoRotate = false;
  }
  const headScale = options.headScale ?? ROOM_THEMES.habbo.headScale;
  const interactive = options.interactive ?? true;

  let assembled: AssembledCharacter | null = null;
  let currentLook = options.look;
  let width = 1;
  let height = 1;
  let target = new Vector3(0, 0.6, 0);
  let camera = makeCamera(target, azimuth, 1, 1);
  let info: PreviewInfo = {
    tris: 0,
    missing: [],
    pose,
    artPixel,
    reducedMotion
  };

  let buildVersion = 0;
  let disposed = false;
  let frame: number | null = null;
  let dragging = false;
  let dragX = 0;
  let lastFrameTime = 0;

  function canAutoRotate(): boolean {
    return autoRotate && !reducedMotion && !dragging && !disposed;
  }

  function draw(): void {
    if (disposed) {
      return;
    }
    camera = makeCamera(target, azimuth, width, height);
    pixelPass.render(scene, camera);
  }

  function schedule(): void {
    if (frame !== null || disposed) {
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function tick(time: number): void {
    frame = null;
    if (disposed) {
      return;
    }
    if (!canAutoRotate()) {
      return;
    }
    const delta = lastFrameTime > 0 ? Math.min(0.05, (time - lastFrameTime) / 1000) : 0;
    lastFrameTime = time;
    if (delta > 0) {
      azimuth = normaliseAzimuth(azimuth + AUTO_ROTATE_DEG_PER_SECOND * delta);
      draw();
    }
    schedule();
  }

  function requestDraw(): void {
    if (disposed) {
      return;
    }
    if (canAutoRotate()) {
      schedule();
    } else if (frame === null) {
      frame = requestAnimationFrame(() => {
        frame = null;
        draw();
      });
    }
  }

  function resize(force = false): void {
    if (disposed) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const nextWidth = Math.max(120, Math.round(rect.width || 320));
    const nextHeight = Math.max(120, Math.round(rect.height || 400));
    if (!force && nextWidth === width && nextHeight === height) {
      return;
    }
    width = nextWidth;
    height = nextHeight;
    renderer.setSize(width, height, false);
    pixelPass.resize(width, height, artPixel);
    draw();
  }

  function fitCamera(person: AssembledCharacter): void {
    const box = new Box3().setFromObject(person.root);
    if (box.isEmpty()) {
      return;
    }
    const centre = box.getCenter(new Vector3());
    const floorY = box.min.y - 0.002;
    target.copy(centre);
    floor.position.set(centre.x, floorY, centre.z);
    stage.position.set(centre.x, floorY + 0.003, centre.z);
    stool.position.set(0, floorY + 0.23, 0);
    camera = makeCamera(target, azimuth, width, height);
  }

  async function rebuild(look: Look, nextPose: PreviewPose): Promise<void> {
    const token = ++buildVersion;
    const person = await assembleCharacter(look, nextPose, partLibrary());
    if (disposed || token !== buildVersion) {
      person.dispose();
      return;
    }
    currentLook = look;
    pose = nextPose;
    applyThemeMaterials(person.scene, 'habbo');
    batchStaticMeshes(person.root, PERSON_BATCH_OPTIONS);
    scaleHead(person.root, headScale);

    if (assembled) {
      scene.remove(assembled.scene);
      assembled.dispose();
    }
    assembled = person;
    scene.add(person.scene);
    scene.updateMatrixWorld(true);
    stool.visible = nextPose === 'seated';
    fitCamera(person);
    info = {
      tris: person.tris,
      missing: [...person.missing],
      pose: nextPose,
      artPixel,
      reducedMotion
    };
    // Twice: the first pass uploads the painted atlas and compiles the shaders before
    // the visible frame, as the character sheet does.
    draw();
    draw();
    requestDraw();
  }

  function onPointerDown(event: PointerEvent): void {
    if (!interactive || event.button !== 0) {
      return;
    }
    dragging = true;
    dragX = event.clientX;
    canvas.setPointerCapture(event.pointerId);
    if (frame !== null) {
      cancelAnimationFrame(frame);
      frame = null;
    }
    event.preventDefault();
  }

  function onPointerMove(event: PointerEvent): void {
    if (!dragging) {
      return;
    }
    const delta = event.clientX - dragX;
    dragX = event.clientX;
    if (delta !== 0) {
      azimuth = normaliseAzimuth(azimuth - delta * DRAG_DEG_PER_PIXEL);
      draw();
    }
    event.preventDefault();
  }

  function onPointerUp(event: PointerEvent): void {
    if (!dragging) {
      return;
    }
    dragging = false;
    lastFrameTime = 0;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    requestDraw();
  }

  if (interactive) {
    canvas.style.touchAction = 'pan-y';
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('lostpointercapture', onPointerUp);
  }

  const observer =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          resize();
        })
      : null;
  observer?.observe(canvas);

  function onMotionChange(): void {
    if (prefersReducedMotion()) {
      autoRotate = false;
    }
    info = { ...info, reducedMotion: prefersReducedMotion() };
    requestDraw();
  }
  const motionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  motionQuery?.addEventListener('change', onMotionChange);

  function onVisibility(): void {
    lastFrameTime = 0;
    if (!document.hidden) {
      requestDraw();
    }
  }
  document.addEventListener('visibilitychange', onVisibility);

  await partLibrary().ready();
  resize();
  await rebuild(options.look, pose);
  if (disposed) {
    throw new Error('character preview was disposed while it was loading');
  }

  const controller: CharacterPreview = {
    get info(): PreviewInfo {
      return info;
    },
    get reducedMotion(): boolean {
      return prefersReducedMotion();
    },
    async setLook(look: Look): Promise<void> {
      await rebuild(look, pose);
    },
    async setPose(nextPose: PreviewPose): Promise<void> {
      if (nextPose === pose) {
        return;
      }
      pose = nextPose;
      if (assembled) {
        await rebuild(currentLook, nextPose);
      }
    },
    setArtPixel(nextArtPixel: PreviewArtPixel): void {
      artPixel = nextArtPixel === 3 ? 3 : 2;
      info = { ...info, artPixel };
      resize(true);
    },
    setAutoRotate(nextAutoRotate: boolean): void {
      autoRotate = nextAutoRotate && !prefersReducedMotion();
      lastFrameTime = 0;
      requestDraw();
    },
    setAzimuth(degrees: number): void {
      azimuth = normaliseAzimuth(degrees);
      draw();
    },
    rotateBy(degrees: number): void {
      azimuth = normaliseAzimuth(azimuth + degrees);
      draw();
    },
    resize,
    dispose(): void {
      disposed = true;
      buildVersion += 1;
      if (frame !== null) {
        cancelAnimationFrame(frame);
        frame = null;
      }
      observer?.disconnect();
      motionQuery?.removeEventListener('change', onMotionChange);
      document.removeEventListener('visibilitychange', onVisibility);
      if (interactive) {
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerup', onPointerUp);
        canvas.removeEventListener('pointercancel', onPointerUp);
        canvas.removeEventListener('lostpointercapture', onPointerUp);
      }
      if (assembled) {
        scene.remove(assembled.scene);
        assembled.dispose();
        assembled = null;
      }
      pixelPass.dispose();
      floorGeometry.dispose();
      floorMaterial.dispose();
      stageGeometry.dispose();
      stageMaterial.dispose();
      stoolGeometry.dispose();
      stoolMaterial.dispose();
      renderer.dispose();
      scene.clear();
    }
  };
  return controller;
}
