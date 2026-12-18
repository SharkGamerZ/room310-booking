import { describe, expect, it } from 'vitest';
import { presenceMarks } from './summary';
import type { Stretch } from './schedule';

const stretch = (name: string, seat: number): Stretch => ({ seat, name, sprite: 'guest', from: 9, to: 17 });

describe('presenceMarks', () => {
  const roster = [stretch('Marco', 1), stretch('Sara', 2)];

  it('marks booked people who are in and lists the others as also in', () => {
    const marks = presenceMarks(roster, [
      { name: 'Sara' },
      { name: 'Augustin' }
    ]);
    expect([...marks.inOffice]).toEqual(['Sara']);
    expect(marks.alsoIn).toEqual(['Augustin']);
  });

  it('is empty without presence data (older server, presence off)', () => {
    expect(presenceMarks(roster, undefined)).toEqual({ inOffice: new Set(), alsoIn: [] });
    expect(presenceMarks(roster, [])).toEqual({ inOffice: new Set(), alsoIn: [] });
  });
});
