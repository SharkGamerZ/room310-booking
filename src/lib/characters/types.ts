/**
 * Character look contract (format version 1). Pure types and constants: no
 * three.js, no DOM, no dependencies, so the worker, the main bundle, node
 * scripts and the editor all share it. Spec: docs/specs/2026-12-10-character-customization.md,
 * part glb contract: docs/characters/FORMAT.md.
 *
 * The JSON Schema (characters/schema/character-1.schema.json) repeats the enum
 * lists below; a vitest suite fails when the two drift apart.
 */

export const CURRENT_VERSION = 1;
export const MIN_SUPPORTED_VERSION = 1;

/** Hard caps, identical in CI, editor and worker. */
export const MAX_LOOK_BYTES = 4096;
export const MAX_WORN_ITEMS = 24;
/** Tri budget for any single look. */
export const MAX_LOOK_TRIS = 3600;
/** Tri budget the repo default roster must stay under (the existing habbo gate). */
export const MAX_ROSTER_TRIS = 2900;

export const MAX_NAME_LENGTH = 40;
export const MAX_ALIASES = 8;
export const MAX_TATTOOS = 4;

/** Heights in metres. The reference body every part is authored on is 1.75 m. */
export const MIN_HEIGHT = 1.4;
export const MAX_HEIGHT = 2.1;
export const REFERENCE_HEIGHT = 1.75;

export const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,40}$/;
export const HEX_PATTERN = /^#[0-9a-f]{6}$/;
export const GITHUB_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

/** Wear slots, one item each. */
export const SLOTS = [
  'hair',
  'beard',
  'moustache',
  'hat',
  'headband',
  'eyewear',
  'ear-l',
  'ear-r',
  'nose',
  'brow-piercing',
  'lip-piercing',
  'neck-a',
  'neck-b',
  'top',
  'outer',
  'bottom',
  'shoes',
  'wrist-l',
  'wrist-r',
  'back',
  'waist',
  'chest'
] as const;
export type Slot = (typeof SLOTS)[number];

/** Slots that must be filled, directly or through a one-piece `occupies`. */
export const REQUIRED_SLOTS: readonly Slot[] = ['top', 'bottom'];

/** Part categories (one folder each under parts/). */
export const CATEGORIES = [
  'hair',
  'beard',
  'moustache',
  'hat',
  'headband',
  'eyewear',
  'earring',
  'piercing',
  'neck',
  'top',
  'outer',
  'bottom',
  'shoes',
  'wrist',
  'bag',
  'belt',
  'pin',
  'head',
  'tattoo'
] as const;
export type Category = (typeof CATEGORIES)[number];

/**
 * Where a part of a category may be placed when its META does not say
 * (`slot`). `head` parts are chosen through `body.head`, `tattoo` parts through
 * `tattoos`; neither is ever a wear slot.
 */
export const CATEGORY_DEFAULT_SLOTS: Record<Category, readonly Slot[]> = {
  hair: ['hair'],
  beard: ['beard'],
  moustache: ['moustache'],
  hat: ['hat'],
  headband: ['headband'],
  eyewear: ['eyewear'],
  earring: ['ear-l', 'ear-r'],
  piercing: ['nose', 'brow-piercing', 'lip-piercing'],
  neck: ['neck-a', 'neck-b'],
  top: ['top'],
  outer: ['outer'],
  bottom: ['bottom'],
  shoes: ['shoes'],
  wrist: ['wrist-l', 'wrist-r'],
  bag: ['back'],
  belt: ['waist'],
  pin: ['chest'],
  head: [],
  tattoo: []
};

export const BUILDS = ['slim', 'average', 'broad', 'curvy'] as const;
export type Build = (typeof BUILDS)[number];
export const LEG_LENGTHS = ['short', 'average', 'long'] as const;
export type LegLength = (typeof LEG_LENGTHS)[number];
export const HEAD_SHAPES = ['standard', 'soft', 'square'] as const;
export type HeadShape = (typeof HEAD_SHAPES)[number];

/** Face painter vocabularies (task T5 paints them; unknown ones fall back to the first). */
export const EYE_STYLES = ['round', 'narrow', 'wide'] as const;
export type EyeStyle = (typeof EYE_STYLES)[number];
export const BROW_STYLES = ['straight', 'thin', 'thick', 'none'] as const;
export type BrowStyle = (typeof BROW_STYLES)[number];
/** `none` paints no mouth (the legacy guest), `grin` is a wide smile with a row of teeth. */
export const MOUTH_STYLES = ['smile', 'full', 'flat', 'grin', 'none'] as const;
export type MouthStyle = (typeof MOUTH_STYLES)[number];
export const NOSE_STYLES = ['none', 'small', 'wide'] as const;
export type NoseStyle = (typeof NOSE_STYLES)[number];
/** `lashes` is legacy lash=1, `lashes-long` legacy lash=2. */
export const FACE_EXTRAS = ['blush', 'freckles', 'lashes', 'lashes-long', 'beauty-mark'] as const;
export type FaceExtra = (typeof FACE_EXTRAS)[number];

export const SCREEN_KINDS = ['code', 'terminal', 'slides', 'paper', 'plot', 'browser'] as const;
export type ScreenKind = (typeof SCREEN_KINDS)[number];

export const PATTERN_IDS = [
  'plain',
  'stripes-h',
  'stripes-v',
  'plaid',
  'check',
  'dots',
  'colourblock'
] as const;
export type PatternId = (typeof PATTERN_IDS)[number];
/** The two colours of a pattern. */
export const PATTERN_COLOR_KEYS = ['a', 'b'] as const;

export const TATTOO_SIDES = ['left', 'right'] as const;
export type TattooSide = (typeof TATTOO_SIDES)[number];

/** Channel families decide the material name the pixel pass reacts to. */
export const CHANNEL_FAMILIES = ['hair', 'skin', 'cloth', 'frame'] as const;
export type ChannelFamily = (typeof CHANNEL_FAMILIES)[number];

export const SEATED_MODES = ['show', 'hide', 'floor'] as const;
export type SeatedMode = (typeof SEATED_MODES)[number];

/** Parts and character files are CC0 only (LICENSE-ASSETS). */
export const LICENCES = ['CC0-1.0'] as const;

/** `source` META key of a part: who wrote it. Absent means `human`. */
export const PART_SOURCES = ['human', 'ai-assisted'] as const;

/** Rig nodes. The five names and their pivots never change (spec 5.1). */
export const RIG_NODES = ['torso', 'head', 'arm-l', 'arm-r', 'legs'] as const;
export type RigNode = (typeof RIG_NODES)[number];

export const POSES = ['seated', 'stand', 'mug', 'point'] as const;
export type Pose = (typeof POSES)[number];

// ---------------------------------------------------------------- look

export interface Body {
  /** Metres, MIN_HEIGHT to MAX_HEIGHT. */
  height: number;
  build: Build;
  legs: LegLength;
  head: HeadShape;
  skin: string;
}

export interface FacePart<S extends string> {
  style: S;
  color: string;
}

export interface Face {
  eyes: FacePart<EyeStyle>;
  brows: FacePart<BrowStyle>;
  mouth: FacePart<MouthStyle>;
  nose: NoseStyle;
  extras?: FaceExtra[];
}

export interface WornPattern {
  id: PatternId;
  /** Keys `a` and `b`. */
  colors?: Partial<Record<(typeof PATTERN_COLOR_KEYS)[number], string>>;
}

export interface WornItem {
  id: string;
  /** Channel name to `#rrggbb`. Missing channels use the part defaults. */
  colors?: Record<string, string>;
  /** Option name to one of the values the part declares. */
  options?: Record<string, string>;
  pattern?: WornPattern;
}

export interface Tattoo {
  id: string;
  side?: TattooSide;
  color: string;
}

export interface Look {
  /** Repo files only; dropped when saved to D1. */
  $schema?: string;
  version: number;
  id: string;
  name: string;
  aliases?: string[];
  /** Repo files only. */
  github?: string;
  /** Repo files only. The person named here agreed to publish their name and look. */
  consent?: boolean;
  body: Body;
  face: Face;
  wear: Partial<Record<Slot, WornItem>>;
  tattoos?: Tattoo[];
  mug?: { color: string };
  screen?: ScreenKind;
}

// ---------------------------------------------------------------- slim part index

/** One part as the validator and the assembler see it (parts/index.slim.json). */
export interface SlimPart {
  id: string;
  name: string;
  category: Category;
  /** Wear slots this part can be placed in (the `wear` key). Empty for head and tattoo. */
  slots: Slot[];
  /** Extra slots taken while worn, on top of the one it is placed in (a dress takes `top`). */
  occupies?: Slot[];
  tags?: string[];
  /** Tags hidden on other worn items (`hair-crown`). */
  hides?: string[];
  /** Part ids, or `tag:<name>` for every part carrying that tag. */
  conflicts?: string[];
  /** Channel name to its default colour and family. */
  channels: Record<string, { default: string; family: ChannelFamily; label?: string }>;
  /** Option name to its allowed values (at most 8 baked variants in total). */
  options?: Record<string, string[]>;
  /** Pattern ids the part may wear (cloth only). */
  patterns?: PatternId[];
  seated?: SeatedMode;
  deprecated?: boolean;
  tris: { seated: number; stand: number };
}

export interface SlimIndex {
  version: 1;
  /** Tris of the body that is not in any part (head, neck, hands), per pose. */
  baseTris: { seated: number; stand: number };
  parts: Record<string, SlimPart>;
  /** Old part id to its replacement. */
  aliases?: Record<string, string>;
}

// ---------------------------------------------------------------- roster files

/** public/room3d/habbo/characters.json: every repo default of the active set. */
export interface CharactersFile {
  version: 1;
  set: string;
  characters: Record<string, Look>;
}

/** characters/active-set.json */
export interface ActiveSetFile {
  set: string;
}

// ---------------------------------------------------------------- validation

export type IssueCode =
  | 'not-object'
  | 'unknown-key'
  | 'missing'
  | 'wrong-type'
  | 'bad-version'
  | 'bad-id'
  | 'bad-name'
  | 'bad-hex'
  | 'out-of-range'
  | 'bad-enum'
  | 'repo-only'
  | 'too-many'
  | 'unknown-part'
  | 'wrong-slot'
  | 'unknown-channel'
  | 'unknown-option'
  | 'bad-option-value'
  | 'pattern-not-allowed'
  | 'slot-collision'
  | 'conflict'
  | 'missing-required-slot'
  | 'too-big'
  | 'too-many-tris';

export interface ValidationIssue {
  /** Dotted path into the look, `wear.hair.colors.main`. */
  path: string;
  code: IssueCode;
  /** Plain words, safe to show in the editor. */
  message: string;
}

export type ValidationResult =
  | { ok: true; look: Look; bytes: number; tris: number }
  | { ok: false; errors: ValidationIssue[] };

export interface ValidateOptions {
  /** `repo` allows `$schema`, `github` and `consent`; `stored` (D1, API) rejects them. Default `stored`. */
  source?: 'repo' | 'stored';
  /** Repo files of the real people (characters/room310/): `consent: true` is required. Default false. */
  requireConsent?: boolean;
  /** Tri cap, default MAX_LOOK_TRIS. The repo roster check passes MAX_ROSTER_TRIS. */
  maxTris?: number;
  /** Version range override, tests only. */
  minVersion?: number;
  maxVersion?: number;
}
