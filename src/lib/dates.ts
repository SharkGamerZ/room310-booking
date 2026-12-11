const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parse(date: string): Date {
  if (!ISO_DATE_RE.test(date)) return new Date(Date.UTC(2000, 0, 1));
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function addDays(date: string, days: number): string {
  const parsed = parse(date);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export function isWeekday(date: string): boolean {
  const day = parse(date).getUTCDay();
  return day >= 1 && day <= 5;
}

export function weekdayShort(date: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    timeZone: 'UTC'
  }).format(parse(date));
}

export function dayNumber(date: string): string {
  return String(parse(date).getUTCDate());
}

export function monthShort(date: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    month: 'short',
    timeZone: 'UTC'
  }).format(parse(date));
}

export function shortDate(date: string): string {
  const parsed = parse(date);
  return `${parsed.getUTCDate()} ${monthShort(date)}`;
}

export function mediumDate(date: string): string {
  return `${weekdayShort(date)} ${shortDate(date)}`;
}

export function weekRange(start: string): string {
  const end = addDays(start, 4);
  const startDate = parse(start);
  const endDate = parse(end);
  if (startDate.getUTCMonth() === endDate.getUTCMonth()) {
    return `${startDate.getUTCDate()}–${endDate.getUTCDate()} ${monthShort(start)}`;
  }
  return `${shortDate(start)} – ${shortDate(end)}`;
}

const WEEK_CHIP_LABELS = ['This week', '+1 week', '+2 weeks', '+3 weeks'];

export function weekChipLabel(index: number): string {
  return WEEK_CHIP_LABELS[index] ?? `Week ${index + 1}`;
}

/** Whole days from one date to another (negative when the second is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000);
}

/**
 * The same weekday in another week: `date` sits in the week that starts on
 * `from`, the answer is the day with the same place in the week starting on
 * `start`. Anything outside Monday to Friday clamps to that range.
 */
export function sameWeekday(date: string, from: string, start: string): string {
  return addDays(start, Math.min(4, Math.max(0, daysBetween(from, date))));
}
