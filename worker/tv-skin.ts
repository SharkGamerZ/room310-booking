/**
 * Which art the office screen draws for a person (the sprite) and how it is recoloured (the skin).
 *
 * The screen has pre-rendered people (public/tv-pi, one per default look) and no WebGL, so it cannot draw
 * a character the way the site does. What it can do is repaint a pre-rendered person (src/tv2d/skin.ts).
 * This module picks, for a person, what the site shows (the same rule as room3d/avatar.ts: the name is
 * matched against the names and aliases of the effective looks, the repo defaults with the saved looks
 * laid over them) and turns it into:
 *
 *   - `sprite`: the pre-rendered look closest to it (same parts, as many as possible);
 *   - `skin`:   null when that look already is the person's look (nothing to repaint), else a list of
 *               colour pairs [colour the pre-rendered look has, colour this look gives it].
 *
 * Parts the pre-rendered look does not have (another hair style, a hat, glasses) cannot be drawn; their
 * colours are ignored and the closest look is used. Colours of the parts both looks share are exact.
 */
import { canonicalJson, hashString, renderHash } from '../src/lib/characters/hash';
import { bakeHash } from '../src/lib/tvbake/geometry';
import { GUEST_SLUG, compactName, rosterFromLooks, slugFromName } from '../src/lib/characters/roster';
import type { Look, Slot, SlimIndex, WornItem } from '../src/lib/characters/types';

export type SkinPairs = Array<[string, string] | [string, string, 1]>;

/** A repaint: the pre-rendered look it starts from and the colour pairs. */
export interface PiSkin {
  /** Art key of the pre-rendered look. */
  t: string;
  /**
   * [from, to] as #rrggbb; from === to marks a colour that must stay as it is (it keeps its pixels). A third
   * element `1` makes the pair exact: only pixels of precisely that colour (the flat face colours).
   */
  c: SkinPairs;
}

export interface PiLooks {
  /** The repo defaults laid under the saved looks, by slug (what the site calls effectiveLooks). */
  effective: Readonly<Record<string, Look>>;
  /** The repo defaults by slug: the pre-rendered looks are these. */
  defaults: Readonly<Record<string, Look>>;
  /** Part index, to know a part's default colours. Without it only the colours a look names are used. */
  index?: SlimIndex | null;
}

export interface PiSprite {
  /** The art key the screen can always draw. */
  sprite: string;
  /** Key into the payload's `skins`, or null: draw the pre-rendered person as it is. */
  skin: string | null;
  /**
   * Hash of the look when the screen has no pre-rendered art of it (src/lib/tvbake): a browser that can draw it
   * bakes the sprite and the payload then names it. Null for guests and for looks the art already is.
   */
  bake: string | null;
}

/**
 * Compatibility only: Francesco used to be called "ciz" (his nickname) in the art, the roster and the saved looks. His one
 * identity is now "francesco" everywhere; this maps the old name onto it for any stored person, device or look that
 * still carries it. Used only when no look matches the name at all.
 */
const LEGACY_ALIASES: Record<string, string> = { ciz: 'francesco' };

/** The two visitors have art only as walkers, never for a seat. */
export const WALKERS_ONLY = new Set(['desensi', 'pontarelli']);

/** Most pairs one skin carries (the payload stays small; a look has about this many colours). */
const MAX_PAIRS = 28;

/** Slots whose colours win when two parts share a colour (the larger area on screen first). */
const SLOT_PRIORITY: readonly Slot[] = [
  'outer',
  'top',
  'hair',
  'beard',
  'moustache',
  'hat',
  'headband',
  'bottom',
  'shoes',
  'eyewear',
  'neck-a',
  'neck-b',
  'waist',
  'back',
  'chest',
  'wrist-l',
  'wrist-r',
  'ear-l',
  'ear-r',
  'nose',
  'brow-piercing',
  'lip-piercing'
];

/** How much a shared part counts when two looks are compared: the big shapes decide the template. */
const SLOT_WEIGHT: Partial<Record<Slot, number>> = {
  hair: 4,
  top: 4,
  outer: 4,
  bottom: 4,
  beard: 3,
  hat: 3,
  eyewear: 2,
  shoes: 2
};

function partId(index: SlimIndex | null | undefined, id: string): string {
  return index?.aliases?.[id] ?? id;
}

function channelColors(item: WornItem, index: SlimIndex | null | undefined): Record<string, string> {
  const part = index?.parts[partId(index, item.id)];
  const out: Record<string, string> = {};
  if (part) for (const [name, channel] of Object.entries(part.channels)) out[name] = channel.default;
  for (const [name, value] of Object.entries(item.colors ?? {})) out[name] = value;
  return out;
}

function lower(hex: string): string {
  return hex.toLowerCase();
}

/** How alike two looks are by their parts: a shared part adds its weight, a part only one has takes one off. */
function similarity(a: Look, b: Look, index: SlimIndex | null | undefined): number {
  let score = 0;
  const slots = new Set<Slot>([...(Object.keys(a.wear) as Slot[]), ...(Object.keys(b.wear) as Slot[])]);
  for (const slot of slots) {
    const x = a.wear[slot];
    const y = b.wear[slot];
    const weight = SLOT_WEIGHT[slot] ?? 1;
    if (x && y) {
      if (partId(index, x.id) === partId(index, y.id)) score += weight;
    } else {
      score -= 1;
    }
  }
  if (a.body.build === b.body.build) score += 0.5;
  if (a.body.head === b.body.head) score += 0.25;
  return score;
}

/** Colour pairs that turn the pre-rendered look `from` into the look `to` (same part, other colours). */
export function colorPairs(from: Look, to: Look, index: SlimIndex | null | undefined): SkinPairs {
  const seen = new Set<string>();
  const pairs: SkinPairs = [];
  const add = (a: string | undefined, b: string | undefined): void => {
    if (!a) return;
    const key = lower(a);
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push([key, lower(b ?? a)]);
  };
  add(from.body.skin, to.body.skin);
  const order = [...SLOT_PRIORITY, ...(Object.keys(from.wear) as Slot[]).filter((slot) => !SLOT_PRIORITY.includes(slot))];
  for (const slot of order) {
    const x = from.wear[slot];
    if (!x) continue;
    const y = to.wear[slot];
    const same = y !== undefined && partId(index, x.id) === partId(index, y.id);
    const fromColors = channelColors(x, index);
    const toColors = same ? channelColors(y, index) : {};
    for (const [name, value] of Object.entries(fromColors)) add(value, toColors[name]);
    if (x.pattern) {
      const samePattern = same && y.pattern?.id === x.pattern.id;
      for (const key of ['a', 'b'] as const) add(x.pattern.colors?.[key], samePattern ? y.pattern?.colors?.[key] : undefined);
    }
  }
  add(from.mug?.color, to.mug?.color);
  const shaded = pairs.slice(0, MAX_PAIRS);
  // The flat face colours (iris, brows, mouth), exact, unless a worn colour is the same hex (brows that follow
  // the hair stay with the hair's pair).
  const face: SkinPairs = [];
  for (const [a, b] of [
    [from.face.eyes.color, to.face.eyes.color],
    [from.face.brows.color, to.face.brows.color],
    [from.face.mouth.color, to.face.mouth.color]
  ] as const) {
    const key = lower(a);
    if (seen.has(key) || face.some((pair) => pair[0] === key)) continue;
    face.push([key, lower(b), 1]);
  }
  return [...face, ...shaded];
}

export function lookFor(name: string, looks: PiLooks): Look | null {
  const slug = slugFromName(rosterFromLooks(looks.effective), name, false);
  if (slug === GUEST_SLUG) return null;
  return Object.prototype.hasOwnProperty.call(looks.effective, slug) ? looks.effective[slug] : null;
}

/** The people art the build ships: the default looks of PI_SPRITES (`guest` is the new-person suit look). */
export class SkinBook {
  /** Skins used by the people resolved so far, by id. */
  readonly skins: Record<string, PiSkin> = {};
  private readonly templates: Array<[string, Look]>;

  constructor(
    private readonly looks: PiLooks,
    sprites: readonly string[]
  ) {
    this.templates = sprites.flatMap((key) => {
      const look = Object.prototype.hasOwnProperty.call(looks.defaults, key) ? looks.defaults[key] : undefined;
      return look ? [[key, look] as [string, Look]] : [];
    });
  }

  resolve(name: string, isGuest: boolean): PiSprite {
    if (isGuest) return { sprite: GUEST_SLUG, skin: null, bake: null };
    const look = lookFor(name, this.looks);
    if (look === null) {
      const alias = LEGACY_ALIASES[compactName(name)];
      return { sprite: alias && this.templates.some(([key]) => key === alias) ? alias : GUEST_SLUG, skin: null, bake: null };
    }
    if (WALKERS_ONLY.has(look.id)) return { sprite: GUEST_SLUG, skin: null, bake: null };
    const own = look.id;
    const hash = renderHash(look);
    // A pre-rendered look that is exactly this one needs no repaint and no bake (prefer the person's own key).
    const exact = this.templates.filter(([, template]) => renderHash(template) === hash);
    if (exact.length > 0) return { sprite: (exact.find(([key]) => key === own) ?? exact[0])[0], skin: null, bake: null };
    let best: { key: string; look: Look; score: number } | null = null;
    for (const [key, template] of this.templates) {
      // The person's own pre-rendered look first, the new-person suit look second, then the rest in file order.
      const score = similarity(template, look, this.looks.index) + (key === own ? 0.4 : 0) + (key === GUEST_SLUG ? 0.1 : 0);
      if (!best || score > best.score) best = { key, look: template, score };
    }
    if (!best) return { sprite: GUEST_SLUG, skin: null, bake: null };
    const bake = bakeHash(look);
    const pairs = colorPairs(best.look, look, this.looks.index);
    if (pairs.every(([from, to]) => from === to)) return { sprite: best.key, skin: null, bake };
    const skin: PiSkin = { t: best.key, c: pairs };
    const id = `${best.key}~${hashString(canonicalJson(skin)).slice(0, 10)}`;
    this.skins[id] = skin;
    return { sprite: best.key, skin: id, bake };
  }
}
