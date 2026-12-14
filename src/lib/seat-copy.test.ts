import { describe, expect, it } from 'vitest';
import { awayText, bookedText, cancelledText, daysPhrase, hoursPhrase, includedDays, movedText, repeatAllowed, sheetSummary, toggleSkipped } from './seat-copy';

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
