import { ATLAS_HEIGHT, ATLAS_LAYOUT, ATLAS_WIDTH, type AtlasCell } from './atlas';
import { deriveTone } from './palettes';
import type {
  Face,
  Look,
  PatternId,
  SlimIndex,
  SlimPart,
  WornItem
} from './types';
import { ANDREA_PART_PAINTERS } from './paint/andrea';
import { DESENSI_PART_PAINTERS } from './paint/desensi';
import { ELIA_PART_PAINTERS } from './paint/elia';
import { LORENZO_PART_PAINTERS, LORENZO_TATTOOS } from './paint/lorenzo';
import { MARCO_PART_PAINTERS } from './paint/marco';
import { MATTEO_PART_PAINTERS } from './paint/matteo';
import { TOPS_PART_PAINTERS } from './paint/tops';
import { own } from './util';

/**
 * The per-character atlas painter (spec 5.3). No three.js, no DOM: it writes
 * plain RGBA bytes, so it runs in the browser, in the worker and in node tests.
 *
 * Coordinates follow the layout contract (docs/characters/FORMAT.md section 4):
 * cells are `[x0, y0, x1, y1]` with the origin at the BOTTOM-left, like glTF UVs
 * and the legacy TEX_CELLS. The pixel buffer itself is stored top row first (the
 * way a three.js DataTexture with flipY = false and glTF UVs reads it), so the
 * painter flips y when it writes: `set(x, y)` takes y counted from the bottom.
 *
 * `faceGrid()` is `face_grid()` of scripts/characters/lib/face.py ported
 * exactly for the legacy styles; the other styles (narrow and wide eyes, thick
 * brows, wide nose, flat mouth, grin, freckles, beauty mark) are the new vocabulary of
 * task T5 on the same grid.
 */

export type Rgb = readonly [number, number, number];

export interface AtlasImage {
  width: number;
  height: number;
  /** RGBA, 8 bits, top row first. Unpainted texels are opaque white (like the legacy canvas). */
  data: Uint8Array;
}

/** Colours the legacy painter keeps as constants (palette.py `G`). */
export const FACE_COLORS = {
  eyeWhite: '#fbfbf6',
  lash: '#2e211c',
  lipLight: '#d99893',
  blush: '#efa393',
  /** Teeth of the `grin`: off-white, a little warm, so the row does not glare against the skin. */
  teeth: '#e9dfcc',
  /** The ink of freckles is this brown mixed into the skin, see `freckleShade`. */
  freckle: '#3a1c0e'
} as const;

/** The legacy light lip of Chiara's full mouth is this exact rose for her mouth colour. */
const LEGACY_LIP_LIGHT: Record<string, string> = { '#c06e6c': '#d99893' };

/**
 * The paler centre of a `full` lip for a mouth colour: Chiara's exact rose for her colour, the
 * mouth colour lifted a third towards white for any other.
 */
export function lipLightShade(mouth: string): string {
  return LEGACY_LIP_LIGHT[mouth.toLowerCase()] ?? mixHex(mouth, '#ffffff', 0.32);
}

/** Freckles and the beauty mark: a warm brown that shows on every skin tone. */
export function freckleShade(skin: string): string {
  return mixHex(skin, FACE_COLORS.freckle, 0.38);
}

/** Legacy nose shades by skin: `skin` to `skin-o`, `skin-o` and `skin-p` to `skin-t` (export.py). */
const LEGACY_NOSE: Record<string, string> = {
  '#e8b592': '#dda882',
  '#dda882': '#c08a63',
  '#c08a63': '#c08a63',
  '#d09e73': '#c08a63'
};

/** The shade under the nose bridge: exact for the four legacy skins, one soft dark step for any other. */
export function noseShade(skin: string): string {
  return LEGACY_NOSE[skin.toLowerCase()] ?? deriveToneBy(skin, 0.06);
}

function deriveToneBy(hex: string, amount: number): string {
  // deriveTone steps by 0.18; scale the step by mixing with the plain colour.
  const dark = deriveTone(hex, 'd1');
  return mixHex(hex, dark, amount / 0.18);
}

function mixHex(a: string, b: string, t: number): string {
  const ra = parseHex(a);
  const rb = parseHex(b);
  const out = ra.map((value, index) => Math.round(value + (rb[index] - value) * t));
  return `#${out.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
}

export function parseHex(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace(/^#/, ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

// ---------------------------------------------------------------- canvas

/** A tiny RGBA canvas. Every fill is hard-edged, no filtering. y is counted from the bottom. */
export class PixelCanvas implements AtlasImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;

  constructor(width = ATLAS_WIDTH, height = ATLAS_HEIGHT) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 4).fill(255);
  }

  set(x: number, y: number, colour: Rgb): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) {
      return;
    }
    const index = ((this.height - 1 - y) * this.width + x) * 4;
    this.data[index] = colour[0];
    this.data[index + 1] = colour[1];
    this.data[index + 2] = colour[2];
    this.data[index + 3] = 255;
  }

  get(x: number, y: number): [number, number, number, number] {
    const index = ((this.height - 1 - y) * this.width + x) * 4;
    return [this.data[index], this.data[index + 1], this.data[index + 2], this.data[index + 3]];
  }

  rect(x0: number, y0: number, x1: number, y1: number, colour: Rgb): void {
    for (let y = Math.max(0, Math.trunc(y0)); y < Math.min(this.height, Math.trunc(y1)); y += 1) {
      for (let x = Math.max(0, Math.trunc(x0)); x < Math.min(this.width, Math.trunc(x1)); x += 1) {
        this.set(x, y, colour);
      }
    }
  }

  cellRect(cell: AtlasCell, x0: number, y0: number, x1: number, y1: number, colour: Rgb): void {
    this.rect(cell[0] + x0, cell[1] + y0, cell[0] + x1, cell[1] + y1, colour);
  }

  fillCell(cell: AtlasCell, colour: Rgb): void {
    this.rect(cell[0], cell[1], cell[2], cell[3], colour);
  }
}

/** Copy of one cell as rows, bottom row first, `[r, g, b, a]` per texel. Test and diff helper. */
export function readCell(image: AtlasImage, cell: AtlasCell): number[][][] {
  const rows: number[][][] = [];
  for (let y = cell[1]; y < cell[3]; y += 1) {
    const row: number[][] = [];
    for (let x = cell[0]; x < cell[2]; x += 1) {
      const index = ((image.height - 1 - y) * image.width + x) * 4;
      row.push([image.data[index], image.data[index + 1], image.data[index + 2], image.data[index + 3]]);
    }
    rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------- face

export interface FaceOptions {
  /** The worn eyewear covers the brows (`hides: ["brows"]`): do not paint them. */
  hideBrows?: boolean;
  /** Colour of a painted moustache stripe under the nose (a worn beard or moustache), or none. */
  stache?: string | null;
  /** Skin shade of the nose; default `noseShade(skin)`. */
  nose?: string;
  /** Light lip colour of the `full` mouth; default `lipLightShade(mouth colour)`. */
  lipLight?: string;
}

/** Rows (from the bottom of the face cell) an eye style covers: `[bottom, top]`. Legacy `round` is rows 6 to 8. */
const EYE_ROWS: Record<string, readonly [number, number]> = {
  round: [6, 8],
  narrow: [7, 8],
  wide: [6, 9]
};

/**
 * The painted face on an 8 x 16 art-pixel grid, one row per art pixel, row 0 at the bottom of the
 * face cell. Letters: `b` brow, `B` thin brow, `p` iris, `w` eye white, `n` nose shade, `m` mouth,
 * `r` light lip, `t` teeth, `k` lash, `l` blush, `s` stache, `f` freckle, `d` beauty mark.
 *
 * Every style is symmetric around the middle of the grid (x = 3.5, the axis of the head), except
 * the beauty mark, so a 3/4 view never shows a lopsided face. The legacy styles (`round` eyes,
 * `straight` and `thin` brows, `small` nose, `smile` and `full` mouths, `lashes`, `lashes-long`,
 * `blush`, the moustache stripe) are `face_grid()` of the hand-built people to the pixel; the
 * rest is new vocabulary on the same grid. The brows sit one row above the top of the eye, so a
 * wide eye lifts them with it and no style ever overlaps another.
 */
export function faceGrid(face: Face, options: FaceOptions = {}): string[] {
  const rows: string[][] = Array.from({ length: 16 }, () => Array<string>(8).fill('.'));
  const put = (x: number, y: number, ch: string): void => {
    if (x >= 0 && x < 8 && y >= 0 && y < 16) {
      rows[y][x] = ch;
    }
  };
  const box = (x0: number, y0: number, x1: number, y1: number, ch: string): void => {
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        put(x, y, ch);
      }
    }
  };
  /** The same pixel on both sides of the face. */
  const pair = (x: number, y: number, ch: string): void => {
    put(x, y, ch);
    put(7 - x, y, ch);
  };
  const extras = new Set(face.extras ?? []);
  const [eyeBottom, eyeTop] = EYE_ROWS[face.eyes.style] ?? EYE_ROWS.round;

  // brows, one row above the eye (thin ones one row higher: one soft pixel above each lens)
  if (!options.hideBrows) {
    switch (face.brows.style) {
      case 'thin':
        pair(1, eyeTop + 2, 'B');
        break;
      case 'none':
        break;
      case 'thick':
        box(1, eyeTop + 1, 2, eyeTop + 3, 'b');
        box(5, eyeTop + 1, 6, eyeTop + 3, 'b');
        break;
      default:
        box(1, eyeTop + 1, 2, eyeTop + 2, 'b');
        box(5, eyeTop + 1, 6, eyeTop + 2, 'b');
    }
  }

  // eyes: iris two columns wide, the white on the outside of the upper rows
  box(1, eyeBottom, 2, eyeTop, 'p');
  box(5, eyeBottom, 6, eyeTop, 'p');
  const whiteFrom = eyeTop - (eyeTop - eyeBottom >= 2 ? 1 : 0);
  box(1, whiteFrom, 1, eyeTop, 'w');
  box(6, whiteFrom, 6, eyeTop, 'w');
  if (extras.has('lashes') || extras.has('lashes-long')) {
    // one dark flick on the outer top corner of each eye
    pair(1, eyeTop, 'k');
    if (extras.has('lashes-long')) {
      // a second flick beyond the outer corner: a visible lash line
      pair(0, eyeTop, 'k');
    }
  }

  // nose: one shade cell under the bridge, a broader base for `wide`
  if (face.nose === 'wide') {
    box(3, 5, 4, 5, 'n');
    box(2, 4, 5, 4, 'n');
  } else if (face.nose !== 'none') {
    box(3, 4, 4, 5, 'n');
  }

  // mouth: flat middle with raised corners, the fuller rose lip, a flat line, or a toothy grin
  switch (face.mouth.style) {
    case 'none':
      break;
    case 'full':
      box(3, 1, 4, 1, 'r');
      box(2, 2, 5, 2, 'm');
      pair(2, 3, 'm');
      break;
    case 'flat':
      box(2, 2, 5, 2, 'm');
      break;
    case 'grin':
      // a broad open smile (round 1211b W8 teeth round 3): dark raised corners, teeth six wide on top and
      // four below, a soft lip-tone line under the middle. The teeth are two grid rows tall on purpose: at
      // room size the pixel pass keeps about every second grid row and column, so a one-row tooth strip
      // over a dark lip broke up into two light pixels (it read as two teeth, then as fangs).
      pair(1, 3, 'm');
      box(1, 2, 6, 2, 't');
      box(2, 1, 5, 1, 't');
      box(3, 0, 4, 0, 'r');
      break;
    default:
      box(3, 2, 4, 2, 'm');
      pair(2, 3, 'm');
  }

  if (extras.has('blush')) {
    box(0, 4, 0, 5, 'l');
    box(7, 4, 7, 5, 'l');
  }
  if (extras.has('freckles')) {
    // three dots on each cheek beside the nose; a dot never covers a feature (the broad grin
    // reaches the lowest pair)
    for (const [x, y] of [[1, 4], [2, 5], [1, 2]] as const) {
      for (const fx of [x, 7 - x]) {
        if (rows[y][fx] === '.') put(fx, y, 'f');
      }
    }
  }
  if (extras.has('beauty-mark')) {
    // one mole on the right cheek (the right of the picture), beside the nose
    put(6, 4, 'd');
  }
  if (options.stache) {
    box(3, 4, 4, 4, 's');
  }
  return rows.map((row) => row.join(''));
}

/** Paint the face cell: skin everywhere, then the grid, four texels per art pixel. */
export function paintFace(
  canvas: PixelCanvas,
  face: Face,
  skin: string,
  options: FaceOptions = {}
): void {
  const cell = ATLAS_LAYOUT.top.face;
  const skinRgb = parseHex(skin);
  const palette: Record<string, Rgb> = {
    b: parseHex(face.brows.color),
    B: parseHex(face.brows.color),
    w: parseHex(FACE_COLORS.eyeWhite),
    p: parseHex(face.eyes.color),
    n: parseHex(options.nose ?? noseShade(skin)),
    m: parseHex(face.mouth.color),
    r: parseHex(options.lipLight ?? lipLightShade(face.mouth.color)),
    t: parseHex(FACE_COLORS.teeth),
    k: parseHex(FACE_COLORS.lash),
    l: parseHex(FACE_COLORS.blush),
    s: parseHex(options.stache ?? face.brows.color),
    f: parseHex(freckleShade(skin)),
    d: parseHex(FACE_COLORS.lash)
  };
  canvas.fillCell(cell, skinRgb);
  const grid = faceGrid(face, options);
  const scale = 4;
  for (let row = 0; row < 16; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const colour = palette[grid[row][col]];
      if (colour) {
        canvas.cellRect(cell, col * scale, row * scale, (col + 1) * scale, (row + 1) * scale, colour);
      }
    }
  }
}

// ---------------------------------------------------------------- patterns

/** The cells of a band a cloth item samples (everything except the face cell). */
export const CLOTH_CELL_NAMES = ['sleeve', 'side', 'shoulder', 'torso-front', 'torso-back'] as const;

/** Rows of one stripe, in texels. */
const STRIPE = 4;

/**
 * Paint one pattern into one cell. `a` is the base colour (the item's main channel when no pattern
 * colour is given), `b` the second colour. Launch patterns: `plain`, `stripes-h`; the others
 * (`stripes-v`, `plaid`, `check`, `dots`, `colourblock`) are stubs that paint plain `a` until
 * their migration task ports the legacy painters.
 */
export function paintPattern(
  canvas: PixelCanvas,
  pattern: PatternId,
  cell: AtlasCell,
  a: string,
  b: string
): void {
  const colourA = parseHex(a);
  const colourB = parseHex(b);
  canvas.fillCell(cell, colourA);
  if (pattern === 'stripes-h') {
    const height = cell[3] - cell[1];
    for (let y = STRIPE; y < height; y += STRIPE * 2) {
      canvas.cellRect(cell, 0, y, cell[2] - cell[0], Math.min(height, y + STRIPE), colourB);
    }
  }
}

// ---------------------------------------------------------------- whole atlas

/** The part id worn in a slot, resolved through the index aliases, or undefined. */
function partFor(item: WornItem | undefined, index: SlimIndex): SlimPart | undefined {
  if (!item) {
    return undefined;
  }
  const id = own(index.aliases, item.id) ?? item.id;
  return own(index.parts, id);
}

/** True when a worn beard or moustache puts a stripe of hair under the nose. */
export function wearsStache(look: Look, index: SlimIndex): boolean {
  if (look.wear.moustache) {
    return true;
  }
  const beard = partFor(look.wear.beard, index);
  return beard?.tags?.includes('moustache') === true || beard?.tags?.includes('stache') === true;
}

/** Colour of the first worn facial hair, for the painted stripe. */
function stacheColour(look: Look, index: SlimIndex): string | null {
  for (const slot of ['moustache', 'beard'] as const) {
    const item = look.wear[slot];
    const part = partFor(item, index);
    if (!item || !part) {
      continue;
    }
    const channel = Object.entries(part.channels).find(([, value]) => value.family === 'hair');
    if (channel) {
      return item.colors?.[channel[0]] ?? channel[1].default;
    }
  }
  return null;
}

/** True when a worn item's part hides the painted brows (glasses that cover them). */
function hidesBrows(look: Look, index: SlimIndex): boolean {
  return Object.values(look.wear).some((item) => partFor(item, index)?.hides?.includes('brows') === true);
}

/** What a per-part painter gets: the band it paints into, the cells of that band, the resolved base colour. */
export interface PartPaintContext {
  band: 'top' | 'outer';
  cells: Record<string, AtlasCell>;
  item: WornItem;
  part: SlimPart;
  look: Look;
  /** The item's base colour: the pattern colour `a`, else the `main` channel, else its default. */
  base: string;
}

/** Paints details on top of the plain pattern of a worn top or outer (heather, prints), keyed by part id. */
export type PartPainter = (canvas: PixelCanvas, context: PartPaintContext) => void;

export const PART_PAINTERS: Record<string, PartPainter> = {
  ...ANDREA_PART_PAINTERS,
  ...DESENSI_PART_PAINTERS,
  ...ELIA_PART_PAINTERS,
  ...LORENZO_PART_PAINTERS,
  ...MATTEO_PART_PAINTERS,
  ...MARCO_PART_PAINTERS,
  ...TOPS_PART_PAINTERS
};

function paintClothBand(
  canvas: PixelCanvas,
  band: 'top' | 'outer',
  item: WornItem | undefined,
  part: SlimPart | undefined,
  look: Look,
  index: SlimIndex
): void {
  if (!item || !part || !part.patterns || part.patterns.length === 0) {
    return;
  }
  const requested = item.pattern?.id ?? part.patterns[0];
  const pattern = part.patterns.includes(requested) ? requested : part.patterns[0];
  const mainChannel = own(part.channels, 'main');
  const base = item.pattern?.colors?.a ?? item.colors?.main ?? mainChannel?.default ?? '#ffffff';
  const second = item.pattern?.colors?.b ?? deriveTone(base, 'd1');
  const cells = ATLAS_LAYOUT[band] as Record<string, AtlasCell>;
  for (const name of CLOTH_CELL_NAMES) {
    paintPattern(canvas, pattern, cells[name], base, second);
  }
  const id = own(index.aliases, item.id) ?? item.id;
  own(PART_PAINTERS, id)?.(canvas, { band, cells, item, part, look, base });
}

// ---------------------------------------------------------------- tattoos

/**
 * Tattoo pictures. A painter draws into one 32 x 64 cell (`extras.tattoo-l` or `tattoo-r`) that the
 * tattoo part's skin sleeve samples: x runs round the arm, y from the wrist (0) to the elbow (63).
 * The cell is filled with the skin colour first, so the painters only draw the ink.
 */
export type TattooPainter = (canvas: PixelCanvas, cell: AtlasCell, ink: Rgb) => void;

export const TATTOOS: Record<string, TattooPainter> = {
  ...LORENZO_TATTOOS,
  /** Three thin rings near the wrist and a dotted line towards the elbow. */
  'forearm-bands': (canvas, cell, ink) => {
    for (const y of [8, 14, 20]) {
      canvas.cellRect(cell, 0, y, 32, y + 2, ink);
    }
    for (let y = 30; y < 58; y += 4) {
      canvas.cellRect(cell, 0, y, 32, y + 2, ink);
      canvas.cellRect(cell, 0, y + 2, 32, y + 3, ink);
    }
  }
};

/** Paint every tattoo of a look into its cell: skin first, then the picture in the tattoo's ink. */
export function paintTattoos(canvas: PixelCanvas, look: Look): void {
  const skin = parseHex(look.body.skin);
  for (const tattoo of look.tattoos ?? []) {
    const cell = ATLAS_LAYOUT.extras[tattoo.side === 'right' ? 'tattoo-r' : 'tattoo-l'] as AtlasCell;
    canvas.fillCell(cell, skin);
    own(TATTOOS, tattoo.id)?.(canvas, cell, parseHex(tattoo.color));
  }
}

/**
 * Paint a character's atlas: the face, then the pattern of the `top` and the `outer` item in
 * their bands, then the tattoos. Prints come with their own painters later (they need parts that
 * sample the `chest-print` cell).
 */
export function paintAtlas(look: Look, index: SlimIndex): AtlasImage {
  const canvas = new PixelCanvas();
  paintFace(canvas, look.face, look.body.skin, {
    hideBrows: hidesBrows(look, index),
    stache: wearsStache(look, index) ? stacheColour(look, index) : null
  });
  paintClothBand(canvas, 'top', look.wear.top, partFor(look.wear.top, index), look, index);
  paintClothBand(canvas, 'outer', look.wear.outer, partFor(look.wear.outer, index), look, index);
  paintTattoos(canvas, look);
  return canvas;
}
