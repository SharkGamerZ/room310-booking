/**
 * Plain words for what a booking, an "away" or a cancel does. One place, so the line above the
 * Book button (seat sheet) and the toast after it say the same thing in the same format:
 * "Seat 7 booked, Mon 14 Dec, 09:00 to 17:00."
 *
 * "Away" is the one word for an owner leaving their fixed seat free (button, toast, plan, history).
 */
import { formatHour } from '../../worker/rules';
import { dayNumber, mediumDate, weekdayShort } from './dates';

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
