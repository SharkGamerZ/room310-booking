/**
 * Draws the two sprite atlases of one look in this browser (src/lib/tvbake/geometry.ts says what they are).
 *
 * It is the render of `npm run tv-pi:art` (src/lib/tvbake/stage.ts) run on the look the site shows, with the
 * cut-out of scripts/tv-pi/pack_art.py (src/lib/tvbake/cut.ts), and it writes the cells the office screen
 * reads. Lazy chunk: the room page only loads it when a look has no sprite yet.
 */
import type { Look } from '../characters/types';
import { cutCell, type Pixels } from './cut';
import { BAKE_GEOMETRY, BAKE_SEATS, WALK_REF, bakeHash, type BakeKind } from './geometry';
import { checkPngHeader } from './png';
import { createStage, STAGE_HEIGHT, STAGE_WIDTH, type Stage } from './stage';

/** The reference hour and date of every sprite: the room at noon on an ordinary day (no December tree). */
const REF_HOUR = 12;
const NORMAL_DATE = '2026-06-10';
/** The stand pose and the three walk phases of scripts/tv-pi/build-art.mjs. */
const WALK_PHASES: Record<string, number | null> = { stand: null, w0: 0, w1: Math.PI / 2, w2: (3 * Math.PI) / 2 };
/** A seated sprite smaller than this many pixels means the person was not drawn at all. */
const MIN_SEAT_PIXELS = 400;
/** A camera that puts the walker's foot further than this from the art's is not the art's camera. */
const FOOT_TOLERANCE = 1.5;

export interface BakedLook {
  hash: string;
  seat: Blob;
  walk: Blob;
}

export interface BakeOptions {
  /** Called as the work moves: a short phrase and 0..1. */
  onProgress?: (phase: string, done: number) => void;
  /** Give up (the page is closing or the tab is hidden). */
  cancelled?: () => boolean;
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('could not encode the sprite'))), 'image/png');
  });
}

function hiddenHost(): { host: HTMLDivElement; canvas: HTMLCanvasElement } {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  // In the viewport but invisible and out of the way: the room pauses a canvas that is off screen.
  host.style.cssText = `position:fixed;left:0;top:0;width:${STAGE_WIDTH}px;height:${STAGE_HEIGHT}px;opacity:0;pointer-events:none;z-index:-1;overflow:hidden`;
  const canvas = document.createElement('canvas');
  canvas.style.cssText = `display:block;width:${STAGE_WIDTH}px;height:${STAGE_HEIGHT}px`;
  host.append(canvas);
  document.body.append(host);
  return { host, canvas };
}

/** A picture of the stage canvas as bytes, copied right away (the next frame replaces it). */
function grabber(source: HTMLCanvasElement): () => Pixels {
  const [width, height] = BAKE_GEOMETRY.canvas;
  const copy = document.createElement('canvas');
  copy.width = width;
  copy.height = height;
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D is not available');
  return () => {
    if (source.width !== width || source.height !== height) {
      throw new Error(`the room drew ${source.width}x${source.height}, the art is ${width}x${height}`);
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0);
    const image = ctx.getImageData(0, 0, width, height);
    return { width, height, data: image.data };
  };
}

function atlasCanvas(size: [number, number]): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size[0];
  canvas.height = size[1];
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available');
  return { canvas, ctx };
}

const paint = (ctx: CanvasRenderingContext2D, rgba: Uint8ClampedArray, w: number, h: number, x: number, y: number): void => {
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), w, h), x, y);
};

async function drawSeats(stage: Stage, grab: () => Pixels, reference: Pixels, look: Look, options: BakeOptions): Promise<HTMLCanvasElement> {
  const { canvas, ctx } = atlasCanvas(BAKE_GEOMETRY.seatAtlas);
  const occupant = { name: look.name, isGuest: false, personId: look.id };
  for (const [index, seat] of BAKE_SEATS.entries()) {
    if (options.cancelled?.()) throw new Error('cancelled');
    options.onProgress?.('seats', index / BAKE_SEATS.length);
    await stage.seated(occupant, seat, REF_HOUR);
    const cell = BAKE_GEOMETRY.seats[String(seat)];
    const result = cutCell(grab(), reference, { x: cell.at[0], y: cell.at[1], w: cell.rect[2], h: cell.rect[3] });
    if (result.inside < MIN_SEAT_PIXELS) throw new Error(`seat ${seat}: nothing was drawn`);
    paint(ctx, result.rgba, cell.rect[2], cell.rect[3], cell.rect[0], cell.rect[1]);
  }
  return canvas;
}

async function drawWalker(stage: Stage, grab: () => Pixels, look: Look, options: BakeOptions): Promise<HTMLCanvasElement> {
  const { walk } = BAKE_GEOMETRY;
  const { canvas, ctx } = atlasCanvas(walk.atlas);
  await stage.bg(REF_HOUR);
  const reference = grab();
  const foot = stage.project(WALK_REF.x, 0, WALK_REF.z);
  if (!foot) throw new Error('the room has no camera yet');
  const [fx, fy] = [foot[0] * BAKE_GEOMETRY.scale, foot[1] * BAKE_GEOMETRY.scale];
  if (Math.abs(fx - walk.foot[0]) > FOOT_TOLERANCE || Math.abs(fy - walk.foot[1]) > FOOT_TOLERANCE) {
    throw new Error(`the camera is not the art's: foot at ${fx.toFixed(1)},${fy.toFixed(1)}`);
  }
  const total = walk.headings * walk.poses.length;
  let done = 0;
  for (let heading = 0; heading < walk.headings; heading += 1) {
    for (const [row, pose] of walk.poses.entries()) {
      if (options.cancelled?.()) throw new Error('cancelled');
      options.onProgress?.('walker', done / total);
      done += 1;
      await stage.walker({ key: look.id, look, x: WALK_REF.x, z: WALK_REF.z, yaw: (heading * Math.PI) / 4, phase: WALK_PHASES[pose] });
      const result = cutCell(grab(), reference, { x: walk.at[0], y: walk.at[1], w: walk.cell[0], h: walk.cell[1] });
      if (result.inside < MIN_SEAT_PIXELS / 2) throw new Error(`walker ${heading}-${pose}: nothing was drawn`);
      paint(ctx, result.rgba, walk.cell[0], walk.cell[1], heading * walk.cell[0], row * walk.cell[1]);
    }
  }
  return canvas;
}

/**
 * Bake one look. `looks` is every look the site knows (the effective ones), so a name resolves to the same
 * person it does in the room. Throws on anything that would make a wrong sprite: nothing drawn, another
 * camera, a size the Worker would refuse.
 */
export async function bakeLook(look: Look, looks: Readonly<Record<string, Look>>, options: BakeOptions = {}): Promise<BakedLook> {
  const { host, canvas } = hiddenHost();
  let stage: Stage | null = null;
  try {
    stage = await createStage({ canvas, pixelRatio: BAKE_GEOMETRY.scale, looks, preserveDrawingBuffer: true });
    stage.setDate(NORMAL_DATE);
    options.onProgress?.('room', 0);
    await stage.bg(REF_HOUR);
    const grab = grabber(canvas);
    const reference = grab();
    const seatCanvas = await drawSeats(stage, grab, reference, look, options);
    const walkCanvas = await drawWalker(stage, grab, look, options);
    const out: BakedLook = { hash: bakeHash(look), seat: await toBlob(seatCanvas), walk: await toBlob(walkCanvas) };
    for (const kind of ['seat', 'walk'] as BakeKind[]) {
      const check = checkPngHeader(new Uint8Array(await out[kind].arrayBuffer()), kind);
      if (!check.ok) throw new Error(`the ${kind} sprite is not acceptable: ${check.reason}`);
    }
    return out;
  } finally {
    stage?.dispose();
    host.remove();
  }
}
