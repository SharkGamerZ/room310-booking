import type { CharactersFile, Look } from './types';

/** Slug every unknown name and every guest booking maps to. */
export const GUEST_SLUG = 'guest';

/**
 * Slug of the repo default every new person starts from (`characters/default-new.json`, the suit
 * look, T20). It sits in characters.json next to the roster but is not a person: no name or
 * alias ever maps to it.
 */
export const NEW_CHARACTER_SLUG = 'default-new';

/** One person of the active set, as the name matcher needs it. */
export interface RosterEntry {
  id: string;
  name: string;
  aliases: string[];
}

export interface Roster {
  /** compact name or alias to slug */
  bySlugOrAlias: ReadonlyMap<string, string>;
  slugs: ReadonlySet<string>;
}

/**
 * Lowercase, accents and punctuation removed: "De Sensi" gives `desensi`,
 * "  Vladìmiro " gives `vladimiro`. The same function runs in the client and the
 * worker (spec 4.4 and 8.1).
 */
export function compactName(name: string | null | undefined): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function buildRoster(entries: readonly RosterEntry[]): Roster {
  const bySlugOrAlias = new Map<string, string>();
  const slugs = new Set<string>();
  // Slugs first so an alias can never shadow someone's own slug.
  for (const entry of entries) {
    slugs.add(entry.id);
    bySlugOrAlias.set(compactName(entry.id), entry.id);
  }
  for (const entry of entries) {
    for (const alias of [entry.name, ...entry.aliases]) {
      const key = compactName(alias);
      if (key && !bySlugOrAlias.has(key)) {
        bySlugOrAlias.set(key, entry.id);
      }
    }
  }
  return { bySlugOrAlias, slugs };
}

export function rosterFromLooks(looks: Readonly<Record<string, Look>>): Roster {
  return buildRoster(
    Object.values(looks)
      .filter((look) => look.id !== NEW_CHARACTER_SLUG)
      .map((look) => ({ id: look.id, name: look.name, aliases: look.aliases ?? [] }))
  );
}

export function rosterFromCharacters(file: Pick<CharactersFile, 'characters'>): Roster {
  return rosterFromLooks(file.characters);
}

/**
 * Roster slug for an occupant: guests and unknown names get `guest`. Same
 * behaviour as `avatarKey()` in room3d/avatar.ts, but driven by the roster
 * instead of a hard-coded list.
 */
export function slugFromName(
  roster: Roster,
  name: string | null | undefined,
  isGuest = false
): string {
  if (isGuest) {
    return GUEST_SLUG;
  }
  const compact = compactName(name);
  if (!compact) {
    return GUEST_SLUG;
  }
  return roster.bySlugOrAlias.get(compact) ?? GUEST_SLUG;
}
