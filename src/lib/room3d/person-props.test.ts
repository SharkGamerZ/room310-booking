import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DESK_ANCHORS,
  DESK_TOP,
  koiFrameOffset,
  propPlacements,
  propTransform,
  type PropsManifest
} from './person-props';

const manifest = JSON.parse(
  readFileSync(new URL('../../../public/room3d/habbo/props/manifest.json', import.meta.url), 'utf8')
) as PropsManifest;

describe('person props', () => {
  it('ships the owner-listed items per person', () => {
    expect(Object.keys(manifest.people).sort()).toEqual(['andrea', 'chiara', 'marco', 'matteo']);
    expect(manifest.people.marco.map((entry) => entry.file).sort()).toEqual([
      'marco/desk.glb',
      'marco/nightstand.glb'
    ]);
    expect(manifest.koi?.material).toBe('detail-koi');
  });

  it('follows each person to the seat they are booked at', () => {
    const seats = new Map<number, string>([
      [2, 'andrea'],
      [8, 'chiara'],
      [6, 'matteo'],
      [1, 'lorenzo'],
      [9, 'guest']
    ]);
    const placed = propPlacements(seats, manifest);
    expect(placed.map((item) => `${item.seat}:${item.file}`)).toEqual([
      '2:andrea/kit.glb',
      '6:matteo/laptop.glb',
      '8:chiara/laptop.glb'
    ]);
    const moved = propPlacements(new Map([[10, 'andrea']]), manifest);
    expect(moved).toEqual([{ seat: 10, person: 'andrea', file: 'andrea/kit.glb', frame: 'seat' }]);
  });

  it('shows nothing for people who are not in the room', () => {
    expect(propPlacements(new Map(), manifest)).toEqual([]);
  });

  it("puts Marco's laptop on the pedestal only when he sits at seat 3", () => {
    const at3 = propPlacements(new Map([[3, 'marco']]), manifest).map((item) => item.file);
    expect(at3.sort()).toEqual(['marco/desk.glb', 'marco/nightstand.glb']);
    const at7 = propPlacements(new Map([[7, 'marco']]), manifest).map((item) => item.file);
    expect(at7).toEqual(['marco/desk.glb']);
    expect(propTransform({ seat: 3, frame: 'room' })).toEqual({ position: [0, 0, 0], rotationY: 0 });
  });

  it('turns the desk frame towards the desk for both rows of seats', () => {
    const north = propTransform({ seat: 2, frame: 'seat' });
    expect(north.position).toEqual([DESK_ANCHORS[2].x, DESK_TOP, DESK_ANCHORS[2].z]);
    expect(north.rotationY).toBeCloseTo(Math.PI);
    const south = propTransform({ seat: 8, frame: 'seat' });
    expect(south.position).toEqual([4.02, DESK_TOP, 2.8]);
    expect(south.rotationY).toBe(0);
    for (let seat = 1; seat <= 10; seat += 1) {
      expect(DESK_ANCHORS[seat].facing).toBe(seat <= 5 ? 'south' : 'north');
    }
  });

  it('steps the koi sheet through all eight frames and loops', () => {
    const sheet = { cols: 4, rows: 2, fps: 4 };
    expect(koiFrameOffset(0, sheet)).toEqual({ x: 0, y: 0 });
    expect(koiFrameOffset(0.25, sheet)).toEqual({ x: 0.25, y: 0 });
    expect(koiFrameOffset(1.0, sheet)).toEqual({ x: 0, y: 0.5 });
    expect(koiFrameOffset(1.75, sheet)).toEqual({ x: 0.75, y: 0.5 });
    expect(koiFrameOffset(2.0, sheet)).toEqual({ x: 0, y: 0 });
    expect(koiFrameOffset(Number.NaN, sheet)).toEqual({ x: 0, y: 0 });
  });
});
