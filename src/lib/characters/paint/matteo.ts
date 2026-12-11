import type { AtlasCell } from '../atlas';
import type { PartPaintContext, PixelCanvas, Rgb } from '../paint';

/**
 * Matteo's painter (task M3), ported from `paint_jacket` of scripts/characters/lib/legacy_atlas.py: the cells
 * of his 90s track jacket. White body above a grey-teal lower part (the chevron between them rises from the
 * belly to the armpits), the raglan print of angular blue, light violet and black shards, the small logo on
 * the chest, the split of the sleeve and the white shoulder with two shards. Pure functions of the canvas,
 * no imports of values from paint.ts (paint.ts imports this file), so there is no import cycle.
 */

/** The legacy colours that are not channels: the print (blue, light violet, black). */
const PRINT_BLUE: Rgb = [0x4a, 0x46, 0xd8];
const PRINT_LIGHT: Rgb = [0x6e, 0x6a, 0xe2];
const PRINT_BLACK: Rgb = [0x1e, 0x1e, 0x26];

/** Where the white of the body ends in the middle (share of the cell height) and at the sides. */
const JACKET_WHITE = 0.3;
const JACKET_SIDE = 0.55;

function parse(hex: string): Rgb {
  const value = Number.parseInt(hex.replace(/^#/, ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Python's `round` (halves go to the even integer), which the legacy painter used for every cell edge. */
function pyRound(value: number): number {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest < 0.5) {
    return floor;
  }
  if (rest > 0.5) {
    return floor + 1;
  }
  return floor % 2 === 0 ? floor : floor + 1;
}

/** The legacy scanline polygon fill: spans at pixel centres, ends rounded half to even. */
function fillPolygon(canvas: PixelCanvas, cell: AtlasCell, points: ReadonlyArray<readonly [number, number]>, colour: Rgb): void {
  const pts = points.map(([x, y]) => [cell[0] + x, cell[1] + y] as const);
  const ys = pts.map((point) => point[1]);
  for (let y = Math.floor(Math.min(...ys)); y < Math.ceil(Math.max(...ys)); y += 1) {
    const centre = y + 0.5;
    const spans: number[] = [];
    for (let i = 0; i < pts.length; i += 1) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      if ((ay <= centre && centre < by) || (by <= centre && centre < ay)) {
        const t = (centre - ay) / (by - ay);
        spans.push(ax + t * (bx - ax));
      }
    }
    spans.sort((a, b) => a - b);
    for (let i = 0; i + 1 < spans.length; i += 2) {
      canvas.rect(pyRound(spans[i]), y, pyRound(spans[i + 1]), y + 1, colour);
    }
  }
}

/** One sharp triangular shard on a band running from (ax, az) to (bx, bz), at `t` along it. */
function shard(
  canvas: PixelCanvas,
  cell: AtlasCell,
  band: readonly [number, number, number, number],
  [t, offset, length, width, angle, colour]: readonly [number, number, number, number, number, Rgb]
): void {
  const [ax, az, bx, bz] = band;
  let px = ax + (bx - ax) * t;
  let pz = az + (bz - az) * t;
  const direction = Math.atan2(bz - az, bx - ax) + (angle * Math.PI) / 180;
  const dx = Math.cos(direction);
  const dz = Math.sin(direction);
  const nx = -dz;
  const nz = dx;
  px += nx * offset;
  pz += nz * offset;
  const halfLength = length / 2;
  const halfWidth = width / 2;
  fillPolygon(
    canvas,
    cell,
    [
      [px + dx * halfLength, pz + dz * halfLength],
      [px - dx * halfLength + nx * halfWidth, pz - dz * halfLength + nz * halfWidth],
      [px - dx * halfLength - nx * halfWidth, pz - dz * halfLength - nz * halfWidth]
    ],
    colour
  );
}

/**
 * The `track-jacket` top. `main` is the white, `accent` the grey-teal lower body and `trim` the darker teal of
 * the collar edge line and the sleeve split. The print colours are the legacy ones and stay fixed.
 */
export function paintTrackJacket(canvas: PixelCanvas, context: PartPaintContext): void {
  const white = parse(context.base);
  const teal = parse(context.item.colors?.accent ?? context.part.channels.accent?.default ?? '#7a9395');
  const tealDark = parse(context.item.colors?.trim ?? context.part.channels.trim?.default ?? '#486064');
  const { cells } = context;

  for (const name of ['torso-front', 'torso-back'] as const) {
    const cell = cells[name];
    const width = cell[2] - cell[0];
    const height = cell[3] - cell[1];
    // white body above the chevron, grey-teal below it: the boundary starts at mid-belly in the centre and
    // rises to the armpits
    canvas.cellRect(cell, 0, 0, width, height, white);
    for (let x = 0; x < width; x += 1) {
      const edge = JACKET_WHITE + (JACKET_SIDE - JACKET_WHITE) * Math.abs((2 * (x + 0.5)) / width - 1);
      canvas.cellRect(cell, x, 0, x + 1, pyRound(edge * height), teal);
    }
    // the raglan band: a line from the collar down to each armpit, printed with angular shards
    for (const side of [-1, 1]) {
      const band = [32 + side * 6.4, 56.0, 32 + side * 21.5, 38.5] as const;
      for (const entry of [
        [0.1, -2, 11, 5, 26, PRINT_BLUE],
        [0.25, 3, 9, 4, -30, PRINT_BLACK],
        [0.4, -3, 13, 6, 20, PRINT_LIGHT],
        [0.55, 2, 8, 4, -22, PRINT_BLUE],
        [0.7, -2, 10, 5, 30, PRINT_BLACK],
        [0.84, 3, 7, 3, -18, PRINT_LIGHT],
        [0.94, -1, 6, 3, 24, PRINT_BLUE]
      ] as const) {
        shard(canvas, cell, band, entry);
      }
    }
    // the small white logo on the wearer's left chest, below the V
    const logo = Math.trunc(JACKET_WHITE * 64) + 2;
    canvas.cellRect(cell, 45, logo, 48, Math.trunc(JACKET_WHITE * 64) + 6, white);
    canvas.cellRect(cell, 47, logo, 48, Math.trunc(JACKET_WHITE * 64) + 4, teal);
    canvas.cellRect(cell, 0, 0, width, 2, tealDark);
  }

  const sleeve = cells.sleeve;
  const sleeveWidth = sleeve[2] - sleeve[0];
  const sleeveHeight = sleeve[3] - sleeve[1];
  const split = pyRound((1 - 0.55) * sleeveHeight);
  canvas.cellRect(sleeve, 0, 0, sleeveWidth, sleeveHeight, white);
  canvas.cellRect(sleeve, 0, 0, sleeveWidth, split, teal);
  canvas.cellRect(sleeve, 0, split - 1, sleeveWidth, split + 1, tealDark);
  const sleeveBand = [2, 27, 30, 36] as const;
  for (const entry of [
    [0.26, -2, 10, 4, 24, PRINT_BLUE],
    [0.42, 2, 8, 3, -28, PRINT_BLACK],
    [0.58, -2, 11, 5, 18, PRINT_LIGHT],
    [0.74, 2, 8, 3, 32, PRINT_BLUE],
    [0.88, -1, 6, 3, -20, PRINT_BLACK]
  ] as const) {
    shard(canvas, sleeve, sleeveBand, entry);
  }

  const side = cells.side;
  const sideWidth = side[2] - side[0];
  const sideHeight = side[3] - side[1];
  canvas.cellRect(side, 0, 0, sideWidth, sideHeight, white);
  canvas.cellRect(side, 0, 0, sideWidth, pyRound(JACKET_SIDE * sideHeight), teal);

  const shoulder = cells.shoulder;
  const shoulderWidth = shoulder[2] - shoulder[0];
  const shoulderHeight = shoulder[3] - shoulder[1];
  canvas.cellRect(shoulder, 0, 0, shoulderWidth, shoulderHeight, white);
  fillPolygon(canvas, shoulder, [[8, 10], [20, 14], [14, 4], [4, 2]], PRINT_BLUE);
  fillPolygon(canvas, shoulder, [[20, 40], [28, 44], [22, 30], [16, 28]], PRINT_BLACK);
}

export const MATTEO_PART_PAINTERS = { 'track-jacket': paintTrackJacket };
