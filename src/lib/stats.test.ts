import { describe, expect, it } from 'vitest';
import { DAY_START_HOUR } from '../../worker/rules';
import { buildStats, type BadgeState, type StatsInput } from '../../worker/stats';
import {
  badgeInfo,
  earnedText,
  hourClock,
  levelHint,
  nextBadgeHint,
  progressText,
  streakText,
  weekBars,
  weekBarsLabel
} from './stats';

const input = (extra: Partial<StatsInput> = {}): StatsInput => ({
  today: '2026-12-10',
  nowHour: 23,
  fixedSeat: null,
  since: '2026-01-01',
  bookings: [],
  releases: [],
  ...extra
});

const state = (key: BadgeState['key'], have: number, need: number): BadgeState => ({ key, earnedOn: null, have, need });

describe('words', () => {
  it('says progress in units, and "Not yet" for one-step badges', () => {
    expect(progressText(state('seat_explorer', 2, 5))).toBe('2 of 5 seats');
    expect(progressText(state('regular', 1, 4))).toBe('1 of 4 weeks');
    expect(progressText(state('century', 37, 100))).toBe('37 of 100 hours');
    expect(progressText(state('early_bird', 0, 1))).toBe('Not yet');
  });

  it('formats the earned day and the streak', () => {
    expect(earnedText('2026-12-03')).toBe('Earned 3 Dec');
    expect(streakText(0)).toBe('No streak yet');
    expect(streakText(1)).toBe('1 day in a row');
    expect(streakText(6)).toBe('6 days in a row');
  });

  it('clock text comes from the office hours', () => {
    expect(hourClock(DAY_START_HOUR)).toMatch(/^\d\d:00$/);
    expect(hourClock(null)).toBe('–');
  });

  it('knows every badge by name', () => {
    expect(badgeInfo('early_bird').name).toBe('Early bird');
    expect(badgeInfo('early_bird').how).toContain(hourClock(DAY_START_HOUR));
  });

  it('hints at the next level and the next badge', () => {
    const fresh = buildStats(input());
    expect(levelHint(fresh)).toBe('20 h to Local');
    expect(nextBadgeHint(fresh)).toBe('Next badge: First booking');
    const top = buildStats(input({ fixedSeat: 1, since: '2020-01-06' }));
    expect(levelHint(top)).toContain('Top level reached');
  });

  it('counts hours to go for the century badge', () => {
    const stats = buildStats(input({ bookings: [{ date: '2026-12-09', seat: 3, startHour: 8, endHour: 18, isGuest: false }] }));
    expect(stats.nextBadge).not.toBeNull();
    const century = { ...stats, nextBadge: 'century' as const };
    expect(nextBadgeHint(century)).toBe('Next badge: Century, 90 h to go');
  });
});

describe('weekBars', () => {
  const weeks = [0, 5, 10].map((hours, index) => ({ start: `2026-12-0${index + 1}`, hours }));

  it('scales to the tallest week and marks the current one', () => {
    const bars = weekBars(weeks, 100, 40, 10);
    expect(bars.map((bar) => bar.height)).toEqual([2, 20, 40]);
    expect(bars.map((bar) => bar.y)).toEqual([38, 20, 0]);
    expect(bars.map((bar) => bar.current)).toEqual([false, false, true]);
    expect(bars[2].x + bars[2].width).toBeCloseTo(100);
  });

  it('does not divide by zero when every week is empty', () => {
    expect(weekBars([{ start: '2026-12-07', hours: 0 }], 50, 40).map((bar) => bar.height)).toEqual([2]);
  });

  it('describes the bars for screen readers', () => {
    expect(weekBarsLabel(weeks)).toContain('week of 1 Dec 0');
  });
});
