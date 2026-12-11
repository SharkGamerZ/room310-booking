/**
 * Words and geometry for the Stats tab. Pure: the numbers come from
 * worker/office-stats.ts, this file only says them in plain English and shapes
 * the charts. Office hours and seat count come from the server answer, never
 * from literals here.
 */
import type { Forecast, ForecastDay, OfficeHistory } from '../../worker/office-stats';

export const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;
export const WEEKDAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;

/** Below this many office days the charts say they are young. */
export const YOUNG_DAYS = 5;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const parts = (date: string): { year: number; month: number; day: number; weekday: number } => {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, weekday };
};

/** "Mon 14". */
export function dayLabel(date: string): string {
  const { day, weekday } = parts(date);
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday]} ${day}`;
}

/** "14 Dec". */
export function dateLabel(date: string): string {
  const { day, month } = parts(date);
  return `${day} ${MONTHS[month - 1]}`;
}

export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** "62%" for a 0..1 share. Shares between 0 and 1% read "<1%". */
export function percent(share: number): string {
  if (share <= 0) return '0%';
  const value = Math.round(share * 100);
  return value === 0 ? '<1%' : `${value}%`;
}

export const hourText = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

/** Heat step 0..10 for a head count, so the ramp --h0..--h10 reads the same as the week map. */
export function heatStep(people: number, seatCount: number): number {
  if (seatCount <= 0) return 0;
  return Math.max(0, Math.min(10, Math.round((people / seatCount) * 10)));
}

/** Hour columns of the heat grid: every second hour gets its number. */
export function hourTicks(hours: { start: number; end: number }): Array<{ index: number; label: string }> {
  const ticks: Array<{ index: number; label: string }> = [];
  for (let hour = hours.start; hour < hours.end; hour += 1) {
    ticks.push({ index: hour - hours.start, label: (hour - hours.start) % 2 === 0 ? String(hour) : '' });
  }
  return ticks;
}

// --- header ------------------------------------------------------------------

/** One line under the title: how much data stands behind the charts. */
export function basisText(history: OfficeHistory): string {
  if (history.days === 0) return 'No finished office day yet.';
  const since = history.days < YOUNG_DAYS ? ` since ${dateLabel(history.from)}` : '';
  const closed = history.closedDays > 0 ? `, ${plural(history.closedDays, 'closed day')} left out` : '';
  return `Based on ${plural(history.days, 'office day')}${since}${closed}.`;
}

export const isYoung = (history: OfficeHistory): boolean => history.days < YOUNG_DAYS;

// --- forecast ----------------------------------------------------------------

export interface DayFacts {
  /** Free seats at the busiest hour of the day, null on a closed day. */
  fewest: number | null;
  /** First and last hour (start of the hour) with no free seat, or null. */
  full: { from: number; to: number } | null;
  /** Hours with at least one free seat. */
  openHours: number;
}

export function dayFacts(day: ForecastDay, hours: { start: number; end: number }): DayFacts {
  if (day.closed !== null || day.free.length === 0) return { fewest: null, full: null, openHours: 0 };
  const fewest = Math.min(...day.free);
  const fullIndexes = day.free.flatMap((free, index) => (free === 0 ? [index] : []));
  const full =
    fullIndexes.length === 0
      ? null
      : { from: hours.start + fullIndexes[0], to: hours.start + fullIndexes[fullIndexes.length - 1] + 1 };
  return { fewest, full, openHours: day.free.filter((free) => free > 0).length };
}

/** The short line at the end of a forecast row. */
export function dayLine(day: ForecastDay, hours: { start: number; end: number }): string {
  if (day.closed !== null) return `Closed: ${day.closed}`;
  const facts = dayFacts(day, hours);
  if (facts.fewest === null) return '';
  if (facts.full) return `Full ${hourText(facts.full.from)}-${hourText(facts.full.to)}`;
  return `${facts.fewest} free at the busiest hour`;
}

/** The sentence for screen readers: one line per day. */
export function dayAria(day: ForecastDay, hours: { start: number; end: number }): string {
  if (day.closed !== null) return `${dayLabel(day.date)}: closed, ${day.closed}.`;
  const perHour = day.free.map((free, index) => `${hourText(hours.start + index)} ${free}`).join(', ');
  return `${dayLabel(day.date)}: free seats by hour: ${perHour}. ${dayLine(day, hours)}.`;
}

/** The day with most free seats at its busiest hour, for the sentence above the rows. */
export function bestDay(forecast: Forecast): ForecastDay | null {
  let best: ForecastDay | null = null;
  let bestFewest = -1;
  let bestOpen = -1;
  for (const day of forecast.days) {
    const facts = dayFacts(day, forecast.hours);
    if (facts.fewest === null) continue;
    if (facts.fewest > bestFewest || (facts.fewest === bestFewest && facts.openHours > bestOpen)) {
      best = day;
      bestFewest = facts.fewest;
      bestOpen = facts.openHours;
    }
  }
  return best;
}

export function forecastHeadline(forecast: Forecast): string {
  const open = forecast.days.filter((day) => day.closed === null);
  if (open.length === 0) return 'No office days ahead.';
  const best = bestDay(forecast);
  if (!best) return '';
  const facts = dayFacts(best, forecast.hours);
  if (facts.fewest === 0) return 'Every day ahead has a full hour. The lightest is ' + dayLabel(best.date) + '.';
  return `Easiest day to find a seat: ${dayLabel(best.date)}, at least ${plural(facts.fewest ?? 0, 'seat')} free all day.`;
}

/** "This week" or "Next week" for a date, relative to today's Monday. */
export function weekWord(date: string, today: string): string {
  const monday = (value: string): number => {
    const { year, month, day, weekday } = parts(value);
    const base = Date.UTC(year, month - 1, day) - ((weekday + 6) % 7) * 86_400_000;
    return Math.round(base / 86_400_000);
  };
  return monday(date) === monday(today) ? 'This week' : 'Next week';
}

// --- busy hours, days, weeks, seats ------------------------------------------

export function heatAria(history: OfficeHistory): string {
  return WEEKDAY_LONG.map((name, row) => {
    const avg = history.weekday.dayAvg[row];
    if (avg === null) return `${name}: no data yet.`;
    const cells = history.weekday.avg[row].map((value, index) => `${hourText(history.hours.start + index)} ${value ?? 0}`).join(', ');
    return `${name}: average ${avg} people. By hour: ${cells}.`;
  }).join(' ');
}

/** The weekday with the highest and the lowest day average, or null when fewer than two weekdays have data. */
export function busiestWeekdays(history: OfficeHistory): { busy: number; quiet: number } | null {
  const entries = history.weekday.dayAvg.flatMap((value, index) => (value === null ? [] : [{ value, index }]));
  if (entries.length < 2) return null;
  const sorted = [...entries].sort((a, b) => b.value - a.value || a.index - b.index);
  const busy = sorted[0];
  const quiet = sorted[sorted.length - 1];
  if (busy.value === quiet.value) return null;
  return { busy: busy.index, quiet: quiet.index };
}

export function heatHeadline(history: OfficeHistory): string {
  // A few days say nothing about weekdays: wait for a working week.
  if (history.days < YOUNG_DAYS) return '';
  const pick = busiestWeekdays(history);
  if (!pick) return 'Every weekday looks alike so far.';
  return `${WEEKDAY_LONG[pick.busy]} is busiest on average, ${WEEKDAY_LONG[pick.quiet]} the quietest.`;
}

export interface Bar {
  x: number;
  y: number;
  width: number;
  height: number;
  /** 0..1 */
  value: number;
  last: boolean;
}

/** Vertical bars for 0..1 values; the scale tops out at `ceiling` (default 1) so a quiet room does not look full. */
export function shareBars(values: number[], width: number, height: number, gap = 8, ceiling = 1): Bar[] {
  const count = Math.max(values.length, 1);
  const barWidth = (width - gap * (count - 1)) / count;
  const top = Math.max(ceiling, ...values, 0.0001);
  return values.map((value, index) => {
    const barHeight = value <= 0 ? 2 : Math.max(3, (value / top) * height);
    return {
      x: Math.round(index * (barWidth + gap) * 10) / 10,
      y: Math.round((height - barHeight) * 10) / 10,
      width: Math.round(barWidth * 10) / 10,
      height: Math.round(barHeight * 10) / 10,
      value,
      last: index === values.length - 1
    };
  });
}

export function trendAria(weeks: OfficeHistory['weeks']): string {
  return `Average use per week: ${weeks.map((week) => `week of ${dateLabel(week.start)} ${percent(week.use)}`).join(', ')}.`;
}

/** Weeks with at least this many finished office days are compared; a Monday and a Tuesday say too little. */
export const FULL_WEEK_DAYS = 3;

export function trendHeadline(weeks: OfficeHistory['weeks']): string {
  const solid = weeks.filter((week) => week.days >= FULL_WEEK_DAYS);
  if (solid.length < 3) return '';
  const last = solid[solid.length - 1];
  const before = solid.slice(0, -1);
  const mean = before.reduce((total, week) => total + week.use, 0) / before.length;
  const diff = Math.round((last.use - mean) * 100);
  const when = last === weeks[weeks.length - 1] ? 'The latest week' : 'The last full week';
  if (Math.abs(diff) < 3) return `${when} was about the same as the weeks before.`;
  return `${when} was ${Math.abs(diff)} points ${diff > 0 ? 'fuller' : 'emptier'} than the weeks before.`;
}

/** Seat tiles: the room as two rows, numbers 1-5 over 6-10. */
export function seatRows(seats: OfficeHistory['seats']): [OfficeHistory['seats'], OfficeHistory['seats']] {
  const half = Math.ceil(seats.length / 2);
  return [seats.slice(0, half), seats.slice(half)];
}

/** Heat step for a seat's use: the ramp of the week map, 0..10. */
export const seatStep = (use: number): number => Math.max(0, Math.min(10, Math.round(use * 10)));

export function seatsAria(seats: OfficeHistory['seats']): string {
  return `Share of office hours each seat was taken: ${seats.map((entry) => `seat ${entry.seat}${entry.fixed ? ' (fixed)' : ''} ${percent(entry.use)}`).join(', ')}.`;
}

/** The least and most used seat that is not a fixed seat (the fixed ones are mostly used by design). */
export function sharedSeatSpread(seats: OfficeHistory['seats']): { most: number; least: number } | null {
  const shared = seats.filter((entry) => !entry.fixed);
  if (shared.length < 2) return null;
  const sorted = [...shared].sort((a, b) => b.use - a.use || a.seat - b.seat);
  if (sorted[0].use === sorted[sorted.length - 1].use) return null;
  return { most: sorted[0].seat, least: sorted[sorted.length - 1].seat };
}

// --- facts -------------------------------------------------------------------

export function awayText(away: OfficeHistory['away']): { big: string; line: string } {
  if (away.hours === 0) return { big: '0 h', line: 'Nobody with a fixed seat was away in this period.' };
  const share = away.ownerHours === 0 ? 0 : away.hours / away.ownerHours;
  const reused = away.reused === 0 ? 'Nobody booked those seats.' : `Others used ${away.reused} h of it (${percent(away.reused / away.hours)}).`;
  return { big: `${away.hours} h`, line: `Fixed seats were free for ${percent(share)} of the owners' hours. ${reused}` };
}

export function guestText(guests: OfficeHistory['guests']): { big: string; line: string } {
  if (guests.bookings === 0) return { big: '0', line: 'No guest seats booked in this period.' };
  return { big: String(guests.bookings), line: `${plural(guests.bookings, 'guest booking')}, ${guests.hours} seat-hours in total.` };
}

export function closedText(count: number): { big: string; line: string } {
  if (count === 0) return { big: '0', line: 'No weekday was closed in this period.' };
  return { big: String(count), line: `${plural(count, 'weekday')} closed (holidays and closures), left out of every number.` };
}

/** Own days per weekday, for the "You" card. */
export function ownWeekdayAria(days: number[]): string {
  return `Your days in the room per weekday: ${days.map((count, index) => `${WEEKDAY_SHORT[index]} ${count}`).join(', ')}.`;
}
