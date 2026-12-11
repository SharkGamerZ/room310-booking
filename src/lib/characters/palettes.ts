import { HEX_PATTERN, type ChannelFamily, type Slot } from './types';

/**
 * Colour helpers shared by the validator, the assembler and the editor. The
 * curated palette data itself lives in palettes.data.ts (task E2); only its
 * shape is fixed here.
 */

export interface PaletteSwatch {
  hex: string;
  /** Plain-words name, shown as the swatch label. */
  name: string;
}

export interface Palette {
  id: string;
  label: string;
  /** Which channel families offer this palette. */
  families: ChannelFamily[];
  swatches: PaletteSwatch[];
}

export function isHex(value: unknown): value is string {
  return typeof value === 'string' && HEX_PATTERN.test(value);
}

/** `#ABC`, `#aabbcc` and `AABBCC` to `#aabbcc`; anything else gives null. */
export function normalizeHex(value: string): string | null {
  const text = value.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(text)) {
    return `#${text[0]}${text[0]}${text[1]}${text[1]}${text[2]}${text[2]}`;
  }
  return /^[0-9a-f]{6}$/.test(text) ? `#${text}` : null;
}

/** HSL lightness offsets of the habbo two-step shading (same as HABBO_LIGHTEN and HABBO_DARKEN in room3d/theme.ts, checked by a test). */
export const TONE_LIGHTEN = 0.12;
export const TONE_DARKEN = 0.18;

export type Tone = 'd1' | 'l1';

/** The shadow tone (`s1`): a channel colour mixed this far into `SHADOW_COLOUR`. On a skin channel it is a light
 * five-o'clock shadow that stays inside the skin's own hue, where `d1` turns skin orange. */
export const SHADOW_MIX = 0.12;
export const SHADOW_COLOUR = '#2e211c';

/** The veil tones (`v1`, `v2`): the part's `main` colour mixed this far into the wearer's skin, so a stubble shadow or a
 * shaved scalp takes the hair or beard colour and stays a shade of skin. `v1` is light (stubble), `v2` is darker
 * (a shaved side that shows a dark scalp). */
export const VEIL_MIX = { v1: 0.4, v2: 0.62 } as const;

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) {
    return [0, 0, lightness];
  }
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue: number;
  if (max === r) {
    hue = (g - b) / delta + (g < b ? 6 : 0);
  } else if (max === g) {
    hue = (b - r) / delta + 2;
  } else {
    hue = (r - g) / delta + 4;
  }
  return [hue / 6, saturation, lightness];
}

function hueToRgb(p: number, q: number, t: number): number {
  let u = t;
  if (u < 0) u += 1;
  if (u > 1) u -= 1;
  if (u < 1 / 6) return p + (q - p) * 6 * u;
  if (u < 1 / 2) return q;
  if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    return [l, l, l];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hueToRgb(p, q, h + 1 / 3), hueToRgb(p, q, h), hueToRgb(p, q, h - 1 / 3)];
}

function toHex(rgb: [number, number, number]): string {
  const byte = (value: number) =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${byte(rgb[0])}${byte(rgb[1])}${byte(rgb[2])}`;
}

/** One dark step (`d1`) or one light step (`l1`) of a colour, as the habbo theme derives them. */
export function deriveTone(hex: string, tone: Tone): string {
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const next = tone === 'l1' ? Math.min(1, l + TONE_LIGHTEN) : Math.max(0, l - TONE_DARKEN);
  return toHex(hslToRgb(h, s, next));
}

/** The shadow tone `s1` of a colour: it mixed `SHADOW_MIX` of the way into `SHADOW_COLOUR`, per sRGB byte. */
export function shadowTone(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const [sr, sg, sb] = hexToRgb(SHADOW_COLOUR);
  return toHex([r + (sr - r) * SHADOW_MIX, g + (sg - g) * SHADOW_MIX, b + (sb - b) * SHADOW_MIX]);
}

/** The veil tone of a colour over the wearer's skin: `hex` mixed `VEIL_MIX[tone]` of the way into `skin`'s opposite, i.e.
 * the skin with that share of `hex` in it, per sRGB byte. */
export function veilTone(hex: string, skin: string, tone: 'v1' | 'v2'): string {
  const [r, g, b] = hexToRgb(hex);
  const [sr, sg, sb] = hexToRgb(skin);
  const k = VEIL_MIX[tone];
  return toHex([sr + (r - sr) * k, sg + (g - sg) * k, sb + (b - sb) * k]);
}

/**
 * Material name for a recolourable channel, so the pixel pass keeps working:
 * hair gets `hair-<hex>` (two-tone strands), skin `habbo-skin-<hex>`, frames
 * `detail-glasses-<hex>`, cloth `cloth-<slot>-<hex>`.
 */
export function materialName(family: ChannelFamily, slot: Slot | string, hex: string): string {
  const colour = hex.replace(/^#/, '');
  switch (family) {
    case 'hair':
      return `hair-${colour}`;
    case 'skin':
      return `habbo-skin-${colour}`;
    case 'frame':
      return `detail-glasses-${colour}`;
    default:
      return `cloth-${slot}-${colour}`;
  }
}
