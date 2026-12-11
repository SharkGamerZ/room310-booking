/**
 * The office clock of the display: the Rome date and seconds since midnight, anchored to the monotonic
 * timer and corrected by every /api/tv/pi reply (tv-pi/tvpi/romeclock.py). The kiosk's own time zone and
 * clock are not trusted.
 *
 * `?at=2026-12-10T11:20` (dev and screenshots only) pins the Rome wall time and lets it run.
 */

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

/** yyyy-mm-dd plus a number of days, calendar arithmetic with no time zone. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d));
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/** 0 = Monday. */
export function weekdayIndex(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** "Thursday 10 December". */
export function longDate(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${DAY_NAMES[weekdayIndex(date)]} ${d} ${MONTH_NAMES[m - 1]}`;
}

export interface PinnedTime {
  date: string;
  seconds: number;
}

/** Parse the `at` override: "2026-12-10T11:20" is already Rome wall time. Null when absent or bad. */
export function parseAtOverride(value: string | null): PinnedTime | null {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match;
  return {
    date: `${y}-${mo}-${d}`,
    seconds: Number(h) * 3600 + Number(mi) * 60 + Number(s ?? 0)
  };
}

export class OfficeClock {
  private date: string | null = null;
  private seconds = 0;
  private anchor = 0;
  private pinnedNow = false;

  constructor(private readonly nowMs: () => number = () => performance.now()) {}

  get known(): boolean {
    return this.date !== null;
  }

  get pinned(): boolean {
    return this.pinnedNow;
  }

  /** Trust the server: date and seconds since Rome midnight at the moment of the reply. */
  set(date: string, seconds: number): void {
    if (this.pinnedNow) return;
    this.date = date;
    this.seconds = seconds;
    this.anchor = this.nowMs();
  }

  /** Start at a fixed Rome wall time and let it run (screenshots and tests). */
  pinTo(date: string, seconds: number): void {
    this.pinnedNow = true;
    this.date = date;
    this.seconds = seconds;
    this.anchor = this.nowMs();
  }

  now(): [string, number] {
    if (this.date === null) throw new Error('clock not set');
    const total = this.seconds + (this.nowMs() - this.anchor) / 1000;
    let date = this.date;
    const days = Math.trunc(total / 86400);
    if (days) {
      date = addDays(date, days);
    }
    return [date, total - days * 86400];
  }

  hour(): number {
    return Math.trunc(this.now()[1] / 3600);
  }

  minuteOfDay(): number {
    return this.now()[1] / 60;
  }

  secondsToNextMinute(): number {
    return 60 - (this.now()[1] % 60);
  }

  text(): string {
    const seconds = this.now()[1];
    return `${String(Math.trunc(seconds / 3600)).padStart(2, '0')}:${String(Math.trunc((seconds % 3600) / 60)).padStart(2, '0')}`;
  }

  /** "10:42" for a date and seconds; the Director keeps the string in the view key. */
  static textAt(seconds: number): string {
    return `${String(Math.trunc(seconds / 3600)).padStart(2, '0')}:${String(Math.trunc((seconds % 3600) / 60)).padStart(2, '0')}`;
  }
}
