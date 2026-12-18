import { describe, expect, it } from 'vitest';
import { formatHour, seatStatus, type Booking, type Person, type RoomState } from '../../worker/rules';
import {
  FIRST_HOUR,
  NO_PICK,
  actionOf,
  baseForNew,
  bookAll,
  bookAllError,
  clampRange,
  defaultPick,
  dragNew,
  groupsOf,
  hitTest,
  keyExtend,
  keyRemove,
  largestSpan,
  makePick,
  mergeRanges,
  prunePick,
  moveCandidate,
  moveCursor,
  moveRange,
  otherSeatBookings,
  rangesText,
  removeRange,
  repeatCount,
  repeatPreview,
  resizeEdge,
  seatCells,
  slotsText,
  toggleHour,
  type Groups,
  type Sel
} from './booking';

const people: Person[] = [
  { id: 'lorenzo', name: 'Lorenzo', fixedSeat: 1 },
  { id: 'marco', name: 'Marco', fixedSeat: null },
  { id: 'matteo', name: 'Matteo', fixedSeat: null },
  { id: 'elia', name: 'Elia', fixedSeat: null }
];

const TODAY = '2026-12-07'; // Monday
const THU = '2026-12-10';
const DAYS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];

function booking(
  id: string,
  personId: string,
  date: string,
  seat: number,
  startHour: number,
  endHour: number,
  isGuest = false
): Booking {
  return { id, personId, date, seat, startHour, endHour, isGuest, guestName: isGuest ? 'Guest' : null };
}

const room = (bookings: Booking[] = [], away: RoomState['away'] = []): RoomState => ({ people, bookings, away });

/** 12 cells, 08..19: 'f' free group, '.' not pickable. */
const groups = (pattern: string): Groups =>
  pattern.split('').map((c) => (c === 'f' ? 'free' : c === '.' ? null : c === 'p' ? 'present' : c));

/** Hour `n` counted from the first hour of the day, so the tests follow the office hours. */
const H = (n: number): number => FIRST_HOUR + n;
const S = (a: number, b: number): Sel => ({ start: H(a), end: H(b) });

describe('range selection', () => {
  // cells 0 1 free, 2 3 taken, 4..9 free, 10 taken, 11 free
  const g = groups('ff..ffffff.f');

  it('a drag grows from the anchor and stops before the first taken hour', () => {
    expect(clampRange(g, H(4), H(9))).toEqual(S(4, 10));
    expect(clampRange(g, H(4), H(11))).toEqual(S(4, 10)); // blocked by cell 10
    expect(clampRange(g, H(9), H(4))).toEqual(S(4, 10));
    expect(clampRange(g, H(9), H(0))).toEqual(S(4, 10)); // blocked by cell 3
    expect(clampRange(g, H(0), H(11))).toEqual(S(0, 2));
  });

  it('cannot start on a taken hour', () => {
    expect(clampRange(g, H(2), H(4))).toBeNull();
    expect(dragNew(g, [], H(2), H(4))).toBeNull();
    expect(baseForNew(g, NO_PICK, H(2))).toBeNull();
  });

  it('your own booking is selected whole and never partly', () => {
    const withOwn: Groups = ['free', 'free', 'own:b1', 'own:b1', 'own:b1', null, 'free', 'free', 'free', 'free', 'free', 'free'];
    expect(dragNew(withOwn, [], H(3), H(3))?.ranges).toEqual([S(2, 5)]);
    expect(dragNew(withOwn, [], H(4), H(0))?.ranges).toEqual([S(2, 5)]);
    const own = makePick([S(2, 5)], H(2));
    expect(resizeEdge(withOwn, own.ranges, 0, 'end', H(9)).ranges).toEqual([S(2, 5)]);
    expect(moveRange(withOwn, own.ranges, 0, 2).ranges).toEqual([S(2, 5)]);
    expect(actionOf('own:b1')).toEqual({ kind: 'cancel', bookingId: 'b1' });
    // a new gesture on free hours replaces the booking instead of adding to it
    expect(baseForNew(withOwn, own, H(7))).toEqual([]);
  });

  it('All day picks the largest free span', () => {
    expect(largestSpan(g, 'free')).toEqual(S(4, 10));
    expect(largestSpan(groups('............'), 'free')).toBeNull();
    expect(largestSpan(groups('ffffffffffff'), 'free')).toEqual(S(0, 12));
    expect(largestSpan(groups('ff.ff.ff.fff'), 'free')).toEqual(S(9, 12));
  });
});

describe('several ranges', () => {
  const open = groups('ffffffffffff');
  const walls = groups('ffff..ffff.f'); // taken at cells 4 5 and 10

  it('a second range is added next to the first, sorted', () => {
    const first = dragNew(open, [], H(6), H(8))!;
    expect(first.ranges).toEqual([S(6, 9)]);
    const base = baseForNew(open, first, H(1))!;
    const second = dragNew(open, base, H(1), H(2))!;
    expect(second.ranges).toEqual([S(1, 3), S(6, 9)]);
    expect(second.active).toBe(0); // the one just drawn
  });

  it('adjacent ranges merge, and so do overlapping ones', () => {
    expect(mergeRanges([S(3, 5), S(5, 7)])).toEqual([S(3, 7)]);
    expect(mergeRanges([S(5, 9), S(1, 3), S(2, 6)])).toEqual([S(1, 9)]);
    expect(mergeRanges([S(1, 3), S(4, 6)])).toEqual([S(1, 3), S(4, 6)]);
    // a tap on the hour right after a range extends it instead of adding a second one
    const one = makePick([S(2, 4)], H(2));
    const next = dragNew(open, baseForNew(open, one, H(4))!, H(4), H(4))!;
    expect(next.ranges).toEqual([S(2, 5)]);
  });

  it('a new drag across an existing range swallows it, and dragging back gives it up again', () => {
    const base = [S(5, 7)];
    expect(dragNew(open, base, H(2), H(8))!.ranges).toEqual([S(2, 9)]);
    expect(dragNew(open, base, H(2), H(3))!.ranges).toEqual([S(2, 4), S(5, 7)]);
  });

  it('the first touch replaces the suggestion, later ones add', () => {
    const fresh = makePick([S(2, 9)], H(2), true);
    expect(baseForNew(open, fresh, H(10))).toEqual([]);
    expect(baseForNew(open, { ...fresh, fresh: false }, H(10))).toEqual([S(2, 9)]);
  });

  it('a new range stops before a taken hour', () => {
    expect(dragNew(walls, [], H(6), H(11))!.ranges).toEqual([S(6, 10)]);
    expect(dragNew(walls, [S(0, 2)], H(2), H(8))!.ranges).toEqual([S(0, 4)]);
    expect(dragNew(walls, [S(0, 2)], H(6), H(2))!.ranges).toEqual([S(0, 2), S(6, 7)]); // cell 5 is taken
  });

  it('removing a range keeps the others and moves the active one', () => {
    const pick = makePick([S(1, 3), S(6, 9)], H(6));
    expect(pick.active).toBe(1);
    const left = removeRange(pick, 1);
    expect(left.ranges).toEqual([S(1, 3)]);
    expect(left.active).toBe(0);
    expect(removeRange(left, 0)).toMatchObject({ ranges: [], active: -1 });
    expect(removeRange(pick, 5)).toBe(pick);
  });
});

describe('when the seat changes under the picks', () => {
  it('hours someone else booked are dropped from the ranges, the rest stays', () => {
    const pick = makePick([S(1, 3), S(5, 9)], H(5));
    const now = groups('ffffff..ffff'); // cells 6 and 7 are taken now
    const next = prunePick(now, pick);
    expect(next.ranges).toEqual([S(1, 3), S(5, 6), S(8, 9)]);
    expect(prunePick(groups('ffffffffffff'), pick)).toBe(pick);
  });

  it('a range that is entirely taken disappears; nothing left means no pick', () => {
    const pick = makePick([S(6, 8)], H(6));
    expect(prunePick(groups('ffffff..ffff'), pick)).toMatchObject({ ranges: [], active: -1 });
  });
});

describe('handles', () => {
  const open = groups('ffffffffffff');
  const walls = groups('ffff..ffff.f');

  it('the start handle moves the start only', () => {
    const ranges = [S(3, 7)];
    expect(resizeEdge(open, ranges, 0, 'start', H(1)).ranges).toEqual([S(1, 7)]);
    expect(resizeEdge(open, ranges, 0, 'start', H(5)).ranges).toEqual([S(5, 7)]);
  });

  it('the end handle moves the end only', () => {
    const ranges = [S(3, 7)];
    expect(resizeEdge(open, ranges, 0, 'end', H(10)).ranges).toEqual([S(3, 11)]);
    expect(resizeEdge(open, ranges, 0, 'end', H(4)).ranges).toEqual([S(3, 5)]);
  });

  it('an end cannot pass the other end: one hour stays', () => {
    const ranges = [S(3, 7)];
    expect(resizeEdge(open, ranges, 0, 'start', H(11)).ranges).toEqual([S(6, 7)]);
    expect(resizeEdge(open, ranges, 0, 'end', H(0)).ranges).toEqual([S(3, 4)]);
  });

  it('never crosses a taken hour', () => {
    expect(resizeEdge(walls, [S(6, 8)], 0, 'start', H(0)).ranges).toEqual([S(6, 8)]);
    expect(resizeEdge(walls, [S(6, 8)], 0, 'start', H(2)).ranges).toEqual([S(6, 8)]);
    expect(resizeEdge(walls, [S(6, 8)], 0, 'end', H(11)).ranges).toEqual([S(6, 10)]);
    expect(resizeEdge(walls, [S(0, 2)], 0, 'end', H(9)).ranges).toEqual([S(0, 4)]);
  });

  it('only the grabbed range changes; the other one stays', () => {
    const ranges = [S(1, 3), S(7, 9)];
    expect(resizeEdge(open, ranges, 1, 'start', H(5)).ranges).toEqual([S(1, 3), S(5, 9)]);
    expect(resizeEdge(open, ranges, 0, 'end', H(5)).ranges).toEqual([S(1, 6), S(7, 9)]);
  });

  it('dragging a handle onto the next range merges them; dragging back from the start splits them again', () => {
    const ranges = [S(1, 3), S(5, 7)];
    expect(resizeEdge(open, ranges, 0, 'end', H(4)).ranges).toEqual([S(1, 7)]);
    expect(resizeEdge(open, ranges, 0, 'end', H(2)).ranges).toEqual([S(1, 3), S(5, 7)]);
  });
});

describe('moving a range', () => {
  const walls = groups('ffffff.fffff');

  it('slides keeping its length', () => {
    expect(moveRange(walls, [S(1, 4)], 0, 2).ranges).toEqual([S(3, 6)]);
    expect(moveRange(walls, [S(1, 4)], 0, -1).ranges).toEqual([S(0, 3)]);
  });

  it('stops at the ends of the day and at taken hours', () => {
    expect(moveRange(walls, [S(1, 4)], 0, -5).ranges).toEqual([S(0, 3)]);
    expect(moveRange(walls, [S(1, 4)], 0, 5).ranges).toEqual([S(3, 6)]); // cell 6 is taken
    expect(moveRange(walls, [S(8, 11)], 0, 6).ranges).toEqual([S(9, 12)]);
  });

  it('cannot slide over another range, but merges when it touches', () => {
    expect(moveRange(walls, [S(0, 2), S(5, 6)], 0, 5).ranges).toEqual([S(3, 6)]); // stops touching: merged
    expect(moveRange(walls, [S(0, 2), S(4, 5)], 0, 1).ranges).toEqual([S(1, 3), S(4, 5)]);
    expect(moveRange(walls, [S(0, 2), S(4, 5)], 0, 3).ranges).toEqual([S(2, 5)]);
  });
});

describe('keyboard', () => {
  const walls = groups('ffff..ffff.f');

  it('arrows move the cursor over pickable hours and never change the picks', () => {
    expect(moveCursor(walls, H(3), 1)).toBe(H(6));
    expect(moveCursor(walls, H(6), -1)).toBe(H(3));
    expect(moveCursor(walls, H(11), 1)).toBe(H(11));
    expect(moveCursor(walls, H(0), -1)).toBe(H(0));
  });

  it('shift+arrows grow a range from the cursor and stop at taken hours', () => {
    let state = keyExtend(walls, NO_PICK, H(6), 1);
    expect(state.pick.ranges).toEqual([S(6, 8)]);
    expect(state.cursor).toBe(H(7));
    state = keyExtend(walls, state.pick, state.cursor, 1);
    state = keyExtend(walls, state.pick, state.cursor, 1);
    expect(state.pick.ranges).toEqual([S(6, 10)]);
    state = keyExtend(walls, state.pick, state.cursor, 1); // cell 10 is taken
    expect(state.pick.ranges).toEqual([S(6, 10)]);
    expect(state.cursor).toBe(H(9));
  });

  it('shift+arrow back shrinks, and the last hour stays', () => {
    let state = keyExtend(walls, makePick([S(6, 9)], H(8)), H(8), -1);
    expect(state.pick.ranges).toEqual([S(6, 8)]);
    expect(state.cursor).toBe(H(7));
    state = keyExtend(walls, state.pick, state.cursor, -1);
    expect(state.pick.ranges).toEqual([S(6, 7)]);
    state = keyExtend(walls, state.pick, state.cursor, -1); // at the start of a one-hour range the arrow grows the left end
    expect(state.pick.ranges).toEqual([S(6, 7)]); // cell 5 is taken: stays
  });

  it('shift+arrow on another hour starts a second range', () => {
    const state = keyExtend(walls, makePick([S(0, 2)], H(0)), H(7), 1);
    expect(state.pick.ranges).toEqual([S(0, 2), S(7, 9)]);
  });

  it('Space toggles an hour: add, extend by touching, split by removing a middle hour', () => {
    let pick = toggleHour(walls, NO_PICK, H(6));
    pick = toggleHour(walls, pick, H(8));
    expect(pick.ranges).toEqual([S(6, 7), S(8, 9)]);
    pick = toggleHour(walls, pick, H(7));
    expect(pick.ranges).toEqual([S(6, 9)]);
    pick = toggleHour(walls, pick, H(7));
    expect(pick.ranges).toEqual([S(6, 7), S(8, 9)]);
    pick = toggleHour(walls, pick, H(4)); // taken: nothing
    expect(pick.ranges).toEqual([S(6, 7), S(8, 9)]);
  });

  it('Delete removes the range under the cursor, else the active one', () => {
    const pick = makePick([S(1, 3), S(6, 9)], H(1));
    expect(keyRemove(pick, H(7)).ranges).toEqual([S(1, 3)]);
    expect(keyRemove(pick, H(10)).ranges).toEqual([S(6, 9)]); // active is the first
    expect(keyRemove(pick, null).ranges).toEqual([S(6, 9)]);
    expect(keyRemove(NO_PICK, H(3))).toBe(NO_PICK);
  });
});

describe('pointer hit test', () => {
  const width = 12 * 30; // 30 px per hour
  const at = (hour: number) => (hour - FIRST_HOUR) * 30;

  it('presses near an end grab that end, not a new range', () => {
    const ranges = [S(3, 6)];
    expect(hitTest(ranges, at(H(3)) + 4, width)).toEqual({ kind: 'handle', index: 0, edge: 'start', outside: false });
    expect(hitTest(ranges, at(H(3)) - 15, width)).toEqual({ kind: 'handle', index: 0, edge: 'start', outside: true });
    expect(hitTest(ranges, at(H(6)) - 4, width)).toEqual({ kind: 'handle', index: 0, edge: 'end', outside: false });
    expect(hitTest(ranges, at(H(6)) + 20, width)).toEqual({ kind: 'handle', index: 0, edge: 'end', outside: true });
  });

  it('the middle of a range moves it, an empty hour starts a new one', () => {
    const ranges = [S(3, 8)];
    expect(hitTest(ranges, at(H(5)) + 15, width)).toEqual({ kind: 'body', index: 0 });
    expect(hitTest(ranges, at(H(10)) + 15, width)).toEqual({ kind: 'hour', hour: H(10) });
    expect(hitTest(ranges, at(H(0)) + 3, width)).toEqual({ kind: 'hour', hour: H(0) });
  });

  it('with handles off (a booking of yours) everything is the body or an hour', () => {
    expect(hitTest([S(3, 6)], at(H(3)) + 4, width, false)).toEqual({ kind: 'body', index: 0 });
  });

  it('a one-hour range keeps a middle to grab', () => {
    const ranges = [S(5, 6)];
    expect(hitTest(ranges, at(H(5)) + 15, width)).toEqual({ kind: 'body', index: 0 });
  });

  it('between two ranges the nearer end wins', () => {
    const ranges = [S(1, 3), S(4, 6)];
    expect(hitTest(ranges, at(H(3)) + 5, width)).toMatchObject({ index: 0, edge: 'end' });
    expect(hitTest(ranges, at(H(4)) - 5, width)).toMatchObject({ index: 1, edge: 'start' });
  });
});

describe('labels', () => {
  it('two ranges are spelled out, more are counted', () => {
    expect(rangesText([S(1, 3)])).toBe(`${formatHour(H(1))}–${formatHour(H(3))}`);
    expect(rangesText([S(1, 3), S(7, 9)])).toContain(' + ');
    expect(rangesText([S(1, 3), S(5, 6), S(7, 9)])).toBe('3 slots · 5 h');
    expect(slotsText([S(1, 3), S(7, 9)])).toBe('2 slots · 4 h');
  });
});

describe('booking several ranges', () => {
  const items = [
    { date: THU, startHour: 9, endHour: 11 },
    { date: THU, startHour: 13, endHour: 15 },
    { date: THU, startHour: 16, endHour: 17 }
  ];

  it('books every item in order', async () => {
    const seen: number[] = [];
    const result = await bookAll(
      items,
      async (item) => {
        seen.push(item.startHour);
        return { id: `b${item.startHour}` };
      },
      async () => undefined
    );
    expect(result).toEqual({ ok: true, ids: ['b9', 'b13', 'b16'] });
    expect(seen).toEqual([9, 13, 16]);
  });

  it('on a refusal the earlier bookings are cancelled again, newest first', async () => {
    const cancelled: string[] = [];
    const result = await bookAll(
      items,
      async (item) => {
        if (item.startHour === 16) throw new Error('That seat is already booked at those hours.');
        return { id: `b${item.startHour}` };
      },
      async (id) => {
        cancelled.push(id);
      }
    );
    expect(result).toMatchObject({ ok: false, failed: items[2], reason: 'That seat is already booked at those hours.', rolledBack: 2, stuck: [] });
    expect(cancelled).toEqual(['b13', 'b9']);
    if (!result.ok) {
      expect(bookAllError(result, (item) => `${item.startHour}h`)).toBe('16h: That seat is already booked at those hours. Nothing was booked.');
    }
  });

  it('a first refusal needs no rollback, and a failed rollback is reported', async () => {
    const first = await bookAll(items, async () => { throw new Error('Nope.'); }, async () => undefined);
    expect(first).toMatchObject({ ok: false, rolledBack: 0, stuck: [] });
    const stuck = await bookAll(
      items,
      async (item) => {
        if (item.startHour === 13) throw new Error('Taken.');
        return { id: `b${item.startHour}` };
      },
      async () => {
        throw new Error('offline');
      }
    );
    expect(stuck).toMatchObject({ ok: false, rolledBack: 0, stuck: [items[0]] });
    if (!stuck.ok) expect(bookAllError(stuck, (item) => `${item.startHour}h`)).toContain('9h stayed booked');
  });
});

describe('cells from a seat status', () => {
  it('free, taken (with initial), yours, passed', () => {
    const state = room([booking('b1', 'matteo', THU, 6, 10, 13), booking('b2', 'marco', THU, 6, 14, 16)]);
    const status = seatStatus(state, 6, THU, 'marco');
    const cells = seatCells(status, people, 'marco', 7, true);
    expect(cells[0]).toMatchObject({ kind: 'free', group: 'free' });
    expect(cells[3]).toMatchObject({ kind: 'taken', group: null, initial: 'M' });
    expect(cells[7]).toMatchObject({ kind: 'mine', group: 'own:b2' });
    expect(cells[7].label).toContain('yours');
    const later = seatCells(status, people, 'marco', 11, true);
    expect(later[0]).toMatchObject({ kind: 'past', group: null });
    expect(later[3]).toMatchObject({ kind: 'taken' });
  });

  it('a read-only day has no pickable hour', () => {
    const status = seatStatus(room(), 6, THU, 'marco');
    const cells = seatCells(status, people, 'marco', 8, false);
    expect(groupsOf(cells).every((g) => g === null)).toBe(true);
    expect(cells.every((cell) => cell.kind === 'past')).toBe(true);
  });

  it('the owner sees present hours to release and released hours to take back', () => {
    const away = [13, 14, 15, 16, 17, 18, 19].map((hour) => ({ personId: 'lorenzo', date: THU, hour }));
    const state = room([booking('b1', 'elia', THU, 1, 16, 18)], away);
    const status = seatStatus(state, 1, THU, 'lorenzo');
    const cells = seatCells(status, people, 'lorenzo', 7, true);
    expect(cells[0]).toMatchObject({ kind: 'present', group: 'present' });
    expect(cells[6]).toMatchObject({ kind: 'released', group: 'released' });
    expect(cells[9]).toMatchObject({ kind: 'taken', group: null, initial: 'E' });
    // a range of released hours stops at the booked ones
    expect(clampRange(groupsOf(cells), 13, 19)).toEqual({ start: 13, end: 16 });
    // someone else sees those released hours as free to book
    const other = seatCells(seatStatus(state, 1, THU, 'marco'), people, 'marco', 7, true);
    expect(other[0]).toMatchObject({ kind: 'taken', initial: 'L', group: null });
    expect(other[6]).toMatchObject({ kind: 'free', group: 'free' });
  });

  it('default pick: own booking first, else the free run from the hour shown', () => {
    const state = room([booking('b1', 'matteo', THU, 6, 10, 12)]);
    const cells = seatCells(seatStatus(state, 6, THU, 'marco'), people, 'marco', 7, true);
    const g = groupsOf(cells);
    expect(defaultPick(g, 7, false).ranges[0]).toEqual({ start: 7, end: 10 });
    expect(defaultPick(g, 10, false).ranges[0]).toEqual({ start: 12, end: 19 }); // hour 10 is taken: next free run
    expect(defaultPick(g, 14, false).ranges[0]).toEqual({ start: 14, end: 19 });
    const mineState = room([booking('b9', 'marco', THU, 6, 9, 11)]);
    const mineCells = seatCells(seatStatus(mineState, 6, THU, 'marco'), people, 'marco', 7, true);
    expect(defaultPick(groupsOf(mineCells), 7, false).ranges[0]).toEqual({ start: 9, end: 11 });
  });

  it('default pick: the usual hours win when every one of them is free', () => {
    const state = room([booking('b1', 'matteo', THU, 6, 10, 12)]);
    const g = groupsOf(seatCells(seatStatus(state, 6, THU, 'marco'), people, 'marco', 8, true));
    // Seat 6 is taken 10-12: the usual 12-17 is free and is picked instead of 8-10.
    expect(defaultPick(g, 8, false, { start: 12, end: 17 }).ranges[0]).toEqual({ start: 12, end: 17 });
    // Usual hours that touch a taken hour are ignored.
    expect(defaultPick(g, 8, false, { start: 9, end: 11 }).ranges[0]).toEqual({ start: 8, end: 10 });
    // An owner's pick never follows the usual hours.
    expect(defaultPick(g, 8, true, { start: 12, end: 17 }).ranges[0]).not.toEqual({ start: 12, end: 17 });
  });
});

describe('second seat on the same day', () => {
  it('finds your bookings on another seat, not guests and not other days', () => {
    const state = room([
      booking('a', 'marco', THU, 3, 9, 13),
      booking('b', 'marco', THU, 5, 15, 17, true),
      booking('c', 'marco', '2026-12-11', 3, 9, 13),
      booking('d', 'matteo', THU, 4, 9, 13)
    ]);
    const others = otherSeatBookings(state, 'marco', THU, 7);
    expect(others.map((b) => b.id)).toEqual(['a']);
    expect(otherSeatBookings(state, 'marco', THU, 3)).toEqual([]);
    expect(moveCandidate(others, { start: 11, end: 14 })?.id).toBe('a');
    expect(moveCandidate(others, { start: 16, end: 18 })?.id).toBe('a');
    expect(moveCandidate([], { start: 8, end: 9 })).toBeNull();
  });
});

describe('repeat Mon-Fri preview', () => {
  it('books free days and says why the others are skipped', () => {
    const state = room([
      booking('t1', 'matteo', '2026-12-09', 7, 10, 14), // taken on Wednesday
      booking('s1', 'marco', '2026-12-10', 3, 9, 13) // Marco already has a seat on Thursday
    ]);
    const days = repeatPreview({
      state,
      days: DAYS,
      mode: 'book',
      personId: 'marco',
      seat: 7,
      sel: { start: 10, end: 14 },
      today: '2026-12-08',
      nowHour: 9,
      guest: false
    });
    expect(days.map((d) => d.ok)).toEqual([false, true, false, false, true]);
    expect(days[0]).toMatchObject({ code: 'past', why: 'past' });
    expect(days[2]).toMatchObject({ code: 'taken', why: 'taken' });
    expect(days[3]).toMatchObject({ code: 'already-seated', why: 'you have a seat' });
    expect(repeatCount(days)).toBe(2);
  });

  it("today's hours that have passed are skipped", () => {
    const days = repeatPreview({
      state: room(),
      days: DAYS,
      mode: 'book',
      personId: 'marco',
      seat: 7,
      sel: { start: 9, end: 12 },
      today: TODAY,
      nowHour: 11,
      guest: false
    });
    expect(days[0]).toMatchObject({ ok: false, why: 'past' });
    expect(repeatCount(days)).toBe(4);
  });

  it('away mode follows the away rules and needs a fixed seat', () => {
    const owner = repeatPreview({
      state: room(),
      days: DAYS,
      mode: 'away',
      personId: 'lorenzo',
      seat: 1,
      sel: { start: 13, end: 19 },
      today: '2026-12-09',
      nowHour: 7,
      guest: false
    });
    expect(owner.map((d) => d.ok)).toEqual([false, false, true, true, true]);
    const none = repeatPreview({
      state: room(),
      days: DAYS,
      mode: 'away',
      personId: 'marco',
      seat: 1,
      sel: { start: 13, end: 19 },
      today: TODAY,
      nowHour: 7,
      guest: false
    });
    expect(none.every((d) => !d.ok && d.code === 'no-fixed-seat')).toBe(true);
  });

  it('closed days are left out of an away week, so the line above the button never promises them', () => {
    const state: RoomState = {
      ...room(),
      closedDays: [
        { date: '2026-12-10', label: 'Christmas closure' },
        { date: '2026-12-11', label: 'Christmas' }
      ]
    };
    const days = repeatPreview({
      state,
      days: DAYS,
      mode: 'away',
      personId: 'lorenzo',
      seat: 1,
      sel: { start: 8, end: 19 },
      today: TODAY,
      nowHour: 7,
      guest: false
    });
    expect(days.map((d) => d.ok)).toEqual([true, true, true, false, false]);
    expect(days[3]).toMatchObject({ code: 'closed', why: 'closed' });
    expect(repeatCount(days)).toBe(3);
  });

  it('a fixed seat is skipped on days its owner is in', () => {
    const days = repeatPreview({
      state: room([], [{ personId: 'lorenzo', date: '2026-12-10', hour: 10 }]),
      days: DAYS,
      mode: 'book',
      personId: 'marco',
      seat: 1,
      sel: { start: 10, end: 11 },
      today: TODAY,
      nowHour: 0,
      guest: false
    });
    expect(days.map((d) => d.ok)).toEqual([false, false, false, true, false]);
    expect(days[0].code).toBe('fixed');
  });
});
