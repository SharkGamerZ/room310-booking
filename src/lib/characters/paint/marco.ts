import type { AtlasCell } from '../atlas';
import type { PartPaintContext, PixelCanvas, Rgb } from '../paint';

/**
 * Marco's painter (task M6), ported from `paint_tee_marco` of scripts/characters/lib/legacy_atlas.py: the
 * cells of his printed crew-neck tee. The body is the flat tee colour with a sparse heather speckle and a
 * darker rib band under the neck; the chest carries two rows of blocky dark letters and the small round
 * skull emblem of the photo. Pure functions of the canvas, no imports of values from paint.ts (paint.ts
 * imports this file), so there is no import cycle.
 */

/** The heather, rib and print offsets of the legacy colours (#b9b9b6 ground). */
const HEATHER_LIGHT: Rgb = [10, 10, 10];
const HEATHER_DARK: Rgb = [-16, -16, -16];
const RIB: Rgb = [-29, -29, -30];
/** The print ink: dark slate and its lighter step. */
const INK: Rgb = [0x3b, 0x3c, 0x40];
const INK_LIGHT: Rgb = [0x4e, 0x4f, 0x54];

function parse(hex: string): Rgb {
  const value = Number.parseInt(hex.replace(/^#/, ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function shift(base: Rgb, by: Rgb): Rgb {
  return [0, 1, 2].map((index) => Math.min(255, Math.max(0, base[index] + by[index]))) as unknown as Rgb;
}

/**
 * The `tee-crew-print-marco` top: every cloth cell is the tee colour, the chest and the back get the
 * sparse heather speckle, the front and the back the crew-neck rib at the top, and the front also the
 * printed type and the emblem. `main` is the tee colour; the ink stays the legacy slate.
 */
export function paintTeeMarco(canvas: PixelCanvas, context: PartPaintContext): void {
  const base = parse(context.base);
  const light = shift(base, HEATHER_LIGHT);
  const dark = shift(base, HEATHER_DARK);
  const rib = shift(base, RIB);

  for (const name of ['torso-front', 'torso-back', 'side', 'shoulder'] as const) {
    const cell: AtlasCell = context.cells[name];
    const width = cell[2] - cell[0];
    const height = cell[3] - cell[1];
    canvas.fillCell(cell, base);
    // sparse heather speckle, the same trick as Lorenzo's tee
    for (let y = 1; y < height; y += 4) {
      for (let x = (y * 3) % 9; x < width; x += 9) {
        canvas.cellRect(cell, x, y, x + 1, y + 1, (x + y) % 2 === 1 ? dark : light);
      }
    }
  }
  for (const name of ['torso-front', 'torso-back'] as const) {
    const cell: AtlasCell = context.cells[name];
    const width = cell[2] - cell[0];
    const height = cell[3] - cell[1];
    // crew-neck rib, the collar band right under the neck
    canvas.cellRect(cell, 8, height - 2, width - 8, height, rib);
  }

  const cell: AtlasCell = context.cells['torso-front'];

  /** A row of blocky letters: dark blocks with a one-texel notch, so the row breaks into type. */
  const letters = (x0: number, y0: number, count: number, w = 4, h = 5, gap = 1): void => {
    for (let k = 0; k < count; k += 1) {
      const lx = x0 + k * (w + gap);
      canvas.cellRect(cell, lx, y0, lx + w, y0 + h, k % 3 === 1 ? INK_LIGHT : INK);
      canvas.cellRect(cell, lx + w - 1, y0 + h - 3, lx + w, y0 + h - 1, dark);
      if (k % 2) {
        canvas.cellRect(cell, lx, y0 + 1, lx + 1, y0 + 2, dark);
      }
    }
  };

  // the arc over the chest and a shorter line under it
  letters(13, 48, 8, 4, 5, 1);
  letters(20, 39, 6, 4, 5, 2);

  // small round emblem under the type: a dark disc with a lighter cross, the skull mark
  const cx = 32;
  const cy = 28;
  const r = 5;
  for (let y = cy - r; y < cy + r + 1; y += 1) {
    for (let x = cx - r; x < cx + r + 1; x += 1) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        canvas.cellRect(cell, x, y, x + 1, y + 1, INK);
      }
    }
  }
  canvas.cellRect(cell, cx - 1, cy - 3, cx + 1, cy + 3, dark);
  canvas.cellRect(cell, cx - 3, cy - 1, cx + 3, cy + 1, dark);
}

export const MARCO_PART_PAINTERS = { 'tee-crew-print-marco': paintTeeMarco };
