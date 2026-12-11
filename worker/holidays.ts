/**
 * Closed days: Italian national holidays (computed for any year), the Rome
 * patron saint day, and closures the admin adds by hand.
 *
 * Pure functions, no database: the Worker passes in the rows of `closed_days`
 * and gets back the closed days of a date range.
 *
 * closed_days rows (source):
 *   'admin'    the office is closed that day (label from the admin)
 *   'open'     override: a built-in holiday is hidden, the office is open
 *   'national' reserved for a stored copy of a built-in holiday (treated as closed)
 */

export type ClosedSource = 'national' | 'admin';

export interface ClosedDay {
  date: string;
  label: string;
  source: ClosedSource;
}

/** A row of the closed_days table. */
export interface ClosedDayRow {
  date: string;
  label: string | null;
  source: 'national' | 'admin' | 'open';
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function iso(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Easter Sunday of a Gregorian year as [month, day] (anonymous Gregorian algorithm). */
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/** Easter Monday (Pasquetta) as YYYY-MM-DD. */
export function easterMonday(year: number): string {
  const easter = easterSunday(year);
  const date = new Date(Date.UTC(year, easter.month - 1, easter.day + 1));
  return date.toISOString().slice(0, 10);
}

/** Built-in closed days of one year, sorted by date. */
export function nationalHolidays(year: number): ClosedDay[] {
  const list: Array<[string, string]> = [
    [iso(year, 1, 1), 'New Year'],
    [iso(year, 1, 6), 'Epiphany'],
    [easterMonday(year), 'Easter Monday'],
    [iso(year, 4, 25), 'Liberation Day'],
    [iso(year, 5, 1), 'Labour Day'],
    [iso(year, 6, 2), 'Republic Day'],
    [iso(year, 6, 29), 'Saints Peter and Paul (Rome)'],
    [iso(year, 8, 15), 'Assumption'],
    ...(year >= 2026 ? [[iso(year, 10, 4), 'St Francis of Assisi'] as [string, string]] : []),
    [iso(year, 11, 1), 'All Saints'],
    [iso(year, 12, 8), 'Immaculate Conception'],
    [iso(year, 12, 25), 'Christmas'],
    [iso(year, 12, 26), 'St Stephen']
  ];
  return list
    .map(([date, label]) => ({ date, label, source: 'national' as const }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function yearOf(date: string): number {
  return Number(date.slice(0, 4));
}

/**
 * Closed days between two dates (inclusive): built-in holidays that are not
 * overridden with an 'open' row, plus the admin and stored rows. An admin row
 * on a built-in date keeps its own label.
 */
export function closedDaysInRange(
  start: string,
  end: string,
  rows: ClosedDayRow[] = []
): ClosedDay[] {
  const hidden = new Set(
    rows.filter((row) => row.source === 'open').map((row) => row.date)
  );
  const byDate = new Map<string, ClosedDay>();
  const firstYear = yearOf(start);
  const lastYear = yearOf(end);
  for (let year = firstYear; year <= lastYear; year += 1) {
    for (const holiday of nationalHolidays(year)) {
      if (holiday.date >= start && holiday.date <= end && !hidden.has(holiday.date)) {
        byDate.set(holiday.date, holiday);
      }
    }
  }
  for (const row of rows) {
    if (row.source === 'open') continue;
    if (row.date < start || row.date > end) continue;
    byDate.set(row.date, {
      date: row.date,
      label: row.label && row.label.trim() ? row.label : 'Office closed',
      source: row.source === 'national' ? 'national' : 'admin'
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The built-in holiday on a date, ignoring overrides (or undefined). */
export function nationalHolidayOn(date: string): ClosedDay | undefined {
  return nationalHolidays(yearOf(date)).find((holiday) => holiday.date === date);
}
