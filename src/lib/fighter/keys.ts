/**
 * Which picture a character gets on the "choose your fighter" screen. No three.js here: the
 * main bundle reads this, the 3D stage chunk is only loaded when somebody taps a fighter.
 *
 * The 3D people are assembled from their looks (ten members: characters/room310/<key>.json,
 * served as public/room3d/habbo/characters.json; De Sensi and Pontarelli are visitors and never
 * reach this screen) and their small pictures are public/fighters/<key>.png, made by
 * `node scripts/fighter/portraits.mjs`. Everybody else (a character made with "Add character")
 * is drawn from the new-character look, `default-new` (the suit, characters/default-new.json),
 * picture silvio.png. T20: the old `default_look` marker is no longer read.
 */

import { NEW_CHARACTER_SLUG } from '../characters/roster';

export const FIGHTER_KEYS = [
  'lorenzo',
  'matteo',
  'chiara',
  'ciz',
  'vladimiro',
  'elia',
  'marco',
  'andrea',
  'taha',
  'saverio'
] as const;
export type FighterKey = (typeof FIGHTER_KEYS)[number];

/** Key (and picture name, public/fighters/silvio.png) of the new-character figure. */
export const SILVIO_KEY = 'silvio';
export { NEW_CHARACTER_SLUG };

const ALIASES: Record<string, FighterKey> = { francesco: 'ciz' };

function compact(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** The glb key of a member by name ("Francesco" gives ciz), or null when there is no model yet. */
export function fighterKey(name: string): FighterKey | null {
  const key = compact(name);
  const alias = ALIASES[key];
  if (alias) return alias;
  return (FIGHTER_KEYS as readonly string[]).includes(key) ? (key as FighterKey) : null;
}

export interface FighterLike {
  name: string;
}

/** What to draw for a character: a roster person's look, the new-character look, or only initials. */
export type FighterFigure =
  | { kind: 'look'; key: FighterKey }
  | { kind: 'default'; key: typeof SILVIO_KEY }
  | { kind: 'initials' };

export function figureFor(person: FighterLike): FighterFigure {
  const key = fighterKey(person.name);
  if (key) return { kind: 'look', key };
  if (compact(person.name).length > 0) return { kind: 'default', key: SILVIO_KEY };
  return { kind: 'initials' };
}

export function portraitUrl(figure: FighterFigure): string | null {
  return figure.kind === 'initials' ? null : `/fighters/${figure.key}.png`;
}

/** Where the habbo room files live: the part library, the repo default looks. */
export const ROOM_BASE = '/room3d/habbo/';
export const LOOKS_URL = `${ROOM_BASE}characters.json`;
