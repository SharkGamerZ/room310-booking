import type { PartPaintContext, PixelCanvas, Rgb } from '../paint';

/**
 * Andrea's painter (task M7), ported from `paint_hoodie_print` of scripts/characters/lib/legacy_atlas.py: the
 * small yellow script across the chest of his hoodie. The hoodie body is the flat `main` colour; only the
 * sub-rectangle of the `torso-front` cell that the print decal of the part samples is painted, so no other
 * cell changes. The yellow is fixed, like every legacy print colour. Pure function of the canvas, no import of
 * values from paint.ts (paint.ts imports this file), so there is no import cycle.
 */

/** The legacy colours of the script, a yellow and a darker yellow for every sixth column. */
const PRINT_YELLOW: Rgb = [0xf2, 0xce, 0x4a];
const PRINT_YELLOW_DARK: Rgb = [0xd5, 0xae, 0x2c];

/** The sub-rectangle of the cell (fractions u0, v0, u1, v1) the decal of `hoodie-pullover` samples. */
const PRINT_SUB = [0.1, 0.1, 0.92, 0.36] as const;

function parse(hex: string): Rgb {
  const value = Number.parseInt(hex.replace(/^#/, ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** The `hoodie-pullover` top: the chest print on top of the plain hoodie colour. */
export function paintHoodiePrint(canvas: PixelCanvas, context: PartPaintContext): void {
  const base = parse(context.base);
  const cell = context.cells['torso-front'];
  const [u0, v0, u1, v1] = PRINT_SUB;
  const cw = cell[2] - cell[0];
  const ch = cell[3] - cell[1];
  const bx0 = u0 * cw;
  const by0 = v0 * ch;
  const w = (u1 - u0) * cw;
  const h = (v1 - v0) * ch;
  canvas.cellRect(cell, Math.trunc(u0 * cw), Math.trunc(v0 * ch), Math.trunc(u1 * cw) + 1, Math.trunc(v1 * ch) + 1, base);

  const px = (x: number, y: number, colour: Rgb = PRINT_YELLOW): void => {
    const ix = Math.trunc(bx0 + x);
    const iy = Math.trunc(by0 + y);
    canvas.cellRect(cell, ix, iy, ix + 1, iy + 1, colour);
  };

  // a short cursive line, gently rising: the word reads as a yellow script smear at room scale
  const wi = Math.trunc(w);
  for (let x = 2; x < wi - 2; x += 1) {
    const t = (x - 2) / Math.max(1, w - 4);
    const y = 3.2 + 2.0 * Math.sin(t * Math.PI * 3.4) + 1.4 * t;
    px(x, y, x % 6 === 0 ? PRINT_YELLOW_DARK : PRINT_YELLOW);
    px(x, y + 1);
  }
  // two ascenders and a loop, the tall letters of the script
  for (const [ax, top] of [
    [0.16, 13],
    [0.58, 14]
  ] as const) {
    for (let s = 3; s < top; s += 1) {
      px(Math.trunc(w * ax) + 1, s);
      px(Math.trunc(w * ax) + 2, s);
    }
    for (let s = 0; s < 2; s += 1) {
      px(Math.trunc(w * ax) + 2 + s, top - 1);
    }
  }
  // a dot over the tail
  px(Math.trunc(w * 0.8), Math.trunc(h) - 3);
  px(Math.trunc(w * 0.8) + 1, Math.trunc(h) - 3);
}

export const ANDREA_PART_PAINTERS = { 'hoodie-pullover': paintHoodiePrint };
