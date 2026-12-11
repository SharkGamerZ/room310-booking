/**
 * Room renderer: owns the three.js renderer, the orthographic camera, the
 * pixel pass and a render-on-demand frame loop.
 *
 * The app mounts it through `src/lib/room3d/index.ts`. The loop draws only
 * when something changed: a turn animation runs at full frame rate; the idle
 * callback says when it wants its next tick (at most 12 fps, or never when
 * nothing animates) and the loop sleeps on a timer in between instead of
 * waking at the display rate; the loop stops while the tab is hidden or the
 * canvas is scrolled out of view.
 */

import {
  MathUtils,
  NoToneMapping,
  OrthographicCamera,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Object3D
} from 'three';
import {
  artPixelCss,
  CONTROL_RESERVE_PX,
  MODEL_HEIGHT,
  roomContentOffset,
  roomZoom,
  snapCameraTarget,
  viewAzimuth,
  type ViewIndex
} from './camera';
import {
  QualityGovernor,
  pickInitialTier,
  type QualitySetting,
  type QualityTier
} from './quality';
import type { DioramaPost, DioramaPostOptions } from './diorama-post';
import type { PixelPass, PixelPassOptions } from './pixel-pass';
import { roomSpec, type RoomSpec } from './spec';
import { WHITEBOARD_HIT_NAME } from './whiteboard';

export interface RoomRendererOptions {
  palette: number[];
  reducedMotion: boolean;
  /** Camera elevation in radians, from the active theme. */
  elevation: number;
  /** Habbo draws through the pixel pass; diorama renders plainly. */
  pixelPass: boolean;
  /**
   * Factory of the pixel pass. Passed only for habbo, which loads it with a
   * dynamic import so the diorama never downloads the pixel-art shaders.
   */
  createPixelPass?: (
    renderer: WebGLRenderer,
    palette: number[],
    options: PixelPassOptions
  ) => PixelPass;
  /** Snap the pixel pass to the palette. Off for habbo's glb colours. */
  snapPalette?: boolean;
  /** Art-grid refinement for the people (pixel pass only), from the theme. */
  avatarScale?: number;
  /** Plain-render antialiasing, from the active theme. */
  antialias: boolean;
  /**
   * Factory of the diorama post chain (bloom, tilt-shift, MSAA target) with
   * its quality tiers. Passed only for the diorama, which loads it with a
   * dynamic import; habbo has the pixel pass instead and never loads it.
   */
  createPost?: (renderer: WebGLRenderer, options: DioramaPostOptions) => DioramaPost;
  /** Quality setting for the post chain; 'auto' picks from the device. */
  quality?: QualitySetting;
  /** Called when the chain changes tier (auto-degrade or the user's choice). */
  onQualityChange?: (tier: QualityTier) => void;
  /** Upper bound for the device pixel ratio (default 3). The wall display passes 1. */
  maxPixelRatio?: number;
  /** Hard cap on drawn frames per second (default: none). The wall display passes 30. */
  maxFps?: number;
  /** Bottom band kept free of the room, px (default: the app's control reserve; 0 without controls). */
  controlReservePx?: number;
}

export interface RoomRenderer {
  setScene(scene: Scene): void;
  setView(k: ViewIndex, animate: boolean): void;
  setZoom(z: number): void;
  pan(dx: number, dy: number): void;
  pick(clientX: number, clientY: number): string | null;
  requestFrame(): void;
  /** True while a quarter turn is animating (name chips hide meanwhile). */
  isTurning(): boolean;
  /** Called before every draw, after the camera has been updated. */
  setBeforeRender(cb: ((camera: OrthographicCamera) => void) | null): void;
  /** Change the diorama quality tier; 'auto' re-runs the device guess. */
  setQuality(setting: QualitySetting): void;
  /** Current diorama tier, or null without a post chain. */
  quality(): QualityTier | null;
  /**
   * `cb` receives seconds and returns the milliseconds until its next tick,
   * or null when nothing animates (the loop then parks until the next
   * `requestFrame`). A tick that returns a number is drawn.
   */
  startIdle(cb: (t: number) => number | null): void;
  dispose(): void;
}

/** Duration of a quarter turn, seconds. */
const TURN_SECONDS = 0.4;
const TURN_MS = TURN_SECONDS * 1000;

/** Idle tick interval when the callback gives none: 12 fps. */
const IDLE_INTERVAL_MS = 83;
/** Wake this long before an idle tick is due, to land on the next frame. */
const IDLE_WAKE_LEAD_MS = 8;

const CAMERA_DISTANCE = 20;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const MAX_PAN = 3;

interface Turn {
  from: number;
  to: number;
  start: number;
}

/** Ease for the quarter turn: slow start, quick middle, soft landing. */
export function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2;
}

export function findInteractiveName(object: Object3D | null): string | null {
  let current: Object3D | null = object;
  while (current) {
    // Seat nodes are exactly seat-<number>; their disc, rings and hatch are
    // children with longer names and must resolve to the seat group.
    if (
      /^seat-\d+$/.test(current.name) ||
      current.name.startsWith('avatar-') ||
      current.name === WHITEBOARD_HIT_NAME
    ) {
      return current.name;
    }
    current = current.parent;
  }
  return null;
}

export function createRoomRenderer(
  canvas: HTMLCanvasElement,
  options: RoomRendererOptions
): RoomRenderer {
  const spec: RoomSpec = roomSpec();
  const reducedMotion = options.reducedMotion;

  const renderer = new WebGLRenderer({
    canvas,
    antialias: options.antialias,
    alpha: false,
    powerPreference: 'high-performance'
  });
  renderer.outputColorSpace = SRGBColorSpace;
  // Vertex colours and material colours are authored linear; tone mapping
  // would grey them, and the diorama preview is a plain Standard view.
  renderer.toneMapping = NoToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.setClearColor(0x000000, 1);

  const pixelPassEnabled = options.pixelPass;
  if (pixelPassEnabled && !options.createPixelPass) {
    throw new Error('room renderer: pixelPass needs a createPixelPass factory');
  }
  const pixelPass: PixelPass | null = pixelPassEnabled && options.createPixelPass
    ? options.createPixelPass(renderer, options.palette, {
        snapPalette: options.snapPalette ?? true,
        avatarScale: options.avatarScale ?? 1
      })
    : null;

  const hints = () => ({
    width: canvas.clientWidth || 1280,
    height: canvas.clientHeight || 800,
    dpr: window.devicePixelRatio || 1,
    cores: typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency,
    coarsePointer:
      typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
    deviceMemory:
      typeof navigator === 'undefined'
        ? undefined
        : (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  });
  const startTier: QualityTier =
    options.quality && options.quality !== 'auto'
      ? options.quality
      : pickInitialTier(hints());
  const post: DioramaPost | null =
    options.createPost && !pixelPassEnabled
      ? options.createPost(renderer, { quality: startTier })
      : null;
  const governor = post ? new QualityGovernor(startTier) : null;
  let autoQuality = !options.quality || options.quality === 'auto';
  let lastLoopAt = 0;

  const elevation = options.elevation;
  const camera = new OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0.1, 100);
  // Projected content centre: the room box, with the real model wall height.
  const centre = new Vector3(spec.width / 200, MODEL_HEIGHT / 2, spec.depth / 200);
  const target = centre.clone();
  const positionDirection = new Vector3();
  const right = new Vector3();
  const up = new Vector3();
  const panOffset = new Vector2();

  const cosE = Math.cos(elevation);
  const sinE = Math.sin(elevation);

  let currentView: ViewIndex = 0;
  let azimuth = viewAzimuth(currentView);
  let userZoom = MIN_ZOOM;
  let baseZoom = 1;
  /** Camera-plane lift in metres, so the room clears the desktop controls. */
  let frameOffset = 0;
  let currentScene: Scene | null = null;
  let turn: Turn | null = null;

  let viewportWidth = 1;
  let viewportHeight = 1;
  let viewportArtPx = 2;
  let pixelRatio = 1;

  let dirty = true;
  let running = false;
  let rafId = 0;
  let disposed = false;

  let idleCallback: ((t: number) => number | null) | null = null;
  /** Timestamp (rAF clock) when the next idle tick is due; 0 = at once. */
  let idleDueAt = 0;
  /** The idle callback reported that nothing animates. */
  let idleParked = false;
  let timerId = 0;
  const frameCapMs = options.maxFps && options.maxFps > 0 ? 1000 / options.maxFps : 0;
  const maxPixelRatio = Math.max(1, options.maxPixelRatio ?? 3);
  const controlReserve = options.controlReservePx ?? CONTROL_RESERVE_PX;
  let lastDrawAt = 0;
  /** False while the canvas is scrolled out of view. */
  let inView = true;
  let beforeRender: ((camera: OrthographicCamera) => void) | null = null;

  const raycaster = new Raycaster();
  const pointer = new Vector2();

  function updateCamera(): void {
    const sinA = Math.sin(azimuth);
    const cosA = Math.cos(azimuth);

    right.set(sinA, 0, -cosA);
    up.set(-cosA * sinE, cosE, -sinA * sinE);

    target
      .copy(centre)
      .addScaledVector(right, panOffset.x)
      .addScaledVector(up, panOffset.y - frameOffset);

    if (pixelPass) {
      // One art pixel in metres: the art target is round(canvas / artPx)
      // tall, and the frustum is 1 / zoom tall.
      const artHeight = Math.max(1, Math.round(viewportHeight / viewportArtPx));
      const worldPerArtPixel = 1 / (baseZoom * userZoom * artHeight);
      target.copy(snapCameraTarget(target, right, up, worldPerArtPixel));
    }

    positionDirection.set(cosA * cosE, sinE, sinA * cosE);
    camera.position.copy(target).addScaledVector(positionDirection, CAMERA_DISTANCE);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  }

  function updateProjection(): void {
    const aspect = viewportWidth / viewportHeight;
    camera.left = -aspect / 2;
    camera.right = aspect / 2;
    camera.top = 0.5;
    camera.bottom = -0.5;
    camera.zoom = baseZoom * userZoom;
    camera.updateProjectionMatrix();
  }

  function drawFrame(): void {
    if (!currentScene) {
      return;
    }
    updateCamera();
    beforeRender?.(camera);
    if (pixelPass) {
      pixelPass.render(currentScene, camera);
    } else if (post) {
      post.render(currentScene, camera);
    } else {
      renderer.render(currentScene, camera);
    }
  }

  function paused(): boolean {
    return disposed || document.hidden || !inView;
  }

  function idleWanted(): boolean {
    return idleCallback !== null && !reducedMotion && !idleParked;
  }

  function clearTimer(): void {
    if (timerId !== 0) {
      clearTimeout(timerId);
      timerId = 0;
    }
  }

  function schedule(): void {
    if (paused() || running) {
      return;
    }
    clearTimer();
    running = true;
    rafId = requestAnimationFrame(loop);
  }

  /** Sleep until the next idle tick instead of waking at the display rate. */
  function scheduleIdleWake(now: number): void {
    if (paused() || running || timerId !== 0) {
      return;
    }
    const wait = Math.max(0, idleDueAt - now - IDLE_WAKE_LEAD_MS);
    timerId = window.setTimeout(() => {
      timerId = 0;
      schedule();
    }, wait);
  }

  function loop(now: number): void {
    running = false;
    rafId = 0;
    if (paused()) {
      lastLoopAt = 0;
      return;
    }

    // Frame-rate cap (wall display): too early for the next frame, so sleep the
    // rest of the slot. Nothing is consumed: dirty, a turn and the idle tick wait.
    if (frameCapMs > 0 && lastDrawAt > 0 && now - lastDrawAt < frameCapMs - 1) {
      clearTimer();
      timerId = window.setTimeout(() => {
        timerId = 0;
        schedule();
      }, Math.max(1, frameCapMs - (now - lastDrawAt)));
      return;
    }

    // Frame time while a turn animation runs at full rate feeds the
    // auto-degrade governor (idle frames are throttled and say nothing).
    if (governor && autoQuality && turn && lastLoopAt > 0) {
      const next = governor.feed(now - lastLoopAt);
      if (next && post) {
        post.setQuality(next);
        options.onQualityChange?.(next);
        resizeToQuality();
        dirty = true;
      }
    }
    lastLoopAt = turn ? now : 0;

    let needsRender = dirty;
    dirty = false;

    if (turn) {
      const progress = Math.min(1, (now - turn.start) / TURN_MS);
      const eased = easeInOutCubic(progress);
      azimuth = turn.from + (turn.to - turn.from) * eased;
      if (progress >= 1) {
        azimuth = turn.to;
        turn = null;
      }
      needsRender = true;
    }

    if (idleWanted() && now >= idleDueAt) {
      const next = (idleCallback as (t: number) => number | null)(now / 1000);
      if (next === null) {
        idleParked = true;
      } else {
        idleDueAt = now + (next > 0 ? next : IDLE_INTERVAL_MS);
        needsRender = true;
      }
    }

    if (needsRender) {
      drawFrame();
      lastDrawAt = now;
    }

    if (turn || dirty) {
      schedule();
    } else if (idleWanted()) {
      scheduleIdleWake(now);
    }
  }

  function resize(): void {
    const width = Math.max(1, Math.floor(canvas.clientWidth || canvas.width || 1));
    const height = Math.max(1, Math.floor(canvas.clientHeight || canvas.height || 1));
    const nextPixelRatio = Math.min(maxPixelRatio, Math.max(1, window.devicePixelRatio || 1));
    const artPx = artPixelCss(nextPixelRatio);
    if (
      width === viewportWidth &&
      height === viewportHeight &&
      artPx === viewportArtPx &&
      nextPixelRatio === pixelRatio
    ) {
      return;
    }

    viewportWidth = width;
    viewportHeight = height;
    viewportArtPx = artPx;
    pixelRatio = nextPixelRatio;

    if (post) {
      post.resize(width, height, nextPixelRatio);
    } else {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
    }
    baseZoom = roomZoom(spec, width, height, elevation, controlReserve);
    frameOffset = roomContentOffset(width, height, controlReserve) / (baseZoom * height);
    updateProjection();
    pixelPass?.resize(width, height, artPx);
    requestFrame();
  }

  /** Re-apply the canvas size after the tier changed the pixel-ratio cap. */
  function resizeToQuality(): void {
    if (!post) {
      return;
    }
    post.resize(viewportWidth, viewportHeight, pixelRatio);
    requestFrame();
  }

  function setQuality(setting: QualitySetting): void {
    if (!post || !governor) {
      return;
    }
    autoQuality = setting === 'auto';
    const tier = setting === 'auto' ? pickInitialTier(hints()) : setting;
    governor.set(tier);
    post.setQuality(tier);
    options.onQualityChange?.(tier);
    resizeToQuality();
  }

  function nearestTurn(from: number, to: number): number {
    const full = Math.PI * 2;
    let delta = (to - from) % full;
    if (delta > Math.PI) {
      delta -= full;
    }
    if (delta < -Math.PI) {
      delta += full;
    }
    return from + delta;
  }

  function requestFrame(): void {
    if (disposed) {
      return;
    }
    dirty = true;
    // Any change may come with new animated content: ask the idle tick again.
    idleParked = false;
    schedule();
  }

  function setScene(scene: Scene): void {
    currentScene = scene;
    requestFrame();
  }

  function setView(k: ViewIndex, animate: boolean): void {
    currentView = k;
    const targetAzimuth = viewAzimuth(currentView);
    if (!animate || reducedMotion) {
      azimuth = targetAzimuth;
      turn = null;
      updateCamera();
      requestFrame();
      return;
    }
    turn = {
      from: azimuth,
      to: nearestTurn(azimuth, targetAzimuth),
      start: performance.now()
    };
    requestFrame();
  }

  function setZoom(z: number): void {
    userZoom = MathUtils.clamp(z, MIN_ZOOM, MAX_ZOOM);
    updateProjection();
    requestFrame();
  }

  function pan(dx: number, dy: number): void {
    const worldPerPixel = 1 / (camera.zoom * viewportHeight);
    panOffset.x = MathUtils.clamp(panOffset.x - dx * worldPerPixel, -MAX_PAN, MAX_PAN);
    panOffset.y = MathUtils.clamp(panOffset.y + dy * worldPerPixel, -MAX_PAN, MAX_PAN);
    requestFrame();
  }

  function pick(clientX: number, clientY: number): string | null {
    if (!currentScene) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return null;
    }
    pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    updateCamera();
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(currentScene.children, true);
    for (const hit of hits) {
      const name = findInteractiveName(hit.object);
      if (name) {
        return name;
      }
    }
    return null;
  }

  function startIdle(cb: (t: number) => number | null): void {
    idleCallback = cb;
    idleDueAt = 0;
    idleParked = false;
    if (!reducedMotion) {
      requestFrame();
    }
  }

  function setBeforeRender(cb: ((camera: OrthographicCamera) => void) | null): void {
    beforeRender = cb;
    requestFrame();
  }

  function stopLoop(): void {
    if (running) {
      cancelAnimationFrame(rafId);
      running = false;
      rafId = 0;
    }
    clearTimer();
  }

  function resumeLoop(): void {
    if (turn) {
      turn.start = performance.now();
    }
    // Something may have changed while paused: draw once, then idle again.
    dirty = true;
    idleParked = false;
    schedule();
  }

  function onVisibilityChange(): void {
    if (document.hidden) {
      stopLoop();
      return;
    }
    if (inView) {
      resumeLoop();
    }
  }

  const visibilityObserver =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver((entries) => {
          const entry = entries[entries.length - 1];
          if (!entry) {
            return;
          }
          const next = entry.isIntersecting;
          if (next === inView) {
            return;
          }
          inView = next;
          if (!inView) {
            stopLoop();
          } else if (!document.hidden) {
            resumeLoop();
          }
        });
  visibilityObserver?.observe(canvas);

  const resizeObserver =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => resize());

  resizeObserver?.observe(canvas);
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibilityChange);

  resize();
  updateCamera();
  requestFrame();

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    stopLoop();
    resizeObserver?.disconnect();
    visibilityObserver?.disconnect();
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    idleCallback = null;
    beforeRender = null;
    currentScene = null;
    pixelPass?.dispose();
    post?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  return {
    setScene,
    setView,
    setZoom,
    pan,
    pick,
    requestFrame,
    isTurning: () => turn !== null,
    setBeforeRender,
    setQuality,
    quality: () => post?.quality ?? null,
    startIdle,
    dispose
  };
}
