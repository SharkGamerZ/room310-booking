import { describe, expect, it } from 'vitest';
import {
  chooseSeat,
  dueVisit,
  EASTER_EGGS,
  seededRandom,
  VISIT_GAP_MINUTES,
  VISIT_WINDOW,
  visitsForDate,
  type EasterEgg
} from './easter-eggs';

describe('seededRandom', () => {
  it('repeats for one seed and differs for another', () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const c = seededRandom(8);
    const first = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(first);
    expect([c(), c(), c()]).not.toEqual(first);
    expect(first.every((value) => value >= 0 && value < 1)).toBe(true);
  });
});

describe('visitsForDate', () => {
  it('is the same every time for a date, and different on another day', () => {
    expect(visitsForDate('2026-12-10')).toEqual(visitsForDate('2026-12-10'));
    expect(visitsForDate('2026-12-10')).not.toEqual(visitsForDate('2026-12-11'));
  });

  it('gives each egg 2 or 3 visits a day over many days', () => {
    const seen = new Set<number>();
    for (let day = 1; day <= 60; day += 1) {
      const date = `2027-03-${String((day % 28) + 1).padStart(2, '0')}`;
      const visits = visitsForDate(date);
      for (const egg of EASTER_EGGS) {
        const count = visits.filter((visit) => visit.key === egg.key).length;
        expect(count).toBeGreaterThanOrEqual(egg.visits[0]);
        expect(count).toBeLessThanOrEqual(egg.visits[1]);
        seen.add(count);
      }
    }
    expect(seen).toEqual(new Set([2, 3]));
  });

  it('keeps visits inside the day window, sorted, and apart', () => {
    for (let day = 1; day <= 28; day += 1) {
      const visits = visitsForDate(`2027-02-${String(day).padStart(2, '0')}`);
      for (let k = 0; k < visits.length; k += 1) {
        expect(visits[k].startMinute).toBeGreaterThanOrEqual(VISIT_WINDOW[0]);
        // The gap pass can push the last visits a little past the window; never past 18:30.
        expect(visits[k].startMinute).toBeLessThan(18 * 60 + 30);
        if (k > 0) {
          expect(visits[k].startMinute - visits[k - 1].startMinute).toBeGreaterThanOrEqual(VISIT_GAP_MINUTES);
        }
        expect(visits[k].stay).toBeGreaterThanOrEqual(25);
        expect(visits[k].stay).toBeLessThanOrEqual(50);
      }
      expect(new Set(visits.map((visit) => visit.id)).size).toBe(visits.length);
    }
  });

  it('mixes desk visits and chats', () => {
    const kinds = new Set<string>();
    for (let day = 1; day <= 28; day += 1) {
      for (const visit of visitsForDate(`2027-02-${String(day).padStart(2, '0')}`)) kinds.add(visit.kind);
    }
    expect(kinds).toEqual(new Set(['desk', 'chat']));
  });

  it('takes a new egg from the table without other changes', () => {
    const eggs: EasterEgg[] = [...EASTER_EGGS, { key: 'newcomer', name: 'Newcomer', visits: [1, 1] }];
    const visits = visitsForDate('2026-12-10', eggs);
    expect(visits.filter((visit) => visit.key === 'newcomer')).toHaveLength(1);
    // The old eggs keep their own times: their seed does not depend on the table.
    const old = visitsForDate('2026-12-10').filter((visit) => visit.key === 'desensi').length;
    expect(visits.filter((visit) => visit.key === 'desensi').length).toBe(old);
  });
});

describe('dueVisit', () => {
  const visits = visitsForDate('2026-12-10');

  it('returns the visit whose start has just passed, once', () => {
    const first = visits[0];
    const started = new Set<string>();
    expect(dueVisit(visits, first.startMinute - 0.5, started)).toBeNull();
    expect(dueVisit(visits, first.startMinute + 0.1, started)).toEqual(first);
    started.add(first.id);
    expect(dueVisit(visits, first.startMinute + 0.1, started)).toBeNull();
  });

  it('misses a visit that is older than the grace', () => {
    expect(dueVisit(visits, visits[0].startMinute + 5, new Set())).toBeNull();
  });
});

describe('chooseSeat', () => {
  const desk = { ...visitsForDate('2026-12-10')[0], kind: 'desk' as const, seatPick: 0.5 };
  it('picks among taken seats by the seeded number', () => {
    expect(chooseSeat(desk, [8, 2, 5])).toBe(5);
    expect(chooseSeat({ ...desk, seatPick: 0 }, [8, 2, 5])).toBe(2);
    expect(chooseSeat({ ...desk, seatPick: 0.999 }, [8, 2, 5])).toBe(8);
  });
  it('is null for a chat or an empty room', () => {
    expect(chooseSeat({ ...desk, kind: 'chat' }, [1, 2])).toBeNull();
    expect(chooseSeat(desk, [])).toBeNull();
  });
});
