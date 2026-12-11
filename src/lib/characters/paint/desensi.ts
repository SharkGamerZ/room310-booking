import type { PartPaintContext, PixelCanvas, Rgb } from '../paint';

/**
 * De Sensi's painter (task M9), ported from `paint_shirt_desensi` of scripts/characters/lib/legacy_atlas.py:
 * the large mustard and navy buffalo check of his flannel shirt, painted across the torso cells and the sleeve
 * cell. An ochre ground, navy bands crossing it (the crossings darkest) and a thin lighter line through the open
 * squares. One period is twelve texels, about three art pixels at room scale, so the check still reads in the
 * room view. The colours are the channels of the `shirt-flannel` part (`main` ground, `light` line, `check`
 * bands, `crossing` crossings) with the legacy values as defaults. Pure function of the canvas, no import of
 * values from paint.ts (paint.ts imports this file), so there is no import cycle.
 */

/** Texels in one period of the check, and how many of them are the navy band. */
const PERIOD = 12;
const BAND = 3;
/** The open squares carry a thin light line at this texel of the period. */
const LINE = 8;

/** The cells the shirt samples. */
const CELLS = ['torso-front', 'torso-back', 'side', 'shoulder', 'sleeve'] as const;

function parse(hex: string): Rgb {
  const value = Number.parseInt(hex.replace(/^#/, ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** The `shirt-flannel` top: the check on top of the plain `main` colour. */
export function paintFlannelCheck(canvas: PixelCanvas, context: PartPaintContext): void {
  const channel = (name: string): string => context.item.colors?.[name] ?? context.part.channels[name]?.default ?? '#000000';
  const ochre = parse(context.base);
  const ochreLight = parse(channel('light'));
  const navy = parse(channel('check'));
  const navyDark = parse(channel('crossing'));

  for (const name of CELLS) {
    const cell = context.cells[name];
    const width = cell[2] - cell[0];
    const height = cell[3] - cell[1];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const bx = x % PERIOD;
        const by = y % PERIOD;
        const navyX = bx < BAND;
        const navyY = by < BAND;
        let colour = ochre;
        if (navyX && navyY) {
          colour = navyDark;
        } else if (navyX || navyY) {
          colour = navy;
        } else if (bx === LINE || by === LINE) {
          colour = ochreLight;
        }
        canvas.cellRect(cell, x, y, x + 1, y + 1, colour);
      }
    }
  }
}

export const DESENSI_PART_PAINTERS = { 'shirt-flannel': paintFlannelCheck };
