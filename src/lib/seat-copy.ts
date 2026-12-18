/**
 * Plain words for what a booking, an "away" or a cancel does. One place, so the line above the
 * Book button (seat sheet) and the toast after it say the same thing in the same format:
 * "Seat 7 booked, Mon 14 Dec, 09:00 to 17:00."
 *
 * "Away" is the one word for an owner leaving their fixed seat free (button, toast, plan, history).
 */
import { formatHour } from '../../worker/rules';
import { addDays, dayNumber, mediumDate, monthShort, weekdayShort } from './dates';

export interface Slot {
  startHour: number;
  endHour: number;
}

const one = (slot: Slot): string => `${formatHour(slot.startHour)} to ${formatHour(slot.endHour)}`;

function list(parts: string[]): string {
  if (parts.length < 2) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** "09:00 to 17:00", or "09:00 to 11:00 and 14:00 to 18:00". */
export function hoursPhrase(slots: Slot[]): string {
  return list(slots.map(one));
}

/** "Mon 14 Dec" for one day, "Mon 14, Tue 15 and Wed 16" for several (dates are `YYYY-MM-DD`). */
export function daysPhrase(dates: string[]): string {
  if (dates.length === 1) return mediumDate(dates[0]);
  return list(dates.map((date) => `${weekdayShort(date)} ${dayNumber(date)}`));
}

/** Toast after booking: one format for one day, a week, one or several slots. */
export function bookedText(seat: number, dates: string[], slots: Slot[], guest = false): string {
  return `Seat ${seat} booked${guest ? ' for a guest' : ''}, ${daysPhrase(dates)}, ${hoursPhrase(slots)}.`;
}

export function movedText(seat: number, date: string, slots: Slot[]): string {
  return `Moved to seat ${seat}, ${mediumDate(date)}, ${hoursPhrase(slots)}.`;
}

export function cancelledText(seat: number, date: string, slots: Slot[]): string {
  return `Booking cancelled, seat ${seat}, ${mediumDate(date)}, ${hoursPhrase(slots)}.`;
}

/** Toast after an owner marks their fixed seat away. */
export function awayText(seat: number, dates: string[], slots: Slot[]): string {
  return `You are away, ${daysPhrase(dates)}, ${hoursPhrase(slots)}. Seat ${seat} is open for others.`;
}

/**
 * The days of an away-week in one phrase, with the month once: "Mon 14 to Fri 18 Dec" for days one after the other,
 * "Mon 14, Wed 16 and Fri 18 Dec" for the rest (every date is spelled out when the days cross a month).
 */
export function awayDaysPhrase(dates: string[]): string {
  const days = [...dates].sort();
  if (days.length === 0) return '';
  if (days.length === 1) return mediumDate(days[0]);
  const last = days[days.length - 1];
  const sameMonth = days.every((day) => monthShort(day) === monthShort(last));
  const consecutive = days.every((day, index) => index === 0 || addDays(days[index - 1], 1) === day);
  if (!sameMonth) {
    return consecutive ? `${mediumDate(days[0])} to ${mediumDate(last)}` : list(days.map(mediumDate));
  }
  const short = (day: string): string => `${weekdayShort(day)} ${dayNumber(day)}`;
  if (consecutive && days.length > 2) return `${short(days[0])} to ${short(last)} ${monthShort(last)}`;
  return `${list(days.map(short))} ${monthShort(last)}`;
}

/** The line that must be read before an away-week is confirmed: "You'll be away Mon 14 to Fri 18 Dec, 09:00 to 17:00." */
export function weekAwayLine(dates: string[], slots: Slot[]): string {
  if (dates.length === 0) return 'Tap at least one day to include it.';
  return `You'll be away ${awayDaysPhrase(dates)}, ${hoursPhrase(slots)}.`;
}

/**
 * Away is about one day unless the person says otherwise: whenever the seat sheet starts to go away (it just
 * became the action of the sheet), "Every day this week" is off again. Any other action keeps what it was.
 */
export function repeatAfterKindChange(previous: SummaryInput['kind'] | 'none', next: SummaryInput['kind'] | 'none', repeat: boolean): boolean {
  if (next === 'away' && previous !== 'away') return false;
  return repeat && repeatAllowed(next);
}

/**
 * "I'm back" for today: the away hours that have already passed (before `nowHour`) are still marked away.
 * `offer` is true when the person can take the whole day back, those hours included; the sheet then does so by
 * default and keeps "only from now on" one tap away. A hand-picked later slot is never turned into a whole day.
 */
export function wholeDayBack(input: {
  date: string;
  today: string;
  nowHour: number;
  /** The viewer's own away hours on `date`. */
  awayRanges: Slot[];
  /** Where the picked slot starts, or null. */
  selStart: number | null;
}): { offer: boolean; pastHours: number } {
  const { date, today, nowHour, awayRanges, selStart } = input;
  if (date !== today || selStart === null) return { offer: false, pastHours: 0 };
  const past = awayRanges.reduce((sum, range) => sum + Math.max(0, Math.min(range.endHour, nowHour) - range.startHour), 0);
  const earliestAhead = awayRanges
    .filter((range) => range.endHour > nowHour)
    .reduce((first, range) => Math.min(first, Math.max(range.startHour, nowHour)), Number.POSITIVE_INFINITY);
  return { offer: past > 0 && selStart <= earliestAhead, pastHours: past };
}

/** The away hours of today that are still ahead or running: the banner reads "until" the end of the last one. */
export function awayUntilToday(awayRanges: Slot[], nowHour: number): number | null {
  const ahead = awayRanges.filter((range) => range.endHour > nowHour);
  return ahead.length === 0 ? null : Math.max(...ahead.map((range) => range.endHour));
}

/** Banner for a fixed-seat owner who opens the site while marked away. */
export const awayBannerText = (untilHour: number): string => `You're marked away today (until ${formatHour(untilHour)}).`;

export interface SummaryInput {
  kind: 'book' | 'away' | 'back' | 'cancel';
  seat: number;
  /** The day shown (`YYYY-MM-DD`). */
  date: string;
  /** With "Every day this week": the days that will be used. Null for just the shown day. */
  days: string[] | null;
  slots: Slot[];
  guest: boolean;
}

/** The line above the button: which seat, which day, which hours, and what the button will do. */
export function sheetSummary(input: SummaryInput): string {
  const { kind, seat, date, days, slots, guest } = input;
  if (days !== null && days.length === 0) return 'Tap at least one day to include it.';
  const when = `${daysPhrase(days ?? [date])}, ${hoursPhrase(slots)}`;
  switch (kind) {
    case 'book':
      return `${guest ? 'A guest gets' : 'You get'} seat ${seat}: ${when}.`;
    case 'away':
      if (days !== null) return weekAwayLine(days, slots);
      return `You are away: ${when}. Seat ${seat} opens for others.`;
    case 'back':
      return `You take seat ${seat} back: ${when}.`;
    case 'cancel':
      return `Your booking will be cancelled: seat ${seat}, ${when}.`;
  }
}

/** "Every day this week" only makes sense when booking or going away, never when cancelling or coming back. */
export const repeatAllowed = (kind: SummaryInput['kind'] | 'none'): boolean => kind === 'book' || kind === 'away';

/** Days that will really be used: allowed by the rules and not switched off by the person. */
export function includedDays(preview: Array<{ date: string; ok: boolean }>, skipped: string[]): string[] {
  return preview.filter((day) => day.ok && !skipped.includes(day.date)).map((day) => day.date);
}

/** Tap on a day chip: leave the day out, or put it back. */
export const toggleSkipped = (skipped: string[], date: string): string[] =>
  skipped.includes(date) ? skipped.filter((entry) => entry !== date) : [...skipped, date];
