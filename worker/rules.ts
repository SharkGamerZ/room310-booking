/**
 * Pure booking rules for room 310.
 *
 * No database, network or framework imports here: everything is a function of
 * its arguments. "today" and the current hour are always passed in
 * (Europe/Rome calendar date and hour) so tests and callers stay deterministic.
 */

export const SEAT_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export const NAME_MIN_LENGTH = 1;
export const NAME_MAX_LENGTH = 24;
export const GUEST_NAME_MAX_LENGTH = 24;
export const BOOKING_WEEKS = 4;

/** Office hours: 07:00-19:00 (12 one-hour slots, the last one is 18-19). */
export const DAY_START_HOUR = 7;
export const DAY_END_HOUR = 19;
export const MORNING_END_HOUR = 13;
export const HOURS_PER_DAY = DAY_END_HOUR - DAY_START_HOUR;

/** A person can hold at most this many guest seats at the same hour. */
export const MAX_GUEST_SEATS_PER_HOUR = 2;

export const HOURS = Array.from(
  { length: HOURS_PER_DAY },
  (_, index) => DAY_START_HOUR + index
);
/** Valid boundaries for a range: 07 through 19 inclusive. */
export const HOUR_BOUNDARIES = Array.from(
  { length: HOURS_PER_DAY + 1 },
  (_, index) => DAY_START_HOUR + index
);

export interface Person {
  id: string;
  name: string;
  fixedSeat: number | null;
  /** Own colour slot 0..10 of the person palette, null = automatic. */
  color?: number | null;
}

export interface Booking {
  id: string;
  personId: string;
  date: string;
  seat: number;
  startHour: number;
  endHour: number;
  isGuest: boolean;
  guestName: string | null;
}

/** One released fixed-seat hour. A whole day is 12 rows. */
export interface AwayHour {
  personId: string;
  date: string;
  hour: number;
}

/** A day the office is closed (holiday or admin closure). */
export interface ClosedDayInfo {
  date: string;
  label: string;
}

export interface RoomState {
  people: Person[];
  bookings: Booking[];
  away: AwayHour[];
  /** Closed days in the loaded date range. Missing means none are known. */
  closedDays?: ClosedDayInfo[];
}

export interface HourRange {
  startHour: number;
  endHour: number;
}

export type RuleCode =
  | 'invalid-date'
  | 'weekend'
  | 'past'
  | 'window'
  | 'closed'
  | 'seat'
  | 'person'
  | 'already-seated'
  | 'taken'
  | 'fixed'
  | 'no-fixed-seat'
  | 'not-away'
  | 'occupied'
  | 'not-yours'
  | 'hours'
  | 'guest-limit'
  | 'invalid-guest'
  | 'not-found';

export type RuleResult =
  | { ok: true }
  | { ok: false; code: RuleCode; reason: string };

export interface WeekPlan {
  dates: string[];
  skipped: Array<{ date: string; code: RuleCode; reason: string }>;
}

export interface BookOptions {
  /** Current hour in Europe/Rome, 0-23. Used to make today's past hours read-only. */
  nowHour?: number;
  /** True when the booking is for a guest, even if no guest name was given. */
  guest?: boolean;
  guestName?: string | null;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Parse a YYYY-MM-DD string into a UTC-midnight Date, or null if invalid. */
export function parseDate(date: string): Date | null {
  if (!DATE_RE.test(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return parsed;
}

export function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const parsed = parseDate(date);
  if (!parsed) throw new Error(`Invalid date: ${date}`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return formatDate(parsed);
}

/** 0 = Sunday ... 6 = Saturday. Throws on an invalid date. */
export function dayOfWeek(date: string): number {
  const parsed = parseDate(date);
  if (!parsed) throw new Error(`Invalid date: ${date}`);
  return parsed.getUTCDay();
}

export function isWeekday(date: string): boolean {
  const day = dayOfWeek(date);
  return day >= 1 && day <= 5;
}

/** Monday of the week containing date. */
export function startOfWeek(date: string): string {
  const day = dayOfWeek(date);
  const offset = day === 0 ? -6 : 1 - day;
  return addDays(date, offset);
}

/** Sunday of the week containing date. */
export function endOfWeek(date: string): string {
  return addDays(startOfWeek(date), 6);
}

/** Current calendar date in Europe/Rome as YYYY-MM-DD. */
export function todayInRome(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Current hour (0-23) in Europe/Rome. */
export function hourInRome(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome',
    hour: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(now);
  const value = parts.find((part) => part.type === 'hour')?.value ?? '0';
  return Number(value);
}

/**
 * First and last bookable dates: from today to the Sunday at the end of the
 * week three weeks after the current one.
 */
export function bookingWindow(today: string): { start: string; end: string } {
  const currentMonday = startOfWeek(today);
  const lastMonday = addDays(currentMonday, 21);
  return { start: today, end: endOfWeek(lastMonday) };
}

/** The four Mondays shown in the week switcher (current week + 3). */
export function bookableWeeks(today: string): string[] {
  const currentMonday = startOfWeek(today);
  return Array.from({ length: BOOKING_WEEKS }, (_, index) =>
    addDays(currentMonday, index * 7)
  );
}

/** Monday-Friday dates of the week containing date. */
export function weekdaysOfWeek(date: string): string[] {
  const monday = startOfWeek(date);
  return Array.from({ length: 5 }, (_, index) => addDays(monday, index));
}

/** The closed day on this date, if the state knows of one. */
export function closedDayOn(
  state: Pick<RoomState, 'closedDays'> | undefined,
  date: string
): ClosedDayInfo | undefined {
  return state?.closedDays?.find((entry) => entry.date === date);
}

export function isBookableDate(
  date: string,
  today: string,
  state?: Pick<RoomState, 'closedDays'>
): RuleResult {
  if (!parseDate(date)) {
    return { ok: false, code: 'invalid-date', reason: 'That date is not valid.' };
  }
  if (!isWeekday(date)) {
    return { ok: false, code: 'weekend', reason: 'Weekends are not bookable.' };
  }
  if (date < today) {
    return { ok: false, code: 'past', reason: 'This day is in the past.' };
  }
  const window = bookingWindow(today);
  if (date > window.end) {
    return {
      ok: false,
      code: 'window',
      reason: 'This day is outside the booking window.'
    };
  }
  const closed = closedDayOn(state, date);
  if (closed) {
    return {
      ok: false,
      code: 'closed',
      reason: `The office is closed on this day (${closed.label}).`
    };
  }
  return { ok: true };
}

export function isSeatNumber(seat: number): boolean {
  return Number.isInteger(seat) && seat >= 1 && seat <= 10;
}

export function isValidHourRange(startHour: number, endHour: number): boolean {
  return (
    Number.isInteger(startHour) &&
    Number.isInteger(endHour) &&
    startHour >= DAY_START_HOUR &&
    startHour < endHour &&
    endHour <= DAY_END_HOUR
  );
}

export function hoursInRange(startHour: number, endHour: number): number[] {
  const hours: number[] = [];
  for (let hour = startHour; hour < endHour; hour += 1) hours.push(hour);
  return hours;
}

export function rangesOverlap(
  firstStart: number,
  firstEnd: number,
  secondStart: number,
  secondEnd: number
): boolean {
  return firstStart < secondEnd && secondStart < firstEnd;
}

export function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function formatHourRange(startHour: number, endHour: number): string {
  return `${formatHour(startHour)}-${formatHour(endHour)}`;
}

/** Merge sorted or unsorted hour numbers into contiguous ranges. */
export function groupHours(hours: number[]): HourRange[] {
  const sorted = [...new Set(hours)].sort((a, b) => a - b);
  const ranges: HourRange[] = [];
  for (const hour of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && last.endHour === hour) {
      last.endHour = hour + 1;
    } else {
      ranges.push({ startHour: hour, endHour: hour + 1 });
    }
  }
  return ranges;
}

export function findPerson(state: RoomState, personId: string): Person | undefined {
  return state.people.find((person) => person.id === personId);
}

export function fixedOwnerOf(state: RoomState, seat: number): Person | undefined {
  return state.people.find((person) => person.fixedSeat === seat);
}

export function awayHoursOf(
  state: RoomState,
  personId: string,
  date: string
): number[] {
  return state.away
    .filter((entry) => entry.personId === personId && entry.date === date)
    .map((entry) => entry.hour)
    .sort((a, b) => a - b);
}

export function awayRangesOf(
  state: RoomState,
  personId: string,
  date: string
): HourRange[] {
  return groupHours(awayHoursOf(state, personId, date));
}

export function isAway(state: RoomState, personId: string, date: string): boolean {
  return state.away.some(
    (entry) => entry.personId === personId && entry.date === date
  );
}

/** True only when every hour of [startHour, endHour) is released. */
export function awayCovers(
  state: RoomState,
  personId: string,
  date: string,
  startHour: number,
  endHour: number
): boolean {
  const released = new Set(awayHoursOf(state, personId, date));
  return hoursInRange(startHour, endHour).every((hour) => released.has(hour));
}

export function bookingsAt(
  state: RoomState,
  date: string,
  seat: number
): Booking[] {
  return state.bookings.filter(
    (booking) => booking.date === date && booking.seat === seat
  );
}

export function bookingAt(
  state: RoomState,
  date: string,
  seat: number
): Booking | undefined {
  return bookingsAt(state, date, seat)[0];
}

export function bookingsOfPerson(
  state: RoomState,
  personId: string,
  date: string
): Booking[] {
  return state.bookings.filter(
    (booking) => booking.personId === personId && booking.date === date
  );
}

export function ownBookingsOfPerson(
  state: RoomState,
  personId: string,
  date: string
): Booking[] {
  return bookingsOfPerson(state, personId, date).filter(
    (booking) => !booking.isGuest
  );
}

export function guestBookingsOfPerson(
  state: RoomState,
  personId: string,
  date: string
): Booking[] {
  return bookingsOfPerson(state, personId, date).filter(
    (booking) => booking.isGuest
  );
}

export function overlappingSeatBooking(
  state: RoomState,
  date: string,
  seat: number,
  startHour: number,
  endHour: number
): Booking | undefined {
  return state.bookings.find(
    (booking) =>
      booking.date === date &&
      booking.seat === seat &&
      rangesOverlap(
        booking.startHour,
        booking.endHour,
        startHour,
        endHour
      )
  );
}

/**
 * A person with a fixed seat is present in it during every hour they did not
 * release. Returns true when that presence overlaps the requested range.
 */
export function fixedPresenceOverlaps(
  state: RoomState,
  personId: string,
  date: string,
  startHour: number,
  endHour: number
): boolean {
  const person = findPerson(state, personId);
  if (!person || person.fixedSeat == null) return false;
  const released = new Set(awayHoursOf(state, person.id, date));
  return hoursInRange(startHour, endHour).some((hour) => !released.has(hour));
}

/**
 * True when adding another guest seat would put more than
 * MAX_GUEST_SEATS_PER_HOUR guest seats in the same hour for this person.
 */
export function guestLimitReached(
  state: RoomState,
  personId: string,
  date: string,
  startHour: number,
  endHour: number
): boolean {
  for (const hour of hoursInRange(startHour, endHour)) {
    const seats = new Set(
      state.bookings
        .filter(
          (booking) =>
            booking.personId === personId &&
            booking.date === date &&
            booking.isGuest &&
            booking.startHour <= hour &&
            booking.endHour > hour
        )
        .map((booking) => booking.seat)
    );
    if (seats.size >= MAX_GUEST_SEATS_PER_HOUR) return true;
  }
  return false;
}

function normaliseGuestName(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  return name.length > 0 ? name : null;
}

export function canBook(
  state: RoomState,
  personId: string,
  date: string,
  seat: number,
  startHour: number,
  endHour: number,
  today: string,
  options: BookOptions = {}
): RuleResult {
  const dateCheck = isBookableDate(date, today, state);
  if (!dateCheck.ok) return dateCheck;

  if (!isSeatNumber(seat)) {
    return {
      ok: false,
      code: 'seat',
      reason: 'Seat numbers are 1 to 10.'
    };
  }

  const person = findPerson(state, personId);
  if (!person) {
    return { ok: false, code: 'person', reason: 'Person not found.' };
  }

  if (!isValidHourRange(startHour, endHour)) {
    return {
      ok: false,
      code: 'hours',
      reason: `Choose hours between ${formatHour(DAY_START_HOUR)} and ${formatHour(DAY_END_HOUR)}, start before end.`
    };
  }

  const nowHour = options.nowHour ?? 0;
  if (date === today && startHour < nowHour) {
    return {
      ok: false,
      code: 'past',
      reason: 'That hour has already passed.'
    };
  }

  const isGuest = options.guest === true;
  let guestName: string | null = null;
  if (isGuest) {
    guestName = normaliseGuestName(options.guestName);
    if (guestName !== null && guestName.length > GUEST_NAME_MAX_LENGTH) {
      return {
        ok: false,
        code: 'invalid-guest',
        reason: `Guest names can be at most ${GUEST_NAME_MAX_LENGTH} characters.`
      };
    }
    if (guestName !== null && /[\u0000-\u001f\u007f]/.test(guestName)) {
      return {
        ok: false,
        code: 'invalid-guest',
        reason: 'Guest names cannot contain control characters.'
      };
    }
    if (
      guestLimitReached(state, person.id, date, startHour, endHour)
    ) {
      return {
        ok: false,
        code: 'guest-limit',
        reason: `You can book at most ${MAX_GUEST_SEATS_PER_HOUR} guest seats at the same hour.`
      };
    }
  } else {
    const ownOverlap = ownBookingsOfPerson(state, person.id, date).some(
      (booking) =>
        rangesOverlap(
          booking.startHour,
          booking.endHour,
          startHour,
          endHour
        )
    );
    if (ownOverlap) {
      return {
        ok: false,
        code: 'already-seated',
        reason: 'You already have a seat at those hours.'
      };
    }

    if (fixedPresenceOverlaps(state, person.id, date, startHour, endHour)) {
      return {
        ok: false,
        code: 'already-seated',
        reason: 'You already have your fixed seat at those hours.'
      };
    }
  }

  const owner = fixedOwnerOf(state, seat);
  if (owner && !awayCovers(state, owner.id, date, startHour, endHour)) {
    return {
      ok: false,
      code: 'fixed',
      reason: `Seat ${seat} is the fixed seat of ${owner.name} outside their away hours.`
    };
  }

  if (overlappingSeatBooking(state, date, seat, startHour, endHour)) {
    return {
      ok: false,
      code: 'taken',
      reason: 'That seat is already booked at those hours.'
    };
  }

  return { ok: true };
}

/**
 * Owner marks a fixed seat away for an hour range. Past hours and today's
 * already-passed hours are read-only.
 */
export function canMarkAway(
  state: RoomState,
  personId: string,
  date: string,
  startHour: number,
  endHour: number,
  today: string,
  nowHour = 0
): RuleResult {
  const person = findPerson(state, personId);
  if (!person || person.fixedSeat == null) {
    return {
      ok: false,
      code: 'no-fixed-seat',
      reason: 'Only people with a fixed seat can mark days away.'
    };
  }
  const dateCheck = isBookableDate(date, today, state);
  if (!dateCheck.ok) return dateCheck;
  if (!isValidHourRange(startHour, endHour)) {
    return {
      ok: false,
      code: 'hours',
      reason: `Choose hours between ${formatHour(DAY_START_HOUR)} and ${formatHour(DAY_END_HOUR)}, start before end.`
    };
  }
  if (date === today && startHour < nowHour) {
    return {
      ok: false,
      code: 'past',
      reason: 'That hour has already passed.'
    };
  }
  return { ok: true };
}

export interface AwayUndoPlan {
  ok: true;
  /** Away hours that can be removed. */
  remove: HourRange[];
  /** Away hours that must stay because they are booked. */
  keep: HourRange[];
}

/**
 * Plan "I'm back" for a range. Hours nobody booked can be undone; hours with a
 * booking (or one of the owner's own bookings) stay away.
 *
 * `includePast` (the whole-day undo): today's hours that have already gone may be
 * taken back too, so a day marked away by mistake can be cleared completely.
 * Marking hours away still refuses past hours; only the undo reaches back.
 */
export function planUndoAway(
  state: RoomState,
  personId: string,
  date: string,
  startHour: number,
  endHour: number,
  today: string,
  nowHour = 0,
  includePast = false
):
  | AwayUndoPlan
  | { ok: false; code: RuleCode; reason: string } {
  const check = canMarkAway(
    state,
    personId,
    date,
    startHour,
    endHour,
    today,
    includePast ? 0 : nowHour
  );
  if (!check.ok) return check;

  const person = findPerson(state, personId);
  if (!person || person.fixedSeat == null) {
    return {
      ok: false,
      code: 'no-fixed-seat',
      reason: 'Only people with a fixed seat can mark days away.'
    };
  }

  const released = new Set(awayHoursOf(state, person.id, date));
  const requested = hoursInRange(startHour, endHour);
  const away = requested.filter((hour) => released.has(hour));
  if (away.length === 0) {
    return {
      ok: false,
      code: 'not-away',
      reason: 'Those hours are not marked as away.'
    };
  }

  const removable: number[] = [];
  const kept: number[] = [];
  let blockedBySeat = false;
  for (const hour of away) {
    const seatBooking = state.bookings.find(
      (booking) =>
        booking.date === date &&
        booking.seat === person.fixedSeat &&
        booking.startHour <= hour &&
        booking.endHour > hour
    );
    const ownBooking = state.bookings.find(
      (booking) =>
        booking.personId === person.id &&
        booking.date === date &&
        !booking.isGuest &&
        booking.seat !== person.fixedSeat &&
        booking.startHour <= hour &&
        booking.endHour > hour
    );
    if (seatBooking || ownBooking) {
      kept.push(hour);
      if (seatBooking) blockedBySeat = true;
    } else {
      removable.push(hour);
    }
  }

  if (removable.length === 0) {
    return {
      ok: false,
      code: blockedBySeat ? 'occupied' : 'already-seated',
      reason: blockedBySeat
        ? 'Someone has booked this seat at those hours.'
        : 'You have another booking at those hours; cancel it before undoing away.'
    };
  }

  return {
    ok: true,
    remove: groupHours(removable),
    keep: groupHours(kept)
  };
}

export function canUndoAway(
  state: RoomState,
  personId: string,
  date: string,
  startHour: number,
  endHour: number,
  today: string,
  nowHour = 0
): RuleResult {
  const plan = planUndoAway(
    state,
    personId,
    date,
    startHour,
    endHour,
    today,
    nowHour
  );
  return plan.ok ? { ok: true } : plan;
}

/**
 * "Whole week": book the chosen seat and hours on every weekday of the shown
 * week where that is possible. Days are skipped, never merged, and the reason
 * is reported.
 */
export function planWeekBooking(
  state: RoomState,
  personId: string,
  seat: number,
  startHour: number,
  endHour: number,
  weekStartDate: string,
  today: string,
  options: BookOptions = {}
): WeekPlan {
  const monday = startOfWeek(weekStartDate);
  const plan: WeekPlan = { dates: [], skipped: [] };
  for (let index = 0; index < 5; index += 1) {
    const date = addDays(monday, index);
    const result = canBook(
      state,
      personId,
      date,
      seat,
      startHour,
      endHour,
      today,
      options
    );
    if (result.ok) {
      plan.dates.push(date);
    } else {
      plan.skipped.push({ date, code: result.code, reason: result.reason });
    }
  }
  return plan;
}

/** Whole week of "I'm away" for the owner's fixed seat. */
export function planWeekAway(
  state: RoomState,
  personId: string,
  startHour: number,
  endHour: number,
  weekStartDate: string,
  today: string,
  nowHour = 0
): WeekPlan {
  const monday = startOfWeek(weekStartDate);
  const plan: WeekPlan = { dates: [], skipped: [] };
  for (let index = 0; index < 5; index += 1) {
    const date = addDays(monday, index);
    const result = canMarkAway(
      state,
      personId,
      date,
      startHour,
      endHour,
      today,
      nowHour
    );
    if (result.ok) {
      plan.dates.push(date);
    } else {
      plan.skipped.push({ date, code: result.code, reason: result.reason });
    }
  }
  return plan;
}

export type CancelPlan =
  | { ok: true; action: 'delete' }
  | { ok: true; action: 'cut'; newEndHour: number }
  | { ok: false; code: RuleCode; reason: string };

/**
 * Cancel a booking before it ends. A booking that already started is cut at
 * the current hour instead of being removed completely.
 */
export function planCancelBooking(
  booking: Booking,
  personId: string,
  today: string,
  nowHour = 0
): CancelPlan {
  if (booking.personId !== personId) {
    return {
      ok: false,
      code: 'not-yours',
      reason: 'You can only cancel your own bookings.'
    };
  }
  if (booking.date < today) {
    return {
      ok: false,
      code: 'past',
      reason: 'Past days are read-only.'
    };
  }
  if (booking.date > today) {
    return { ok: true, action: 'delete' };
  }
  if (nowHour >= booking.endHour) {
    return {
      ok: false,
      code: 'past',
      reason: 'This booking has already ended.'
    };
  }
  if (nowHour <= booking.startHour) {
    return { ok: true, action: 'delete' };
  }
  return { ok: true, action: 'cut', newEndHour: nowHour };
}

export type MovePlan =
  | { ok: true; cancel: Extract<CancelPlan, { ok: true }> }
  | { ok: false; code: RuleCode; reason: string };

/**
 * Move one of the person's own bookings to another seat on the same day: the
 * old booking is cancelled (or cut when it already started) and the new range
 * is checked as if the old hours were already free. Nothing is written here.
 */
export function planMoveBooking(
  state: RoomState,
  personId: string,
  fromId: string,
  date: string,
  seat: number,
  startHour: number,
  endHour: number,
  today: string,
  nowHour = 0
): MovePlan {
  const old = state.bookings.find((entry) => entry.id === fromId);
  if (!old) {
    return { ok: false, code: 'not-found', reason: 'Booking not found.' };
  }
  if (old.personId !== personId || old.isGuest) {
    return {
      ok: false,
      code: 'not-yours',
      reason: 'You can only move your own seat, not a guest booking.'
    };
  }
  if (old.date !== date) {
    return {
      ok: false,
      code: 'invalid-date',
      reason: 'A booking can only be moved within its own day.'
    };
  }
  if (old.seat === seat) {
    return { ok: false, code: 'seat', reason: `You already have seat ${seat}.` };
  }
  const cancel = planCancelBooking(old, personId, today, nowHour);
  if (!cancel.ok) return cancel;
  const rest = state.bookings.filter((entry) => entry.id !== old.id);
  if (cancel.action === 'cut') {
    rest.push({ ...old, endHour: cancel.newEndHour });
  }
  const check = canBook(
    { ...state, bookings: rest },
    personId,
    date,
    seat,
    startHour,
    endHour,
    today,
    { nowHour }
  );
  if (!check.ok) return check;
  return { ok: true, cancel };
}

export function canCancelBooking(
  booking: Booking,
  personId: string,
  today: string,
  nowHour = 0
): RuleResult {
  const plan = planCancelBooking(booking, personId, today, nowHour);
  return plan.ok ? { ok: true } : plan;
}

export function normaliseName(raw: string): string {
  return raw.trim();
}

/** Case-insensitive uniqueness key for a name. */
export function nameKey(raw: string): string {
  return normaliseName(raw).toLowerCase();
}

/**
 * Visitors are not office members: De Sensi and Pontarelli never book seats
 * and are shown only as an easter egg in the 3D room. They are flagged in the
 * database (people.visitor, migration 0005); these keys catch a person row
 * that does not exist yet (a name typed at sign-in, a guest name).
 */
export const VISITOR_KEYS: ReadonlySet<string> = new Set(['de sensi', 'desensi', 'pontarelli']);

export function isVisitorName(raw: string): boolean {
  return VISITOR_KEYS.has(nameKey(raw).replace(/\s+/g, ' '));
}

export type NameResult =
  | { ok: true; name: string; key: string }
  | {
      ok: false;
      code: 'invalid-name' | 'name-too-short' | 'name-too-long';
      reason: string;
    };

export function validateName(raw: string): NameResult {
  if (typeof raw !== 'string') {
    return { ok: false, code: 'invalid-name', reason: 'Enter a name.' };
  }
  const name = normaliseName(raw);
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    return {
      ok: false,
      code: 'invalid-name',
      reason: 'Names cannot contain control characters.'
    };
  }
  if (name.length < NAME_MIN_LENGTH) {
    return {
      ok: false,
      code: 'name-too-short',
      reason: 'Enter a name.'
    };
  }
  if (name.length > NAME_MAX_LENGTH) {
    return {
      ok: false,
      code: 'name-too-long',
      reason: `Names can be at most ${NAME_MAX_LENGTH} characters.`
    };
  }
  return { ok: true, name, key: nameKey(name) };
}

export function findPersonByName(
  people: Person[],
  raw: string
): Person | undefined {
  const key = nameKey(raw);
  return people.find((person) => nameKey(person.name) === key);
}

export type SeatState =
  | 'free'
  | 'taken'
  | 'mine'
  | 'fixed'
  | 'mine-fixed'
  | 'released'
  | 'partial';

export type SeatHourState =
  | 'free'
  | 'taken'
  | 'mine'
  | 'guest'
  | 'fixed'
  | 'mine-fixed';

export interface SeatHour {
  hour: number;
  state: SeatHourState;
  booking?: Booking;
}

export interface SeatStatus {
  seat: number;
  state: SeatState;
  /** First booking on the seat, for simple callers. */
  booking?: Booking;
  bookings: Booking[];
  owner?: Person;
  away: boolean;
  awayRanges: HourRange[];
  freeRanges: HourRange[];
  slots: SeatHour[];
  /** Short label for the map, e.g. a name or "free 13-20". */
  label: string;
}

/** Display name for a booking: a name, or "Guest of <owner>". */
export function bookingLabel(booking: Booking, people: Person[]): string {
  const owner = people.find((person) => person.id === booking.personId);
  if (booking.isGuest) {
    return `Guest of ${owner?.name ?? 'someone'}`;
  }
  return owner?.name ?? 'someone';
}

/** Display state for one seat on one day, from the point of view of viewerId. */
export function seatStatus(
  state: RoomState,
  seat: number,
  date: string,
  viewerId: string | null
): SeatStatus {
  const bookings = bookingsAt(state, date, seat).sort(
    (a, b) => a.startHour - b.startHour
  );
  const owner = fixedOwnerOf(state, seat);
  const released = new Set(
    owner ? awayHoursOf(state, owner.id, date) : []
  );
  const awayRanges = owner ? groupHours([...released]) : [];

  const slots: SeatHour[] = HOURS.map((hour) => {
    const booking = bookings.find(
      (entry) => entry.startHour <= hour && entry.endHour > hour
    );
    if (owner && !released.has(hour)) {
      return {
        hour,
        state: owner.id === viewerId ? 'mine-fixed' : 'fixed',
        booking
      };
    }
    if (booking) {
      if (booking.personId === viewerId) {
        return {
          hour,
          state: booking.isGuest ? 'guest' : 'mine',
          booking
        };
      }
      return { hour, state: 'taken', booking };
    }
    return { hour, state: 'free' };
  });

  const freeHours = slots
    .filter((slot) => slot.state === 'free')
    .map((slot) => slot.hour);
  const freeRanges = groupHours(freeHours);

  let overall: SeatState;
  if (freeHours.length === HOURS_PER_DAY) {
    overall = owner ? 'released' : 'free';
  } else if (freeHours.length === 0) {
    const bookingSlots = slots.filter((slot) => slot.booking);
    if (bookingSlots.length === 0) {
      overall = owner?.id === viewerId ? 'mine-fixed' : 'fixed';
    } else if (bookingSlots.every((slot) => slot.booking?.personId === viewerId)) {
      overall = 'mine';
    } else {
      overall = 'taken';
    }
  } else {
    overall = 'partial';
  }

  let label = '';
  if (overall === 'partial') {
    const longest = [...freeRanges].sort(
      (a, b) =>
        b.endHour - b.startHour - (a.endHour - a.startHour)
    )[0];
    label = longest
      ? `free ${String(longest.startHour).padStart(2, '0')}-${String(longest.endHour).padStart(2, '0')}`
      : 'partly free';
  } else if (overall === 'free' || overall === 'released') {
    label = overall === 'released' ? 'free' : '';
  } else if (overall === 'fixed' || overall === 'mine-fixed') {
    label = overall === 'mine-fixed' ? 'you' : owner?.name ?? '';
  } else if (overall === 'mine') {
    const first = bookings[0];
    const allGuest = bookings.length > 0 && bookings.every((entry) => entry.isGuest);
    label = allGuest && first ? bookingLabel(first, state.people) : 'you';
  } else if (bookings.length > 0) {
    label = bookingLabel(bookings[0], state.people);
    if (bookings.length > 1) label = `${label} +${bookings.length - 1}`;
  }

  return {
    seat,
    state: overall,
    booking: bookings[0],
    bookings,
    owner,
    away: released.size > 0,
    awayRanges,
    freeRanges,
    slots,
    label
  };
}
