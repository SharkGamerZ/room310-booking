import { canonicalJson, normalizeLook, utf8Length } from './hash';
import { isHex } from './palettes';
import { hasOwn, own } from './util';
import {
  BROW_STYLES,
  BUILDS,
  EYE_STYLES,
  FACE_EXTRAS,
  GITHUB_PATTERN,
  HEAD_SHAPES,
  ID_PATTERN,
  LEG_LENGTHS,
  MAX_ALIASES,
  MAX_HEIGHT,
  MAX_LOOK_BYTES,
  MAX_LOOK_TRIS,
  MAX_NAME_LENGTH,
  MAX_TATTOOS,
  MAX_WORN_ITEMS,
  MIN_HEIGHT,
  MIN_SUPPORTED_VERSION,
  CURRENT_VERSION,
  MOUTH_STYLES,
  NOSE_STYLES,
  PATTERN_COLOR_KEYS,
  PATTERN_IDS,
  REQUIRED_SLOTS,
  SCREEN_KINDS,
  SLOTS,
  TATTOO_SIDES,
  type IssueCode,
  type Look,
  type SlimIndex,
  type SlimPart,
  type Slot,
  type ValidateOptions,
  type ValidationIssue,
  type ValidationResult
} from './types';

/**
 * The semantic validator. No dependencies, no three.js. The JSON Schema
 * (characters/schema/character-1.schema.json) is the readable structural
 * contract; this file does the same structural checks by hand plus the ones a
 * schema cannot express: part ids exist in the slim index, slots, colour
 * channels, options, `occupies` collisions, conflicts, required slots, the byte
 * and tri caps. A vitest suite checks both agree on a fixture corpus.
 */

const MAX_ISSUES = 50;
/** Anything larger than this is refused before it is walked. */
const MAX_RAW_BYTES = 8 * MAX_LOOK_BYTES;

const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} .'’-]*$/u;

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

class Issues {
  readonly list: ValidationIssue[] = [];
  add(path: string, code: IssueCode, message: string): void {
    if (this.list.length < MAX_ISSUES) {
      this.list.push({ path, code, message });
    }
  }
  get full(): boolean {
    return this.list.length >= MAX_ISSUES;
  }
}

function list(values: readonly string[]): string {
  return values.map((value) => `"${value}"`).join(', ');
}

function at(path: string, key: string): string {
  return path ? `${path}.${key}` : key;
}

/** Report keys not in `allowed`. */
function strictKeys(obj: Obj, allowed: readonly string[], path: string, issues: Issues): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) {
      issues.add(at(path, key), 'unknown-key', `"${at(path, key)}" is not a field of a character. Allowed here: ${list(allowed)}.`);
    }
  }
}

function requireObject(parent: Obj, key: string, path: string, issues: Issues): Obj | null {
  const value = parent[key];
  const here = at(path, key);
  if (value === undefined) {
    issues.add(here, 'missing', `"${here}" is required.`);
    return null;
  }
  if (!isObject(value)) {
    issues.add(here, 'wrong-type', `"${here}" must be an object.`);
    return null;
  }
  return value;
}

function checkHex(value: unknown, path: string, issues: Issues): boolean {
  if (value === undefined) {
    issues.add(path, 'missing', `"${path}" is required (a colour like #3a5a45).`);
    return false;
  }
  if (!isHex(value)) {
    issues.add(path, 'bad-hex', `"${path}" must be a lowercase colour like #3a5a45.`);
    return false;
  }
  return true;
}

function checkEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string,
  issues: Issues
): value is T {
  if (value === undefined) {
    issues.add(path, 'missing', `"${path}" is required. Choose one of ${list(allowed)}.`);
    return false;
  }
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    issues.add(path, 'bad-enum', `"${path}" must be one of ${list(allowed)}.`);
    return false;
  }
  return true;
}

function checkName(value: unknown, path: string, issues: Issues): void {
  if (typeof value !== 'string') {
    issues.add(path, value === undefined ? 'missing' : 'wrong-type', `"${path}" must be text.`);
    return;
  }
  if (value.length === 0 || value.length > MAX_NAME_LENGTH || value !== value.trim() || !NAME_PATTERN.test(value)) {
    issues.add(
      path,
      'bad-name',
      `"${path}" must be 1 to ${MAX_NAME_LENGTH} characters: letters, digits, spaces, dots, apostrophes and hyphens, no leading or trailing space.`
    );
  }
}

function resolvePart(index: SlimIndex, id: string): SlimPart | undefined {
  const direct = own(index.parts, id);
  if (direct) {
    return direct;
  }
  let current: string | undefined = own(index.aliases, id);
  for (let step = 0; step < 8 && current !== undefined; step += 1) {
    const part = own(index.parts, current);
    if (part) {
      return part;
    }
    current = own(index.aliases, current);
  }
  return undefined;
}

interface WornPart {
  slot: Slot;
  path: string;
  part: SlimPart;
}

function checkItem(slot: Slot, value: unknown, index: SlimIndex, issues: Issues): WornPart | null {
  const path = `wear.${slot}`;
  if (!isObject(value)) {
    issues.add(path, 'wrong-type', `"${path}" must be an object with at least an "id".`);
    return null;
  }
  strictKeys(value, ['id', 'colors', 'options', 'pattern'], path, issues);
  const id = value.id;
  if (id === undefined) {
    issues.add(`${path}.id`, 'missing', `"${path}.id" is required: the id of a part.`);
    return null;
  }
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    issues.add(`${path}.id`, 'bad-id', `"${path}.id" must be a part id: lowercase letters, digits and hyphens.`);
    return null;
  }
  const part = resolvePart(index, id);
  if (!part) {
    issues.add(`${path}.id`, 'unknown-part', `"${id}" is not a known part. Pick an id from the part list.`);
    return null;
  }
  if (!part.slots.includes(slot)) {
    issues.add(
      `${path}.id`,
      'wrong-slot',
      `"${id}" cannot be worn in "${slot}". It goes in ${part.slots.length ? list(part.slots) : 'no wear slot'}.`
    );
    return null;
  }

  if (value.colors !== undefined) {
    if (!isObject(value.colors)) {
      issues.add(`${path}.colors`, 'wrong-type', `"${path}.colors" must be an object of channel to colour.`);
    } else {
      for (const [channel, colour] of Object.entries(value.colors)) {
        const here = `${path}.colors.${channel}`;
        if (!hasOwn(part.channels, channel)) {
          issues.add(here, 'unknown-channel', `"${id}" has no colour channel "${channel}". It has ${list(Object.keys(part.channels))}.`);
        } else {
          checkHex(colour, here, issues);
        }
      }
    }
  }

  if (value.options !== undefined) {
    if (!isObject(value.options)) {
      issues.add(`${path}.options`, 'wrong-type', `"${path}.options" must be an object of option to value.`);
    } else {
      for (const [name, choice] of Object.entries(value.options)) {
        const here = `${path}.options.${name}`;
        const allowed = own(part.options, name);
        if (!allowed) {
          issues.add(here, 'unknown-option', `"${id}" has no option "${name}".${part.options ? ` It has ${list(Object.keys(part.options))}.` : ''}`);
        } else if (typeof choice !== 'string' || !allowed.includes(choice)) {
          issues.add(here, 'bad-option-value', `"${here}" must be one of ${list(allowed)}.`);
        }
      }
    }
  }

  if (value.pattern !== undefined) {
    const here = `${path}.pattern`;
    if (!isObject(value.pattern)) {
      issues.add(here, 'wrong-type', `"${here}" must be an object with an "id".`);
    } else {
      strictKeys(value.pattern, ['id', 'colors'], here, issues);
      const patternId = value.pattern.id;
      if (checkEnum(patternId, PATTERN_IDS, `${here}.id`, issues)) {
        if (!part.patterns || !part.patterns.includes(patternId)) {
          issues.add(`${here}.id`, 'pattern-not-allowed', `"${id}" cannot wear the pattern "${patternId}".${part.patterns?.length ? ` It allows ${list(part.patterns)}.` : ' It allows no pattern.'}`);
        }
      }
      const colors = value.pattern.colors;
      if (colors !== undefined) {
        if (!isObject(colors)) {
          issues.add(`${here}.colors`, 'wrong-type', `"${here}.colors" must be an object with "a" and "b" colours.`);
        } else {
          strictKeys(colors, PATTERN_COLOR_KEYS, `${here}.colors`, issues);
          for (const key of PATTERN_COLOR_KEYS) {
            if (colors[key] !== undefined) {
              checkHex(colors[key], `${here}.colors.${key}`, issues);
            }
          }
        }
      }
    }
  }
  return { slot, path, part };
}

function checkBody(body: Obj, issues: Issues): void {
  strictKeys(body, ['height', 'build', 'legs', 'head', 'skin'], 'body', issues);
  const height = body.height;
  if (height === undefined) {
    issues.add('body.height', 'missing', '"body.height" is required (metres).');
  } else if (typeof height !== 'number' || !Number.isFinite(height)) {
    issues.add('body.height', 'wrong-type', '"body.height" must be a number in metres, like 1.75.');
  } else if (height < MIN_HEIGHT || height > MAX_HEIGHT) {
    issues.add('body.height', 'out-of-range', `"body.height" must be between ${MIN_HEIGHT} and ${MAX_HEIGHT} metres.`);
  } else if (Math.abs(height * 100 - Math.round(height * 100)) > 1e-6) {
    issues.add('body.height', 'out-of-range', '"body.height" can have at most two decimals, like 1.78.');
  }
  checkEnum(body.build, BUILDS, 'body.build', issues);
  checkEnum(body.legs, LEG_LENGTHS, 'body.legs', issues);
  checkEnum(body.head, HEAD_SHAPES, 'body.head', issues);
  checkHex(body.skin, 'body.skin', issues);
}

function checkFacePart(face: Obj, key: string, styles: readonly string[], issues: Issues): void {
  const part = requireObject(face, key, 'face', issues);
  if (!part) {
    return;
  }
  const path = `face.${key}`;
  strictKeys(part, ['style', 'color'], path, issues);
  checkEnum(part.style, styles, `${path}.style`, issues);
  checkHex(part.color, `${path}.color`, issues);
}

function checkFace(face: Obj, issues: Issues): void {
  strictKeys(face, ['eyes', 'brows', 'mouth', 'nose', 'extras'], 'face', issues);
  checkFacePart(face, 'eyes', EYE_STYLES, issues);
  checkFacePart(face, 'brows', BROW_STYLES, issues);
  checkFacePart(face, 'mouth', MOUTH_STYLES, issues);
  checkEnum(face.nose, NOSE_STYLES, 'face.nose', issues);
  if (face.extras !== undefined) {
    if (!Array.isArray(face.extras)) {
      issues.add('face.extras', 'wrong-type', '"face.extras" must be a list.');
    } else {
      const seen = new Set<unknown>();
      face.extras.forEach((extra, position) => {
        const here = `face.extras.${position}`;
        if (checkEnum(extra, FACE_EXTRAS, here, issues)) {
          if (seen.has(extra)) {
            issues.add(here, 'bad-enum', `"${extra}" is listed twice in "face.extras".`);
          }
          seen.add(extra);
        }
      });
    }
  }
}

function checkTattoos(tattoos: unknown, index: SlimIndex, issues: Issues): number {
  if (tattoos === undefined) {
    return 0;
  }
  if (!Array.isArray(tattoos)) {
    issues.add('tattoos', 'wrong-type', '"tattoos" must be a list.');
    return 0;
  }
  if (tattoos.length > MAX_TATTOOS) {
    issues.add('tattoos', 'too-many', `At most ${MAX_TATTOOS} tattoos.`);
  }
  tattoos.forEach((tattoo, position) => {
    const path = `tattoos.${position}`;
    if (!isObject(tattoo)) {
      issues.add(path, 'wrong-type', `"${path}" must be an object with "id" and "color".`);
      return;
    }
    strictKeys(tattoo, ['id', 'side', 'color'], path, issues);
    const id = tattoo.id;
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      issues.add(`${path}.id`, id === undefined ? 'missing' : 'bad-id', `"${path}.id" must be a tattoo id.`);
    } else {
      const part = resolvePart(index, id);
      if (!part || part.category !== 'tattoo') {
        issues.add(`${path}.id`, 'unknown-part', `"${id}" is not a known tattoo.`);
      }
    }
    if (tattoo.side !== undefined) {
      checkEnum(tattoo.side, TATTOO_SIDES, `${path}.side`, issues);
    }
    checkHex(tattoo.color, `${path}.color`, issues);
  });
  return tattoos.length;
}

function conflictsWith(a: SlimPart, b: SlimPart): boolean {
  const hit = (from: SlimPart, other: SlimPart) =>
    (from.conflicts ?? []).some(
      (entry) => entry === other.id || (entry.startsWith('tag:') && (other.tags ?? []).includes(entry.slice(4)))
    );
  return hit(a, b) || hit(b, a);
}

function checkWear(wear: Obj, index: SlimIndex, issues: Issues): { parts: WornPart[]; claimed: Set<Slot> } {
  const worn: WornPart[] = [];
  for (const key of Object.keys(wear)) {
    if (!(SLOTS as readonly string[]).includes(key)) {
      issues.add(`wear.${key}`, 'unknown-key', `"${key}" is not a wear slot. Slots: ${list(SLOTS)}.`);
    }
  }
  for (const slot of SLOTS) {
    if (wear[slot] === undefined) {
      continue;
    }
    const item = checkItem(slot, wear[slot], index, issues);
    if (item) {
      worn.push(item);
    }
  }

  // A slot is taken by the item placed in it and by the extra slots of other items.
  const owner = new Map<Slot, WornPart>();
  for (const item of worn) {
    owner.set(item.slot, item);
  }
  for (const item of worn) {
    for (const extra of item.part.occupies ?? []) {
      const holder = owner.get(extra);
      if (holder && holder !== item) {
        issues.add(
          `wear.${holder.slot}`,
          'slot-collision',
          `"${item.part.id}" also fills "${extra}", which is already used by "${holder.part.id}". Remove one of them.`
        );
      } else if (!holder) {
        owner.set(extra, item);
      }
    }
  }

  for (let first = 0; first < worn.length; first += 1) {
    for (let second = first + 1; second < worn.length; second += 1) {
      const a = worn[first] as WornPart;
      const b = worn[second] as WornPart;
      if (conflictsWith(a.part, b.part)) {
        issues.add(b.path, 'conflict', `"${a.part.id}" and "${b.part.id}" cannot be worn together. Remove one of them.`);
      }
    }
  }

  for (const required of REQUIRED_SLOTS) {
    if (!owner.has(required)) {
      issues.add(`wear.${required}`, 'missing-required-slot', `A "${required}" is required: wear one directly or a one-piece that fills it.`);
    }
  }
  return { parts: worn, claimed: new Set(owner.keys()) };
}

/**
 * Validate a parsed look against the slim part index. Never throws.
 *
 * `source: 'repo'` accepts `$schema`, `github` and `consent`; `'stored'` (the
 * default, used by the worker and the editor) rejects all three. On success the returned
 * `look` is the stored form: `$schema` dropped and empty optional fields
 * removed (see `normalizeLook`).
 */
export function validateLook(
  input: unknown,
  index: SlimIndex,
  options: ValidateOptions = {}
): ValidationResult {
  const issues = new Issues();
  const source = options.source ?? 'stored';
  const maxTris = options.maxTris ?? MAX_LOOK_TRIS;
  const minVersion = options.minVersion ?? MIN_SUPPORTED_VERSION;
  const maxVersion = options.maxVersion ?? CURRENT_VERSION;

  if (!isObject(input)) {
    return { ok: false, errors: [{ path: '', code: 'not-object', message: 'A character must be a JSON object.' }] };
  }
  let raw = '';
  try {
    raw = JSON.stringify(input) ?? '';
  } catch {
    return { ok: false, errors: [{ path: '', code: 'wrong-type', message: 'This is not plain JSON data.' }] };
  }
  if (utf8Length(raw) > MAX_RAW_BYTES) {
    return { ok: false, errors: [{ path: '', code: 'too-big', message: `A character is at most ${MAX_LOOK_BYTES} bytes; this one is far larger.` }] };
  }

  strictKeys(input, ['$schema', 'version', 'id', 'name', 'aliases', 'github', 'consent', 'body', 'face', 'wear', 'tattoos', 'mug', 'screen'], '', issues);
  if (source === 'stored') {
    for (const key of ['$schema', 'github', 'consent']) {
      if (key in input) {
        issues.add(key, 'repo-only', `"${key}" is only allowed in repo character files, not in a saved look.`);
      }
    }
  } else {
    if (input.$schema !== undefined && typeof input.$schema !== 'string') {
      issues.add('$schema', 'wrong-type', '"$schema" must be text.');
    }
    if (input.github !== undefined && (typeof input.github !== 'string' || !GITHUB_PATTERN.test(input.github))) {
      issues.add('github', 'bad-name', '"github" must be a GitHub username.');
    }
    if (input.consent !== undefined && typeof input.consent !== 'boolean') {
      issues.add('consent', 'wrong-type', '"consent" must be true or false.');
    } else if (options.requireConsent && input.consent !== true) {
      issues.add('consent', 'missing', '"consent": true is required: the person named in this file must agree to publish their name and look.');
    }
  }

  const version = input.version;
  if (version === undefined) {
    issues.add('version', 'missing', '"version" is required.');
  } else if (typeof version !== 'number' || !Number.isInteger(version) || version < minVersion || version > maxVersion) {
    issues.add('version', 'bad-version', `"version" must be a whole number from ${minVersion} to ${maxVersion}.`);
  }

  if (input.id === undefined) {
    issues.add('id', 'missing', '"id" is required (a lowercase slug).');
  } else if (typeof input.id !== 'string' || !ID_PATTERN.test(input.id)) {
    issues.add('id', 'bad-id', '"id" must be lowercase letters, digits and hyphens, starting with a letter or digit, at most 41 characters.');
  }
  checkName(input.name, 'name', issues);

  if (input.aliases !== undefined) {
    if (!Array.isArray(input.aliases)) {
      issues.add('aliases', 'wrong-type', '"aliases" must be a list of names.');
    } else {
      if (input.aliases.length > MAX_ALIASES) {
        issues.add('aliases', 'too-many', `At most ${MAX_ALIASES} aliases.`);
      }
      input.aliases.forEach((alias, position) => checkName(alias, `aliases.${position}`, issues));
    }
  }

  const body = requireObject(input, 'body', '', issues);
  if (body) {
    checkBody(body, issues);
  }
  const face = requireObject(input, 'face', '', issues);
  if (face) {
    checkFace(face, issues);
  }

  let parts: WornPart[] = [];
  const wear = requireObject(input, 'wear', '', issues);
  if (wear) {
    parts = checkWear(wear, index, issues).parts;
  }
  const tattooCount = checkTattoos(input.tattoos, index, issues);

  if (parts.length + tattooCount > MAX_WORN_ITEMS) {
    issues.add('wear', 'too-many', `At most ${MAX_WORN_ITEMS} worn items including tattoos.`);
  }

  if (input.mug !== undefined) {
    if (!isObject(input.mug)) {
      issues.add('mug', 'wrong-type', '"mug" must be an object with a "color".');
    } else {
      strictKeys(input.mug, ['color'], 'mug', issues);
      checkHex(input.mug.color, 'mug.color', issues);
    }
  }
  if (input.screen !== undefined) {
    checkEnum(input.screen, SCREEN_KINDS, 'screen', issues);
  }

  // Budgets run on what is wearable even when other fields are broken.
  const tri = (pose: 'seated' | 'stand') =>
    index.baseTris[pose] + parts.reduce((sum, item) => sum + item.part.tris[pose], 0);
  const tris = Math.max(tri('seated'), tri('stand'));
  if (tris > maxTris) {
    issues.add('wear', 'too-many-tris', `This look has ${tris} triangles; the limit is ${maxTris}. Remove some items.`);
  }

  if (issues.list.length > 0) {
    return { ok: false, errors: issues.list };
  }

  const look = normalizeLook(input as unknown as Look);
  const bytes = utf8Length(canonicalJson(look));
  if (bytes > MAX_LOOK_BYTES) {
    return {
      ok: false,
      errors: [{ path: '', code: 'too-big', message: `This look is ${bytes} bytes; the limit is ${MAX_LOOK_BYTES}.` }]
    };
  }
  return { ok: true, look, bytes, tris };
}

/** First error in plain words, for a save button. */
export function firstIssueMessage(result: ValidationResult): string | null {
  return result.ok ? null : (result.errors[0]?.message ?? 'This look is not valid.');
}

/** Colour of a worn item's channel: its own value or the part default. */
export function channelColor(part: SlimPart, colors: Record<string, string> | undefined, channel: string): string | undefined {
  return colors?.[channel] ?? own(part.channels, channel)?.default;
}
