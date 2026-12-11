/**
 * The wall display's easter eggs: now and then a visitor walks in through the
 * door, stops by someone's desk (or chats in the open floor), and leaves.
 *
 * To add one more person, add a row to EASTER_EGGS: `key` is the roster slug of the person
 * (its standing look, assembled from characters.json), `visits` the least and most visits
 * a day. Nothing else needs to change.
 *
 * The schedule comes from the date alone (seeded random numbers), so every
 * screen shows the same visits at the same minute, and a reload does not change
 * the day.
 */

export interface EasterEgg {
  /** Standing glb stem; also the id inside visit ids. */
  key: string;
  /** Text on the name chip. */
  name: string;
  /** Fewest and most visits per day (inclusive). */
  visits: readonly [number, number];
  /** Chance of walking to a desk (the rest chat in the open floor). Default 0.7. */
  deskChance?: number;
}

export const EASTER_EGGS: readonly EasterEgg[] = [
  { key: 'desensi', name: 'De Sensi', visits: [2, 3] },
  { key: 'pontarelli', name: 'Pontarelli', visits: [2, 3] }
];

/** Visits start between 08:15 and 17:30 Rome time, minutes after midnight. */
export const VISIT_WINDOW: readonly [number, number] = [8 * 60 + 15, 17 * 60 + 30];
/** No two visits start closer than this: one visit takes about two minutes at most. */
export const VISIT_GAP_MINUTES = 12;

export interface Visit {
  /** Unique and stable, e.g. `2026-12-10-desensi-1`. */
  id: string;
  key: string;
  name: string;
  /** Minutes after midnight (Rome), fractional. */
  startMinute: number;
  kind: 'desk' | 'chat';
  /** 0..1: picks the seat among the ones taken when the visit starts. */
  seatPick: number;
  /** Seconds standing at the stop. */
  stay: number;
}

function hashText(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

/** Mulberry32: tiny seeded generator, same numbers everywhere. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** All visits of one day, earliest first. */
export function visitsForDate(
  date: string,
  eggs: readonly EasterEgg[] = EASTER_EGGS
): Visit[] {
  const [from, to] = VISIT_WINDOW;
  const visits: Visit[] = [];

  for (const egg of eggs) {
    const random = seededRandom(hashText(`room310-egg|${date}|${egg.key}`));
    const [least, most] = egg.visits;
    const count = least + Math.floor(random() * (most - least + 1));
    // One visit per slot of the day, so a person does not come three times in a row.
    const slot = (to - from) / count;
    for (let n = 0; n < count; n += 1) {
      const start = from + slot * n + 5 + random() * Math.max(1, slot - 10);
      const desk = random() < (egg.deskChance ?? 0.7);
      const seatPick = random();
      const stay = (desk ? 25 : 30) + Math.floor(random() * 21);
      visits.push({
        id: `${date}-${egg.key}-${n + 1}`,
        key: egg.key,
        name: egg.name,
        startMinute: start,
        kind: desk ? 'desk' : 'chat',
        seatPick,
        stay
      });
    }
  }

  visits.sort((a, b) => a.startMinute - b.startMinute || a.key.localeCompare(b.key));
  // Keep a gap between visits (push later ones on); never past the end of the window.
  for (let k = 1; k < visits.length; k += 1) {
    const earliest = visits[k - 1].startMinute + VISIT_GAP_MINUTES;
    if (visits[k].startMinute < earliest) visits[k].startMinute = earliest;
  }
  for (const visit of visits) {
    visit.startMinute = Math.round(visit.startMinute * 4) / 4; // quarter minutes
  }
  return visits;
}

/**
 * The visit that should be on the floor now: its start has passed by less than
 * `graceMinutes` and it has not been shown yet. A screen that wakes up later
 * than the grace misses it, which keeps a reload from replaying old visits.
 */
export function dueVisit(
  visits: readonly Visit[],
  nowMinute: number,
  started: ReadonlySet<string>,
  graceMinutes = 1.5
): Visit | null {
  for (const visit of visits) {
    if (started.has(visit.id)) continue;
    if (nowMinute >= visit.startMinute && nowMinute < visit.startMinute + graceMinutes) {
      return visit;
    }
  }
  return null;
}

/**
 * The seat a desk visit goes to: among the seats taken now, picked by the
 * visit's seeded number. No taken seat (or a chat) means no desk.
 */
export function chooseSeat(visit: Visit, takenSeats: readonly number[]): number | null {
  if (visit.kind !== 'desk' || takenSeats.length === 0) return null;
  const sorted = [...takenSeats].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(visit.seatPick * sorted.length))];
}
