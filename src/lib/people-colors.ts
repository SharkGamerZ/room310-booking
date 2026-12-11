/**
 * One colour per person, the same on every device. The ten people of the
 * roster have fixed slots so no two neighbours look alike; any other name falls
 * back to a hash. Colours are CSS variables (--pc0 .. --pc12 in app.css, light
 * and dark) and every use also shows the name or the initial, never colour
 * alone. None is red or pink: red is "yours" on the plan.
 *
 * Slots 0..10 are the 11 hues a member can pick (the database allows 0..10 only)
 * and the ones the hash falls back to. Slots 11 and 12 (Magenta, Slate) belong to
 * the two visitors, De Sensi and Pontarelli: nobody can pick them and the hash
 * never lands on them, so a visitor shares a colour with nobody. Visitors never
 * book, but the TV table and the stats still draw them.
 */
export const PERSON_COLOR_COUNT = 11;

/** All slots, the two visitor ones included (--pc0 .. --pc12 in app.css). */
export const PERSON_COLOR_SLOTS = 13;

const ROSTER: Record<string, number> = {
  lorenzo: 7,
  andrea: 0,
  marco: 5,
  francesco: 9,
  ciz: 9,
  vladimiro: 1,
  matteo: 10,
  elia: 3,
  chiara: 8,
  taha: 2,
  saverio: 6,
  'de sensi': 11,
  desensi: 11,
  pontarelli: 12
};

function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

/** Names of the 11 pickable hues, for screen readers and tooltips (the palette itself is CSS: --pc0 .. --pc12). */
export const PERSON_COLOR_NAMES = [
  'Amber',
  'Olive',
  'Lime',
  'Green',
  'Emerald',
  'Teal',
  'Sky',
  'Blue',
  'Indigo',
  'Violet',
  'Purple'
] as const;

/** Names of the two visitor hues, slots 11 and 12. */
export const VISITOR_COLOR_NAMES = ['Magenta', 'Slate'] as const;

/** A person's own pick by name: only people who chose a colour are in it. */
export type ColorOverrides = ReadonlyMap<string, number> | Readonly<Record<string, number>>;

function overrideFor(overrides: ColorOverrides | undefined, name: string): number | undefined {
  if (!overrides) return undefined;
  const value = overrides instanceof Map ? overrides.get(name) : (overrides as Record<string, number>)[name];
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < PERSON_COLOR_COUNT ? value : undefined;
}

/** Name to own colour slot, for the people of a week who picked one. */
export function colorOverridesOf(people: ReadonlyArray<{ name: string; color?: number | null }>): Map<string, number> {
  const map = new Map<string, number>();
  for (const person of people) {
    if (typeof person.color === 'number') map.set(person.name, person.color);
  }
  return map;
}

/** Slot 0..12 for a person name: their own pick (0..10) when they made one, else the automatic slot. */
export function colorSlot(name: string, overrides?: ColorOverrides): number {
  const own = overrideFor(overrides, name);
  if (own !== undefined) return own;
  const key = name.trim().toLowerCase().replace(/\s+/g, ' ');
  const first = key.split(' ')[0] ?? '';
  const known = ROSTER[key] ?? ROSTER[first];
  return known ?? hash(key) % PERSON_COLOR_COUNT;
}

export function personColor(name: string, overrides?: ColorOverrides): string {
  return `var(--pc${colorSlot(name, overrides)})`;
}

/** Up to two letters for an avatar: "De Sensi" gives DS, "Elia" gives E. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}
