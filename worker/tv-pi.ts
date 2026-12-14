/**
 * The compact payload of the Raspberry Pi display (tv-pi/): one small JSON document with everything
 * the console client needs, so it carries no booking rules of its own.
 *
 *   GET /api/tv/pi        (display token, like /api/tv/data)
 *
 * It holds the clock of the office (Rome date and seconds since midnight, so the Pi needs no time
 * zone data and does not trust its own clock), whether the office is open today, the next open day,
 * and today's roster as stretches ("Lorenzo, seat 1, from 8 to 17"). The Pi works out who is in now
 * and what changes next from those stretches, the same way src/tv/summary.ts does for the browser.
 *
 * `sprite` is the art the Pi draws for that person: a person with a known pre-rendered look and no
 * saved look of their own, else `guest`. A saved look (a row in character_looks) means the person
 * changed their character, and the Pi has no art for that.
 */
import { compactName } from '../src/lib/characters/roster';
import { romeNow } from '../src/tv/clock';
import {
  asWeek,
  closedLabel,
  dayRoster,
  nextOpenDay,
  phaseAt,
  type Phase,
  type TvData
} from '../src/tv/summary';
import { DAY_END_HOUR, DAY_START_HOUR } from './rules';

export const PI_PAYLOAD_VERSION = 1;

/** Looks the Pi has art for: the files of public/tv-pi (seat-<key>.png). */
export const PI_SPRITES = [
  'lorenzo',
  'matteo',
  'chiara',
  'ciz',
  'vladimiro',
  'elia',
  'marco',
  'andrea',
  'taha',
  'saverio',
  'guest'
] as const;

const KNOWN = new Set<string>(PI_SPRITES);
/** Names that do not equal their art key (same table as avatarKey in src/lib/room3d/avatar.ts). */
const ALIASES: Record<string, string> = { francesco: 'ciz' };

export function spriteFor(
  name: string,
  isGuest: boolean,
  savedLooks: ReadonlySet<string> = new Set()
): string {
  if (isGuest) return 'guest';
  const compact = compactName(name);
  const key = ALIASES[compact] ?? compact;
  if (!KNOWN.has(key) || key === 'guest') return 'guest';
  // A saved look is stored under the person's slug: the key itself, or the compact name.
  if (savedLooks.has(key) || savedLooks.has(compact)) return 'guest';
  return key;
}

export interface PiStretch {
  seat: number;
  name: string;
  sprite: string;
  /** Whole hours: from <= hour < to. */
  from: number;
  to: number;
}

export interface PiPayload {
  v: number;
  /** The live data counter (the number /api/version answers); the Pi fetches again when it moves. */
  version: number;
  serverTime: string;
  /** Rome calendar date of serverTime. */
  date: string;
  /** Seconds since Rome midnight at serverTime. */
  seconds: number;
  phase: Phase;
  /** Name of the closed day (holiday) or null. */
  closed: string | null;
  /** First open day on or after today that still has office hours ahead, or null. */
  next: string | null;
  open: [number, number];
  /** Today's stretches; empty on weekends and closed days. */
  roster: PiStretch[];
  /**
   * The stretches of the `next` open day when that is a later day than today (the night and weekend
   * screens show them); empty when there is no next day or it is today (then `roster` has them).
   */
  nextRoster: PiStretch[];
  /**
   * Version of the shared whiteboard (the id of the newest save, the number GET /api/whiteboard calls
   * `version`) or null while nobody has drawn. /tv2d fetches the picture only when this number changes;
   * the Pi client ignores it.
   */
  board: number | null;
  /**
   * The deployed build (Worker var GIT_SHA, the sha of dist/version.json) or "" when the Worker has no stamp
   * (local dev). /tv2d reloads itself when this differs from the build it was loaded with; the Pi client
   * ignores it.
   */
  build: string;
}

export function buildPiPayload(input: {
  now: Date;
  version: number;
  data: TvData;
  savedLooks?: ReadonlySet<string>;
  board?: number | null;
  build?: string;
}): PiPayload {
  const { now, version, data } = input;
  const rome = romeNow(now.getTime());
  const phase = phaseAt(data, rome.date, rome.hour);
  const stretches = (date: string): PiStretch[] =>
    dayRoster(asWeek(data), date).map((entry) => ({
      seat: entry.seat,
      name: entry.name,
      sprite: spriteFor(entry.name, isGuestEntry(data, entry.name, entry.seat, date), input.savedLooks),
      from: entry.startHour,
      to: entry.endHour
    }));
  const roster = phase === 'closed' ? [] : stretches(rome.date);
  const next = nextOpenDay(data, rome.date, rome.hour);
  const nextRoster = next !== null && next !== rome.date ? stretches(next) : [];
  return {
    v: PI_PAYLOAD_VERSION,
    version,
    serverTime: now.toISOString(),
    date: rome.date,
    seconds: rome.hour * 3600 + rome.minute * 60 + rome.second,
    phase,
    closed: closedLabel(data, rome.date),
    next,
    open: [DAY_START_HOUR, DAY_END_HOUR],
    roster,
    nextRoster,
    board: input.board ?? null,
    build: input.build ?? ''
  };
}

/** True when the stretch is a guest booking (their name is the one typed for the guest). */
function isGuestEntry(data: TvData, name: string, seat: number, date: string): boolean {
  return data.bookings.some(
    (booking) => booking.date === date && booking.seat === seat && booking.isGuest && (booking.guestName ?? 'Guest') === name
  );
}
