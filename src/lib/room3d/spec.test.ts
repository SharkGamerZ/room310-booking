import { describe, expect, it } from 'vitest';
import { room, seats } from '../layout';
import { roomSpec, type Box, type WallSpec } from './spec';

const spec = roomSpec();

function wall(side: WallSpec['side']): WallSpec {
  const found = spec.walls.find((candidate) => candidate.side === side);
  expect(found, `missing ${side} wall`).toBeDefined();
  return found as WallSpec;
}

function insideRoomOrRecess(box: Box): boolean {
  const inRoom =
    box.x >= 0 &&
    box.y >= 0 &&
    box.x + box.w <= spec.width &&
    box.y + box.d <= spec.depth &&
    box.z >= 0 &&
    box.z + box.h <= spec.height;
  // The door recess is a 115 x 80 extension below the south wall.
  const inRecess =
    box.x >= 243 &&
    box.y >= spec.depth &&
    box.x + box.w <= 358 &&
    box.y + box.d <= spec.depth + 80 &&
    box.z >= 0 &&
    box.z + box.h <= spec.height;
  return inRoom || inRecess;
}

describe('room specification', () => {
  it('3D seat centres equal flat map seat centres', () => {
    for (const seat of seats) {
      const target = spec.seats.find((candidate) => candidate.number === seat.number);
      expect(target, `missing seat ${seat.number}`).toBeDefined();
      expect(target!.x).toBeCloseTo(seat.x + seat.width / 2);
      expect(target!.y).toBeCloseTo(seat.y + seat.height / 2 - room.y);
    }
  });

  it('every box is inside the room or the door recess', () => {
    for (const box of spec.boxes) {
      expect(insideRoomOrRecess(box), `${box.id} (${box.kind}) is outside the room`).toBe(true);
    }
  });

  it('no two floor boxes overlap in plan', () => {
    // Boxes standing on the floor: desks, the object column, the drawers
    // column, cupboards and the corner items. Chairs and items standing on
    // desks are deliberately not floor boxes.
    const floorKinds = new Set([
      'desk',
      'side-desk',
      'drawers',
      'fpga',
      'plumjuice',
      'cupboard',
      'coat-rack',
      'box'
    ]);
    const floorBoxes = spec.boxes.filter((box) => floorKinds.has(box.kind));
    for (let i = 0; i < floorBoxes.length; i += 1) {
      for (let j = i + 1; j < floorBoxes.length; j += 1) {
        const a = floorBoxes[i];
        const b = floorBoxes[j];
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
        expect(overlapX > 0 && overlapY > 0, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it('seats 1,2,4,5 face south; 6,7,9,10 face north; 3 faces south; 8 faces north', () => {
    for (const number of [1, 2, 3, 4, 5]) {
      expect(spec.seats.find((seat) => seat.number === number)!.facing).toBe('s');
    }
    for (const number of [6, 7, 8, 9, 10]) {
      expect(spec.seats.find((seat) => seat.number === number)!.facing).toBe('n');
    }

    const deskBySeat = Object.fromEntries(
      spec.seats.map((seat) => [seat.number, seat.desk])
    );
    expect(deskBySeat).toEqual({
      1: 'A',
      2: 'A',
      3: 'C',
      4: 'D',
      5: 'D',
      6: 'B',
      7: 'B',
      8: 'C',
      9: 'E',
      10: 'E'
    });
  });

  it('west wall is red; window on north wall 245-363 at 80-240; door on south wall 243-358', () => {
    expect(spec.walls).toHaveLength(4);
    expect(wall('w').colour).toBe('red');
    expect(wall('n').colour).toBe('white');
    expect(wall('e').colour).toBe('white');
    expect(wall('s').colour).toBe('white');
    expect(wall('n').openings).toContainEqual({
      kind: 'window',
      from: 245,
      to: 363,
      bottom: 80,
      top: 240
    });
    expect(wall('s').openings).toContainEqual({
      kind: 'door',
      from: 243,
      to: 358,
      bottom: 0,
      top: 205
    });
  });
});
