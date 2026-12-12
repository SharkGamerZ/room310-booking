import type { PartPaintContext, PixelCanvas, Rgb } from '../paint';

/**
 * Painters of the variety tops (stream W14, tasks N5 and N6): the Breton navy stripe default, the chest stripe of
 * the striped polo and the floral print of the Hawaiian shirt. Each one is a pure function of the canvas and the
 * worn item (no randomness, no clock), writes only into the cloth cells of its own band and takes its colours
 * from the part's channels, so the editor's colour pickers work. No import of values from paint.ts (paint.ts
 * imports this file), so there is no cycle.
 */

const CLOTH_CELLS = ['torso-front', 'torso-back', 'side', 'shoulder', 'sleeve'] as const;
/** Texels in one half period of the Breton stripe, like `paintPattern` (STRIPE = 4). */
const STRIPE = 4;

function parse(hex: string): Rgb {
  const value = Number.parseInt(hex.replace(/^#/, ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function channel(context: PartPaintContext, name: string): Rgb {
  return parse(context.item.colors?.[name] ?? context.part.channels[name]?.default ?? '#000000');
}

/** Breton stripes: the pattern colour `b` defaults to navy when the look gives none (the plain pattern would use a darker `a`). */
export function paintBreton(canvas: PixelCanvas, context: PartPaintContext): void {
  const pattern = context.item.pattern;
  if (pattern?.colors?.b) {
    return;
  }
  const navy = parse('#1f3358');
  const cream = parse(context.base);
  for (const name of CLOTH_CELLS) {
    const cell = context.cells[name];
    const height = cell[3] - cell[1];
    const width = cell[2] - cell[0];
    for (let y = 0; y < height; y += 1) {
      canvas.cellRect(cell, 0, y, width, y + 1, y % (STRIPE * 2) >= STRIPE ? navy : cream);
    }
  }
}

/** Fill a rectangle of a cell, clipped to the cell. */
function fill(canvas: PixelCanvas, cell: readonly number[], x0: number, y0: number, x1: number, y1: number, colour: Rgb): void {
  const width = cell[2] - cell[0];
  const height = cell[3] - cell[1];
  const a = Math.max(0, Math.trunc(x0));
  const b = Math.max(0, Math.trunc(y0));
  const c = Math.min(width, Math.trunc(x1));
  const d = Math.min(height, Math.trunc(y1));
  if (a < c && b < d) {
    canvas.rect(cell[0] + a, cell[1] + b, cell[0] + c, cell[1] + d, colour);
  }
}

/** The striped polo: a broad chest stripe round the body and one ring on the short sleeves. */
export function paintPoloStripe(canvas: PixelCanvas, context: PartPaintContext): void {
  const stripe = channel(context, 'stripe');
  const bands: Record<string, [number, number]> = {
    'torso-front': [0.46, 0.66],
    'torso-back': [0.46, 0.66],
    side: [0.46, 0.66],
    sleeve: [0.32, 0.56]
  };
  for (const [name, [from, to]] of Object.entries(bands)) {
    const cell = context.cells[name];
    const height = cell[3] - cell[1];
    fill(canvas, cell, 0, Math.round(height * from), cell[2] - cell[0], Math.round(height * to), stripe);
  }
}

/** Blossom positions on a staggered grid of 3 x 3 steps per 64 texels, jittered by a fixed table. */
const JITTER: [number, number][] = [
  [3, 5],
  [-4, 2],
  [5, -3],
  [-2, -5],
  [4, 4],
  [-5, 3],
  [2, -4],
  [-3, 5],
  [5, 1]
];

function disc(canvas: PixelCanvas, cell: readonly number[], cx: number, cy: number, r: number, colour: Rgb): void {
  for (let dy = -r; dy <= r; dy += 1) {
    for (let dx = -r; dx <= r; dx += 1) {
      if (dx * dx + dy * dy <= r * r + r * 0.6) {
        fill(canvas, cell, cx + dx, cy + dy, cx + dx + 1, cy + dy + 1, colour);
      }
    }
  }
}

/** The Hawaiian shirt: pink blossoms with a yellow heart and green leaves on the `main` ground. */
export function paintHawaii(canvas: PixelCanvas, context: PartPaintContext): void {
  const flower = channel(context, 'flower');
  const heart = channel(context, 'heart');
  const leaf = channel(context, 'leaf');
  for (const name of CLOTH_CELLS) {
    const cell = context.cells[name];
    const width = cell[2] - cell[0];
    const height = cell[3] - cell[1];
    const small = name === 'sleeve' || name === 'side' || name === 'shoulder';
    const steps = small ? 2 : 3;
    const stepX = width / steps;
    const stepY = height / steps;
    const radius = small ? 5 : 6;
    for (let row = 0; row < steps; row += 1) {
      for (let col = 0; col < steps; col += 1) {
        const [jx, jy] = JITTER[(row * 3 + col) % JITTER.length];
        const stagger = row % 2 === 0 ? 0 : stepX / 2;
        const cx = Math.round(stepX * (col + 0.5) + jx + stagger) % width;
        const cy = Math.round(stepY * (row + 0.5) + jy);
        // leaves first (two strokes), then the blossom over them
        fill(canvas, cell, cx + radius, cy - 2, cx + radius + 7, cy + 1, leaf);
        fill(canvas, cell, cx - radius - 6, cy + 1, cx - radius, cy + 4, leaf);
        disc(canvas, cell, cx, cy, radius, flower);
        disc(canvas, cell, cx, cy, Math.max(1, Math.round(radius / 3)), heart);
      }
    }
  }
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as unknown as Rgb;
}

/** Cable knit: a 20 texel period of two dark valleys, a light cable six texels wide and plain knit between, the cable twisting one texel every five rows. */
export function paintCable(canvas: PixelCanvas, context: PartPaintContext): void {
  const base = parse(context.base);
  const light = mix(base, [255, 255, 255], 0.3);
  const dark = mix(base, [0, 0, 0], 0.22);
  for (const name of CLOTH_CELLS) {
    const cell = context.cells[name];
    const width = cell[2] - cell[0];
    const height = cell[3] - cell[1];
    for (let y = 0; y < height; y += 1) {
      const shift = Math.floor(y / 5) % 2;
      for (let x = 0; x < width; x += 1) {
        const k = (x + shift) % 20;
        const colour = k < 2 || (k >= 8 && k < 10) ? dark : k >= 2 && k < 8 ? light : base;
        canvas.cellRect(cell, x, y, x + 1, y + 1, colour);
      }
    }
  }
}

export const TOPS_PART_PAINTERS = {
  'sweater-cable': paintCable,
  'breton-stripes': paintBreton,
  'polo-stripe': paintPoloStripe,
  'shirt-hawaii': paintHawaii
};
