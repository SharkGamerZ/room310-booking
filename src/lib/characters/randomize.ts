import {
  BUILDS,
  EYE_STYLES,
  FACE_EXTRAS,
  HEAD_SHAPES,
  LEG_LENGTHS,
  MAX_LOOK_TRIS,
  MAX_WORN_ITEMS,
  MOUTH_STYLES,
  NOSE_STYLES,
  SLOTS,
  BROW_STYLES,
  type Body,
  type Build,
  type EyeStyle,
  type Face,
  type FaceExtra,
  type HeadShape,
  type LegLength,
  type Look,
  type MouthStyle,
  type NoseStyle,
  type SlimIndex,
  type SlimPart,
  type Slot,
  type WornItem
} from './types';
import { validateLook } from './validate';
import { deriveTone } from './palettes';
import {
  CLOTHING,
  EYES,
  HAIR_DYED,
  HAIR_NATURAL,
  LIPS,
  METALS,
  SKIN
} from './palettes.data';
import { own } from './util';

/**
 * Seeded look randomizer for the character editor (task E2).
 *
 * Same seed and same starting look always give the same result. Locks keep a
 * slot exactly as it was, and colour locks keep the colour of that family
 * while the style may still change. Every returned look has passed
 * `validateLook` against the slim index, so the editor can show it as is.
 */

/** A family of colours that can be locked independently from the part style. */
export type ColourLock = 'skin' | 'eyes' | 'brows' | 'mouth' | 'hair' | 'clothing' | 'frames';

export interface RandomizeLocks {
  /** Slots kept exactly as they are in the starting look. */
  slots?: readonly Slot[];
  /** Colour families kept from the starting look. */
  colours?: readonly ColourLock[];
  /** Keep height, build, legs, head shape and skin when true. */
  body?: boolean;
}

export interface RandomizeOptions {
  /** Number or text; the same seed reproduces the same look. */
  seed: number | string;
  locks?: RandomizeLocks;
  /** Attempts before falling back to the starting look. Default 32. */
  attempts?: number;
}

/** FNV-1a of `seed`, so text seeds are stable across sessions. */
export function hashSeed(seed: number | string): number {
  const text = typeof seed === 'string' ? seed : `n:${seed}`;
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Small deterministic PRNG (mulberry32). */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

type Rng = () => number;

function pick<T>(rng: Rng, values: readonly T[]): T {
  return values[Math.min(values.length - 1, Math.floor(rng() * values.length))] as T;
}

function chance(rng: Rng, probability: number): boolean {
  return rng() < probability;
}

function weighted<T>(rng: Rng, values: readonly (readonly [T, number])[]): T {
  const total = values.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rng() * total;
  for (const [value, weight] of values) {
    roll -= weight;
    if (roll <= 0) {
      return value;
    }
  }
  return values[values.length - 1]![0];
}

function cloneLook(look: Look): Look {
  return JSON.parse(JSON.stringify(look)) as Look;
}

function hasLock(locks: RandomizeLocks, colour: ColourLock): boolean {
  return locks.colours?.includes(colour) ?? false;
}

function slotLocked(locks: RandomizeLocks, slot: Slot): boolean {
  return locks.slots?.includes(slot) ?? false;
}

const SKIN_HEXES = SKIN.swatches.map((swatch) => swatch.hex);
const EYE_HEXES = EYES.swatches.map((swatch) => swatch.hex);
const LIP_HEXES = LIPS.swatches.map((swatch) => swatch.hex);
const METAL_HEXES = METALS.swatches.map((swatch) => swatch.hex);
const NATURAL_HAIR = HAIR_NATURAL.swatches.map((swatch) => swatch.hex);
const DYED_HAIR = HAIR_DYED.swatches.map((swatch) => swatch.hex);
const CLOTHING_HEXES = CLOTHING.swatches.map((swatch) => swatch.hex);

/** Coordinated clothing colours: a look picks one row and stays inside it. */
const OUTFITS: readonly (readonly string[])[] = [
  ['#f4f2ea', '#e9e6dc', '#8e8f91', '#33353a', '#1f3556'],
  ['#e9e6dc', '#c9b18c', '#a98d5f', '#6b4b34', '#294c37'],
  ['#3a5578', '#6f8fb5', '#a9c6dc', '#f4f2ea', '#1f3556'],
  ['#3f5f46', '#6f8f5a', '#d9b13b', '#e9e6dc', '#33353a'],
  ['#822433', '#b5483a', '#d77fa1', '#f4f2ea', '#33353a'],
  ['#2f6b68', '#3d7a8a', '#a9c6dc', '#e9e6dc', '#1f3556'],
  ['#d9b13b', '#c9702f', '#a9744f', '#e9e6dc', '#33353a'],
  ['#5b4a8a', '#8a4f7a', '#d77fa1', '#e9e6dc', '#1f3556']
];

const NEUTRALS = ['#f4f2ea', '#e9e6dc', '#d8c8a8', '#8e8f91', '#33353a', '#1d1e21'];
const SHOE_COLOURS = ['#f4f2ea', '#e9e6dc', '#33353a', '#1d1e21', '#6b4b34', '#a9744f'];

function hairColour(rng: Rng): string {
  return pick(rng, chance(rng, 0.72) ? NATURAL_HAIR : DYED_HAIR);
}

/** A brow tone that still reads on this skin; dark skin gets a lighter brow. */
function readableBrow(skin: string, hair: string): string {
  const skinLight = luminance(skin);
  const hairLight = luminance(hair);
  if (Math.abs(skinLight - hairLight) >= 0.12) {
    return hair;
  }
  return skinLight < 0.2 ? '#a9855b' : '#3a2a23';
}

function luminance(hex: string): number {
  const value = Number.parseInt(hex.slice(1), 16);
  const r = ((value >> 16) & 255) / 255;
  const g = ((value >> 8) & 255) / 255;
  const b = (value & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function conflicts(a: SlimPart, b: SlimPart): boolean {
  const hit = (from: SlimPart, other: SlimPart) =>
    (from.conflicts ?? []).some(
      (entry) => entry === other.id || (entry.startsWith('tag:') && (other.tags ?? []).includes(entry.slice(4)))
    );
  return hit(a, b) || hit(b, a);
}

function resolvePart(index: SlimIndex, id: string): SlimPart | undefined {
  const direct = own(index.parts, id);
  if (direct) {
    return direct;
  }
  const alias = own(index.aliases, id);
  return alias ? own(index.parts, alias) : undefined;
}

function maxTris(part: SlimPart): number {
  return Math.max(part.tris.seated, part.tris.stand);
}

function baseTris(index: SlimIndex): number {
  return Math.max(index.baseTris.seated, index.baseTris.stand);
}

function candidatesFor(index: SlimIndex, slot: Slot): SlimPart[] {
  return Object.values(index.parts).filter(
    (part) =>
      !part.deprecated &&
      part.category !== 'head' &&
      part.category !== 'tattoo' &&
      part.slots.includes(slot)
  );
}

interface Chosen {
  wear: Partial<Record<Slot, WornItem>>;
  parts: Partial<Record<Slot, SlimPart>>;
  claimed: Set<Slot>;
  used: Set<string>;
  tris: number;
}

function canAdd(chosen: Chosen, slot: Slot, part: SlimPart): boolean {
  if (chosen.used.has(part.id)) {
    return false;
  }
  const taken = [slot, ...(part.occupies ?? [])];
  if (taken.some((entry) => chosen.claimed.has(entry))) {
    return false;
  }
  if (Object.values(chosen.parts).some((other) => conflicts(part, other))) {
    return false;
  }
  if (Object.keys(chosen.wear).length >= MAX_WORN_ITEMS) {
    return false;
  }
  return chosen.tris + maxTris(part) <= MAX_LOOK_TRIS;
}

function add(chosen: Chosen, slot: Slot, item: WornItem, part: SlimPart): void {
  chosen.wear[slot] = item;
  chosen.parts[slot] = part;
  for (const entry of [slot, ...(part.occupies ?? [])]) {
    chosen.claimed.add(entry);
  }
  chosen.used.add(part.id);
  chosen.tris += maxTris(part);
}

const SLOT_ORDER: readonly Slot[] = [
  'bottom',
  'top',
  'hair',
  'shoes',
  'outer',
  'beard',
  'moustache',
  'eyewear',
  'hat',
  'headband',
  'ear-l',
  'ear-r',
  'nose',
  'brow-piercing',
  'lip-piercing',
  'neck-a',
  'neck-b',
  'wrist-l',
  'wrist-r',
  'back',
  'waist',
  'chest'
];

/** How often a slot is filled when it is not locked. */
const FILL_CHANCE: Record<Slot, number> = {
  hair: 1,
  beard: 0.18,
  moustache: 0.06,
  hat: 0.18,
  headband: 0.07,
  eyewear: 0.3,
  'ear-l': 0.13,
  'ear-r': 0.1,
  nose: 0.05,
  'brow-piercing': 0.04,
  'lip-piercing': 0.04,
  'neck-a': 0.08,
  'neck-b': 0.09,
  top: 1,
  outer: 0.34,
  bottom: 1,
  shoes: 1,
  'wrist-l': 0.09,
  'wrist-r': 0.08,
  back: 0.09,
  waist: 0.2,
  chest: 0.07
};

interface PaletteChoice {
  hair: string;
  hairFade: string;
  brow: string;
  outfit: readonly string[];
  metal: string;
  skin: string;
}

function choosePalette(rng: Rng, skin: string, lockedHair: string | null): PaletteChoice {
  const hair = lockedHair ?? hairColour(rng);
  const otherHair = lockedHair ?? hairColour(rng);
  return {
    hair,
    hairFade: otherHair === hair ? deriveTone(hair, 'l1') : otherHair,
    brow: readableBrow(skin, hair),
    outfit: pick(rng, OUTFITS),
    metal: pick(rng, METAL_HEXES),
    skin
  };
}

function rgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

/** True when a cloth colour is close enough to the skin to read as bare skin. */
function skinLike(colour: string, skin: string): boolean {
  const [r1, g1, b1] = rgb(colour);
  const [r2, g2, b2] = rgb(skin);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2) < 0.24;
}

function pickCloth(rng: Rng, palette: PaletteChoice, role: string, avoidSkin = false): string {
  if (role === 'sole') {
    return pick(rng, ['#b0b1a9', '#33353a', '#8e8f91']);
  }
  if (role === 'accent' || role === 'button' || role === 'edge' || role === 'hem' || role === 'trim' || role === 'knot') {
    return chance(rng, 0.55) ? pick(rng, NEUTRALS) : pick(rng, palette.outfit);
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const colour = pick(rng, palette.outfit);
    if (!avoidSkin || !skinLike(colour, palette.skin)) {
      return colour;
    }
  }
  return pick(rng, NEUTRALS);
}

function colourFor(
  rng: Rng,
  part: SlimPart,
  channel: string,
  family: string,
  palette: PaletteChoice,
  baseItem: WornItem | undefined,
  locks: RandomizeLocks,
  preservedHair: string | null
): string | null {
  if (family === 'skin') {
    return null;
  }
  if (part.category === 'hair' || part.category === 'beard' || part.category === 'moustache') {
    if (hasLock(locks, 'hair')) {
      const kept = baseItem?.colors?.[channel];
      if (kept) {
        return kept;
      }
      if (preservedHair) {
        return channel === 'main' ? preservedHair : deriveTone(preservedHair, 'l1');
      }
    }
    return channel === 'main' ? palette.hair : palette.hairFade;
  }
  if (family === 'hair') {
    if (hasLock(locks, 'hair') && baseItem?.colors?.[channel]) {
      return baseItem.colors[channel]!;
    }
    return channel === 'main' ? palette.hair : palette.hairFade;
  }
  if (family === 'frame') {
    if (hasLock(locks, 'frames') && baseItem?.colors?.[channel]) {
      return baseItem.colors[channel]!;
    }
    return palette.metal;
  }
  if (hasLock(locks, 'clothing') && baseItem?.colors?.[channel]) {
    return baseItem.colors[channel]!;
  }
  const avoidSkin = part.category === 'top' || part.category === 'outer';
  return pickCloth(rng, palette, channel, avoidSkin);
}

function makeItem(
  rng: Rng,
  part: SlimPart,
  baseItem: WornItem | undefined,
  palette: PaletteChoice,
  locks: RandomizeLocks,
  preservedHair: string | null
): WornItem {
  const item: WornItem = { id: part.id };
  const options: Record<string, string> = {};
  for (const [name, values] of Object.entries(part.options ?? {})) {
    if (values.length > 0) {
      options[name] = pick(rng, values);
    }
  }
  if (Object.keys(options).length > 0) {
    item.options = options;
  }
  const colours: Record<string, string> = {};
  for (const [channel, declared] of Object.entries(part.channels)) {
    const colour = colourFor(rng, part, channel, declared.family, palette, baseItem, locks, preservedHair);
    if (colour) {
      colours[channel] = colour;
    }
  }
  if (Object.keys(colours).length > 0) {
    item.colors = colours;
  }

  const patterns = (part.patterns ?? []).filter((pattern) => pattern !== 'plain');
  if (patterns.length > 0 && chance(rng, 0.4) && colours.main) {
    item.pattern = {
      id: pick(rng, patterns),
      colors: { a: colours.main, b: colours.accent ?? pick(rng, NEUTRALS) }
    };
  }
  return item;
}

function randomBody(rng: Rng, base: Body, locks: RandomizeLocks): Body {
  if (locks.body) {
    return { ...base };
  }
  return {
    height: Math.round((1.55 + rng() * 0.42) * 100) / 100,
    build: weighted<Build>(rng, [
      ['average', 0.45],
      ['slim', 0.25],
      ['broad', 0.2],
      ['curvy', 0.1]
    ]),
    legs: weighted<LegLength>(rng, [
      ['average', 0.6],
      ['short', 0.2],
      ['long', 0.2]
    ]),
    head: weighted<HeadShape>(rng, [
      ['standard', 0.75],
      ['soft', 0.15],
      ['square', 0.1]
    ]),
    skin: hasLock(locks, 'skin') ? base.skin : pick(rng, SKIN_HEXES)
  };
}

function randomFace(rng: Rng, base: Face, palette: PaletteChoice, locks: RandomizeLocks): Face {
  const eyeStyle = weighted<EyeStyle>(rng, [
    ['round', 0.55],
    ['narrow', 0.25],
    ['wide', 0.2]
  ]);
  const browStyle = weighted(rng, [
    ['straight', 0.62],
    ['thin', 0.2],
    ['thick', 0.15],
    ['none', 0.03]
  ] as const);
  const mouthStyle = weighted<MouthStyle>(rng, [
    ['smile', 0.55],
    ['full', 0.2],
    ['flat', 0.13],
    ['grin', 0.08],
    ['none', 0.04]
  ]);
  const nose = weighted<NoseStyle>(rng, [
    ['small', 0.7],
    ['wide', 0.2],
    ['none', 0.1]
  ]);
  const face: Face = {
    eyes: {
      style: eyeStyle,
      color: hasLock(locks, 'eyes') ? base.eyes.color : pick(rng, EYE_HEXES)
    },
    brows: {
      style: browStyle,
      color: hasLock(locks, 'brows') ? base.brows.color : palette.brow
    },
    mouth: {
      style: mouthStyle,
      color: hasLock(locks, 'mouth') ? base.mouth.color : pick(rng, LIP_HEXES)
    },
    nose
  };
  if (chance(rng, 0.28)) {
    const extras: FaceExtra[] = ['blush', 'freckles', 'beauty-mark', 'lashes'];
    if (chance(rng, 0.25)) {
      extras.push('lashes-long');
    }
    face.extras = [pick(rng, extras)];
  }
  return face;
}

function safeMinimalLook(index: SlimIndex): Look {
  const top = Object.values(index.parts).find((part) => !part.deprecated && part.slots.includes('top'));
  const bottom = Object.values(index.parts).find((part) => !part.deprecated && part.slots.includes('bottom'));
  if (!top || !bottom) {
    throw new Error('randomize: the part index has no top and bottom to build a look from');
  }
  return {
    version: 1,
    id: 'random-look',
    name: 'Random look',
    body: {
      height: 1.75,
      build: 'average',
      legs: 'average',
      head: 'standard',
      skin: SKIN_HEXES[2] ?? '#e8b592'
    },
    face: {
      eyes: { style: 'round', color: EYE_HEXES[1] ?? '#2c201b' },
      brows: { style: 'straight', color: NATURAL_HAIR[3] ?? '#3a2a23' },
      mouth: { style: 'smile', color: LIP_HEXES[4] ?? '#9a4b3c' },
      nose: 'small'
    },
    wear: {
      top: { id: top.id },
      bottom: { id: bottom.id }
    }
  };
}

function attemptLook(
  base: Look,
  index: SlimIndex,
  rng: Rng,
  locks: RandomizeLocks
): Look {
  const body = randomBody(rng, base.body, locks);
  const preservedHair =
    base.wear.hair?.colors?.main ??
    base.wear.beard?.colors?.main ??
    base.wear.moustache?.colors?.main ??
    null;
  const palette = choosePalette(rng, body.skin, hasLock(locks, 'hair') ? preservedHair : null);
  const face = randomFace(rng, base.face, palette, locks);

  const chosen: Chosen = {
    wear: {},
    parts: {},
    claimed: new Set(),
    used: new Set(),
    tris: baseTris(index)
  };

  // Locked slots are copied exactly and claim their extra occupied slots.
  for (const slot of SLOTS) {
    if (!slotLocked(locks, slot)) {
      continue;
    }
    const item = base.wear[slot];
    if (!item) {
      continue;
    }
    const part = resolvePart(index, item.id);
    if (part && part.slots.includes(slot)) {
      add(chosen, slot, JSON.parse(JSON.stringify(item)) as WornItem, part);
    }
  }

  for (const slot of SLOT_ORDER) {
    if (slotLocked(locks, slot) || chosen.claimed.has(slot)) {
      continue;
    }
    // A cap and a headband fight for the same head shell; keep one.
    if (slot === 'headband' && chosen.parts.hat) {
      continue;
    }
    const probability = FILL_CHANCE[slot];
    if (probability < 1 && !chance(rng, probability)) {
      continue;
    }
    const candidates = candidatesFor(index, slot).filter((part) => canAdd(chosen, slot, part));
    if (candidates.length === 0) {
      continue;
    }
    const part = pick(rng, candidates);
    const baseItem = base.wear[slot];
    const item = makeItem(rng, part, baseItem, palette, locks, preservedHair);
    add(chosen, slot, item, part);
  }

  const look: Look = {
    version: base.version,
    id: base.id,
    name: base.name,
    body,
    face,
    wear: chosen.wear
  };
  if (base.aliases) {
    look.aliases = [...base.aliases];
  }
  if (base.github) {
    look.github = base.github;
  }
  if (base.tattoos) {
    look.tattoos = JSON.parse(JSON.stringify(base.tattoos)) as Look['tattoos'];
  }
  if (base.mug) {
    look.mug = { ...base.mug };
  }
  if (base.screen) {
    look.screen = base.screen;
  }
  return look;
}

/**
 * Randomize a look. `base` is normally the editor's current look; locked slots
 * and colour families are copied from it. The result always validates, or the
 * starting look is returned when it was valid itself.
 */
export function randomizeLook(base: Look, index: SlimIndex, options: RandomizeOptions): Look {
  const locks = options.locks ?? {};
  const start = validateLook(base, index, { source: 'repo' }).ok ? cloneLook(base) : safeMinimalLook(index);
  const attempts = Math.max(1, Math.floor(options.attempts ?? 32));
  const seed = hashSeed(options.seed);

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const rng = createRandom((seed ^ Math.imul(attempt + 1, 0x9e3779b9)) >>> 0);
    const candidate = attemptLook(start, index, rng, locks);
    const result = validateLook(candidate, index, { source: 'repo' });
    if (result.ok) {
      return result.look;
    }
  }

  const fallback = validateLook(start, index, { source: 'repo' });
  if (fallback.ok) {
    return fallback.look;
  }
  throw new Error('randomize: could not build a valid look from the part index');
}
