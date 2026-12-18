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
 * `sprite` is the pre-rendered art closest to the look the site shows for that person (their saved look,
 * else their default; `guest` only for a guest or a name with no look at all), and `skin` names an entry
 * of `skins` when that look has colours the art does not: the pairs /tv2d repaints the art with
 * (worker/tv-skin.ts). `bake` names a sprite a browser baked from that look (worker/tv-sprites.ts), the exact look the
 * site shows; /tv2d prefers it, then `skin`, then `sprite`. The Pi console client ignores both and draws the
 * pre-rendered art as it is.
 */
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
import { LOOKS_DEFAULTS, LOOKS_INDEX } from './looks-data';
import { SkinBook, type PiLooks, type PiSkin } from './tv-skin';

export type { PiLooks, PiSkin } from './tv-skin';

export const PI_PAYLOAD_VERSION = 1;

/** Looks the Pi has art for: the files of public/tv-pi (seat-<key>.png). */
export const PI_SPRITES = [
  'lorenzo',
  'matteo',
  'chiara',
  'francesco',
  'vladimiro',
  'elia',
  'marco',
  'andrea',
  'taha',
  'saverio',
  'guest'
] as const;

export interface PiStretch {
  seat: number;
  name: string;
  /** Pre-rendered art key (always drawable). */
  sprite: string;
  /** Key into the payload's `skins` when the person's look has colours of its own; absent otherwise. */
  skin?: string;
  /**
   * Hash of a baked sprite of the person's look (GET /api/tv/sprite/<hash>/seat and /walk) when a browser has
   * drawn one; absent until then. /tv2d draws it in place of `skin` and `sprite`.
   */
  bake?: string;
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
  /** Repaints for the people whose look differs from the art, by id (a stretch's `skin`); absent when none do. */
  skins?: Record<string, PiSkin>;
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
  /**
   * People seen in the office in the last ten minutes (office presence, opt-in, docs/presence.md), longest in first.
   * `since` is the ISO time of their first sighting today. Empty when nobody enrolled is in or presence is off.
   * /tv2d marks booked people who are in and lists the others; the Pi client ignores it.
   */
  present: PiPresent[];
}

export interface PiPresent {
  name: string;
  since: string;
}

export function buildPiPayload(input: {
  now: Date;
  version: number;
  data: TvData;
  /** The looks the site shows (defaults and saved looks); the repo defaults alone when omitted. */
  looks?: PiLooks;
  /** Hashes that have both baked atlases (worker/tv-sprites.ts bakedHashes); none when omitted. */
  baked?: ReadonlySet<string>;
  board?: number | null;
  build?: string;
  present?: PiPresent[];
}): PiPayload {
  const { now, version, data } = input;
  const rome = romeNow(now.getTime());
  const phase = phaseAt(data, rome.date, rome.hour);
  const looks = input.looks ?? { effective: LOOKS_DEFAULTS, defaults: LOOKS_DEFAULTS, index: LOOKS_INDEX };
  const book = new SkinBook(looks, PI_SPRITES);
  const stretches = (date: string): PiStretch[] =>
    dayRoster(asWeek(data), date).map((entry) => {
      const found = book.resolve(entry.name, isGuestEntry(data, entry.name, entry.seat, date));
      return {
        seat: entry.seat,
        name: entry.name,
        sprite: found.sprite,
        ...(found.skin ? { skin: found.skin } : {}),
        ...(found.bake && input.baked?.has(found.bake) ? { bake: found.bake } : {}),
        from: entry.startHour,
        to: entry.endHour
      };
    });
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
    ...(Object.keys(book.skins).length > 0 ? { skins: book.skins } : {}),
    board: input.board ?? null,
    build: input.build ?? '',
    present: input.present ?? []
  };
}

/** True when the stretch is a guest booking (their name is the one typed for the guest). */
function isGuestEntry(data: TvData, name: string, seat: number, date: string): boolean {
  return data.bookings.some(
    (booking) => booking.date === date && booking.seat === seat && booking.isGuest && (booking.guestName ?? 'Guest') === name
  );
}
