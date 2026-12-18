import { describe, expect, it } from 'vitest';
import { addDays } from '../worker/rules';
import { boardSummary, hashFor, historyRange, matchesQuery, parseHash, seatBoard } from '../src/lib/admin-nav';

describe('admin hash', () => {
  it('reads the section and what follows it', () => {
    expect(parseHash('#bookings')).toEqual({ section: 'bookings', arg: '' });
    expect(parseHash('#bookings/p-francesco')).toEqual({ section: 'bookings', arg: 'p-francesco' });
    expect(parseHash('#/people/looks')).toEqual({ section: 'people', arg: 'looks' });
  });

  it('falls back to Today for an empty or unknown hash', () => {
    expect(parseHash('')).toEqual({ section: 'today', arg: '' });
    expect(parseHash('#nonsense/1')).toEqual({ section: 'today', arg: '' });
    expect(parseHash('#', 'history')).toEqual({ section: 'history', arg: '' });
  });

  it('survives a broken escape', () => {
    expect(parseHash('#bookings/%E0%A4%A')).toEqual({ section: 'bookings', arg: '' });
  });

  it('round-trips', () => {
    expect(hashFor('history')).toBe('#history');
    expect(parseHash(hashFor('bookings', 'p a/b'))).toEqual({ section: 'bookings', arg: 'p a/b' });
  });
});

describe('seat board', () => {
  const people = [
    { id: 'p-lorenzo', name: 'Lorenzo', fixedSeat: 1 },
    { id: 'p-francesco', name: 'Francesco', fixedSeat: 4 },
    { id: 'p-vladimiro', name: 'Vladimiro', fixedSeat: 5 },
    { id: 'p-andrea', name: 'Andrea', fixedSeat: null }
  ];
  const day = '2026-12-18';
  const bookings = [
    { personId: 'p-andrea', name: 'Andrea', date: day, seat: 2, startHour: 9, endHour: 18, isGuest: false, guestName: null },
    { personId: 'p-andrea', name: 'Andrea', date: '2026-12-21', seat: 3, startHour: 9, endHour: 18, isGuest: false, guestName: null },
    { personId: 'p-andrea', name: 'Andrea', date: day, seat: 5, startHour: 13, endHour: 19, isGuest: true, guestName: 'Ana' }
  ];
  const releases = [
    { personId: 'p-vladimiro', date: day, startHour: 7, endHour: 19 },
    { personId: 'p-francesco', date: day, startHour: 7, endHour: 13 }
  ];
  const board = seatBoard(day, people, bookings, releases);

  it('has the ten seats in order', () => {
    expect(board.map((tile) => tile.seat)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('puts a fixed owner on the seat for the whole day', () => {
    expect(board[0]).toMatchObject({ seat: 1, state: 'taken', owner: { id: 'p-lorenzo' } });
    expect(board[0].holders).toEqual([expect.objectContaining({ kind: 'fixed', startHour: 7, endHour: 19 })]);
  });

  it('shows a booking only on its own day', () => {
    expect(board[1].holders).toHaveLength(1);
    expect(board[1].holders[0]).toMatchObject({ name: 'Andrea', kind: 'booking', startHour: 9, endHour: 18 });
    expect(board[2].state).toBe('free');
  });

  it('cuts the away hours out of a fixed seat', () => {
    expect(board[3].away).toEqual([{ startHour: 7, endHour: 13 }]);
    expect(board[3].holders).toEqual([expect.objectContaining({ kind: 'fixed', startHour: 13, endHour: 19 })]);
    expect(board[3].state).toBe('taken');
  });

  it('marks a seat freed all day as away, and a guest on a freed seat as taken', () => {
    expect(board[4].away).toEqual([{ startHour: 7, endHour: 19 }]);
    expect(board[4].holders).toEqual([expect.objectContaining({ kind: 'guest', guestName: 'Ana' })]);
    const empty = seatBoard(day, people, [], releases);
    expect(empty[4].state).toBe('away');
  });

  it('says it in a line', () => {
    expect(boardSummary(seatBoard(day, people, [], releases))).toBe('2 seats taken, 1 fixed seat freed, 7 free');
  });
});

describe('small helpers', () => {
  it('matches names without case or edge spaces', () => {
    expect(matchesQuery('Francesco', ' fran ')).toBe(true);
    expect(matchesQuery('Francesco', 'xyz')).toBe(false);
    expect(matchesQuery('Francesco', '')).toBe(true);
  });

  it('builds the quick ranges of the history', () => {
    expect(historyRange('all', '2026-12-18', addDays)).toEqual({ from: '', to: '' });
    expect(historyRange('today', '2026-12-18', addDays)).toEqual({ from: '2026-12-18', to: '2026-12-18' });
    expect(historyRange('week', '2026-12-18', addDays)).toEqual({ from: '2026-12-12', to: '2026-12-18' });
    expect(historyRange('month', '2026-12-18', addDays)).toEqual({ from: '2026-11-19', to: '2026-12-18' });
  });
});
