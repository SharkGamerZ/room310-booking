import { describe, expect, it } from 'vitest';
import type { Forecast, ForecastDay, OfficeHistory } from '../../worker/office-stats';
import {
  awayText,
  basisText,
  bestDay,
  busiestWeekdays,
  closedText,
  dateLabel,
  dayAria,
  dayFacts,
  dayLabel,
  dayLine,
  forecastHeadline,
  guestText,
  heatHeadline,
  heatStep,
  hourTicks,
  percent,
  plural,
  seatRows,
  seatStep,
  shareBars,
  sharedSeatSpread,
  trendHeadline,
  weekWord
} from './office-stats';

const HOURS = { start: 7, end: 19 };

function day(date: string, free: number[], closed: string | null = null): ForecastDay {
  return { date, closed, free };
}
const flat = (value: number): number[] => new Array<number>(12).fill(value);

function history(extra: Partial<OfficeHistory> = {}): OfficeHistory {
  return {
    from: '2026-12-03',
    to: '2026-12-09',
    days: 8,
    closedDays: 0,
    hours: HOURS,
    seatCount: 10,
    use: 0.5,
    weekday: {
      samples: [2, 2, 2, 1, 1],
      avg: Array.from({ length: 5 }, () => new Array<number | null>(12).fill(5)),
      dayAvg: [5, 5, 5, 5, 5]
    },
    busiest: [],
    weeks: [],
    seats: Array.from({ length: 10 }, (_, index) => ({ seat: index + 1, use: 0.5, fixed: false })),
    away: { hours: 0, reused: 0, ownerHours: 0 },
    guests: { bookings: 0, hours: 0 },
    ...extra
  };
}

describe('labels', () => {
  it('writes days and dates in short English', () => {
    expect(dayLabel('2026-12-14')).toBe('Mon 14');
    expect(dateLabel('2026-12-03')).toBe('3 Dec');
    expect(plural(1, 'day')).toBe('1 day');
    expect(plural(3, 'day')).toBe('3 days');
  });

  it('writes shares as whole percents and never rounds a real use to zero', () => {
    expect(percent(0)).toBe('0%');
    expect(percent(0.624)).toBe('62%');
    expect(percent(1)).toBe('100%');
    expect(percent(0.002)).toBe('<1%');
  });

  it('numbers every second hour on the axis', () => {
    const ticks = hourTicks(HOURS);
    expect(ticks).toHaveLength(12);
    expect(ticks.filter((tick) => tick.label !== '').map((tick) => tick.label)).toEqual(['7', '9', '11', '13', '15', '17']);
  });
});

describe('heat steps', () => {
  it('maps people to the 0..10 ramp and clamps', () => {
    expect(heatStep(0, 10)).toBe(0);
    expect(heatStep(4, 10)).toBe(4);
    expect(heatStep(12, 10)).toBe(10);
    expect(heatStep(-1, 10)).toBe(0);
    expect(heatStep(3, 0)).toBe(0);
    expect(seatStep(0.62)).toBe(6);
    expect(seatStep(1)).toBe(10);
  });
});

describe('forecast words', () => {
  it('finds the fewest free seats and the full stretch of a day', () => {
    const busy = day('2026-12-11', [6, 6, 5, 4, 3, 2, 1, 0, 0, 6, 6, 6]);
    expect(dayFacts(busy, HOURS)).toEqual({ fewest: 0, full: { from: 14, to: 16 }, openHours: 10 });
    expect(dayLine(busy, HOURS)).toBe('Full 14:00-16:00');
    const calm = day('2026-12-14', flat(6));
    expect(dayFacts(calm, HOURS)).toEqual({ fewest: 6, full: null, openHours: 12 });
    expect(dayLine(calm, HOURS)).toBe('6 free at the busiest hour');
  });

  it('says closed days with their reason', () => {
    const closed = day('2026-12-24', [], 'Christmas closure');
    expect(dayFacts(closed, HOURS).fewest).toBeNull();
    expect(dayLine(closed, HOURS)).toBe('Closed: Christmas closure');
    expect(dayAria(closed, HOURS)).toBe('Thu 24: closed, Christmas closure.');
  });

  it('has a sentence for screen readers with every hour', () => {
    const text = dayAria(day('2026-12-14', flat(6)), HOURS);
    expect(text).toContain('07:00 6');
    expect(text).toContain('18:00 6');
  });

  it('picks the easiest day: most free at the busiest hour, then more open hours', () => {
    const forecast: Forecast = {
      seatCount: 10,
      hours: HOURS,
      days: [day('2026-12-14', flat(3)), day('2026-12-15', flat(5)), day('2026-12-16', [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 9]), day('2026-12-17', [], 'Closed')]
    };
    expect(bestDay(forecast)?.date).toBe('2026-12-15');
    expect(forecastHeadline(forecast)).toBe('Easiest day to find a seat: Tue 15, at least 5 seats free all day.');
  });

  it('copes with nothing ahead or only closed days', () => {
    expect(forecastHeadline({ seatCount: 10, hours: HOURS, days: [] })).toBe('No office days ahead.');
    expect(forecastHeadline({ seatCount: 10, hours: HOURS, days: [day('2026-12-24', [], 'Closed')] })).toBe('No office days ahead.');
  });

  it('says whether a date is this week or next', () => {
    expect(weekWord('2026-12-11', '2026-12-10')).toBe('This week');
    expect(weekWord('2026-12-14', '2026-12-10')).toBe('Next week');
    // a Sunday still belongs to the week that began on the Monday before
    expect(weekWord('2026-12-13', '2026-12-10')).toBe('This week');
  });
});

describe('history words', () => {
  it('states how much data stands behind the charts', () => {
    expect(basisText(history({ days: 0 }))).toBe('No finished office day yet.');
    expect(basisText(history({ days: 3 }))).toBe('Based on 3 office days since 3 Dec.');
    expect(basisText(history({ days: 1 }))).toBe('Based on 1 office day since 3 Dec.');
    expect(basisText(history({ days: 31, closedDays: 2 }))).toBe('Based on 31 office days, 2 closed days left out.');
  });

  it('names the busiest and quietest weekday only when they differ', () => {
    const h = history({ weekday: { samples: [1, 1, 1, 1, 1], avg: [], dayAvg: [4, 7.5, 5, 3, 6] } });
    expect(busiestWeekdays(h)).toEqual({ busy: 1, quiet: 3 });
    expect(busiestWeekdays(history({ weekday: { samples: [1, 1, 0, 0, 0], avg: [], dayAvg: [5, 5, null, null, null] } }))).toBeNull();
    expect(busiestWeekdays(history({ weekday: { samples: [1, 0, 0, 0, 0], avg: [], dayAvg: [5, null, null, null, null] } }))).toBeNull();
  });

  it('compares the newest solid week with the earlier ones', () => {
    const weeks = (uses: number[], days = 5) => uses.map((use, index) => ({ start: `2026-12-0${index + 1}`, days, use }));
    expect(trendHeadline(weeks([0.5]))).toBe('');
    expect(trendHeadline(weeks([0.5, 0.6]))).toBe('');
    expect(trendHeadline(weeks([0.5, 0.5, 0.52]))).toBe('The latest week was about the same as the weeks before.');
    expect(trendHeadline(weeks([0.4, 0.4, 0.6]))).toBe('The latest week was 20 points fuller than the weeks before.');
    expect(trendHeadline(weeks([0.6, 0.6, 0.45]))).toBe('The latest week was 15 points emptier than the weeks before.');
  });

  it('leaves a half-finished newest week out of the comparison', () => {
    const solid = [0.4, 0.4, 0.6].map((use, index) => ({ start: `2026-11-0${index + 1}`, days: 5, use }));
    const partial = { start: '2026-12-07', days: 2, use: 0.1 };
    expect(trendHeadline([...solid, partial])).toBe('The last full week was 20 points fuller than the weeks before.');
  });

  it('says nothing about weekdays before a working week of data', () => {
    expect(heatHeadline(history({ days: 4 }))).toBe('');
    expect(heatHeadline(history({ days: 8, weekday: { samples: [2, 2, 2, 1, 1], avg: [], dayAvg: [5, 7, 5, 4, 6] } }))).toBe(
      'Tuesday is busiest on average, Thursday the quietest.'
    );
    expect(heatHeadline(history({ days: 8 }))).toBe('Every weekday looks alike so far.');
  });

  it('lays the seats out in the two rows of the room', () => {
    const [top, bottom] = seatRows(history().seats);
    expect(top.map((entry) => entry.seat)).toEqual([1, 2, 3, 4, 5]);
    expect(bottom.map((entry) => entry.seat)).toEqual([6, 7, 8, 9, 10]);
  });

  it('compares only shared seats, since fixed seats are used by design', () => {
    const seats = history().seats.map((entry) => ({
      ...entry,
      fixed: entry.seat === 1,
      use: entry.seat === 1 ? 1 : entry.seat === 7 ? 0.8 : entry.seat === 9 ? 0.1 : 0.4
    }));
    expect(sharedSeatSpread(seats)).toEqual({ most: 7, least: 9 });
    expect(sharedSeatSpread(history().seats)).toBeNull();
  });
});

describe('totals text', () => {
  it('says away hours with the share and the part others used', () => {
    expect(awayText({ hours: 0, reused: 0, ownerHours: 100 }).big).toBe('0 h');
    const text = awayText({ hours: 40, reused: 10, ownerHours: 160 });
    expect(text.big).toBe('40 h');
    expect(text.line).toContain('25%');
    expect(text.line).toContain('10 h of it (25%)');
    expect(awayText({ hours: 8, reused: 0, ownerHours: 160 }).line).toContain('Nobody booked those seats.');
  });

  it('says guests and closed days', () => {
    expect(guestText({ bookings: 0, hours: 0 }).line).toBe('No guest seats booked in this period.');
    expect(guestText({ bookings: 1, hours: 3 }).line).toBe('1 guest booking, 3 seat-hours in total.');
    expect(closedText(0).big).toBe('0');
    expect(closedText(2).line).toContain('2 weekdays closed');
  });
});

describe('shareBars', () => {
  it('scales to the ceiling, keeps a stub for zero and marks the last bar', () => {
    const bars = shareBars([0, 0.5, 1], 100, 40, 10);
    expect(bars).toHaveLength(3);
    expect(bars[0].height).toBe(2);
    expect(bars[1].height).toBe(20);
    expect(bars[2].height).toBe(40);
    expect(bars[2].last).toBe(true);
    expect(bars[0].last).toBe(false);
    expect(bars[0].width).toBeCloseTo(26.7, 1);
    expect(bars[1].y + bars[1].height).toBe(40);
  });

  it('does not stretch a quiet room to full height when the ceiling is 1', () => {
    expect(shareBars([0.25], 10, 40)[0].height).toBe(10);
  });

  it('handles no values', () => {
    expect(shareBars([], 100, 40)).toEqual([]);
  });
});
