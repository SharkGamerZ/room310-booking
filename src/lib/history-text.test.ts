import { describe, expect, it } from 'vitest';
import { ACTION_GROUPS, describeEvent, expandActions, expandFilter, type HistoryEventInput } from './history-text';

function event(partial: Partial<HistoryEventInput> & { action: string }): HistoryEventInput {
  return {
    at: '2026-12-10T09:00:00.000Z',
    actor: null,
    personId: null,
    personName: null,
    seat: null,
    date: null,
    startHour: null,
    endHour: null,
    guest: null,
    bookingId: null,
    device: null,
    detail: null,
    ...partial
  };
}

describe('describeEvent', () => {
  it('reads bookings, guests, week bookings and cancels', () => {
    const base = { personName: 'Matteo', seat: 7, date: '2026-12-14', startHour: 12, endHour: 19 };
    expect(describeEvent(event({ ...base, action: 'book' }))).toBe('Matteo booked seat 7 on Mon 14 Dec, 12-19');
    expect(describeEvent(event({ ...base, action: 'book', guest: 'Anna' }))).toBe(
      'Matteo booked seat 7 for guest Anna on Mon 14 Dec, 12-19'
    );
    expect(describeEvent(event({ ...base, action: 'book', detail: { mode: 'week' } }))).toBe(
      'Matteo booked seat 7 on Mon 14 Dec, 12-19 (whole week)'
    );
    expect(describeEvent(event({ ...base, action: 'cancel', detail: { mode: 'cancel', before: {}, after: null } }))).toBe(
      'Matteo cancelled seat 7 on Mon 14 Dec, 12-19'
    );
    expect(
      describeEvent(event({ ...base, action: 'cancel', detail: { mode: 'cut', after: { endHour: 15 } } }))
    ).toBe('Matteo shortened seat 7 on Mon 14 Dec to 12-15 (was 12-19)');
  });

  it('reads a move with the old seat', () => {
    expect(
      describeEvent(
        event({
          action: 'move',
          personName: 'Matteo',
          seat: 7,
          date: '2026-12-14',
          startHour: 12,
          endHour: 19,
          detail: { before: { seat: 3 }, after: { seat: 7 } }
        })
      )
    ).toBe('Matteo moved from seat 3 to seat 7 on Mon 14 Dec, 12-19');
  });

  it('reads away hours as the owner wrote them down', () => {
    expect(
      describeEvent(event({ action: 'away', personName: 'Vladimiro', date: '2026-12-11', startHour: 7, endHour: 19 }))
    ).toBe('Vladimiro away Fri 11 Dec 7-19');
    expect(
      describeEvent(event({ action: 'undo_away', personName: 'Vladimiro', date: '2026-12-11', startHour: 7, endHour: 9 }))
    ).toBe('Vladimiro cancelled away Fri 11 Dec 7-9');
  });

  it('reads admin actions', () => {
    expect(describeEvent(event({ action: 'admin_demo_clear', actor: 'admin' }))).toBe('admin cleared demo data');
    expect(
      describeEvent(event({ action: 'admin_demo_clear', detail: { bookings: 34, awayHours: 120 } }))
    ).toBe('admin cleared demo data (34 bookings, 120 away hours)');
    expect(
      describeEvent(
        event({
          action: 'admin_rename',
          personName: 'Marco R',
          detail: { before: { name: 'Marco' }, after: { name: 'Marco R' } }
        })
      )
    ).toBe('admin renamed Marco to Marco R');
    expect(
      describeEvent(
        event({
          action: 'admin_merge',
          personName: 'Marco',
          detail: { from: { name: 'Marc' }, into: { name: 'Marco' }, movedBookings: 1, cancelledBookings: 2 }
        })
      )
    ).toBe('admin merged Marc into Marco (1 booking moved, 2 cancelled)');
    expect(describeEvent(event({ action: 'admin_closed_add', date: '2026-12-22', detail: { after: { label: 'Lab move' } } }))).toBe(
      'admin closed the office on Tue 22 Dec (Lab move)'
    );
  });

  it('reads colours by name and looks by what changed', () => {
    expect(
      describeEvent(event({ action: 'color', personName: 'Sara', detail: { before: { color: null }, after: { color: 2 } } }))
    ).toBe('Sara changed colour to lime');
    expect(
      describeEvent(event({ action: 'look_saved', personId: 'p1', personName: 'Sara', detail: { changed: ['hair', 'beard'] } }))
    ).toBe('Sara saved their character look (hair, beard)');
    expect(describeEvent(event({ action: 'look_reset', actor: 'admin', detail: { slug: 'matteo' } }))).toBe(
      'admin reset the look of matteo to the default'
    );
  });

  it('keeps old plain-text rows readable and never throws on an unknown action', () => {
    expect(
      describeEvent(
        event({ action: 'book', personName: 'Taha', seat: 10, date: '2026-12-07', startHour: 8, endHour: 19, detail: 'single day' })
      )
    ).toBe('Taha booked seat 10 on Mon 7 Dec, 8-19 (single day)');
    expect(describeEvent(event({ action: 'something_new', actor: 'admin', date: '2026-12-07' }))).toBe(
      'admin: something_new on Mon 7 Dec'
    );
    expect(describeEvent(event({ action: 'book' }))).toBe('Someone booked a seat on a day');
  });
});

describe('expandActions', () => {
  it('expands groups, keeps names and drops blanks', () => {
    expect(expandActions('bookings')).toEqual(['book', 'move', 'cancel', 'admin_cancel']);
    expect(expandActions('away, color,,')).toEqual(['away', 'color']);
    expect(expandActions('book,bookings')).toEqual(['book', 'move', 'cancel', 'admin_cancel']);
    expect(ACTION_GROUPS.map((group) => group.key)).toContain('looks');
  });
});

describe('namespaced kinds and the new events', () => {
  it('reads a wrong-code count and a lock in plain words', () => {
    expect(describeEvent(event({ action: 'auth.code_failed', personId: null, detail: { scope: 'join', failures: 1 } }))).toBe(
      'Wrong office code'
    );
    expect(
      describeEvent(event({ action: 'auth.code_failed', personId: null, detail: { scope: 'admin', failures: 10, locked: true } }))
    ).toBe('10 wrong admin codes in a row, that connection is locked for a few minutes');
    expect(
      describeEvent(event({ action: 'auth.code_failed', personId: null, detail: { scope: 'display', failures: 20, locked: true, everyone: true } }))
    ).toBe('Many wrong display codes from several places, new connections wait up to two minutes');
  });

  it('reads admin sign-in and sign-out', () => {
    expect(describeEvent(event({ action: 'auth.admin_login', personId: null }))).toBe('admin signed in');
    expect(describeEvent(event({ action: 'auth.admin_logout', personId: null }))).toBe('admin signed out');
  });

  it('shows the short look diff in the sentence, three lines at most', () => {
    expect(
      describeEvent(
        event({
          action: 'look_saved',
          personId: 'p1',
          actor: 'p1',
          personName: 'Matteo',
          detail: { slug: 'matteo', changed: ['wear'], diff: ['wear.head: cap > beanie', 'face.eyes: round > wide'] }
        })
      )
    ).toBe('Matteo saved their character look (wear.head: cap > beanie; face.eyes: round > wide)');
    expect(
      describeEvent(event({ action: 'look_saved', personId: 'p1', actor: 'p1', personName: 'Matteo', detail: { diff: ['a', 'b', 'c', 'd', 'e'] } }))
    ).toBe('Matteo saved their character look (a; b; c; +2 more)');
  });

  it('writes plugin events with the plugin text, or a generic line', () => {
    expect(describeEvent(event({ action: 'plugin.tea.brewed', personId: null, actor: 'system', detail: { text: 'Tea brewed' } }))).toBe(
      'Tea brewed'
    );
    expect(describeEvent(event({ action: 'plugin.tea.brewed', personName: 'Marco', detail: { cups: 2 } }))).toBe(
      'tea (Marco): brewed'
    );
  });

  it('expands kinds, namespaces and plugin prefixes', () => {
    expect(expandFilter('booking.create, plugin.*')).toEqual({ names: ['book'], prefixes: ['plugin.'] });
    expect(expandFilter('plugins').prefixes).toEqual(['plugin.']);
  });
});
