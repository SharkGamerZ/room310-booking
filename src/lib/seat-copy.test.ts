import { describe, expect, it } from 'vitest';
import {
  awayBannerText,
  awayDaysPhrase,
  awayText,
  awayUntilToday,
  bookedText,
  cancelledText,
  daysPhrase,
  hoursPhrase,
  includedDays,
  movedText,
  repeatAfterKindChange,
  repeatAllowed,
  sheetSummary,
  toggleSkipped,
  weekAwayLine,
  wholeDayBack
} from './seat-copy';

const ALL_DAY = [{ startHour: 8, endHour: 19 }];

describe('toasts use one format', () => {
  it('books one day', () => {
    expect(bookedText(7, ['2026-12-14'], ALL_DAY)).toBe('Seat 7 booked, Mon 14 Dec, 08:00 to 19:00.');
  });

  it('books several days and several slots in the same shape', () => {
    expect(
      bookedText(7, ['2026-12-14', '2026-12-15', '2026-12-16'], [
        { startHour: 8, endHour: 10 },
        { startHour: 14, endHour: 18 }
      ])
    ).toBe('Seat 7 booked, Mon 14, Tue 15 and Wed 16, 08:00 to 10:00 and 14:00 to 18:00.');
  });

  it('says guest when it is for a guest', () => {
    expect(bookedText(3, ['2026-12-14'], ALL_DAY, true)).toBe('Seat 3 booked for a guest, Mon 14 Dec, 08:00 to 19:00.');
  });

  it('moves and cancels with the seat, the day and the hours', () => {
    expect(movedText(2, '2026-12-15', ALL_DAY)).toBe('Moved to seat 2, Tue 15 Dec, 08:00 to 19:00.');
    expect(cancelledText(2, '2026-12-15', ALL_DAY)).toBe('Booking cancelled, seat 2, Tue 15 Dec, 08:00 to 19:00.');
  });

  it('uses "away" (never "released") and says the seat is open for others', () => {
    const text = awayText(4, ['2026-12-14'], ALL_DAY);
    expect(text).toBe('You are away, Mon 14 Dec, 08:00 to 19:00. Seat 4 is open for others.');
    expect(text).not.toMatch(/releas/i);
  });
});

describe('the line above the Book button', () => {
  const base = { seat: 7, date: '2026-12-14', days: null, slots: ALL_DAY, guest: false } as const;

  it('names the seat, the day and the hours', () => {
    expect(sheetSummary({ ...base, kind: 'book' })).toBe('You get seat 7: Mon 14 Dec, 08:00 to 19:00.');
  });

  it('follows the tapped days when "Every day this week" is on', () => {
    expect(sheetSummary({ ...base, kind: 'book', days: ['2026-12-14', '2026-12-16'] })).toBe(
      'You get seat 7: Mon 14 and Wed 16, 08:00 to 19:00.'
    );
  });

  it('asks for a day when none is left', () => {
    expect(sheetSummary({ ...base, kind: 'book', days: [] })).toBe('Tap at least one day to include it.');
  });

  it('talks about a guest, an owner away, taking the seat back and a cancel', () => {
    expect(sheetSummary({ ...base, kind: 'book', guest: true })).toContain('A guest gets seat 7');
    expect(sheetSummary({ ...base, kind: 'away', seat: 4 })).toBe(
      'You are away: Mon 14 Dec, 08:00 to 19:00. Seat 4 opens for others.'
    );
    expect(sheetSummary({ ...base, kind: 'back', seat: 4 })).toBe('You take seat 4 back: Mon 14 Dec, 08:00 to 19:00.');
    expect(sheetSummary({ ...base, kind: 'cancel' })).toBe(
      'Your booking will be cancelled: seat 7, Mon 14 Dec, 08:00 to 19:00.'
    );
  });
});

describe('phrases', () => {
  it('joins hours and days with "and"', () => {
    expect(hoursPhrase([{ startHour: 9, endHour: 10 }])).toBe('09:00 to 10:00');
    expect(daysPhrase(['2026-12-14'])).toBe('Mon 14 Dec');
  });
});

describe('Every day this week', () => {
  const preview = [
    { date: '2026-12-14', ok: true },
    { date: '2026-12-15', ok: true },
    { date: '2026-12-16', ok: false },
    { date: '2026-12-17', ok: true }
  ];

  it('is offered for booking and away, hidden when cancelling or coming back', () => {
    expect(repeatAllowed('book')).toBe(true);
    expect(repeatAllowed('away')).toBe(true);
    expect(repeatAllowed('cancel')).toBe(false);
    expect(repeatAllowed('back')).toBe(false);
    expect(repeatAllowed('none')).toBe(false);
  });

  it('uses every day the rules allow until the person taps one off', () => {
    expect(includedDays(preview, [])).toEqual(['2026-12-14', '2026-12-15', '2026-12-17']);
    expect(includedDays(preview, ['2026-12-15'])).toEqual(['2026-12-14', '2026-12-17']);
  });

  it('a tapped day chip switches off and on again', () => {
    const off = toggleSkipped([], '2026-12-15');
    expect(off).toEqual(['2026-12-15']);
    expect(toggleSkipped(off, '2026-12-15')).toEqual([]);
  });

  it('never includes a day the rules refuse, even if it is not tapped off', () => {
    expect(includedDays(preview, [])).not.toContain('2026-12-16');
  });
});

describe('going away defaults to one day', () => {
  it('turns "Every day this week" off whenever the sheet starts to go away', () => {
    // Francesco opened a booking sheet, switched the week on, then tapped his own seat: away starts as one day.
    expect(repeatAfterKindChange('book', 'away', true)).toBe(false);
    expect(repeatAfterKindChange('none', 'away', true)).toBe(false);
    expect(repeatAfterKindChange('back', 'away', true)).toBe(false);
  });

  it('keeps what the person chose while the sheet stays on away or on booking', () => {
    expect(repeatAfterKindChange('away', 'away', true)).toBe(true);
    expect(repeatAfterKindChange('book', 'book', true)).toBe(true);
    expect(repeatAfterKindChange('book', 'book', false)).toBe(false);
  });

  it('drops the week when the action cannot repeat', () => {
    expect(repeatAfterKindChange('away', 'back', true)).toBe(false);
    expect(repeatAfterKindChange('book', 'cancel', true)).toBe(false);
  });
});

describe('a week away is said in full before it is saved', () => {
  const week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];

  it('reads Monday to Friday as one span', () => {
    expect(awayDaysPhrase(week)).toBe('Mon 14 to Fri 18 Dec');
    expect(weekAwayLine(week, ALL_DAY)).toBe("You'll be away Mon 14 to Fri 18 Dec, 08:00 to 19:00.");
  });

  it('lists days that are not one after the other, with the month once', () => {
    expect(awayDaysPhrase(['2026-12-14', '2026-12-16', '2026-12-18'])).toBe('Mon 14, Wed 16 and Fri 18 Dec');
    expect(awayDaysPhrase(['2026-12-14', '2026-12-15'])).toBe('Mon 14 and Tue 15 Dec');
  });

  it('spells out both months when the week crosses one', () => {
    expect(awayDaysPhrase(['2026-12-31', '2027-01-01'])).toBe('Thu 31 Dec to Fri 1 Jan');
  });

  it('is the line above the button, and asks for a day when none is left', () => {
    expect(sheetSummary({ kind: 'away', seat: 4, date: '2026-12-14', days: week, slots: ALL_DAY, guest: false })).toBe(
      "You'll be away Mon 14 to Fri 18 Dec, 08:00 to 19:00."
    );
    expect(sheetSummary({ kind: 'away', seat: 4, date: '2026-12-14', days: [], slots: ALL_DAY, guest: false })).toBe(
      'Tap at least one day to include it.'
    );
    // one day keeps its own sentence
    expect(sheetSummary({ kind: 'away', seat: 4, date: '2026-12-14', days: null, slots: ALL_DAY, guest: false })).toBe(
      'You are away: Mon 14 Dec, 08:00 to 19:00. Seat 4 opens for others.'
    );
  });
});

describe('taking today back takes the whole day back', () => {
  const day = '2026-12-15';
  const wholeDayAway = [{ startHour: 8, endHour: 19 }];

  it('is offered when some of today away hours have already passed', () => {
    // 09:06 on the 15th: 8 to 9 is gone, 9 to 19 is ahead (the incident: only "from now on" was removed).
    expect(wholeDayBack({ date: day, today: day, nowHour: 9, awayRanges: wholeDayAway, selStart: 9 })).toEqual({ offer: true, pastHours: 1 });
    expect(wholeDayBack({ date: day, today: day, nowHour: 15, awayRanges: wholeDayAway, selStart: 15 })).toEqual({ offer: true, pastHours: 7 });
  });

  it('is not offered when nothing has passed, on another day, or for a later hand-picked slot', () => {
    expect(wholeDayBack({ date: day, today: day, nowHour: 8, awayRanges: wholeDayAway, selStart: 8 })).toEqual({ offer: false, pastHours: 0 });
    expect(wholeDayBack({ date: '2026-12-16', today: day, nowHour: 15, awayRanges: wholeDayAway, selStart: 8 })).toEqual({ offer: false, pastHours: 0 });
    expect(wholeDayBack({ date: day, today: day, nowHour: 10, awayRanges: wholeDayAway, selStart: 14 }).offer).toBe(false);
    expect(wholeDayBack({ date: day, today: day, nowHour: 10, awayRanges: wholeDayAway, selStart: null }).offer).toBe(false);
  });

  it('counts only the hours before now, over several slots', () => {
    const slots = [
      { startHour: 8, endHour: 10 },
      { startHour: 15, endHour: 19 }
    ];
    expect(wholeDayBack({ date: day, today: day, nowHour: 12, awayRanges: slots, selStart: 15 })).toEqual({ offer: true, pastHours: 2 });
  });
});

describe('the banner for an owner who is marked away today', () => {
  it('says until when, from the last away hour still ahead', () => {
    expect(awayUntilToday([{ startHour: 8, endHour: 19 }], 9)).toBe(19);
    expect(awayUntilToday([{ startHour: 8, endHour: 10 }, { startHour: 14, endHour: 17 }], 11)).toBe(17);
    expect(awayBannerText(19)).toBe("You're marked away today (until 19:00).");
  });

  it('is gone when the away hours are all in the past', () => {
    expect(awayUntilToday([{ startHour: 8, endHour: 10 }], 10)).toBeNull();
    expect(awayUntilToday([], 9)).toBeNull();
  });
});
