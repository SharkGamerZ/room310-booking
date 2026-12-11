/**
 * Dynamic-import entry point for the 3D room view.
 *
 * `mountRoom` is the only thing the app loads on demand: it pulls three.js,
 * the glb loader, the theme scene builder and the avatars into a chunk that
 * stays out of the initial bundle. The Svelte component remounts it when the
 * Pixel/3D style changes, passing the current view and zoom back in; the
 * selected day and hour come from the app props.
 */

import {
  Color,
  ImageLoader,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  Scene,
  type Object3D
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import paletteJson from '../../../docs/art/palette.json';
import type { Occupant } from '../occupancy';
import { clampZoom, initialViewState, turnView } from './view-state';
import { createRoomRenderer } from './renderer';
import { buildRoomScene, type RoomScene, type SeatDiscState } from './scene';
import { applyThemeMaterials, collectThemeColours } from './materials';
import { batchStaticMeshes } from './batch';
import { idleInterval } from './idle-schedule';
import type { RoomLife } from './life';
import { buildThemeRoomScene } from './theme-scene';
import { readStoredQuality, type QualitySetting, type QualityTier } from './quality';
import { createNameChipLayer, type NameAnchor } from './labels';
import {
  assembledPeopleEnabled,
  createAvatarLayer,
  type AvatarIdlePose,
  type AvatarLooks
} from './avatar';
import { createPropLayer } from './person-props';
import type { ScreenKind, SeatScreen } from './screens';
import {
  ROOM_THEMES,
  buildHabboPalette,
  readStoredTheme,
  type RoomTheme
} from './theme';
import { roomSpec } from './spec';
import { createWhiteboardLayer, WHITEBOARD_HIT_NAME, type BoardImage } from './whiteboard';
import type { ViewIndex } from './camera';

const PALETTE = paletteJson.colours;
const DEFAULT_PALETTE = PALETTE.map((hex) => Number.parseInt(hex.slice(1), 16));

/** Same neutral backdrop as the debug page, snapped to the palette. */
const BACKGROUND = DEFAULT_PALETTE[4];

/**
 * Hover ring footprint: just outside the small seat ring so a highlighted
 * seat stays readable even when its chair covers the floor marker.
 */
const HOVER_RADIUS = 0.34;
const HOVER_INNER = 0.88;
const HOVER_OUTER = 1.0;

/** Palette entry of the gold used by the selected ring in scene.ts. */
const HOVER_COLOUR = 55;

/**
 * What an extension (the wall display's walking visitors) gets to build on:
 * the room's root node (metres, x along the window wall, z towards the door),
 * the scene, the shared glb loader and the frame request.
 */
export interface RoomExtrasContext {
  root: Object3D;
  scene: Scene;
  loader: GLTFLoader;
  theme: RoomTheme;
  base: string;
  reducedMotion: boolean;
  requestFrame: () => void;
}

/** An extra animated layer: ticked from the idle loop, labelled, disposed with the room. */
export interface RoomExtras {
  /** Seconds in, milliseconds until the next tick wanted (or null when still). */
  tick(seconds: number): number | null;
  /** Name chips for people the extra layer owns. */
  nameAnchors?(): NameAnchor[];
  dispose(): void;
}

export interface RoomMountOptions {
  reducedMotion?: boolean;
  theme?: RoomTheme;
  /** Restored view when the theme is switched. */
  view?: ViewIndex;
  /** Restored zoom when the theme is switched. */
  zoom?: number;
  /** Animation clock factor: 1 normal, 0.1 shows every effect ten times slower (dev stills). */
  timeScale?: number;
  /**
   * Diorama quality: a tier, or 'auto' (the default, from the device and the
   * saved `room310.quality` choice). Pixel ignores it.
   */
  quality?: QualitySetting;
  /** Called when the diorama changes tier (auto-degrade or setQuality). */
  onQualityChange?: (tier: QualityTier) => void;
  /** Cap on the device pixel ratio (the wall display passes 1). Default 3. */
  maxPixelRatio?: number;
  /** Cap on drawn frames per second (the wall display passes 30). Default none. */
  maxFps?: number;
  /** Art-grid refinement of the people (habbo): 1 draws them once on the room grid (cheaper). Default: the theme's. */
  avatarScale?: number;
  /** Bottom band kept free for controls, px. Default: the app's reserve; the wall display has none. */
  controlReservePx?: number;
  /**
   * CUSTOM-R1: assemble the habbo people from character parts (T20: always on for
   * habbo, the per-person glbs are archived). The diorama keeps its baked people.
   */
  assembled?: boolean;
  /**
   * CUSTOM-R1: looks per roster slug, usually the R3 `looks` store. Without
   * it the room loads `room3d/habbo/characters.json` (repo defaults).
   */
  looks?: AvatarLooks;
  /** Optional extra layer, built after the room (see RoomExtras). */
  extras?: (context: RoomExtrasContext) => RoomExtras;
}

export interface RoomHandle {
  setView(k: ViewIndex, animate?: boolean): void;
  turn(dir: -1 | 1): ViewIndex;
  setZoom(zoom: number): void;
  pan(dx: number, dy: number): void;
  /** Stores who sits where at the selected hour and re-syncs the avatars. */
  setOccupants(map: Map<number, Occupant>): Promise<void>;
  /** The shown date (`YYYY-MM-DD`): date-driven details like the December tree. */
  setDate(date: string): void;
  /**
   * The shown hour (the app's 08-20 slider): drives the light, the sun patch,
   * the sky and the evening glow (both themes; the live screens and the window
   * sky are Pixel only). Until it is called the
   * room keeps its neutral midday look.
   */
  setHour(hour: number): void;
  setSeatStates(states: Map<number, SeatDiscState>): void;
  setSelected(n: number | null): void;
  /** Register the tap handler used by `tap`; the last registration wins. */
  onSeatTap(cb: (n: number) => void): void;
  /** Seat number under a client point, or null. */
  pick(clientX: number, clientY: number): number | null;
  /** Pick a seat and notify the tap handler; returns the seat number. */
  tap(clientX: number, clientY: number): number | null;
  /**
   * Outline one seat (desktop hover), or clear it with null. `board` frames the
   * whiteboard instead (pass the result of `pickWhiteboard`); every call
   * replaces the previous hover, so `setHover(null)` clears both.
   */
  setHover(n: number | null, board?: boolean): void;
  /** True when the point is over the whiteboard (north wall in view). */
  pickWhiteboard(clientX: number, clientY: number): boolean;
  /** Register the handler for a tap on the whiteboard; the last registration wins. */
  onWhiteboardClick(cb: () => void): void;
  /**
   * Show the shared drawing on the whiteboard: an image URL, a decoded image or
   * canvas, or null for the painted board the theme glb ships with.
   */
  setWhiteboard(image: string | BoardImage | null): Promise<void>;
  /** Diorama only: pick a quality tier ('auto' re-detects). No-op for Pixel. */
  setQuality(setting: QualitySetting): void;
  /** Diorama only: the tier in use, or null for Pixel. */
  quality(): QualityTier | null;
  /**
   * Art tools (scripts/tv-pi): hold every seated person in this idle pose (null: rest) and draw the
   * room's live content (monitor screens, snow, tree lights) as it looks `seconds` into its loop.
   * Neither needs the idle loop, so both work with reduced motion.
   */
  holdPose(pose: AvatarIdlePose | null, lifeSeconds?: number): void;
  dispose(): void;
}

function colour(index: number): number {
  return Number.parseInt(PALETTE[index].slice(1), 16);
}

function seatNumberFromName(name: string | null): number | null {
  const match = name?.match(/^(?:seat|avatar-seat)-(\d+)$/);
  return match ? Number.parseInt(match[1], 10) : null;
}

interface LoadedRoom {
  room: RoomScene;
  /** Pixel-pass palette for habbo; the old app palette for diorama chrome. */
  palette: number[];
}

function themePalette(theme: RoomTheme, root: Object3D): number[] {
  if (theme !== 'habbo') {
    return DEFAULT_PALETTE;
  }
  const built = buildHabboPalette(collectThemeColours(root));
  return built.length > 0 ? built : DEFAULT_PALETTE;
}

async function loadRoom(
  loader: GLTFLoader,
  theme: RoomTheme
): Promise<LoadedRoom> {
  const spec = roomSpec();
  const config = ROOM_THEMES[theme];

  try {
    const gltf = await loader.loadAsync(`${config.base}room.glb`);
    applyThemeMaterials(gltf.scene, theme);
    // The palette reads the material colours: take it before batching moves
    // the colours into vertex attributes.
    const palette = themePalette(theme, gltf.scene);
    // The diorama is already ~60 draws: merging it would only cost the
    // front-to-back draw order (more overdraw), so only habbo is batched.
    if (theme === 'habbo') {
      batchStaticMeshes(gltf.scene);
    }
    return {
      room: buildThemeRoomScene(spec, gltf.scene),
      palette
    };
  } catch (error) {
    // Themes are exported by a separate pipeline and may not be present yet.
    // The room keeps working on the generated furniture glb in that case.
    console.warn(
      `room3d: ${config.base}room.glb unavailable, using furniture.glb`,
      error
    );
  }

  const gltf = await loader.loadAsync('/room3d/furniture.glb');
  const assets: Record<string, Object3D> = {};
  for (const child of gltf.scene.children) {
    if (child.name) {
      assets[child.name] = child;
    }
  }
  const room = buildRoomScene(spec, assets);
  return { room, palette: themePalette(theme, room.root) };
}

/** CUSTOM-R1: repo defaults (and saved overrides) through the R3 looks store. */
async function defaultLooks(): Promise<AvatarLooks | null> {
  try {
    const { looks, changedSlugs } = await import('../characters/store');
    await looks.loadDefaults();
    return {
      effectiveLooks: () => looks.effectiveLooks(),
      subscribe: (run) => looks.subscribe(() => run(undefined)),
      changed: changedSlugs
    };
  } catch {
    return null;
  }
}

export async function mountRoom(
  canvas: HTMLCanvasElement,
  options: RoomMountOptions = {}
): Promise<RoomHandle> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const theme = options.theme ?? readStoredTheme();
  const config = ROOM_THEMES[theme];
  const reducedMotion = options.reducedMotion ?? false;
  const spec = roomSpec();

  const loaded = await loadRoom(loader, theme);
  const room = loaded.room;

  // CUSTOM-R1: the assembler is habbo only; the diorama keeps its baked people.
  const assembled =
    theme === 'habbo' && (options.assembled ?? assembledPeopleEnabled());
  let looks = options.looks ?? null;
  if (assembled && !looks) {
    looks = await defaultLooks();
  }

  // Diorama-only code (toon materials, light rig, post passes) loads here,
  // before anything lit is built; the habbo path never fetches it.
  const diorama =
    theme === 'diorama'
      ? await Promise.all([import('./toon'), import('./diorama-post')]).then(
          ([toon, post]) => ({ toon, post })
        )
      : null;

  // Habbo's pixel-art pass (shaders, palette snap, outlines) is its own chunk:
  // only the habbo theme downloads it.
  const createPixelPass =
    theme === 'habbo' ? (await import('./pixel-pass')).createPixelPass : undefined;

  const renderer = createRoomRenderer(canvas, {
    createPixelPass,
    palette: loaded.palette,
    reducedMotion,
    elevation: config.elevation,
    pixelPass: config.pixelPass,
    snapPalette: theme !== 'habbo',
    avatarScale: options.avatarScale ?? config.avatarScale,
    antialias: config.antialias,
    createPost: diorama?.post.createDioramaPost,
    quality: options.quality ?? readStoredQuality(),
    onQualityChange: options.onQualityChange,
    maxPixelRatio: options.maxPixelRatio,
    maxFps: options.maxFps,
    controlReservePx: options.controlReservePx
  });

  // The room's own life (time of day, screens, snow, sparkles) is a separate
  // lazy chunk, habbo only; calls made before it loads are replayed.
  let life: RoomLife | null = null;
  let wantedHour: number | null = null;

  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.add(room.root);
  // The shared whiteboard: click target, hover frame and the drawing texture.
  const board = createWhiteboardLayer(room.root);
  if (diorama) {
    diorama.toon.createDioramaLights(scene);
  }

  // Hover outline, built here so the room builders stay focused on the room.
  // It sits just outside the small seat ring and follows the chair anchor.
  const hoverGeometry = new RingGeometry(HOVER_INNER, HOVER_OUTER, 40);
  hoverGeometry.rotateX(-Math.PI / 2);
  const hoverMaterial = new MeshBasicMaterial({
    color: colour(HOVER_COLOUR),
    depthWrite: false
  });
  const hoverRing = new Mesh(hoverGeometry, hoverMaterial);
  hoverRing.name = 'seat-hover';
  hoverRing.scale.set(HOVER_RADIUS, 1, HOVER_RADIUS);
  hoverRing.position.y = 0.012;
  hoverRing.visible = false;
  scene.add(hoverRing);

  const avatars = createAvatarLayer({
    room,
    theme,
    base: config.base,
    loader,
    reducedMotion,
    requestFrame: renderer.requestFrame,
    assembled,
    looks: looks ?? undefined,
    onSeats: async (seatKeys, screens) => {
      shownSeats = new Map(seatKeys);
      shownScreens = new Map(screens);
      await props.sync(seatKeys);
      const entries = new Map<number, SeatScreen>();
      for (const [seat, key] of seatKeys) {
        entries.set(seat, { key, screen: screens.get(seat) });
      }
      life?.setSeats(entries);
      applyOccupancy();
      renderer.requestFrame();
    }
  });

  // Person-specific desk items follow their owner to the booked seat.
  const props = createPropLayer({
    root: room.root,
    theme,
    base: config.base,
    loader,
    requestFrame: renderer.requestFrame
  });

  // One DOM name chip above every seated person's head, in both themes.
  const labels = createNameChipLayer(canvas);

  const extras =
    options.extras?.({
      root: room.root,
      scene,
      loader,
      theme,
      base: config.base,
      reducedMotion,
      requestFrame: renderer.requestFrame
    }) ?? null;

  const initial = initialViewState(
    typeof window === 'undefined' ? 1280 : window.innerWidth
  );
  let view: ViewIndex = options.view ?? initial.view;
  let zoom = clampZoom(options.zoom ?? initial.zoom);

  let seatStates = new Map<number, SeatDiscState>();
  let selected: number | null = null;
  let occupants = new Map<number, Occupant>();
  let occupantRun = 0;
  let shownSeats = new Map<number, string>();
  let shownScreens = new Map<number, ScreenKind | undefined>();
  let seatTapHandler: ((n: number) => void) | null = null;
  let boardClickHandler: (() => void) | null = null;
  let boardRun = 0;

  function applySeat(n: number): void {
    room.setSeatState(n, seatStates.get(n) ?? 'free', selected === n);
  }

  function applyOccupancy(): void {
    for (const seat of spec.seats) {
      room.setOccupied(seat.number, avatars.has(seat.number));
    }
  }

  function setSeatStates(states: Map<number, SeatDiscState>): void {
    seatStates = new Map(states);
    for (const seat of spec.seats) {
      applySeat(seat.number);
    }
    renderer.requestFrame();
  }

  function setSelected(n: number | null): void {
    if (n !== null && !spec.seats.some((seat) => seat.number === n)) {
      return;
    }
    const previous = selected;
    selected = n;
    if (previous !== null) applySeat(previous);
    if (n !== null) applySeat(n);
    renderer.requestFrame();
  }

  async function setOccupants(map: Map<number, Occupant>): Promise<void> {
    occupants = new Map(map);
    const run = ++occupantRun;
    // The avatar layer owns the seat keys now: it reports them (with the
    // look's screen) through `onSeats`, so props and screens follow a look
    // change too.
    await avatars.sync(occupants);
    if (run !== occupantRun) {
      return;
    }
    renderer.requestFrame();
  }

  let shownDate = '';
  function setDate(date: string): void {
    if (date === shownDate) {
      return;
    }
    shownDate = date;
    room.setDate?.(date);
    life?.setDate(date);
    renderer.requestFrame();
  }

  function setHour(hour: number): void {
    wantedHour = hour;
    life?.setHour(hour);
  }

  function setView(k: ViewIndex, animate = true): void {
    view = k;
    room.setView(k);
    board.setView(k);
    renderer.setView(k, animate);
  }

  function turn(dir: -1 | 1): ViewIndex {
    const next = turnView(view, dir);
    setView(next, true);
    return next;
  }

  function pick(clientX: number, clientY: number): number | null {
    return seatNumberFromName(renderer.pick(clientX, clientY));
  }

  function pickWhiteboard(clientX: number, clientY: number): boolean {
    return board.active() && renderer.pick(clientX, clientY) === WHITEBOARD_HIT_NAME;
  }

  function tap(clientX: number, clientY: number): number | null {
    const hit = renderer.pick(clientX, clientY);
    const n = seatNumberFromName(hit);
    if (n !== null) {
      seatTapHandler?.(n);
    } else if (hit === WHITEBOARD_HIT_NAME && board.active()) {
      boardClickHandler?.();
    }
    return n;
  }

  let boardHover = false;
  function setBoardHover(on: boolean): void {
    if (on === boardHover) {
      return;
    }
    boardHover = on;
    board.setHover(on);
    canvas.style.cursor = on ? 'pointer' : '';
    renderer.requestFrame();
  }

  function setHover(n: number | null, onBoard = false): void {
    setBoardHover(onBoard);
    if (n === null || !spec.seats.some((seat) => seat.number === n)) {
      hoverRing.visible = false;
      avatars.setLift(null);
      renderer.requestFrame();
      return;
    }
    const anchor = room.seatAnchor(n);
    hoverRing.position.set(anchor.position.x, 0.012, anchor.position.z);
    hoverRing.visible = true;
    avatars.setLift(n);
    renderer.requestFrame();
  }

  function onSeatTap(cb: (n: number) => void): void {
    seatTapHandler = cb;
  }

  function onWhiteboardClick(cb: () => void): void {
    boardClickHandler = cb;
  }

  async function setWhiteboard(image: string | BoardImage | null): Promise<void> {
    const run = ++boardRun;
    let source: BoardImage | null;
    if (typeof image === 'string') {
      try {
        source = await new ImageLoader().loadAsync(image);
      } catch (error) {
        console.warn('room3d: whiteboard image failed to load', error);
        return;
      }
    } else {
      source = image;
    }
    if (run !== boardRun || disposed) {
      return;
    }
    board.setImage(source);
    renderer.requestFrame();
  }

  renderer.setScene(scene);
  setSeatStates(seatStates);
  applyOccupancy();
  setView(view, false);
  renderer.setZoom(zoom);
  renderer.setBeforeRender((camera) => {
    life?.update();
    avatars.update(camera);
    // Chips fade out while the room turns and back in when it settles.
    labels.setDimmed?.(renderer.isTurning());
    const extraAnchors = extras?.nameAnchors?.();
    labels.update(
      camera,
      extraAnchors && extraAnchors.length > 0
        ? [...avatars.nameAnchors(), ...extraAnchors]
        : avatars.nameAnchors()
    );
  });
  const timeScale = options.timeScale && options.timeScale > 0 ? options.timeScale : 1;
  renderer.startIdle((rawSeconds) => {
    const seconds = rawSeconds * timeScale;
    const activity = avatars.tick(seconds);
    const koi = props.tick(seconds);
    const lively = life?.tick(seconds);
    const extra = extras?.tick(seconds) ?? null;
    const ambient = [lively?.ambientMs ?? null, extra].filter((ms): ms is number => ms !== null);
    return idleInterval(
      lively?.burst ? 'burst' : activity,
      koi,
      ambient.length > 0 ? Math.min(...ambient) : null
    );
  });
  renderer.requestFrame();

  let disposed = false;

  void import('./life').then(({ createRoomLife }) => {
    if (disposed) {
      return;
    }
    life = createRoomLife(room.root, {
      reducedMotion,
      requestFrame: renderer.requestFrame,
      theme
    });
    life.setDate(shownDate || new Date().toISOString().slice(0, 10));
    if (wantedHour !== null) {
      life.setHour(wantedHour, true);
    }
    avatars.setFx(life.fx);
    const lifeSeats = new Map<number, SeatScreen>();
    for (const [seat, key] of shownSeats) {
      lifeSeats.set(seat, { key, screen: shownScreens.get(seat) });
    }
    life.setSeats(lifeSeats);
    renderer.requestFrame();
  });

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    occupantRun += 1;
    hoverRing.visible = false;
    canvas.style.cursor = '';
    extras?.dispose();
    board.dispose();
    labels.dispose();
    props.dispose();
    avatars.dispose();
    room.dispose();
    hoverGeometry.dispose();
    hoverMaterial.dispose();
    renderer.dispose();
    scene.clear();
    occupants.clear();
  }

  return {
    setView,
    turn,
    setZoom: (next: number) => {
      zoom = clampZoom(next);
      renderer.setZoom(zoom);
    },
    pan: (dx: number, dy: number) => renderer.pan(dx, dy),
    setOccupants,
    setDate,
    setHour,
    setSeatStates,
    setSelected,
    onSeatTap,
    pick,
    tap,
    setHover,
    pickWhiteboard,
    onWhiteboardClick,
    setWhiteboard,
    setQuality: (setting: QualitySetting) => renderer.setQuality(setting),
    quality: () => renderer.quality(),
    holdPose: (pose: AvatarIdlePose | null, lifeSeconds?: number) => {
      avatars.holdPose(pose);
      if (lifeSeconds !== undefined) {
        life?.tick(lifeSeconds);
      }
      renderer.requestFrame();
    },
    dispose
  };
}
