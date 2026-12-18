/**
 * Booking by dragging on a seat's 12-hour strip. Everything here is pure.
 *
 * A seat day is 12 cells (07..18). Every cell has a "group": the key of the
 * thing a tap on it would act on, or null when the cell cannot be picked
 * (taken by someone else, an hour that has passed, a read-only day).
 *   free      a free hour: book it
 *   present   the owner's own fixed seat, owner in: mark it away ("I'm away")
 *   released  the owner's own released hour, nobody booked it: take it back
 *   own:<id>  one of your own bookings: cancel it (always the whole booking)
 * A selection never crosses groups, so a range stops at the first taken hour.
 */
import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  bookingLabel,
  canBook,
  canMarkAway,
  formatHour,
  hoursInRange,
  type Booking,
  type Person,
  type RoomState,
  type RuleCode,
  type SeatStatus
} from '../../worker/rules';
import type { WeekData } from './api';

export const FIRST_HOUR = DAY_START_HOUR;
export const HOUR_COUNT = DAY_END_HOUR - DAY_START_HOUR;

export interface Sel {
  start: number;
  end: number;
}

export type Groups = Array<string | null>;

export type CellKind = 'free' | 'taken' | 'mine' | 'present' | 'released' | 'past';

export interface Cell {
  hour: number;
  kind: CellKind;
  group: string | null;
  /** One letter for taken cells (a non-colour cue). */
  initial: string;
  /** Accessible name and tooltip. */
  label: string;
}

const isWhole = (group: string | null): boolean => group !== null && group.startsWith('own:');

function indexOf(hour: number): number {
  return hour - FIRST_HOUR;
}

function groupAt(groups: Groups, hour: number): string | null {
  return groups[indexOf(hour)] ?? null;
}

/** The whole contiguous run of one group around `hour`. */
function runOf(groups: Groups, hour: number): Sel | null {
  const group = groupAt(groups, hour);
  if (group === null) return null;
  let low = hour;
  let high = hour;
  while (low - 1 >= FIRST_HOUR && groupAt(groups, low - 1) === group) low -= 1;
  while (high + 1 < DAY_END_HOUR && groupAt(groups, high + 1) === group) high += 1;
  return { start: low, end: high + 1 };
}

export function selGroup(groups: Groups, sel: Sel | null): string | null {
  return sel ? groupAt(groups, sel.start) : null;
}

export function selHours(sel: Sel | null): number {
  return sel ? sel.end - sel.start : 0;
}

/* ------------------------------------------------------------------ */
/* Several ranges on one seat day                                     */
/* ------------------------------------------------------------------ */

/**
 * What is picked on the strip: one or more separate ranges (only free hours
 * can be several; every other group is a single range). The list is always
 * sorted, never overlapping and never touching: ranges that meet are merged.
 */
export interface Pick {
  ranges: Sel[];
  /** The range the keyboard and the handles last acted on; -1 when nothing is picked. */
  active: number;
  /** The app's own suggestion, not yet touched: the first gesture replaces it. */
  fresh: boolean;
}

export const NO_PICK: Pick = { ranges: [], active: -1, fresh: false };

export const activeSel = (pick: Pick): Sel | null => pick.ranges[pick.active] ?? null;

/** Sorted, with overlapping and touching ranges merged. */
export function mergeRanges(ranges: Sel[]): Sel[] {
  const sorted = ranges.map((range) => ({ ...range })).sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Sel[] = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else out.push(range);
  }
  return out;
}

/** A pick from raw ranges; the active one is the range that holds `activeHour` (else the last). */
export function makePick(ranges: Sel[], activeHour: number | null = null, fresh = false): Pick {
  const merged = mergeRanges(ranges);
  let active = activeHour === null ? -1 : merged.findIndex((range) => activeHour >= range.start && activeHour < range.end);
  if (active < 0) active = merged.length - 1;
  return { ranges: merged, active, fresh };
}

export function rangeAt(pick: Pick, hour: number): number {
  return pick.ranges.findIndex((range) => hour >= range.start && hour < range.end);
}

export function totalHours(ranges: Sel[]): number {
  return ranges.reduce((sum, range) => sum + selHours(range), 0);
}

export function samePick(a: Pick, b: Pick): boolean {
  return (
    a.active === b.active &&
    a.fresh === b.fresh &&
    a.ranges.length === b.ranges.length &&
    a.ranges.every((range, index) => range.start === b.ranges[index].start && range.end === b.ranges[index].end)
  );
}

/** The group a pick is about (every range of a pick shares one). */
export function pickGroup(groups: Groups, pick: Pick): string | null {
  const first = pick.ranges[0];
  return first ? groupAt(groups, first.start) : null;
}

/**
 * Range from `anchor` toward `target`, stopped before the first hour that is
 * not in the anchor's group. Null when the anchor itself cannot be picked.
 */
export function clampRange(groups: Groups, anchor: number, target: number): Sel | null {
  const group = groupAt(groups, anchor);
  if (group === null) return null;
  if (isWhole(group)) return runOf(groups, anchor);
  const goal = Math.max(FIRST_HOUR, Math.min(DAY_END_HOUR - 1, target));
  const step = goal >= anchor ? 1 : -1;
  let reached = anchor;
  for (let hour = anchor + step; step > 0 ? hour <= goal : hour >= goal; hour += step) {
    if (groupAt(groups, hour) !== group) break;
    reached = hour;
  }
  return step > 0 ? { start: anchor, end: reached + 1 } : { start: reached, end: anchor + 1 };
}

/**
 * The ranges a new gesture on `hour` adds to: the current ones when they are
 * free hours the user chose, else none (the new range replaces them). Null
 * when the hour cannot be picked at all.
 */
export function baseForNew(groups: Groups, pick: Pick, hour: number): Sel[] | null {
  const group = groupAt(groups, hour);
  if (group === null) return null;
  if (group !== 'free' || pick.fresh) return [];
  return pick.ranges.filter((range) => groupAt(groups, range.start) === 'free');
}

/** A new range dragged from `anchor` to `hour`, added to `base` (and merged with it). */
export function dragNew(groups: Groups, base: Sel[], anchor: number, hour: number): Pick | null {
  const range = clampRange(groups, anchor, hour);
  if (!range) return null;
  return makePick([...base, range], anchor);
}

/**
 * Drag one end of range `index` to the cell `hour`. Always computed from the
 * ranges as they were when the drag began, so dragging back undoes a merge.
 * The other end stays; at least one hour remains; a taken hour is a wall.
 */
export function resizeEdge(groups: Groups, ranges: Sel[], index: number, edge: 'start' | 'end', hour: number): Pick {
  const range = ranges[index];
  const group = range ? groupAt(groups, range.start) : null;
  if (!range || group === null || isWhole(group)) return makePick(ranges, range?.start ?? null);
  const others = ranges.filter((_, at) => at !== index);
  const cell = Math.max(FIRST_HOUR, Math.min(DAY_END_HOUR - 1, hour));
  if (edge === 'start') {
    let bound = range.start;
    while (bound - 1 >= FIRST_HOUR && groupAt(groups, bound - 1) === group) bound -= 1;
    const start = Math.max(bound, Math.min(cell, range.end - 1));
    return makePick([...others, { start, end: range.end }], start);
  }
  let bound = range.end - 1;
  while (bound + 1 < DAY_END_HOUR && groupAt(groups, bound + 1) === group) bound += 1;
  const end = Math.min(bound + 1, Math.max(cell + 1, range.start + 1));
  return makePick([...others, { start: range.start, end }], end - 1);
}

/**
 * Slide range `index` by `delta` hours keeping its length. It stops at taken
 * hours, at the ends of the day and before another range it would overlap
 * (touching merges).
 */
export function moveRange(groups: Groups, ranges: Sel[], index: number, delta: number): Pick {
  const range = ranges[index];
  const group = range ? groupAt(groups, range.start) : null;
  if (!range || group === null || isWhole(group)) return makePick(ranges, range?.start ?? null);
  const others = ranges.filter((_, at) => at !== index);
  const length = selHours(range);
  const fits = (start: number): boolean => {
    if (start < FIRST_HOUR || start + length > DAY_END_HOUR) return false;
    for (let hour = start; hour < start + length; hour += 1) {
      if (groupAt(groups, hour) !== group) return false;
      if (others.some((other) => hour >= other.start && hour < other.end)) return false;
    }
    return true;
  };
  const step = delta >= 0 ? 1 : -1;
  let at = range.start;
  for (let moved = 1; moved <= Math.abs(delta); moved += 1) {
    const next = range.start + step * moved;
    if (!fits(next)) break;
    at = next;
  }
  return makePick([...others, { start: at, end: at + length }], at);
}

/**
 * After the seat's hours changed under the picker (someone booked one of them,
 * the week reloaded): drop picked hours that can no longer be picked, and keep
 * a single group. Returns the same object when nothing changed.
 */
export function prunePick(groups: Groups, pick: Pick): Pick {
  if (pick.ranges.length === 0) return pick;
  const keep = groupAt(groups, pick.ranges.find((range) => groupAt(groups, range.start) !== null)?.start ?? -1);
  const next: Sel[] = [];
  for (const range of pick.ranges) {
    let from: number | null = null;
    for (let hour = range.start; hour <= range.end; hour += 1) {
      const ok = hour < range.end && keep !== null && groupAt(groups, hour) === keep;
      if (ok && from === null) from = hour;
      if (!ok && from !== null) {
        next.push({ start: from, end: hour });
        from = null;
      }
    }
  }
  const merged = mergeRanges(next);
  const unchanged =
    merged.length === pick.ranges.length && merged.every((range, index) => range.start === pick.ranges[index].start && range.end === pick.ranges[index].end);
  if (unchanged) return pick;
  const at = activeSel(pick);
  return { ranges: merged, active: merged.length === 0 ? -1 : Math.max(0, merged.findIndex((range) => at !== null && range.end > at.start && range.start < at.end)), fresh: pick.fresh };
}

/** Take range `index` out. */
export function removeRange(pick: Pick, index: number): Pick {
  if (index < 0 || index >= pick.ranges.length) return pick;
  const ranges = pick.ranges.filter((_, at) => at !== index);
  return { ranges, active: ranges.length === 0 ? -1 : Math.min(index, ranges.length - 1), fresh: false };
}

/** Space: pick the hour, or take it out of the range it is in (a middle hour splits the range). */
export function toggleHour(groups: Groups, pick: Pick, hour: number): Pick {
  const base = baseForNew(groups, pick, hour);
  if (base === null) return pick;
  if (isWhole(groupAt(groups, hour))) return makePick([runOf(groups, hour) as Sel], hour);
  const index = pick.fresh ? -1 : rangeAt(pick, hour);
  const range = pick.ranges[index];
  if (range) {
    const rest: Sel[] = [];
    if (hour > range.start) rest.push({ start: range.start, end: hour });
    if (hour + 1 < range.end) rest.push({ start: hour + 1, end: range.end });
    return makePick([...pick.ranges.filter((_, at) => at !== index), ...rest], rest[0]?.start ?? null);
  }
  return makePick([...base, { start: hour, end: hour + 1 }], hour);
}

/** Arrows: the next pickable hour in that direction, or the same one at the end. */
export function moveCursor(groups: Groups, cursor: number, dir: -1 | 1): number {
  let next = cursor + dir;
  while (next >= FIRST_HOUR && next < DAY_END_HOUR && groupAt(groups, next) === null) next += dir;
  return next < FIRST_HOUR || next >= DAY_END_HOUR ? cursor : next;
}

/**
 * Shift+arrow: move one end of the range under the cursor by one hour. On the
 * first hour of a longer range the left end moves, on its last hour the right
 * end; anywhere else (inside, or a one-hour range) the arrow says which. With
 * no range under the cursor one begins there.
 */
export function keyExtend(groups: Groups, pick: Pick, cursor: number, dir: -1 | 1): { pick: Pick; cursor: number } {
  if (groupAt(groups, cursor) === null) return { pick, cursor };
  let current = pick;
  let index = pick.fresh ? -1 : rangeAt(pick, cursor);
  if (index < 0) {
    const base = baseForNew(groups, pick, cursor) ?? [];
    current = makePick([...base, { start: cursor, end: cursor + 1 }], cursor);
    index = rangeAt(current, cursor);
  }
  const range = current.ranges[index];
  if (isWhole(groupAt(groups, range.start))) return { pick: current, cursor };
  const longer = selHours(range) > 1;
  const edge: 'start' | 'end' =
    longer && cursor === range.start ? 'start' : longer && cursor === range.end - 1 ? 'end' : dir > 0 ? 'end' : 'start';
  const edgeCell = edge === 'start' ? range.start : range.end - 1;
  const target = edgeCell + dir;
  const next = resizeEdge(groups, current.ranges, index, edge, target);
  const same = samePick(next, current);
  return { pick: same ? current : next, cursor: same ? edgeCell : Math.max(FIRST_HOUR, Math.min(DAY_END_HOUR - 1, target)) };
}

/** Delete: take out the range under the cursor, else the active one. */
export function keyRemove(pick: Pick, cursor: number | null): Pick {
  const at = cursor === null ? -1 : rangeAt(pick, cursor);
  return removeRange(pick, at >= 0 ? at : pick.active);
}

/** First pickable hour, or null. */
export function firstPickable(groups: Groups): number | null {
  const index = groups.findIndex((group) => group !== null);
  return index < 0 ? null : FIRST_HOUR + index;
}

/** The longest run of one group ("All day" picks the largest free span). */
export function largestSpan(groups: Groups, group: string): Sel | null {
  let best: Sel | null = null;
  let hour = FIRST_HOUR;
  while (hour < DAY_END_HOUR) {
    if (groupAt(groups, hour) === group) {
      const run = runOf(groups, hour);
      if (run && (!best || run.end - run.start > best.end - best.start)) best = run;
      hour = run?.end ?? hour + 1;
    } else {
      hour += 1;
    }
  }
  return best;
}

/* ---------- pointer hit test (pixels in, a target out) ---------- */

/** How far a handle can be grabbed beyond its visible edge, and inside the range. */
export const GRAB_OUT = 24;
export const GRAB_IN = 14;

export type Hit =
  | { kind: 'handle'; index: number; edge: 'start' | 'end'; outside: boolean }
  | { kind: 'body'; index: number }
  | { kind: 'hour'; hour: number };

/**
 * What a press at `x` px (from the strip's left edge, strip `width` px wide)
 * lands on. A handle is a zone around the range's edge: GRAB_OUT px beyond it
 * and up to GRAB_IN px inside (a third of a short range at most), so pressing
 * near an end always grabs the end instead of starting a new range. Where two
 * zones overlap the nearer edge wins.
 */
export function hitTest(ranges: Sel[], x: number, width: number, handles = true): Hit {
  const pitch = width / HOUR_COUNT;
  const px = (hour: number): number => (hour - FIRST_HOUR) * pitch;
  let found: Hit | null = null;
  let nearest = Infinity;
  if (handles) {
    ranges.forEach((range, index) => {
      const left = px(range.start);
      const right = px(range.end);
      const inner = Math.min(GRAB_IN, (right - left) / 3);
      if (x >= left - GRAB_OUT && x <= left + inner && Math.abs(x - left) < nearest) {
        nearest = Math.abs(x - left);
        found = { kind: 'handle', index, edge: 'start', outside: x < left };
      }
      if (x >= right - inner && x <= right + GRAB_OUT && Math.abs(x - right) < nearest) {
        nearest = Math.abs(x - right);
        found = { kind: 'handle', index, edge: 'end', outside: x > right };
      }
    });
  }
  if (found) return found;
  const hour = FIRST_HOUR + Math.max(0, Math.min(HOUR_COUNT - 1, Math.floor(x / pitch)));
  const index = ranges.findIndex((range) => hour >= range.start && hour < range.end);
  return index >= 0 ? { kind: 'body', index } : { kind: 'hour', hour };
}

/* ---------- labels ---------- */

/** "09:00–11:00 + 15:00–17:00", or "3 slots · 5 h" when that is too long for `maxChars`. */
export function rangesText(ranges: Sel[], maxChars = 25): string {
  const full = ranges.map((range) => selText(range)).join(' + ');
  if (ranges.length <= 1 || full.length <= maxChars) return full;
  return slotsText(ranges);
}

export function slotsText(ranges: Sel[]): string {
  return `${ranges.length} slot${ranges.length === 1 ? '' : 's'} · ${totalHours(ranges)} h`;
}

export function selText(sel: Sel | null): string {
  return sel ? `${formatHour(sel.start)}–${formatHour(sel.end)}` : '';
}

/* ------------------------------------------------------------------ */
/* Cells and groups from a seat's status                              */
/* ------------------------------------------------------------------ */

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?';
}

function personName(people: Person[], id: string): string {
  return people.find((person) => person.id === id)?.name ?? 'someone';
}

/**
 * The 12 cells of one seat day, as the viewer sees them.
 * `minStart` is the first hour that can still change (today: the current hour).
 * `actionable` is false on past days and after closing time: nothing is pickable.
 */
export function seatCells(
  status: SeatStatus,
  people: Person[],
  viewerId: string,
  minStart: number,
  actionable: boolean
): Cell[] {
  const isOwner = status.owner?.id === viewerId;
  return status.slots.map((slot): Cell => {
    const hour = slot.hour;
    const range = `${formatHour(hour)}–${formatHour(hour + 1)}`;
    const open = actionable && hour >= minStart;
    const base = { hour, initial: '' };
    switch (slot.state) {
      case 'free': {
        if (hour < minStart || !actionable) {
          return { ...base, kind: 'past', group: null, label: `${range}: ${actionable ? 'passed' : 'free, read-only'}` };
        }
        if (isOwner) {
          return {
            ...base,
            kind: 'released',
            group: open ? 'released' : null,
            label: `${range}: away, free`
          };
        }
        return { ...base, kind: 'free', group: open ? 'free' : null, label: `${range}: free` };
      }
      case 'mine-fixed':
        return {
          ...base,
          kind: 'present',
          group: open ? 'present' : null,
          label: `${range}: your fixed seat`
        };
      case 'mine':
      case 'guest': {
        const booking = slot.booking as Booking;
        const guest = slot.state === 'guest';
        return {
          ...base,
          kind: 'mine',
          group: open || (actionable && hour < minStart && booking.endHour > minStart) ? `own:${booking.id}` : null,
          label: `${range}: ${guest ? `your guest${booking.guestName ? ` ${booking.guestName}` : ''}` : 'yours'}`
        };
      }
      case 'fixed': {
        const name = status.owner?.name ?? 'the owner';
        return {
          ...base,
          kind: 'taken',
          group: null,
          initial: initialOf(name),
          label: `${range}: ${name} (fixed seat)`
        };
      }
      default: {
        const booking = slot.booking;
        const label = booking ? bookingLabel(booking, people) : 'taken';
        const name = booking && !booking.isGuest ? personName(people, booking.personId) : label;
        return {
          ...base,
          kind: 'taken',
          group: null,
          initial: booking?.isGuest ? 'G' : initialOf(name),
          label: `${range}: ${label}`
        };
      }
    }
  });
}

export const groupsOf = (cells: Cell[]): Groups => cells.map((cell) => cell.group);

export type Action =
  | { kind: 'book' }
  | { kind: 'away' }
  | { kind: 'back' }
  | { kind: 'cancel'; bookingId: string }
  | { kind: 'none' };

export function actionOf(group: string | null): Action {
  if (group === 'free') return { kind: 'book' };
  if (group === 'present') return { kind: 'away' };
  if (group === 'released') return { kind: 'back' };
  if (group !== null && group.startsWith('own:')) return { kind: 'cancel', bookingId: group.slice(4) };
  return { kind: 'none' };
}

/** What the strip shows before the person has touched it. */
export function defaultPick(groups: Groups, hour: number, owner: boolean, usual: Sel | null = null): Pick {
  const own = groups.findIndex((group) => group !== null && group.startsWith('own:'));
  if (own >= 0) {
    const sel = runOf(groups, FIRST_HOUR + own);
    return sel ? makePick([sel], sel.start, true) : NO_PICK;
  }
  const want = owner ? 'present' : 'free';
  // The person's usual hours, when every one of them is free on this seat.
  if (usual && !owner && usual.start < usual.end) {
    let allFree = true;
    for (let h = usual.start; h < usual.end; h += 1) {
      if (groupAt(groups, h) !== want) allFree = false;
    }
    if (allFree) return makePick([{ start: usual.start, end: usual.end }], usual.start, true);
  }
  const near = Math.max(FIRST_HOUR, Math.min(DAY_END_HOUR - 1, hour));
  let start: number | null = groupAt(groups, near) === want ? near : null;
  if (start === null) {
    for (let h = near; h < DAY_END_HOUR; h += 1) {
      if (groupAt(groups, h) === want) {
        start = h;
        break;
      }
    }
  }
  if (start === null) {
    const first = groups.findIndex((group) => group === want || group === 'released');
    if (first >= 0) start = FIRST_HOUR + first;
  }
  if (start === null) return NO_PICK;
  const run = runOf(groups, start);
  if (!run) return NO_PICK;
  return makePick([{ start: Math.max(start, run.start), end: run.end }], start, true);
}

/* ------------------------------------------------------------------ */
/* Room state, second seat, repeat preview                            */
/* ------------------------------------------------------------------ */

export function toRoomState(week: WeekData): RoomState {
  return {
    people: week.people,
    bookings: week.bookings.map((booking) => ({
      id: booking.id,
      personId: booking.personId,
      date: booking.date,
      seat: booking.seat,
      startHour: booking.startHour,
      endHour: booking.endHour,
      isGuest: booking.isGuest,
      guestName: booking.guestName
    })),
    away: week.away.flatMap((range) =>
      hoursInRange(range.startHour, range.endHour).map((hour) => ({
        personId: range.personId,
        date: range.date,
        hour
      }))
    ),
    // Closed days count as closed in the repeat preview too ("Every day this week" must not promise them).
    closedDays: (week.closed ?? []).map((entry) => ({ date: entry.date, label: entry.label }))
  };
}

/** Your own (non-guest) bookings on another seat the same day. */
export function otherSeatBookings(
  state: RoomState,
  personId: string,
  date: string,
  seat: number
): Booking[] {
  return state.bookings
    .filter(
      (booking) =>
        booking.date === date && booking.personId === personId && !booking.isGuest && booking.seat !== seat
    )
    .sort((a, b) => a.startHour - b.startHour);
}

/** The booking "Move here" should replace: the one that overlaps, else the first. */
export function moveCandidate(others: Booking[], sel: Sel): Booking | null {
  return (
    others.find((booking) => booking.startHour < sel.end && booking.endHour > sel.start) ??
    others[0] ??
    null
  );
}

export function overlapsAny(others: Booking[], sel: Sel): boolean {
  return others.some((booking) => booking.startHour < sel.end && booking.endHour > sel.start);
}

export interface RepeatDay {
  date: string;
  ok: boolean;
  code?: RuleCode;
  /** Short reason for a skipped day. */
  why?: string;
}

const WHY: Partial<Record<RuleCode, string>> = {
  past: 'past',
  weekend: 'weekend',
  window: 'too far ahead',
  'already-seated': 'you have a seat',
  taken: 'taken',
  fixed: 'fixed seat',
  'guest-limit': 'guest limit',
  'no-fixed-seat': 'no fixed seat',
  hours: 'hours',
  closed: 'closed'
};

export function whyOf(code: RuleCode): string {
  return WHY[code] ?? 'not possible';
}

/**
 * Which weekdays of this week "Every day this week" would book (or mark away) with
 * the same hours, and why a day would be skipped. Same rules as the server.
 * With several ranges a day counts only when every one of them works there.
 */
export function repeatPreview(args: {
  state: RoomState;
  days: string[];
  mode: 'book' | 'away';
  personId: string;
  seat: number;
  sel: Sel | Sel[];
  today: string;
  nowHour: number;
  guest: boolean;
}): RepeatDay[] {
  const { state, days, mode, personId, seat, today, nowHour, guest } = args;
  const ranges = Array.isArray(args.sel) ? args.sel : [args.sel];
  return days.map((date): RepeatDay => {
    for (const sel of ranges) {
      const result =
        mode === 'book'
          ? canBook(state, personId, date, seat, sel.start, sel.end, today, { nowHour, guest })
          : canMarkAway(state, personId, date, sel.start, sel.end, today, nowHour);
      if (!result.ok) return { date, ok: false, code: result.code, why: whyOf(result.code) };
    }
    return { date, ok: true };
  });
}

export function repeatCount(days: RepeatDay[]): number {
  return days.filter((day) => day.ok).length;
}

/* ------------------------------------------------------------------ */
/* Booking several ranges as one action                               */
/* ------------------------------------------------------------------ */

export interface BookItem {
  date: string;
  startHour: number;
  endHour: number;
}

export type BookAllResult =
  | { ok: true; ids: string[] }
  | {
      ok: false;
      /** The item the server refused. */
      failed: BookItem;
      reason: string;
      /** Earlier bookings that were taken back again. */
      rolledBack: number;
      /** Earlier bookings that could not be taken back (rare: the cancel failed too). */
      stuck: BookItem[];
    };

/**
 * One booking per item, in order. When one is refused the ones already made
 * are cancelled again (newest first), so the person never ends up with half of
 * what they picked. `book` and `cancel` are the existing API calls.
 */
export async function bookAll(
  items: BookItem[],
  book: (item: BookItem) => Promise<{ id: string }>,
  cancel: (id: string) => Promise<unknown>
): Promise<BookAllResult> {
  const made: Array<{ id: string; item: BookItem }> = [];
  for (const item of items) {
    try {
      const result = await book(item);
      made.push({ id: result.id, item });
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : String(caught);
      const stuck: BookItem[] = [];
      let rolledBack = 0;
      for (const done of [...made].reverse()) {
        try {
          await cancel(done.id);
          rolledBack += 1;
        } catch {
          stuck.push(done.item);
        }
      }
      return { ok: false, failed: item, reason, rolledBack, stuck };
    }
  }
  return { ok: true, ids: made.map((entry) => entry.id) };
}

/** The sentence for a failed `bookAll`. */
export function bookAllError(result: Extract<BookAllResult, { ok: false }>, label: (item: BookItem) => string): string {
  const reason = result.reason.replace(/\.$/, '');
  const head = `${label(result.failed)}: ${reason}.`;
  if (result.stuck.length > 0) return `${head} ${result.stuck.map(label).join(', ')} stayed booked: cancel it by hand.`;
  if (result.rolledBack > 0) return `${head} Nothing was booked.`;
  return head;
}
