import type { AtlasCell } from '../atlas';
import type { PartPaintContext, PixelCanvas, Rgb, TattooPainter } from '../paint';

/**
 * Lorenzo's painters (task M2), ported from `paint_shirt_lorenzo` of scripts/characters/lib/legacy_atlas.py:
 * the heather speckle and the neck rib of his tee, and the ink on his left arm. Pure functions of the
 * canvas, no imports of values from paint.ts (paint.ts imports this file), so there is no import cycle.
 */

/** The legacy heather: speckle and rib are fixed offsets from the tee colour (#8e8f91 in the legacy glb). */
const HEATHER_DARK: Rgb = [-9, -9, -7];
const HEATHER_LIGHT: Rgb = [11, 11, 11];
const RIB: Rgb = [-17, -17, -17];
/** The legacy lighter ink is the ink plus this. */
const INK_LIGHT: Rgb = [14, 14, 13];
/** The legacy black watch band at the wrist (fixed, never recoloured). */
const WATCH: Rgb = [0x1e, 0x1e, 0x22];

function parse(hex: string): Rgb {
  const value = Number.parseInt(hex.replace(/^#/, ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function shift(base: Rgb, by: Rgb): Rgb {
  return [0, 1, 2].map((index) => Math.min(255, Math.max(0, base[index] + by[index]))) as unknown as Rgb;
}

/**
 * The `tee-crew-heather` top: the chest and the back get a sparse speckle (it survives nearest sampling
 * as slightly uneven grey, never as a print) and a rib band right under the neck. The side and the
 * shoulder cells stay the plain tee colour that `paintClothBand` already laid down.
 */
export function paintHeatherTee(canvas: PixelCanvas, context: PartPaintContext): void {
  const base = parse(context.base);
  const dark = shift(base, HEATHER_DARK);
  const light = shift(base, HEATHER_LIGHT);
  const rib = shift(base, RIB);
  for (const name of ['torso-front', 'torso-back'] as const) {
    const cell: AtlasCell = context.cells[name];
    const width = cell[2] - cell[0];
    const height = cell[3] - cell[1];
    for (let y = 1; y < height; y += 3) {
      for (let x = (y * 5) % 7; x < width; x += 7) {
        canvas.cellRect(cell, x, y, x + 1, y + 1, (x + y) % 2 === 1 ? dark : light);
      }
    }
    // crew-neck rib, the collar band right under the neck
    canvas.cellRect(cell, 7, height - 2, width - 7, height, rib);
  }
}

/**
 * Forearm ink: a watch at the wrist, a sun burst, a coiled snake and two thin lines above the elbow, in a cell
 * of 32 x 64 texels laid along the arm from the wrist (row 0) to the sleeve hem (row 63), the elbow at row 40.
 * The marks are broken so skin shows between them. `ink` is the tattoo's colour; the legacy ink is #68606a.
 */
export const paintForearmInk: TattooPainter = (canvas, cell, ink) => {
  const inkLight = shift(ink, INK_LIGHT);

  // two thin diagonal lines wrapping above the elbow, dashed where the arm turns away from the camera
  for (const [y0, gaps] of [
    [45, [4, 24]],
    [51, [12, 29]]
  ] as const) {
    for (let x = 0; x < 32; x += 1) {
      if (gaps.some((gap) => gap <= x && x <= gap + 2)) {
        continue;
      }
      const y = y0 + Math.round(x * 0.09);
      canvas.cellRect(cell, x, y, x + 1, y + 2, (x + y0) % 9 === 0 ? inkLight : ink);
    }
  }

  const arc = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    a0: number,
    a1: number,
    width: number,
    skip: ReadonlyArray<readonly [number, number]>
  ): void => {
    const steps = 40;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      if (skip.some(([from, to]) => from <= t && t <= to)) {
        continue;
      }
      const angle = a0 + (a1 - a0) * t;
      const x = cx + rx * Math.cos(angle);
      const y = cy + ry * Math.sin(angle);
      canvas.cellRect(
        cell,
        Math.trunc(x - width / 2),
        Math.trunc(y - width / 2),
        Math.trunc(x + width / 2) + 1,
        Math.trunc(y + width / 2) + 1,
        ink
      );
    }
  };
  const rad = (degrees: number): number => (degrees * Math.PI) / 180;

  // the coiled snake: broken loops from below the elbow to the wrist, with wide skin gaps so it never
  // joins into a solid dark sleeve
  arc(16, 33, 11, 4.5, rad(200), rad(500), 2.0, [[0.22, 0.4], [0.62, 0.78]]);
  arc(16, 26, 11.5, 4.5, rad(20), rad(330), 2.0, [[0.16, 0.34], [0.56, 0.7], [0.88, 0.96]]);
  arc(16, 19, 10, 4.0, rad(200), rad(500), 2.0, [[0.2, 0.38], [0.66, 0.82]]);

  // small sun burst between the snake and the watch: a one-texel centre with eight single-texel rays
  const cx = 16.0;
  const cy = 11.0;
  canvas.cellRect(cell, Math.trunc(cx), Math.trunc(cy), Math.trunc(cx) + 1, Math.trunc(cy) + 1, ink);
  for (let k = 0; k < 8; k += 1) {
    const angle = (k * Math.PI) / 4 + 0.2;
    const x = cx + Math.cos(angle) * 3.5;
    const y = cy + Math.sin(angle) * 3.5;
    canvas.cellRect(cell, Math.trunc(x), Math.trunc(y), Math.trunc(x) + 1, Math.trunc(y) + 1, ink);
  }

  // the black watch: a dark band right at the wrist, plus a small round face
  canvas.cellRect(cell, 0, 1, 32, 5, WATCH);
  canvas.cellRect(cell, 14, 0, 19, 6, WATCH);
};

export const LORENZO_PART_PAINTERS = { 'tee-crew-heather': paintHeatherTee };
export const LORENZO_TATTOOS = { 'forearm-ink': paintForearmInk };
