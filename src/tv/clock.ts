/**
 * Time for the wall display. The Pi's own clock is not trusted: the page learns
 * the offset to the server's clock at every data fetch, and shows Europe/Rome
 * time (the office's time) whatever time zone the Pi is set to.
 *
 * `?at=2026-12-10T10:30` (dev and screenshots only) starts the clock at that
 * Rome wall time and lets it run on from there.
 */

const ROME = 'Europe/Rome';

let formatter: Intl.DateTimeFormat | null = null;

function parts(ms: number): Record<string, string> {
  formatter ??= new Intl.DateTimeFormat('en-GB', {
    timeZone: ROME,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });
  const out: Record<string, string> = {};
  for (const part of formatter.formatToParts(new Date(ms))) out[part.type] = part.value;
  return out;
}

export interface RomeNow {
  /** YYYY-MM-DD in Rome. */
  date: string;
  hour: number;
  minute: number;
  second: number;
  /** Hours since midnight, fractional (14.5 = 14:30). */
  hourFloat: number;
  /** Minutes since midnight, fractional. */
  minuteOfDay: number;
}

export function romeNow(ms: number): RomeNow {
  const p = parts(ms);
  const hour = Number(p.hour);
  const minute = Number(p.minute);
  const second = Number(p.second);
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour,
    minute,
    second,
    hourFloat: hour + minute / 60 + second / 3600,
    minuteOfDay: hour * 60 + minute + second / 60
  };
}

/** "09:05" */
export function clockText(now: RomeNow): string {
  return `${String(now.hour).padStart(2, '0')}:${String(now.minute).padStart(2, '0')}`;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

/** "Thursday 10 December" for a YYYY-MM-DD date (no time zone maths: the date is already Rome's). */
export function longDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${DAY_NAMES[weekday]} ${day} ${MONTH_NAMES[month - 1]}`;
}

export function weekdayName(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return DAY_NAMES[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}

/** "Today", "Tomorrow", or the weekday name, of `target` seen from `from` (both YYYY-MM-DD). */
export function relativeDay(from: string, target: string): string {
  if (target === from) return 'Today';
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10) === target ? 'Tomorrow' : weekdayName(target);
}

/** Parse the `at` override: "2026-12-10T10:30" read as Rome wall time. Null when absent or bad. */
export function parseAtOverride(value: string | null): number | null {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match;
  const wall = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
  // Rome is UTC+1 or +2: find the instant whose Rome wall time equals the request.
  for (const offsetHours of [1, 2]) {
    const guess = wall - offsetHours * 3_600_000;
    const back = romeNow(guess);
    if (back.date === `${y}-${mo}-${d}` && back.hour === Number(h) && back.minute === Number(mi)) {
      return guess;
    }
  }
  return null;
}

/** The display's clock: the Pi's time moved by the server offset (or the `at` override). */
export class DisplayClock {
  private offset = 0;

  constructor(private readonly nowMs: () => number = Date.now) {}

  /** Trust the server: `serverTime` is its ISO time at the moment of the reply. */
  syncTo(serverTimeIso: string): void {
    const server = Date.parse(serverTimeIso);
    if (Number.isFinite(server)) this.offset = server - this.nowMs();
  }

  /** Start at a fixed instant and let it run (screenshots and tests). */
  pinTo(ms: number): void {
    this.offset = ms - this.nowMs();
  }

  now(): number {
    return this.nowMs() + this.offset;
  }
}
