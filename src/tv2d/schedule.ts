/**
 * When the display is on and what it asks for: a port of tv-pi/tvpi/schedule.py. Pure logic, no clock.
 */

import { DAY_NAMES, weekdayIndex } from './clock';
import type { SkinPair } from './skin';

/** A look whose colours the pre-rendered art lacks: the art look to start from and the repaint (worker/tv-skin.ts). */
export interface SkinSpec {
  t: string;
  c: SkinPair[];
}

export interface Stretch {
  seat: number;
  name: string;
  /** Pre-rendered art key; always drawable. */
  sprite: string;
  /** Key into the payload's `skins`; the screen draws that repaint in place of `sprite` once it is painted. */
  skin?: string;
  /**
   * Hash of a baked sprite of this person's look (GET /api/tv/sprite/<hash>/seat and /walk), when a browser has drawn
   * one; the screen draws it in place of `skin` and `sprite` once it has loaded (src/tv2d/bake-book.ts).
   */
  bake?: string;
  from: number;
  to: number;
}

/** The body of GET /api/tv/pi (worker/tv-pi.ts). */
export interface PiPayload {
  v: number;
  version: number;
  serverTime: string;
  date: string;
  seconds: number;
  phase: Phase;
  closed: string | null;
  next: string | null;
  open: [number, number];
  roster: Stretch[];
  nextRoster: Stretch[];
  /** Repaints by id (a stretch's `skin`); absent when nobody's look differs from the art or on an older server. */
  skins?: Record<string, SkinSpec>;
  /** Version of the site's whiteboard (newest save id), null while nobody has drawn; absent on an older server. */
  board?: number | null;
  /** The deployed build (the sha of dist/version.json); empty on a server with no stamp, absent on an older one. */
  build?: string;
  /** People in the office now (opt-in presence, worker/presence.ts); absent on an older server. */
  present?: Array<{ name: string; since: string }>;
}

export type Phase = 'open' | 'before' | 'after' | 'closed';

/** 'open' (office hours of an open day), 'before', 'after' or 'closed'. */
export function phaseAt(payload: PiPayload | null, date: string, hour: number): Phase {
  if (payload === null) return 'closed';
  const [opens, closes] = payload.open;
  if (date === payload.date) {
    if (payload.phase === 'closed') return 'closed';
  } else if (date !== payload.next) {
    return 'closed';
  }
  if (hour < opens) return 'before';
  if (hour >= closes) return 'after';
  return 'open';
}

/** The roster of `date`: today's, or the next open day's (`nextRoster`); null when unknown. */
export function rosterFor(payload: PiPayload | null, date: string): Stretch[] | null {
  if (payload === null) return null;
  if (payload.date === date) return payload.roster;
  if (payload.next === date && payload.nextRoster != null) return payload.nextRoster;
  return null;
}

export const KINDS = ['before', 'after', 'weekend', 'closed'] as const;
export type ScreenKind = (typeof KINDS)[number];

export interface ClosedScreen {
  kind: ScreenKind;
  ribbon: string;
  title: string;
  pill: string;
  roster: Stretch[];
  known: boolean;
  target: string | null;
  night: boolean;
}

/**
 * What the display shows when the office is not open: which kind of screen it is, the note under the
 * clock, the day the table lists (the next working day: today itself before opening time) with its
 * roster, and whether the room is lit as by day or as by night. The monitor stays on.
 */
export function closedScreen(payload: PiPayload, date: string, seconds: number, evening = false): ClosedScreen {
  const [opens, closes] = payload.open;
  const hour = Math.trunc(seconds / 3600);
  // `evening`: the room has emptied at LEAVE_HOUR before the office closes; show the after-hours screen.
  const phase = evening ? 'after' : phaseAt(payload, date, hour);
  const label = date === payload.date ? payload.closed : null;
  let kind: ScreenKind;
  let ribbon: string;
  let target: string | null;
  if (phase === 'before') {
    kind = 'before';
    ribbon = `OPENS AT ${String(opens).padStart(2, '0')}:00`;
    target = date;
  } else if (phase === 'after') {
    kind = 'after';
    ribbon = 'CLOSED FOR TODAY';
    target = null;
  } else if (label) {
    kind = 'closed';
    ribbon = label.toUpperCase();
    target = null;
  } else if (weekdayIndex(date) >= 5) {
    kind = 'weekend';
    ribbon = 'WEEKEND';
    target = null;
  } else {
    kind = 'closed';
    ribbon = 'CLOSED';
    target = null;
  }
  if (target === null) {
    const following = payload.next;
    if (following && following > date) target = following;
  }
  const roster = target ? rosterFor(payload, target) : null;
  let title: string;
  let pill: string;
  if (target) {
    const day = Number(target.slice(8, 10));
    title = `${DAY_NAMES[weekdayIndex(target)].toUpperCase()} ${day}`;
    pill = target === date ? 'today' : 'next day';
  } else {
    title = 'NEXT WORKING DAY';
    pill = '';
  }
  return {
    kind,
    ribbon,
    title,
    pill,
    roster: roster ?? [],
    known: roster !== null,
    target,
    night: evening || hour < opens || hour >= closes
  };
}

/**
 * The display's own evening and morning, separate from the booking hours (DAY_START_HOUR..DAY_END_HOUR):
 * at LEAVE_HOUR everyone still in the room walks out and the screen dims; it stays dim until WAKE_HOUR.
 * The monitor is never switched off, so this protects it from burn-in.
 */
export const LEAVE_HOUR = 19;
export const WAKE_HOUR = 7;

/** Rome seconds since midnight at which the room empties. */
export const LEAVE_SECONDS = LEAVE_HOUR * 3600;

/**
 * The evening walk-out applies: any open or booked day, at or after LEAVE_HOUR (the booking day may end
 * at 19:00 or later, so the phase of the day does not matter; only closed days have nobody to send out).
 */
export function isLeaveTime(payload: PiPayload | null, date: string, seconds: number): boolean {
  return phaseAt(payload, date, Math.trunc(seconds / 3600)) !== 'closed' && seconds >= LEAVE_SECONDS;
}

/**
 * Should the screen be dimmed (once the last person is out): all day on a weekend or closed day, from
 * LEAVE_HOUR to WAKE_HOUR on any other day.
 */
export function dimmedAt(payload: PiPayload | null, date: string, seconds: number): boolean {
  if (phaseAt(payload, date, Math.trunc(seconds / 3600)) === 'closed') return true;
  return seconds < WAKE_HOUR * 3600 || seconds >= LEAVE_SECONDS;
}

/** Seconds until dimmedAt changes (LEAVE_HOUR or WAKE_HOUR of the same clock day), or null. */
export function secondsToDimChange(seconds: number): number {
  const wake = WAKE_HOUR * 3600;
  if (seconds < wake) return wake - seconds;
  if (seconds < LEAVE_SECONDS) return LEAVE_SECONDS - seconds;
  return 86400 - seconds + wake;
}

export const POLL_SECONDS = 15;
export const NIGHT_POLL_SECONDS = 15 * 60;
export const REFRESH_SECONDS = 5 * 60;

export function pollSeconds(phase: Phase): number {
  return phase === 'open' ? POLL_SECONDS : NIGHT_POLL_SECONDS;
}

/** Seconds until the next hour boundary of the office day (opening or closing), or null. */
export function secondsToPhaseChange(payload: PiPayload | null, seconds: number): number | null {
  if (payload === null) return null;
  const [opens, closes] = payload.open;
  for (const boundary of [opens * 3600, closes * 3600]) {
    if (seconds < boundary) return boundary - seconds;
  }
  return null;
}
