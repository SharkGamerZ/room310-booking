/**
 * Dynamic-import entry point for the 3D room view.
 *
 * `mountRoom` is the only thing the app loads on demand: it pulls three.js,
 * the glb loader, the room scene builder and the avatars into a chunk that
 * stays out of the initial bundle. The selected day and hour come from the
 * app props.
 */

import {
  Color,
  ImageLoader,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  Scene,
  Vector3,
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
import { createNameChipLayer, type NameAnchor } from './labels';
import {
  assembledPeopleEnabled,
  createAvatarLayer,
  type AvatarIdlePose,
  type AvatarLooks
} from './avatar';
import { createPropLayer } from './person-props';
import type { ScreenKind, SeatScreen } from './screens';
import { ROOM_THEMES, buildHabboPalette, type RoomTheme } from './theme';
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
  /** Starting view. */
  view?: ViewIndex;
  /** Starting zoom. */
  zoom?: number;
  /** Animation clock factor: 1 normal, 0.1 shows every effect ten times slower (dev stills). */
  timeScale?: number;
  /** Cap on the device pixel ratio (the wall display passes 1). Default 3. */
  maxPixelRatio?: number;
  /** Art tools (scripts/tv-pi, src/lib/tvbake): draw at exactly this pixel ratio, whatever the device has. */
  pixelRatio?: number;
  /** Art tools: keep the drawing buffer so the canvas can be copied after a frame. */
  preserveDrawingBuffer?: boolean;
  /** Cap on drawn frames per second (the wall display passes 30). Default none. */
  maxFps?: number;
  /** Art-grid refinement of the people: 1 draws them once on the room grid (cheaper). Default: the theme's. */
  avatarScale?: number;
  /** Bottom band kept free for controls, px. Default: the app's reserve; the wall display has none. */
  controlReservePx?: number;
  /** Phone stage: bottom band kept free for the turn buttons, px. Default 0 (the old phone framing). */
  phoneBandPx?: number;
  /**
   * CUSTOM-R1: assemble the people from character parts (T20: always on, the
   * per-person glbs are archived).
   */
  assembled?: boolean;
  /**
   * CUSTOM-R1: looks per roster slug, usually the R3 `looks` store. Without
   * it the room loads `room3d/habbo/characters.json` (repo defaults).
   */
  looks?: AvatarLooks;
  /** Hint chips for the app: a "+" over each bookable empty chair and a "Whiteboard" label. Off for the wall display. */
  hints?: boolean;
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
   * the sky and the evening glow. Until it is called the room keeps its
   * neutral midday look.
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
  /** Pixel-pass palette built from the glb colours. */
  palette: number[];
}

function themePalette(root: Object3D): number[] {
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
    const palette = themePalette(gltf.scene);
    batchStaticMeshes(gltf.scene);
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
  return { room, palette: themePalette(room.root) };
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

  const theme: RoomTheme = options.theme ?? 'habbo';
  const config = ROOM_THEMES[theme];
  const reducedMotion = options.reducedMotion ?? false;
  const spec = roomSpec();

  const loaded = await loadRoom(loader, theme);
  const room = loaded.room;

  const assembled = options.assembled ?? assembledPeopleEnabled();
  let looks = options.looks ?? null;
  if (assembled && !looks) {
    looks = await defaultLooks();
  }

  // The pixel-art pass (shaders, palette snap, outlines) is its own chunk.
  const { createPixelPass } = await import('./pixel-pass');

  const renderer = createRoomRenderer(canvas, {
    createPixelPass,
    palette: loaded.palette,
    reducedMotion,
    elevation: config.elevation,
    pixelPass: config.pixelPass,
    snapPalette: false,
    avatarScale: options.avatarScale ?? config.avatarScale,
    maxPixelRatio: options.maxPixelRatio,
    pixelRatio: options.pixelRatio,
    preserveDrawingBuffer: options.preserveDrawingBuffer,
    maxFps: options.maxFps,
    controlReservePx: options.controlReservePx,
    phoneBandPx: options.phoneBandPx
  });

  // The room's own life (time of day, screens, snow, sparkles) is a separate
  // lazy chunk; calls made before it loads are replayed.
  let life: RoomLife | null = null;
  let wantedHour: number | null = null;

  const scene = new Scene();
  scene.background = new Color(BACKGROUND);
  scene.add(room.root);
  // The shared whiteboard: click target, hover frame and the drawing texture.
  const board = createWhiteboardLayer(room.root);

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

  // One DOM name chip above every seated person's head.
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

  // Hint chips: "+" over a bookable empty chair (hidden once a seat is selected), "Whiteboard" over the board.
  const hintSpots = spec.seats.map((seat) => {
    const { position, height } = room.seatAnchor(seat.number);
    return { n: seat.number, at: new Vector3(position.x, (height ?? 0.5) + 0.25, position.z) };
  });
  const boardSpot = new Vector3(1.23, 2.0, 0.08);
  function hintAnchors(): NameAnchor[] {
    const out: NameAnchor[] = [];
    if (selected === null) {
      for (const { n, at } of hintSpots) {
        const state = seatStates.get(n) ?? 'free';
        if (!avatars.has(n) && (state === 'free' || state === 'released' || state === 'partial')) {
          out.push({ id: `free-${n}`, text: '+', position: at, kind: 'free' });
        }
      }
    }
    if (board.active()) out.push({ id: 'board', text: 'Whiteboard', position: boardSpot, kind: 'board' });
    return out;
  }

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
    const hints = options.hints ? hintAnchors() : [];
    labels.update(camera, [...avatars.nameAnchors(), ...(extraAnchors ?? []), ...hints]);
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
      requestFrame: renderer.requestFrame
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
