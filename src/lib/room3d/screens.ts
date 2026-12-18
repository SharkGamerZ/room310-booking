/**
 * Live monitor content for the habbo room: what each seated person is doing.
 *
 * The room glb draws every monitor with a dark panel and five static code
 * lines. When someone sits at a seat, a small canvas texture (a 48-pixel wide
 * sprite, nearest-filtered, so it reads as a few art pixels) is laid over the
 * centre panel: code scrolling for the developers, a terminal with a blinking
 * cursor, slides, a LaTeX page, a loss plot, a browser. The canvases are
 * redrawn at 4 fps, which is as cheap as the koi screen.
 *
 * Content is deterministic per person (same key, same screen), the way the
 * idle pose is.
 */

import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
  type Object3D
} from 'three';
import type { AvatarKey } from './avatar';

export type ScreenKind = 'code' | 'terminal' | 'slides' | 'paper' | 'plot' | 'browser';

/** One sitter as the room life sees it: a key plus the look's screen choice. */
export interface SeatScreen {
  key: string;
  screen?: ScreenKind;
}

export type SeatKey = string | SeatScreen;

/** The person key of a seat entry, with or without a screen override. */
export function seatKeyOf(entry: SeatKey): string {
  return typeof entry === 'string' ? entry : entry.key;
}

/** The look's screen wins, then the per-person guess, then a browser. */
export function screenKind(key: string, screen?: ScreenKind): ScreenKind {
  return screen ?? (SCREEN_BY_PERSON as Record<string, ScreenKind>)[key] ?? 'browser';
}

/** What each person usually has open (a light-hearted guess, easy to change). */
export const SCREEN_BY_PERSON: Record<AvatarKey, ScreenKind> = {
  lorenzo: 'code',
  matteo: 'terminal',
  chiara: 'slides',
  francesco: 'paper',
  vladimiro: 'plot',
  elia: 'code',
  marco: 'terminal',
  andrea: 'code',
  taha: 'paper',
  desensi: 'slides',
  pontarelli: 'paper',
  saverio: 'terminal',
  guest: 'browser'
};

/** Redraw rate of the screens, ms. */
export const SCREEN_MS = 250;

function hash(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

/** Small deterministic generator: same seed, same numbers. */
export function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let v = state;
    v = Math.imul(v ^ (v >>> 15), v | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

const SYNTAX = ['#7FD6E6', '#F2C24E', '#9AD36A', '#E7E9EC', '#E58BB0', '#B79CF2'];

export interface Drawing {
  width: number;
  height: number;
}

/** Minimal 2D surface the drawings use (a canvas context, or a test double). */
export interface Surface {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, w: number, h: number): void;
}

/** Row length (in cells) of line `row` of a scrolling listing. Pure, tested. */
export function lineLength(seed: number, row: number, max: number): number {
  const random = rng(seed + row * 7919);
  const roll = random();
  if (roll < 0.14) {
    return 0;
  }
  return Math.max(2, Math.round(random() * max));
}

function drawCode(g: Surface, w: number, h: number, t: number, seed: number): void {
  g.fillStyle = '#12171E';
  g.fillRect(0, 0, w, h);
  const rowH = 3;
  const rows = Math.floor(h / rowH);
  const scroll = Math.floor(t * 1.5);
  for (let r = 0; r < rows; r += 1) {
    const line = r + scroll;
    const indent = (lineLength(seed, line, 6) % 3) * 3;
    const len = lineLength(seed + 1, line, w - indent - 8);
    if (len === 0) {
      continue;
    }
    let x = 2 + indent;
    let colour = hash(`${seed}-${line}`);
    while (x < 2 + indent + len) {
      const part = 3 + (colour % 7);
      g.fillStyle = SYNTAX[colour % SYNTAX.length];
      g.fillRect(x, r * rowH + 1, Math.min(part, 2 + indent + len - x), 1);
      x += part + 1;
      colour = Math.imul(colour, 1103515245) + 12345;
      colour >>>= 0;
    }
  }
  // Gutter and a blinking caret on the last line.
  g.fillStyle = '#26303C';
  g.fillRect(0, 0, 1, h);
  if (Math.floor(t * 2) % 2 === 0) {
    g.fillStyle = '#F2F5F7';
    g.fillRect(2 + (lineLength(seed + 1, rows - 1 + scroll, w - 8) % (w - 10)), (rows - 1) * rowH + 1, 1, 2);
  }
}

function drawTerminal(g: Surface, w: number, h: number, t: number, seed: number): void {
  g.fillStyle = '#0A0F0C';
  g.fillRect(0, 0, w, h);
  const rowH = 3;
  const rows = Math.floor(h / rowH);
  const scroll = Math.floor(t * 0.8);
  for (let r = 0; r < rows; r += 1) {
    const line = r + scroll;
    const len = lineLength(seed + 3, line, w - 10);
    const prompt = hash(`${seed}-p-${line}`) % 4 === 0;
    if (prompt) {
      g.fillStyle = '#5FE08A';
      g.fillRect(2, r * rowH + 1, 2, 1);
      g.fillStyle = '#C9D6CE';
      g.fillRect(6, r * rowH + 1, Math.max(3, len % (w - 12)), 1);
    } else if (len > 0) {
      g.fillStyle = hash(`${seed}-e-${line}`) % 9 === 0 ? '#F2C24E' : '#6FB48A';
      g.fillRect(2, r * rowH + 1, len, 1);
    }
  }
  if (Math.floor(t * 2) % 2 === 0) {
    g.fillStyle = '#E8FFF0';
    g.fillRect(2, (rows - 1) * rowH, 2, 3);
  }
}

function drawSlides(g: Surface, w: number, h: number, t: number, seed: number): void {
  const slide = Math.floor(t / 9) + seed;
  const random = rng(slide);
  g.fillStyle = '#EEF1F5';
  g.fillRect(0, 0, w, h);
  g.fillStyle = ['#2F62C4', '#C2413B', '#2E9AA3', '#7B4FB2'][hash(String(slide)) % 4];
  g.fillRect(0, 0, w, 4);
  g.fillStyle = '#2A2E33';
  g.fillRect(4, 7, Math.round(w * (0.35 + random() * 0.3)), 2);
  const bullets = 2 + Math.floor(random() * 2);
  for (let b = 0; b < bullets && 12 + b * 4 + 2 <= h; b += 1) {
    g.fillStyle = '#8A93A0';
    g.fillRect(4, 12 + b * 4, 2, 2);
    g.fillStyle = '#4A525C';
    g.fillRect(8, 12 + b * 4, Math.round(8 + random() * (w * 0.4)), 1);
  }
  if (random() > 0.4) {
    g.fillStyle = '#C9D4E4';
    g.fillRect(w - 16, h - 11, 12, 8);
    g.fillStyle = '#2F62C4';
    g.fillRect(w - 14, h - 8, 2, 5);
    g.fillRect(w - 10, h - 10, 2, 7);
    g.fillRect(w - 6, h - 6, 2, 3);
  }
}

function drawPaper(g: Surface, w: number, h: number, t: number, seed: number): void {
  g.fillStyle = '#4B5260';
  g.fillRect(0, 0, w, h);
  const pageW = Math.round(w * 0.5);
  const x0 = Math.round((w - pageW) / 2);
  g.fillStyle = '#F7F6F1';
  g.fillRect(x0, 0, pageW, h);
  const scroll = Math.floor(t * 0.6);
  const rows = Math.floor(h / 2);
  for (let r = 1; r < rows; r += 1) {
    const line = r + scroll;
    const kind = hash(`${seed}-q-${line}`) % 7;
    if (kind === 0) {
      continue;
    }
    g.fillStyle = kind === 1 ? '#2F5FA8' : '#3A3F47';
    const len = kind === 1 ? Math.round(pageW * 0.4) : Math.round(pageW * (0.55 + (hash(`${line}`) % 40) / 100));
    g.fillRect(x0 + (kind === 1 ? Math.round(pageW * 0.3) : 2), r * 2, Math.min(len, pageW - 4), 1);
  }
}

function drawPlot(g: Surface, w: number, h: number, t: number, seed: number): void {
  g.fillStyle = '#101722';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#26303E';
  g.fillRect(2, h - 3, w - 4, 1);
  g.fillRect(2, 2, 1, h - 4);
  const random = rng(seed);
  const colours = ['#7FD6E6', '#F2C24E', '#E58BB0'];
  const reveal = Math.min(w - 6, 6 + Math.floor((t % 24) * 1.6));
  for (let curve = 0; curve < 3; curve += 1) {
    g.fillStyle = colours[curve];
    const base = 5 + curve * 3 + random() * 2;
    for (let x = 0; x < reveal; x += 1) {
      const decay = Math.exp(-x / (14 + curve * 5));
      const noise = (hash(`${seed}-${curve}-${x}`) % 100) / 100;
      const y = Math.round(h - 5 - (h - 10) * (0.12 + 0.7 * decay) + noise * 1.5 - base * 0.1);
      g.fillRect(3 + x, Math.max(2, Math.min(h - 4, y)), 1, 1);
    }
  }
}

function drawBrowser(g: Surface, w: number, h: number, t: number, seed: number): void {
  g.fillStyle = '#EEF0F2';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#C8CDD3';
  g.fillRect(0, 0, w, 3);
  g.fillStyle = '#FFFFFF';
  g.fillRect(3, 1, w - 12, 1);
  const scroll = Math.floor(t * 0.7);
  for (let b = 0; b < 4; b += 1) {
    const line = b + scroll;
    g.fillStyle = hash(`${seed}-b-${line}`) % 3 === 0 ? '#2F62C4' : '#A8AEB6';
    g.fillRect(4, 6 + b * 4, Math.round(10 + (hash(`${line}`) % (w - 22))), 2);
  }
}

const DRAW: Record<ScreenKind, (g: Surface, w: number, h: number, t: number, seed: number) => void> = {
  code: drawCode,
  terminal: drawTerminal,
  slides: drawSlides,
  paper: drawPaper,
  plot: drawPlot,
  browser: drawBrowser
};

/** Draw one frame of a screen kind onto any 2D surface. */
export function drawScreen(
  kind: ScreenKind,
  g: Surface,
  width: number,
  height: number,
  seconds: number,
  seed: number
): void {
  DRAW[kind](g, width, height, Math.max(0, seconds), seed);
}

interface FaceRect {
  centre: Vector3;
  width: number;
  height: number;
  /** +1 when the sitter is on the +z side of the screen, -1 on the -z side. */
  side: 1 | -1;
}

const FACE_NORMAL_MIN = 0.995;

/**
 * Bounding box of the front face of a monitor's centre panel. The room mesh
 * has the panel as 'habbo-r-screen' triangles; only triangles that face the
 * sitter within ~6 degrees count, which leaves out the side panels of a
 * curved monitor (turned 16 degrees) and the back faces.
 */
export function screenFace(node: Object3D, side: 1 | -1): FaceRect | null {
  node.updateWorldMatrix(true, true);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const ab = new Vector3();
  const ac = new Vector3();
  let found = false;
  node.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) {
      return;
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!materials.some((material) => material.name === 'habbo-r-screen')) {
      return;
    }
    const geometry = mesh.geometry as BufferGeometry;
    const position = geometry.getAttribute('position');
    const index = geometry.index;
    const count = index ? index.count : position.count;
    for (let i = 0; i + 2 < count; i += 3) {
      const ia = index ? index.getX(i) : i;
      const ib = index ? index.getX(i + 1) : i + 1;
      const ic = index ? index.getX(i + 2) : i + 2;
      a.fromBufferAttribute(position, ia).applyMatrix4(mesh.matrixWorld);
      b.fromBufferAttribute(position, ib).applyMatrix4(mesh.matrixWorld);
      c.fromBufferAttribute(position, ic).applyMatrix4(mesh.matrixWorld);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      const normal = ab.cross(ac).normalize();
      if (normal.z * side < FACE_NORMAL_MIN) {
        continue;
      }
      found = true;
      for (const point of [a, b, c]) {
        min.min(point);
        max.max(point);
      }
    }
  });
  if (!found) {
    return null;
  }
  const width = max.x - min.x;
  const height = max.y - min.y;
  if (width < 0.1 || height < 0.08) {
    return null;
  }
  return {
    centre: new Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, side > 0 ? max.z : min.z),
    width,
    height,
    side
  };
}

interface ScreenSlot {
  seat: number;
  face: FaceRect;
  group: Group;
  mesh: Mesh;
  texture: CanvasTexture;
  canvas: HTMLCanvasElement;
  kind: ScreenKind;
  seed: number;
}

/** Sitters of the north row (seats 1-5) face +z; the south row faces -z. */
function sitterSide(seat: number): 1 | -1 {
  // North-row sitters are on the -z side of their monitor and look at +z.
  return seat <= 5 ? -1 : 1;
}

export interface ScreenLayer {
  /** Show live content at the seats in the map (seat -> person key or look screen). */
  setSeats(seatKeys: ReadonlyMap<number, SeatKey>): void;
  /** Redraw; returns ms to the next redraw, or null with nothing shown. */
  tick(seconds: number): number | null;
  /** Brightness of the screens, 1 by day to 1.25 at night (a little bloom). */
  readonly slots: number;
  /** World rectangle of every shown screen (glow pools read these). */
  faces(): { seat: number; centre: Vector3; width: number; side: 1 | -1 }[];
  dispose(): void;
}

const CANVAS_WIDTH = 48;

export function createScreenLayer(room: Object3D, parent: Object3D): ScreenLayer {
  const slots = new Map<number, ScreenSlot>();
  const shown = new Set<number>();

  function slotFor(seat: number): ScreenSlot | null {
    const existing = slots.get(seat);
    if (existing) {
      return existing;
    }
    const node = room.getObjectByName(`monitor-${seat}`);
    if (!node) {
      return null;
    }
    const face = screenFace(node, sitterSide(seat));
    if (!face) {
      return null;
    }
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_WIDTH;
    canvas.height = Math.max(12, Math.round((CANVAS_WIDTH * face.height) / face.width));
    const texture = new CanvasTexture(canvas);
    texture.magFilter = NearestFilter;
    texture.minFilter = NearestFilter;
    texture.generateMipmaps = false;
    texture.colorSpace = SRGBColorSpace;
    const material = new MeshBasicMaterial({ map: texture });
    material.userData.noGrade = true;
    const geometry = new PlaneGeometry(face.width * 0.99, face.height * 0.97);
    const mesh = new Mesh(geometry, material);
    mesh.name = `screen-seat-${seat}`;
    mesh.raycast = () => undefined;
    // The plane faces +z by default; flip it for a sitter on the -z side.
    if (face.side < 0) {
      mesh.rotation.y = Math.PI;
    }
    const group = new Group();
    group.name = `screen-${seat}`;
    group.position.copy(face.centre);
    group.position.z += face.side * 0.0008;
    group.add(mesh);
    group.visible = false;
    parent.add(group);
    const slot: ScreenSlot = {
      seat,
      face,
      group,
      mesh,
      texture,
      canvas,
      kind: 'code',
      seed: seat
    };
    slots.set(seat, slot);
    return slot;
  }

  function setSeats(seatKeys: ReadonlyMap<number, SeatKey>): void {
    shown.clear();
    for (const slot of slots.values()) {
      slot.group.visible = false;
    }
    for (const [seat, entry] of seatKeys) {
      const slot = slotFor(seat);
      if (!slot) {
        continue;
      }
      const key = seatKeyOf(entry);
      slot.kind = screenKind(key, typeof entry === 'string' ? undefined : entry.screen);
      slot.seed = hash(`${key}-${seat}`) % 100000;
      slot.group.visible = true;
      shown.add(seat);
      redraw(slot, 0);
    }
  }

  function redraw(slot: ScreenSlot, seconds: number): void {
    const context = slot.canvas.getContext('2d');
    if (!context) {
      return;
    }
    drawScreen(slot.kind, context, slot.canvas.width, slot.canvas.height, seconds, slot.seed);
    slot.texture.needsUpdate = true;
  }

  function tick(seconds: number): number | null {
    if (shown.size === 0) {
      return null;
    }
    for (const seat of shown) {
      const slot = slots.get(seat);
      if (slot) {
        redraw(slot, seconds);
      }
    }
    return SCREEN_MS;
  }

  function faces(): { seat: number; centre: Vector3; width: number; side: 1 | -1 }[] {
    return [...shown].flatMap((seat) => {
      const slot = slots.get(seat);
      return slot
        ? [{ seat, centre: slot.face.centre.clone(), width: slot.face.width, side: slot.face.side }]
        : [];
    });
  }

  function dispose(): void {
    for (const slot of slots.values()) {
      parent.remove(slot.group);
      slot.mesh.geometry.dispose();
      (slot.mesh.material as MeshBasicMaterial).dispose();
      slot.texture.dispose();
    }
    slots.clear();
    shown.clear();
  }

  return {
    setSeats,
    tick,
    get slots() {
      return slots.size;
    },
    faces,
    dispose
  };
}
