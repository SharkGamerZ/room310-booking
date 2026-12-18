/**
 * Pure helpers of the admin page (no DOM, no worker): the section list, the URL hash that remembers where you
 * were, and the seat board of today. Kept apart from the Svelte files so they can be tested.
 */
import { DAY_END_HOUR, DAY_START_HOUR, groupHours, hoursInRange, SEAT_NUMBERS } from '../../worker/rules';

export type SectionKey = 'today' | 'bookings' | 'people' | 'history' | 'office' | 'settings';

export interface SectionInfo {
  key: SectionKey;
  label: string;
}

export const SECTIONS: readonly SectionInfo[] = [
  { key: 'today', label: 'Today' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'people', label: 'People' },
  { key: 'history', label: 'History' },
  { key: 'office', label: 'Office' },
  { key: 'settings', label: 'Settings' }
];

export const DEFAULT_SECTION: SectionKey = 'today';

export interface Route {
  section: SectionKey;
  /** What follows the section in the hash: a person id, `all`, `looks`. Empty for none. */
  arg: string;
}

export function isSectionKey(value: string): value is SectionKey {
  return SECTIONS.some((section) => section.key === value);
}

/** `#bookings/p-francesco` becomes { section: 'bookings', arg: 'p-francesco' }. Anything unknown falls back to Today. */
export function parseHash(hash: string, fallback: SectionKey = DEFAULT_SECTION): Route {
  const text = hash.replace(/^#\/?/, '');
  const [first = '', ...rest] = text.split('/');
  if (!isSectionKey(first)) return { section: fallback, arg: '' };
  let arg = rest.join('/');
  try {
    arg = decodeURIComponent(arg);
  } catch {
    arg = '';
  }
  return { section: first, arg };
}

export function hashFor(section: SectionKey, arg = ''): string {
  return arg ? `#${section}/${encodeURIComponent(arg)}` : `#${section}`;
}

export interface SeatHolder {
  personId: string;
  name: string;
  /** 'fixed' sits on the seat that is theirs, 'booking' booked it for today, 'guest' is a guest of someone. */
  kind: 'fixed' | 'booking' | 'guest';
  startHour: number;
  endHour: number;
  guestName: string | null;
}

export interface SeatTile {
  seat: number;
  /** taken: somebody sits there for part of the day; away: the owner freed all day; free: nobody. */
  state: 'taken' | 'away' | 'free';
  holders: SeatHolder[];
  /** For a fixed seat: the owner, also while away. */
  owner: { id: string; name: string } | null;
  /** Hours the owner is away (whole days read as one range 07-19). */
  away: Array<{ startHour: number; endHour: number }>;
}

interface BoardPerson {
  id: string;
  name: string;
  fixedSeat: number | null;
}
interface BoardBooking {
  personId: string;
  name: string;
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
  isGuest: boolean;
  guestName: string | null;
}
interface BoardAway {
  personId: string;
  date: string;
  startHour: number;
  endHour: number;
}

/** The ten seats of one day, as the room sees them: fixed owners (minus their away hours) and the bookings. */
export function seatBoard(
  day: string,
  people: readonly BoardPerson[],
  bookings: readonly BoardBooking[],
  releases: readonly BoardAway[]
): SeatTile[] {
  return SEAT_NUMBERS.map((seat) => {
    const holders: SeatHolder[] = [];
    const owner = people.find((person) => person.fixedSeat === seat) ?? null;
    let away: Array<{ startHour: number; endHour: number }> = [];
    if (owner) {
      const hours = new Set<number>();
      for (const range of releases) {
        if (range.personId !== owner.id || range.date !== day) continue;
        for (const hour of hoursInRange(range.startHour, range.endHour)) hours.add(hour);
      }
      away = groupHours([...hours].sort((a, b) => a - b)).map((range) => ({ startHour: range.startHour, endHour: range.endHour }));
      const present = hoursInRange(DAY_START_HOUR, DAY_END_HOUR).filter((hour) => !hours.has(hour));
      for (const range of groupHours(present)) {
        holders.push({ personId: owner.id, name: owner.name, kind: 'fixed', startHour: range.startHour, endHour: range.endHour, guestName: null });
      }
    }
    for (const booking of bookings) {
      if (booking.date !== day || booking.seat !== seat) continue;
      holders.push({
        personId: booking.personId,
        name: booking.name,
        kind: booking.isGuest ? 'guest' : 'booking',
        startHour: booking.startHour,
        endHour: booking.endHour,
        guestName: booking.guestName
      });
    }
    holders.sort((a, b) => a.startHour - b.startHour);
    const state: SeatTile['state'] = holders.length > 0 ? 'taken' : owner && away.length > 0 ? 'away' : 'free';
    return { seat, state, holders, owner: owner ? { id: owner.id, name: owner.name } : null, away };
  });
}

/** "3 booked, 2 away, 4 free": the line under the title of the Today section. */
export function boardSummary(board: readonly SeatTile[]): string {
  const taken = board.filter((tile) => tile.state === 'taken').length;
  const away = board.filter((tile) => tile.state === 'away').length;
  const free = board.filter((tile) => tile.state === 'free').length;
  const parts = [`${taken} seat${taken === 1 ? '' : 's'} taken`];
  if (away > 0) parts.push(`${away} fixed seat${away === 1 ? '' : 's'} freed`);
  parts.push(`${free} free`);
  return parts.join(', ');
}

/** Case-insensitive "contains" over a name, the way every search box of the admin page matches. */
export function matchesQuery(name: string, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return needle === '' || name.toLowerCase().includes(needle);
}

/** The first and last day to show for a quick range of the history (`today`, `7`, `30`), in YYYY-MM-DD. */
export function historyRange(kind: 'today' | 'week' | 'month' | 'all', today: string, shift: (date: string, days: number) => string): { from: string; to: string } {
  if (kind === 'all') return { from: '', to: '' };
  if (kind === 'today') return { from: today, to: today };
  return { from: shift(today, kind === 'week' ? -6 : -29), to: today };
}
