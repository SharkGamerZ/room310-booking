import { describe, expect, it } from 'vitest';
import { clockText, DisplayClock, longDate, parseAtOverride, relativeDay, romeNow, weekdayName } from './clock';

describe('romeNow', () => {
  it('reads Rome wall time in winter (UTC+1) and summer (UTC+2)', () => {
    const winter = romeNow(Date.parse('2026-12-10T09:05:30Z'));
    expect(winter).toMatchObject({ date: '2026-12-10', hour: 10, minute: 5, second: 30 });
    expect(winter.hourFloat).toBeCloseTo(10 + 5 / 60 + 30 / 3600, 6);
    const summer = romeNow(Date.parse('2027-07-01T09:05:00Z'));
    expect(summer).toMatchObject({ date: '2027-07-01', hour: 11 });
  });

  it('rolls the date over at Rome midnight, not UTC midnight', () => {
    expect(romeNow(Date.parse('2026-12-10T22:59:00Z')).date).toBe('2026-12-10');
    expect(romeNow(Date.parse('2026-12-10T23:00:00Z')).date).toBe('2026-12-11');
  });
});

describe('text', () => {
  it('formats the clock and the date', () => {
    expect(clockText(romeNow(Date.parse('2026-12-10T08:07:00Z')))).toBe('09:07');
    expect(longDate('2026-12-10')).toBe('Thursday 10 December');
    expect(weekdayName('2026-12-12')).toBe('Saturday');
  });
});

describe('relativeDay', () => {
  it('names today, tomorrow and later days', () => {
    expect(relativeDay('2026-12-10', '2026-12-10')).toBe('Today');
    expect(relativeDay('2026-12-10', '2026-12-11')).toBe('Tomorrow');
    expect(relativeDay('2026-12-11', '2026-12-14')).toBe('Monday');
    expect(relativeDay('2026-12-31', '2027-01-01')).toBe('Tomorrow');
  });
});

describe('parseAtOverride', () => {
  it('reads a Rome wall time', () => {
    const ms = parseAtOverride('2026-12-10T10:30')!;
    expect(romeNow(ms)).toMatchObject({ date: '2026-12-10', hour: 10, minute: 30 });
    const summer = parseAtOverride('2027-07-01T10:30')!;
    expect(romeNow(summer)).toMatchObject({ hour: 10, minute: 30 });
  });
  it('refuses anything else', () => {
    expect(parseAtOverride(null)).toBeNull();
    expect(parseAtOverride('tomorrow')).toBeNull();
  });
});

describe('DisplayClock', () => {
  it('follows the server and keeps running', () => {
    let local = 1_000_000;
    const clock = new DisplayClock(() => local);
    expect(clock.now()).toBe(1_000_000);
    clock.syncTo(new Date(1_000_000 + 7_000).toISOString()); // the Pi is 7 s slow
    expect(clock.now()).toBe(1_007_000);
    local += 5_000;
    expect(clock.now()).toBe(1_012_000);
  });
  it('can be pinned and then runs on', () => {
    let local = 50;
    const clock = new DisplayClock(() => local);
    clock.pinTo(10_000);
    local += 1_000;
    expect(clock.now()).toBe(11_000);
  });
  it('ignores a bad server time', () => {
    const clock = new DisplayClock(() => 5);
    clock.syncTo('not a date');
    expect(clock.now()).toBe(5);
  });
});
