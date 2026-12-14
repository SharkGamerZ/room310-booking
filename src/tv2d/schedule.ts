/**
 * When the display is on and what it asks for: a port of tv-pi/tvpi/schedule.py. Pure logic, no clock.
 */

import { DAY_NAMES, weekdayIndex } from './clock';

export interface Stretch {
  seat: number;
  name: string;
  sprite: string;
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
  /** Version of the site's whiteboard (newest save id), null while nobody has drawn; absent on an older server. */
  board?: number | null;
  /** The deployed build (the sha of dist/version.json); empty on a server with no stamp, absent on an older one. */
  build?: string;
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
export function closedScreen(payload: PiPayload, date: string, seconds: number): ClosedScreen {
  const [opens, closes] = payload.open;
  const hour = Math.trunc(seconds / 3600);
  const phase = phaseAt(payload, date, hour);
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
    night: hour < opens || hour >= closes
  };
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
