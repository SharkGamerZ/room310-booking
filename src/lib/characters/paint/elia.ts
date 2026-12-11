import type { PartPaintContext, PixelCanvas, Rgb } from '../paint';

/**
 * Elia's painter (task M1a), ported from `paint_shirt_elia` of scripts/characters/lib/legacy_atlas.py: the
 * dark red and black buffalo check of his flannel shirt. The blazer stays a flat `main` colour; only the
 * cells the printed shirt samples (`torso-front`, `torso-back`, `side`, `shoulder`) are painted, so no other
 * cell changes. The check is one 8 x 8 texel period: a burgundy ground, black crossings, a thin darker
 * line and a lighter crossing every eight texels, about two art pixels per check at room scale. Pure
 * function of the canvas, no import of values from paint.ts (paint.ts imports this file), so no cycle.
 */

const BASE: Rgb = [0x8a, 0x33, 0x40];
const DARK: Rgb = [0x4a, 0x1a, 0x22];
const BLACK: Rgb = [0x18, 0x0d, 0x10];
const LIGHT: Rgb = [0x9c, 0x44, 0x50];
const BRIGHT: Rgb = [0xb4, 0x5a, 0x60];

/** The cells the shirt body samples, in the legacy painter's order. */
const SHIRT_CELLS = ['torso-front', 'torso-back', 'side', 'shoulder'] as const;

function texel(x: number, y: number): Rgb {
  const bx = x % 8;
  const by = y % 8;
  let colour = BASE;
  if (bx < 2 && by < 2) {
    colour = BLACK;
  } else if (bx < 2 || by < 2) {
    colour = DARK;
  } else if (bx === 6 || by === 6) {
    colour = LIGHT;
  }
  if (bx === 6 && by === 6) {
    colour = BRIGHT;
  }
  return colour;
}

/** The `shirt-button` top: the flannel check painted into the four cloth cells. */
export function paintShirtPlaid(canvas: PixelCanvas, context: PartPaintContext): void {
  for (const name of SHIRT_CELLS) {
    const cell = context.cells[name];
    const w = cell[2] - cell[0];
    const h = cell[3] - cell[1];
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        canvas.set(cell[0] + x, cell[1] + y, texel(x, y));
      }
    }
  }
}

export const ELIA_PART_PAINTERS = { 'shirt-button': paintShirtPlaid };
