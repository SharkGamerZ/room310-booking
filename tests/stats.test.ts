import { describe, expect, it } from 'vitest';
import { DAY_END_HOUR, DAY_START_HOUR } from '../worker/rules';
import {
  BADGES,
  BADGE_KEYS,
  LEVELS,
  badgeSummary,
  badgesFor,
  buildStats,
  OWNER_DAY_END,
  OWNER_DAY_START,
  closedFor,
  isClosedDay,
  levelFor,
  nextBadge,
  presenceByDate,
  streaks,
  type StatsBooking,
  type StatsInput
} from '../worker/stats';

const FIRST = DAY_START_HOUR;
const LAST = DAY_END_HOUR;

// 2026-12-10 is a Thursday; Tuesday 8 December is a public holiday.
const TODAY = '2026-12-10';

function book(date: string, seat = 3, startHour = FIRST + 1, endHour = FIRST + 5, extra: Partial<StatsBooking> = {}): StatsBooking {
  return { date, seat, startHour, endHour, isGuest: false, ...extra };
}

function input(bookings: StatsBooking[] = [], extra: Partial<StatsInput> = {}): StatsInput {
  return { today: TODAY, nowHour: 23, fixedSeat: null, since: '2026-01-01', bookings, releases: [], ...extra };
}

const badge = (data: StatsInput, key: string) => {
  const found = badgesFor(data, presenceByDate(data)).find((entry) => entry.key === key);
  if (!found) throw new Error(`no badge ${key}`);
  return found;
};

describe('closed days', () => {
  it('knows the fixed public holidays', () => {
    expect(isClosedDay('2026-12-08')).toBe(true);
    expect(isClosedDay('2026-12-25')).toBe(true);
    expect(isClosedDay('2027-01-01')).toBe(true);
    expect(isClosedDay('2026-12-09')).toBe(false);
  });

  it('includes Easter Monday from the holiday table', () => {
    expect(isClosedDay('2026-04-06')).toBe(true);
    expect(isClosedDay('2026-04-07')).toBe(false);
  });

  it('uses the dates of the closed_days table when the input has them', () => {
    const closed = closedFor({ closedDates: ['2026-12-09'] });
    expect(closed('2026-12-09')).toBe(true);
    // a hidden holiday (the admin opened the office on the 8th) is open again
    expect(closed('2026-12-08')).toBe(false);
  });
});

describe('presence', () => {
  it('counts only hours that are over', () => {
    const data = input([book('2026-12-10', 3, 9, 14)], { nowHour: 11 });
    expect(presenceByDate(data).get('2026-12-10')).toEqual([9, 10]);
  });

  it('ignores future days and guest bookings', () => {
    const data = input([book('2026-12-11'), book('2026-12-09', 3, 9, 11, { isGuest: true })]);
    expect(presenceByDate(data).size).toBe(0);
  });

  it('counts a fixed-seat owner in for the typical 8 h day, not the whole opening span', () => {
    const data = input([], {
      fixedSeat: 1,
      since: '2026-12-07',
      releases: [{ date: '2026-12-09', hour: OWNER_DAY_START }]
    });
    const presence = presenceByDate(data);
    expect([...presence.keys()]).toEqual(['2026-12-07', '2026-12-09', '2026-12-10']);
    expect(OWNER_DAY_END - OWNER_DAY_START).toBe(8);
    expect(presence.get('2026-12-07')).toHaveLength(8);
    expect(presence.get('2026-12-09')).toHaveLength(7);
  });

  it('gives an owner no more hours per week than someone who books a normal day every day', () => {
    const owner = buildStats(input([], { fixedSeat: 1, since: '2026-11-30', today: '2026-12-04' }));
    const regular = buildStats(
      input(
        ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((date) => book(date, 3, 9, 17)),
        { today: '2026-12-04' }
      )
    );
    expect(owner.totalHours).toBe(40);
    expect(owner.totalHours).toBe(regular.totalHours);
  });

  it('counts an owner only up to today, hour by hour', () => {
    const data = input([], { fixedSeat: 1, since: '2026-12-10', nowHour: 12 });
    expect(presenceByDate(data).get('2026-12-10')).toEqual([9, 10, 11]);
    expect(presenceByDate(input([], { fixedSeat: 1, since: '2026-12-11' })).size).toBe(0);
  });

  it('does not count an owner on an admin closure', () => {
    const data = input([], { fixedSeat: 1, since: '2026-12-09', closedDates: ['2026-12-09'] });
    expect([...presenceByDate(data).keys()]).toEqual(['2026-12-10']);
  });

  it('does not count an owner on a closed day or before they joined', () => {
    const data = input([], { fixedSeat: 1, since: '2026-12-09' });
    expect([...presenceByDate(data).keys()]).toEqual(['2026-12-09', '2026-12-10']);
  });

  it('adds the hours an owner booked elsewhere on a released day', () => {
    const releases = Array.from({ length: LAST - FIRST }, (_, index) => ({ date: '2026-12-09', hour: FIRST + index }));
    const data = input([book('2026-12-09', 6, 10, 12)], { fixedSeat: 1, since: '2026-12-09', releases });
    expect(presenceByDate(data).get('2026-12-09')).toEqual([10, 11]);
  });
});

describe('streaks', () => {
  const set = (...dates: string[]) => new Set(dates);

  it('is zero with no history', () => {
    expect(streaks(set(), TODAY)).toEqual({ current: 0, best: 0 });
  });

  it('counts consecutive weekdays up to today', () => {
    expect(streaks(set('2026-12-09', '2026-12-10'), TODAY).current).toBe(2);
  });

  it('skips the weekend', () => {
    expect(streaks(set('2026-12-04', '2026-12-07'), '2026-12-07').current).toBe(2);
    expect(streaks(set('2026-12-03', '2026-12-04', '2026-12-07'), '2026-12-07')).toEqual({ current: 3, best: 3 });
  });

  it('skips a closed day without breaking the run', () => {
    // Mon 7, (Tue 8 closed), Wed 9, Thu 10
    expect(streaks(set('2026-12-07', '2026-12-09', '2026-12-10'), TODAY)).toEqual({ current: 3, best: 3 });
  });

  it('breaks on a missed open day', () => {
    // Mon 7, Tue 8 closed, Wed 9 missed, Thu 10
    expect(streaks(set('2026-12-07', '2026-12-10'), TODAY)).toEqual({ current: 1, best: 1 });
  });

  it('does not break when today has not happened yet', () => {
    expect(streaks(set('2026-12-09'), TODAY)).toEqual({ current: 1, best: 1 });
  });

  it('is zero when yesterday was missed and today is empty', () => {
    expect(streaks(set('2026-12-07'), TODAY).current).toBe(0);
  });

  it('keeps the best run separate from the current one', () => {
    const days = set('2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-12-10');
    expect(streaks(days, TODAY)).toEqual({ current: 1, best: 4 });
  });

  it('skips an admin closure without breaking the run', () => {
    // Mon 7, Tue 8 (holiday), Wed 9 closed by the admin, Thu 10
    const closed = closedFor({ closedDates: ['2026-12-08', '2026-12-09'] });
    expect(streaks(set('2026-12-07', '2026-12-10'), TODAY, closed)).toEqual({ current: 2, best: 2 });
  });

  it('counts a booking on a closed day', () => {
    expect(streaks(set('2026-12-08', '2026-12-09', '2026-12-10'), TODAY).current).toBe(3);
  });
});

describe('levels', () => {
  it('starts at Newcomer with progress towards the second level', () => {
    expect(levelFor(0)).toMatchObject({ level: 1, name: 'Newcomer', from: 0, to: 20, pct: 0, hoursToNext: 20 });
    expect(levelFor(10)).toMatchObject({ level: 1, pct: 50, hoursToNext: 10 });
  });

  it('moves up exactly on the threshold', () => {
    for (let index = 1; index < LEVELS.length; index += 1) {
      expect(levelFor(LEVELS[index].min - 1).level).toBe(index);
      expect(levelFor(LEVELS[index].min)).toMatchObject({
        level: index + 1,
        name: LEVELS[index].name,
        pct: index === LEVELS.length - 1 ? 100 : 0
      });
    }
  });

  it('measures progress inside the current level', () => {
    expect(levelFor(40)).toMatchObject({ level: 2, from: 20, to: 60, pct: 50, nextName: 'Resident' });
  });

  it('tops out with no next level', () => {
    expect(levelFor(1500)).toMatchObject({ level: 7, name: 'Legend', to: null, nextName: null, pct: 100, hoursToNext: null });
  });
});

describe('badges', () => {
  it('lists every badge once, in catalog order, with plain criteria', () => {
    const states = badgesFor(input(), new Map());
    expect(states.map((entry) => entry.key)).toEqual([...BADGE_KEYS]);
    expect(BADGES.map((entry) => entry.key)).toEqual([...BADGE_KEYS]);
    expect(states.every((entry) => entry.earnedOn === null)).toBe(true);
    expect(BADGES.every((entry) => entry.how.length > 8)).toBe(true);
  });

  it('first booking: earned the day it was made, future days included', () => {
    const data = input([book('2026-12-15', 3, 9, 11, { createdAt: '2026-12-09T08:00:00Z' })]);
    expect(badge(data, 'first_booking')).toMatchObject({ earnedOn: '2026-12-09' });
  });

  it('first booking: not for a guest-only history', () => {
    expect(badge(input([book('2026-12-09', 3, 9, 11, { isGuest: true })]), 'first_booking').earnedOn).toBeNull();
  });

  it('early bird needs the first office hour, and it must be over', () => {
    expect(badge(input([book('2026-12-09', 3, FIRST, FIRST + 3)]), 'early_bird').earnedOn).toBe('2026-12-09');
    expect(badge(input([book('2026-12-09', 3, FIRST + 1, FIRST + 3)]), 'early_bird').earnedOn).toBeNull();
    expect(badge(input([book('2026-12-10', 3, FIRST, FIRST + 3)], { nowHour: FIRST }), 'early_bird').earnedOn).toBeNull();
  });

  it('night owl needs the last office hour to be over', () => {
    const late = book('2026-12-09', 3, LAST - 3, LAST);
    expect(badge(input([late]), 'night_owl').earnedOn).toBe('2026-12-09');
    expect(badge(input([book('2026-12-09', 3, LAST - 3, LAST - 1)]), 'night_owl').earnedOn).toBeNull();
    expect(badge(input([book('2026-12-10', 3, LAST - 3, LAST)], { nowHour: LAST - 1 }), 'night_owl').earnedOn).toBeNull();
    expect(badge(input([book('2026-12-10', 3, LAST - 3, LAST)], { nowHour: LAST }), 'night_owl').earnedOn).toBe('2026-12-10');
  });

  it('full week: five days in one week, earned on the last one', () => {
    const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
    const full = badge(input(days.map((date) => book(date))), 'full_week');
    expect(full).toMatchObject({ earnedOn: '2026-12-04', have: 5, need: 5 });
    const four = badge(input(days.slice(0, 4).map((date) => book(date))), 'full_week');
    expect(four).toMatchObject({ earnedOn: null, have: 4, need: 5 });
  });

  it('full week: a holiday does not have to be attended', () => {
    // Week of 7 December: Tuesday is closed, so Mon, Wed, Thu, Fri is a full week.
    const data = input(['2026-12-07', '2026-12-09', '2026-12-10', '2026-12-11'].map((date) => book(date)), {
      today: '2026-12-12'
    });
    expect(badge(data, 'full_week')).toMatchObject({ earnedOn: '2026-12-11' });
  });

  it('full week: days from two different weeks do not add up', () => {
    const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-10', '2026-12-11'];
    expect(badge(input(days.map((date) => book(date)), { today: '2026-12-12' }), 'full_week').earnedOn).toBeNull();
  });

  it('full week for a fixed owner who never released a day', () => {
    const data = input([], { fixedSeat: 1, since: '2026-11-30', today: '2026-12-05' });
    expect(badge(data, 'full_week').earnedOn).toBe('2026-12-04');
  });

  it('regular: four weeks in a row, earned on the first day of the fourth', () => {
    const days = ['2026-11-16', '2026-11-24', '2026-12-02', '2026-12-09'];
    expect(badge(input(days.map((date) => book(date))), 'regular')).toMatchObject({ earnedOn: '2026-12-09', have: 4 });
  });

  it('regular: a missing week resets the run', () => {
    const days = ['2026-11-09', '2026-11-16', '2026-12-02', '2026-12-09'];
    expect(badge(input(days.map((date) => book(date))), 'regular')).toMatchObject({ earnedOn: null, have: 2 });
  });

  it('seat explorer: five different seats, earned with the fifth', () => {
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-09'];
    const seats = [1, 2, 2, 3, 4, 5];
    const data = input(dates.map((date, index) => book(date, seats[index])));
    expect(badge(data, 'seat_explorer')).toMatchObject({ earnedOn: '2026-12-09', have: 5, need: 5 });
    expect(badge(input(dates.slice(0, 5).map((date, index) => book(date, seats[index]))), 'seat_explorer')).toMatchObject({
      earnedOn: null,
      have: 4
    });
  });

  it('planner: made at least seven days before the booked day', () => {
    const made = (createdAt: string) => input([book('2026-12-17', 3, 9, 11, { createdAt })]);
    expect(badge(made('2026-12-10T09:00:00Z'), 'planner').earnedOn).toBe('2026-12-10');
    expect(badge(made('2026-12-11T09:00:00Z'), 'planner').earnedOn).toBeNull();
  });

  it('planner: needs the creation time, old rows do not count', () => {
    expect(badge(input([book('2026-12-17')]), 'planner').earnedOn).toBeNull();
  });

  it('team player: a guest booking, never a guest-less history', () => {
    const data = input([book('2026-12-11', 3, 9, 11, { isGuest: true, createdAt: '2026-12-10T10:00:00Z' })]);
    expect(badge(data, 'team_player').earnedOn).toBe('2026-12-10');
    expect(badge(input([book('2026-12-11')]), 'team_player').earnedOn).toBeNull();
  });

  it('century: earned on the day the hundredth hour is reached', () => {
    // 11 days of 10 hours: the 100th hour falls on the 10th day.
    const dates = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30'];
    const data = input(dates.map((date) => book(date, 3, FIRST, FIRST + 10)));
    expect(badge(data, 'century')).toMatchObject({ earnedOn: '2026-11-27', have: 100, need: 100 });
    expect(badge(input(dates.slice(0, 9).map((date) => book(date, 3, FIRST, FIRST + 10))), 'century')).toMatchObject({
      earnedOn: null,
      have: 90
    });
  });

  it('next badge hint is the locked badge with the most progress', () => {
    const dates = ['2026-12-01', '2026-12-03', '2026-12-07', '2026-12-09'];
    const data = input(dates.map((date, index) => book(date, index + 1)));
    const states = badgesFor(data, presenceByDate(data));
    expect(nextBadge(states)).toBe('seat_explorer');
  });

  it('next badge is null when everything is earned', () => {
    expect(nextBadge(BADGE_KEYS.map((key) => ({ key, earnedOn: '2026-12-01', have: 1, need: 1 })))).toBeNull();
  });

  it('with no progress at all the hint is the first locked badge', () => {
    expect(nextBadge(badgesFor(input(), new Map()))).toBe('first_booking');
  });
});

describe('buildStats', () => {
  it('is calm and empty for a brand new person', () => {
    const stats = buildStats(input());
    expect(stats).toMatchObject({
      totalHours: 0,
      totalDays: 0,
      week: { hours: 0, bookedAhead: 0, days: 0 },
      month: { hours: 0, days: 0 },
      streak: { current: 0, best: 0 },
      nextBadge: 'first_booking'
    });
    expect(stats.level).toMatchObject({ level: 1, name: 'Newcomer', hoursToNext: 20 });
    expect(stats.weeks).toHaveLength(8);
    expect(stats.weeks.every((week) => week.hours === 0)).toBe(true);
    expect(stats.patterns).toMatchObject({ days: 0, favouriteSeat: null, arrival: null, leave: null, favouriteWeekday: null });
    expect(badgeSummary(stats)).toEqual({ level: 1, levelName: 'Newcomer', badges: [] });
  });

  it('adds up this week, this month and the weekly bars', () => {
    const data = input(
      [book('2026-12-07', 3, 9, 13), book('2026-12-09', 3, 9, 12), book('2026-11-30', 3, 9, 11), book('2026-12-10', 3, 14, 17), book('2026-12-11', 3, 9, 11)],
      { nowHour: 15 }
    );
    const stats = buildStats(data);
    expect(stats.week).toEqual({ hours: 4 + 3 + 1, bookedAhead: 2 + 2, days: 3 });
    expect(stats.month).toEqual({ hours: 4 + 3 + 1, days: 3 });
    expect(stats.totalHours).toBe(4 + 3 + 1 + 2);
    expect(stats.weeks.map((week) => week.hours)).toEqual([0, 0, 0, 0, 0, 0, 2, 8]);
    expect(stats.weeks[7].start).toBe('2026-12-07');
    expect(stats.weeks[6].start).toBe('2026-11-30');
  });

  it('counts a fixed owner as in, and says so in hours, level and streak', () => {
    const stats = buildStats(input([], { fixedSeat: 1, since: '2026-12-07', releases: [{ date: '2026-12-09', hour: OWNER_DAY_START }] }));
    // Mon, Wed, Thu (Tuesday is a holiday); Wednesday lost one hour.
    expect(stats.totalDays).toBe(3);
    expect(stats.totalHours).toBe(3 * (OWNER_DAY_END - OWNER_DAY_START) - 1);
    expect(stats.streak.current).toBe(3);
    expect(stats.patterns.favouriteSeat).toBe(1);
  });

  it('works out the patterns: favourite seat, usual times, favourite weekday', () => {
    const data = input([
      book('2026-12-01', 4, 9, 17),
      book('2026-12-03', 4, 9, 18),
      book('2026-12-09', 4, 10, 17),
      book('2026-12-10', 6, 9, 17),
      book('2026-11-24', 6, 9, 17)
    ]);
    const { patterns } = buildStats(data);
    expect(patterns.days).toBe(5);
    expect(patterns.favouriteSeat).toBe(4);
    expect(patterns.seatDays).toBe(3);
    expect(patterns.arrival).toBe(9);
    expect(patterns.leave).toBe(17);
    expect(patterns.weekdayDays).toEqual([0, 2, 1, 2, 0]);
    expect(patterns.favouriteWeekday).toBe(1);
  });

  it('ties on the favourite seat go to the most recent one', () => {
    const data = input([book('2026-12-01', 4), book('2026-12-09', 6)]);
    expect(buildStats(data).patterns.favouriteSeat).toBe(6);
  });

  it('patterns only look at the last eight weeks', () => {
    const stats = buildStats(input([book('2026-09-01', 2), book('2026-12-09', 5)]));
    expect(stats.patterns.days).toBe(1);
    expect(stats.patterns.favouriteSeat).toBe(5);
    expect(stats.totalDays).toBe(2);
  });

  it('badge summary lists earned keys only', () => {
    const stats = buildStats(input([book('2026-12-09', 3, FIRST, FIRST + 4, { createdAt: '2026-12-08T10:00:00Z' })]));
    expect(badgeSummary(stats).badges).toEqual(['first_booking', 'early_bird']);
  });
});
