/**
 * The shared whiteboard on the wall of the 2D room (/tv2d).
 *
 * The site's board is one picture (1024 x 660, the real 152 x 98 cm board). /api/tv/pi carries its
 * version (the newest save id); the display fetches the picture once per new version, shrinks it to
 * the pixel grid of the room art (one board pixel = one art pixel = `layout.scale` art units) and
 * keeps that small sprite. The scene draws the sprite over the painted board of the room picture.
 *
 * Nothing here runs on a timer: a new version costs one fetch, one decode and one redraw.
 *
 * Geometry. The north wall is the plane z = BOARD_FACE.z of the 3D room, and the art camera is the
 * affine map `Layout.project`, so the board face is a parallelogram: its edges up and down stay
 * vertical, its top edge steps down `slope` pixels for every pixel to the right (2:1 isometric).
 * The sprite is drawn column by column so the stairs land on the art's pixel grid.
 */

import type { Layout } from './layout';

/**
 * The drawable face of the board in metres, the same numbers as BOARD_FACE in
 * src/lib/room3d/whiteboard.ts (a test keeps them equal; that file pulls in three.js, so it is not
 * imported here).
 */
export const BOARD_FACE = { x0: 0.47, x1: 1.99, y0: 0.92, y1: 1.9, z: 0.0765 } as const;

/** Pixel size of the sprite's source: the board picture the worker accepts. */
export const BOARD_SOURCE = { width: 1024, height: 660 } as const;

/**
 * Thin marker strokes fade when 1024 pixels shrink to under 100. Their darkness is multiplied by
 * this before the picture is placed, so handwriting stays readable on the wall.
 */
export const INK_GAIN = 1.9;

export interface BoardGeometry {
  /** Top-left corner of the sprite in art pixels. */
  x: number;
  y: number;
  /** Board pixels across and down (one is `scale` art pixels). */
  cols: number;
  rows: number;
  /** Art pixels per board pixel. */
  scale: number;
  /** Board pixels the top edge steps down per column to the right (0.5 in the art). */
  slope: number;
  /** Sprite size in art pixels: the columns step down, so it is taller than the board. */
  width: number;
  height: number;
}

/** Where the board face is in the art picture and how many pixels it has. */
export function boardGeometry(layout: Layout): BoardGeometry {
  const scale = layout.scale > 0 ? layout.scale : 1;
  const { x0, x1, y0, y1, z } = BOARD_FACE;
  const [left, top] = layout.project(x0, y1, z);
  const [right, rightTop] = layout.project(x1, y1, z);
  const [, bottom] = layout.project(x0, y0, z);
  const cols = Math.max(1, Math.round((right - left) / scale));
  const rows = Math.max(1, Math.round((bottom - top) / scale));
  const slope = (rightTop - top) / (right - left);
  const steps = Math.round((cols - 1) * slope);
  return {
    x: Math.round(left),
    y: Math.round(top),
    cols,
    rows,
    scale,
    slope,
    width: cols * scale,
    height: (rows + Math.max(0, steps)) * scale
  };
}

/** How many board pixels column `col` sits below the first column. */
export function columnDrop(geo: BoardGeometry, col: number): number {
  return Math.round(col * geo.slope);
}

/** Multiply the darkness of every pixel (255 - value) by `gain`; alpha is left alone. */
export function boostInk(data: Uint8ClampedArray, gain: number): void {
  for (let i = 0; i < data.length; i += 4) {
    for (let c = 0; c < 3; c += 1) {
      data[i + c] = 255 - Math.min(255, Math.round((255 - data[i + c]) * gain));
    }
  }
}

/**
 * Shrink the picture to the board's pixel grid, boost the ink, then lay it on the wall: a canvas of
 * `geo.width` x `geo.height` art pixels, transparent outside the parallelogram.
 */
export function pixelateBoard(source: CanvasImageSource, geo: BoardGeometry): HTMLCanvasElement {
  const cells = document.createElement('canvas');
  cells.width = geo.cols;
  cells.height = geo.rows;
  const cctx = cells.getContext('2d', { willReadFrequently: true });
  if (cctx === null) throw new Error('Canvas 2D is not available');
  cctx.fillStyle = '#ffffff';
  cctx.fillRect(0, 0, geo.cols, geo.rows);
  cctx.imageSmoothingEnabled = true;
  cctx.imageSmoothingQuality = 'high';
  cctx.drawImage(source, 0, 0, geo.cols, geo.rows);
  const image = cctx.getImageData(0, 0, geo.cols, geo.rows);
  boostInk(image.data, INK_GAIN);
  cctx.putImageData(image, 0, 0);

  const out = document.createElement('canvas');
  out.width = geo.width;
  out.height = geo.height;
  const octx = out.getContext('2d');
  if (octx === null) throw new Error('Canvas 2D is not available');
  octx.imageSmoothingEnabled = false;
  for (let col = 0; col < geo.cols; col += 1) {
    octx.drawImage(
      cells,
      col,
      0,
      1,
      geo.rows,
      col * geo.scale,
      columnDrop(geo, col) * geo.scale,
      geo.scale,
      geo.rows * geo.scale
    );
  }
  return out;
}

// ---- following the version -----------------------------------------------------------------------

/**
 * Keeps the board on the wall in step with the version in /api/tv/pi. `update` is called with every
 * poll; the picture is fetched only when the version is new, and one fetch runs at a time.
 *
 *  - an unchanged version does nothing (no request),
 *  - `null` (nobody has drawn) removes the drawing and leaves the painted board,
 *  - a failed fetch keeps the last good picture and is tried again by the next `update`,
 *  - a version that arrives while another is loading wins; the older picture is dropped.
 */
export class BoardSync<Picture, Sprite> {
  private shown: number | null = null;
  private wanted: number | null = null;
  private loading: number | null = null;
  private dead = false;

  constructor(
    private readonly fetchPicture: (version: number) => Promise<Picture>,
    private readonly build: (picture: Picture) => Sprite,
    private readonly apply: (sprite: Sprite | null) => void
  ) {}

  /** The version on the wall, or null. */
  get version(): number | null {
    return this.shown;
  }

  destroy(): void {
    this.dead = true;
  }

  update(version: number | null | undefined): void {
    if (this.dead || version === undefined) return; // an older server sends no board field
    this.wanted = version;
    if (version === null) {
      if (this.shown !== null) {
        this.shown = null;
        this.apply(null);
      }
      return;
    }
    if (version === this.shown || version === this.loading || this.loading !== null) return;
    void this.load(version);
  }

  private async load(version: number): Promise<void> {
    this.loading = version;
    let sprite: Sprite | null = null;
    try {
      sprite = this.build(await this.fetchPicture(version));
    } catch {
      sprite = null; // keep what is on the wall; the next poll asks again
    }
    this.loading = null;
    if (this.dead) return;
    if (sprite !== null && this.wanted === version) {
      this.shown = version;
      this.apply(sprite);
    }
    if (this.wanted !== this.shown && this.wanted !== null && this.wanted !== version) this.update(this.wanted);
  }
}

/** Fetch one saved board and decode it. Same origin: the display cookie opens it (only the current version). */
export async function fetchBoardPicture(version: number): Promise<ImageBitmap | HTMLImageElement> {
  const response = await fetch(`/api/whiteboard/image/${version}`, {
    credentials: 'same-origin',
    signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(20_000) : undefined
  });
  if (!response.ok) throw new Error(`whiteboard image ${response.status}`);
  const blob = await response.blob();
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}
