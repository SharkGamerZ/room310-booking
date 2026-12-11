/**
 * Starting look for a person who has no repo default (a character made with "Add character",
 * or any name outside the roster). The editor opens on it, "Reset to default" returns to it, and the
 * first save writes it (with the changes) as that person's override.
 *
 * T20: the repo ships `characters/default-new.json` (the suit look, docs/characters/fighter-default-look.md);
 * `public/room3d/habbo/characters.json` carries it under the slug `default-new` and `startingLook`
 * returns that one. The plain starter below is only the fallback when characters.json has none.
 */

import { NEW_CHARACTER_SLUG } from './roster';
import { MAX_NAME_LENGTH, type Look, type SlimIndex, type SlimPart, type Slot, type WornItem } from './types';

export { NEW_CHARACTER_SLUG };

/** Plain parts the starter prefers, per slot; the first one the index has (and is not deprecated) wins. */
const PREFERRED: ReadonlyArray<readonly [Slot, readonly string[]]> = [
  ['hair', ['short-crop', 'crew', 'buzz']],
  ['top', ['tee-crew', 'tee-crew-heather', 'sweater-crew']],
  ['bottom', ['pants-plain', 'jeans-straight']],
  ['shoes', ['sneakers-low', 'trainers-stripe']]
];

function wornItem(part: SlimPart): WornItem {
  const colors: Record<string, string> = {};
  for (const [channel, info] of Object.entries(part.channels)) {
    // A skin channel follows the body skin by itself.
    if (info.family !== 'skin') colors[channel] = info.default;
  }
  return Object.keys(colors).length > 0 ? { id: part.id, colors } : { id: part.id };
}

function pick(index: SlimIndex, slot: Slot, ids: readonly string[]): SlimPart | null {
  for (const id of ids) {
    const part = Object.prototype.hasOwnProperty.call(index.parts, id) ? index.parts[id] : undefined;
    if (part && !part.deprecated && part.slots.includes(slot) && !part.options?.fit) return part;
  }
  for (const part of Object.values(index.parts)) {
    if (!part.deprecated && part.slots.includes(slot) && !part.options?.fit && part.category !== 'tattoo') {
      return part;
    }
  }
  return null;
}

/** A plain, valid look from parts of the index. `name` is cut to what the look format allows. */
export function starterLook(index: SlimIndex, slug: string, name: string): Look {
  const wear: Look['wear'] = {};
  for (const [slot, ids] of PREFERRED) {
    const part = pick(index, slot, ids);
    if (part) wear[slot] = wornItem(part);
  }
  const clean = name.trim().slice(0, MAX_NAME_LENGTH).trim();
  return {
    version: 1,
    id: slug,
    name: clean.length > 0 && /^[\p{L}\p{N}]/u.test(clean) ? clean : slug,
    body: { height: 1.72, build: 'average', legs: 'average', head: 'standard', skin: '#e8b592' },
    face: {
      eyes: { style: 'round', color: '#3b2a20' },
      brows: { style: 'straight', color: '#4d3427' },
      mouth: { style: 'smile', color: '#9a4b3c' },
      nose: 'small',
      extras: []
    },
    wear,
    screen: 'code'
  };
}

/**
 * The look the editor starts from for a person with no saved look: the repo default of their slug,
 * else the new-character default (`default-new`, once it exists), else the plain starter.
 */
export function startingLook(
  defaults: Readonly<Record<string, Look>>,
  index: SlimIndex,
  slug: string,
  name: string
): Look {
  const has = (key: string): Look | undefined =>
    Object.prototype.hasOwnProperty.call(defaults, key) ? defaults[key] : undefined;
  const found = has(slug) ?? has(NEW_CHARACTER_SLUG);
  if (found) return { ...found, id: slug, name: starterLook(index, slug, name).name };
  return starterLook(index, slug, name);
}
