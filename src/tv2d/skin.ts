/**
 * Recolouring of the pre-rendered people (scripts/tv-pi/build-art.mjs) for the office screen.
 *
 * The art is a fixed set of looks drawn once with WebGL. A person who changed their character on the
 * site has colours the art does not have, and the screen has no WebGL to draw them. The Worker
 * (worker/tv-skin.ts) works out which pre-rendered look is closest and a list of colour pairs
 * `[from, to]`: the colour a material has in the pre-rendered look and the colour the person's own look
 * gives it. This module repaints an atlas with those pairs.
 *
 * Every material is flat shaded in the art (a few lightness steps of one hue), so a pixel belongs to the
 * pair whose `from` colour it is a shade of: the same hue and saturation at another lightness, close
 * enough in a small tolerance. It then gets the `to` colour at the same lightness step. A pair with
 * `from` equal to `to` repaints nothing; it only keeps its pixels away from the other pairs (the white
 * of a shirt and the cream of a floor shadow are not the same material).
 *
 * A pair with a third element `1` is exact: it repaints only the pixels of precisely that colour, and it is
 * looked at before the shaded pairs. The face is painted in flat colours the lighting never touches (iris,
 * brows, mouth, the eye whites), and it is the same dark brown as dark hair, so it has to be claimed apart.
 *
 * Pure functions on RGBA bytes: no DOM, no three.js (the canvas glue is in skin-book.ts).
 */

export type SkinPair = readonly [string, string] | readonly [string, string, 1];

/** Colours the face painter always draws as they are (src/lib/characters/paint.ts FACE_COLORS), never repainted. */
const FACE_KEEP = ['#fbfbf6', '#2e211c', '#d99893', '#efa393', '#e9dfcc'];

/** How far a pixel may stand from the lightness steps of a colour (HSL lightness, either side). */
const L_BELOW = 0.42;
const L_ABOVE = 0.3;
/** The largest accepted distance (RGB, after both colours are put at the pixel's lightness). */
const MAX_DISTANCE = 16;

interface Hsl {
  h: number;
  s: number;
  l: number;
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rr = r / 255;
  const gg = g / 255;
  const bb = b / 255;
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rr) h = (gg - bb) / d + (gg < bb ? 6 : 0);
  else if (max === gg) h = (bb - rr) / d + 2;
  else h = (rr - gg) / d + 4;
  return { h: h / 6, s, l };
}

function hueToChannel(p: number, q: number, t: number): number {
  let u = t;
  if (u < 0) u += 1;
  if (u > 1) u -= 1;
  if (u < 1 / 6) return p + (q - p) * 6 * u;
  if (u < 1 / 2) return q;
  if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
  return p;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const ss = Math.min(1, Math.max(0, s));
  const ll = Math.min(1, Math.max(0, l));
  if (ss === 0) {
    const v = Math.round(ll * 255);
    return [v, v, v];
  }
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss;
  const p = 2 * ll - q;
  return [
    Math.round(hueToChannel(p, q, h + 1 / 3) * 255),
    Math.round(hueToChannel(p, q, h) * 255),
    Math.round(hueToChannel(p, q, h - 1 / 3) * 255)
  ];
}

/** `#rrggbb` to [r, g, b], or null for anything else. */
export function parseHex(hex: string): [number, number, number] | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return null;
  const v = Number.parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

interface Compiled {
  from: Hsl;
  to: Hsl;
  /** from === to: claims pixels, repaints none. */
  keep: boolean;
}

interface Book {
  shaded: Compiled[];
  /** Exact colours (packed 0xRRGGBB) to what they become. */
  exact: Map<number, number>;
}

const pack = (c: readonly [number, number, number]): number => (c[0] << 16) | (c[1] << 8) | c[2];

function compile(pairs: readonly SkinPair[]): Book {
  const shaded: Compiled[] = [];
  const exact = new Map<number, number>();
  for (const hex of FACE_KEEP) {
    const c = parseHex(hex);
    if (c) exact.set(pack(c), pack(c));
  }
  for (const pair of pairs) {
    const f = parseHex(pair[0]);
    const t = parseHex(pair[1]);
    if (!f || !t) continue;
    if (pair[2] === 1) {
      exact.set(pack(f), pack(t));
      continue;
    }
    shaded.push({
      from: rgbToHsl(f[0], f[1], f[2]),
      to: rgbToHsl(t[0], t[1], t[2]),
      keep: pair[0].toLowerCase() === pair[1].toLowerCase()
    });
  }
  return { shaded, exact };
}

/** The colour a pixel becomes, as a packed 0xRRGGBB; the pixel's own colour when no pair claims it. */
function convert(r: number, g: number, b: number, pairs: readonly Compiled[]): number {
  const own = (r << 16) | (g << 8) | b;
  const px = rgbToHsl(r, g, b);
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < pairs.length; i += 1) {
    const { from } = pairs[i];
    const dl = px.l - from.l;
    if (dl < -L_BELOW || dl > L_ABOVE) continue;
    const q = hslToRgb(from.h, from.s, px.l);
    const dist = Math.hypot(q[0] - r, q[1] - g, q[2] - b);
    if (dist > MAX_DISTANCE) continue;
    const score = dist + Math.abs(dl) * 20;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best < 0 || pairs[best].keep) return own;
  const { from, to } = pairs[best];
  const saturation = from.s > 0.03 ? to.s * Math.min(1.5, Math.max(0.5, px.s / from.s)) : to.s;
  const [nr, ng, nb] = hslToRgb(to.h, saturation, to.l + (px.l - from.l));
  return (nr << 16) | (ng << 8) | nb;
}

/**
 * Repaint RGBA bytes in place with the pairs. Each distinct colour is worked out once (the art has a
 * hundred or so), so the cost is one pass over the pixels. Transparent pixels are left alone.
 */
export function recolorPixels(data: Uint8ClampedArray | Uint8Array, pairs: readonly SkinPair[]): void {
  const book = compile(pairs);
  const compiled = book.shaded;
  if (compiled.every((pair) => pair.keep) && [...book.exact].every(([from, to]) => from === to)) return;
  const cache = new Map<number, number>(book.exact);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    let value = cache.get(key);
    if (value === undefined) {
      value = convert(data[i], data[i + 1], data[i + 2], compiled);
      cache.set(key, value);
    }
    data[i] = (value >> 16) & 255;
    data[i + 1] = (value >> 8) & 255;
    data[i + 2] = value & 255;
  }
}
