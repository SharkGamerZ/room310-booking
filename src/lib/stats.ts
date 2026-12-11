/**
 * Words and geometry for the You tab. Pure: the numbers come from
 * worker/stats.ts, this file only says them in plain English and shapes the
 * weekly bars. Office hours come from rules.ts, never from literals.
 */
import { formatHour } from '../../worker/rules';
import type { BadgeKey, BadgeState, PersonStats, WeekHours } from '../../worker/stats';
import { BADGES } from '../../worker/stats';
import { shortDate } from './dates';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

export const weekdayName = (index: number): string => DAYS[index] ?? '';

export const hoursText = (hours: number): string => `${hours} h`;

export function badgeInfo(key: BadgeKey): { name: string; how: string } {
  const found = BADGES.find((badge) => badge.key === key);
  return { name: found?.name ?? key, how: found?.how ?? '' };
}

const UNITS: Partial<Record<BadgeKey, [string, string]>> = {
  full_week: ['day', 'days'],
  regular: ['week', 'weeks'],
  seat_explorer: ['seat', 'seats'],
  century: ['hour', 'hours']
};

/** "2 of 5 seats" for badges with steps, "Not yet" for the others. */
export function progressText(badge: BadgeState): string {
  const unit = UNITS[badge.key];
  if (!unit || badge.need <= 1) return 'Not yet';
  return `${badge.have} of ${badge.need} ${badge.need === 1 ? unit[0] : unit[1]}`;
}

export const earnedText = (date: string): string => `Earned ${shortDate(date)}`;

export const earnedCount = (stats: PersonStats): number => stats.badges.filter((badge) => badge.earnedOn).length;

/** The nudge under the level bar: the closest locked badge, in words. */
export function nextBadgeHint(stats: PersonStats): string | null {
  const badge = stats.badges.find((entry) => entry.key === stats.nextBadge);
  if (!badge) return null;
  const { name } = badgeInfo(badge.key);
  if (badge.need <= 1) return `Next badge: ${name}`;
  if (badge.key === 'century') return `Next badge: ${name}, ${badge.need - badge.have} h to go`;
  return `Next badge: ${name}, ${progressText(badge)}`;
}

export function levelHint(stats: PersonStats): string {
  const { level } = stats;
  if (level.to === null || level.nextName === null) return `${level.hours} h in the room. Top level reached.`;
  return `${level.hoursToNext} h to ${level.nextName}`;
}

export function streakText(days: number): string {
  if (days === 0) return 'No streak yet';
  return `${days} ${days === 1 ? 'day' : 'days'} in a row`;
}

export function hourClock(hour: number | null): string {
  return hour === null ? '–' : formatHour(hour);
}

export interface Bar {
  x: number;
  y: number;
  width: number;
  height: number;
  hours: number;
  current: boolean;
}

/** Bars for the weekly hours: the tallest fills the height, zero weeks keep a thin stub. */
export function weekBars(weeks: WeekHours[], width: number, height: number, gap = 10): Bar[] {
  const count = Math.max(weeks.length, 1);
  const barWidth = (width - gap * (count - 1)) / count;
  const peak = Math.max(1, ...weeks.map((week) => week.hours));
  return weeks.map((week, index) => {
    const barHeight = week.hours === 0 ? 2 : Math.max(4, (week.hours / peak) * height);
    return {
      x: Math.round((index * (barWidth + gap)) * 10) / 10,
      y: Math.round((height - barHeight) * 10) / 10,
      width: Math.round(barWidth * 10) / 10,
      height: Math.round(barHeight * 10) / 10,
      hours: week.hours,
      current: index === weeks.length - 1
    };
  });
}

export function weekBarsLabel(weeks: WeekHours[]): string {
  return `Hours in the room, last ${weeks.length} weeks: ${weeks.map((week) => `week of ${shortDate(week.start)} ${week.hours}`).join(', ')}.`;
}
