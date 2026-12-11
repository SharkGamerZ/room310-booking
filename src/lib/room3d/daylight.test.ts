import { describe, expect, it } from 'vitest';
import {
  HOUR_SPEED,
  KEYFRAMES,
  WINDOW_PANES,
  clipToRect,
  deskRects,
  lightAt,
  litPolygons,
  mixColour,
  projectWindow
} from './daylight';

describe('lightAt', () => {
  it('is neutral at noon, so the default look is unchanged', () => {
    const noon = lightAt(12);
    expect(noon.tint).toEqual([1, 1, 1]);
    expect(noon.glow).toBe(0);
    expect(noon.sunStrength).toBe(1);
  });

  it('warms the afternoon and keeps the lamp-lit evening room warm, with a cool sky', () => {
    const golden = lightAt(16);
    expect(golden.tint[0]).toBeGreaterThan(golden.tint[2]);
    for (const hour of [18, 19, 20, 21]) {
      const evening = lightAt(hour);
      // Never a blue or lavender wash on the room.
      expect(evening.tint[0]).toBeGreaterThan(evening.tint[2]);
      expect(evening.tint[0]).toBeLessThan(0.9);
      // The window stays the cool part of the picture.
      const top = Number.parseInt(evening.sky[0].slice(1), 16);
      expect(top & 255).toBeGreaterThan((top >> 16) & 255);
    }
    const dusk = lightAt(19);
    expect(dusk.glow).toBeGreaterThan(0.9);
    expect(dusk.sunStrength).toBe(0);
  });

  it('moves the sun patch across the floor: lean goes from + to -', () => {
    expect(lightAt(8).sunLean).toBeGreaterThan(lightAt(12).sunLean);
    expect(lightAt(12).sunLean).toBeGreaterThan(lightAt(16).sunLean);
  });

  it('blends between keyframes and clamps outside them', () => {
    const half = lightAt(11);
    const a = lightAt(10);
    const b = lightAt(12);
    expect(half.sunAlt).toBeCloseTo((a.sunAlt + b.sunAlt) / 2, 6);
    expect(lightAt(-5)).toEqual(lightAt(7));
    expect(lightAt(99)).toEqual(lightAt(21));
    expect(lightAt(Number.NaN).hour).toBe(12);
  });

  it('has the slider hours as keyframes', () => {
    const hours = KEYFRAMES.map((frame) => frame.hour);
    for (const hour of [8, 10, 12, 14, 16, 17, 18, 19]) {
      expect(hours).toContain(hour);
    }
  });

  it('mixes hex colours', () => {
    expect(mixColour('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mixColour('#102030', '#102030', 0.7)).toBe('#102030');
  });
});

describe('clipToRect', () => {
  const square: [number, number][] = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4]
  ];

  it('keeps a polygon that is inside', () => {
    expect(clipToRect(square, -1, -1, 5, 5)).toHaveLength(4);
  });

  it('cuts a polygon that sticks out', () => {
    const clipped = clipToRect(square, 1, 1, 3, 3);
    const xs = clipped.map((p) => p[0]);
    const zs = clipped.map((p) => p[1]);
    expect(Math.min(...xs)).toBe(1);
    expect(Math.max(...xs)).toBe(3);
    expect(Math.min(...zs)).toBe(1);
    expect(Math.max(...zs)).toBe(3);
  });

  it('returns nothing for a disjoint polygon', () => {
    expect(clipToRect(square, 10, 10, 12, 12)).toEqual([]);
  });
});

describe('projectWindow', () => {
  const pane = WINDOW_PANES[0];

  it('puts the lit floor in the room, further in when the sun is lower', () => {
    const high = projectWindow(pane, 0, (45 * Math.PI) / 180, 0);
    const low = projectWindow(pane, 0, (20 * Math.PI) / 180, 0);
    expect(Math.min(...high.map((p) => p[1]))).toBeGreaterThan(0);
    expect(Math.max(...low.map((p) => p[1]))).toBeGreaterThan(
      Math.max(...high.map((p) => p[1]))
    );
  });

  it('leans sideways with the lean factor', () => {
    const straight = projectWindow(pane, 0, 0.5, 0);
    const leaning = projectWindow(pane, 0, 0.5, 1);
    expect(leaning[2][0]).toBeGreaterThan(straight[2][0]);
  });

  it('casts nothing when the sun is down or the plane is above the window', () => {
    expect(projectWindow(pane, 0, 0, 0)).toEqual([]);
    expect(projectWindow(pane, 3, 0.5, 0)).toEqual([]);
  });
});

describe('litPolygons', () => {
  const desks = deskRects();

  it('reads the five desks from the room spec', () => {
    expect(desks).toHaveLength(5);
  });

  it('lights the floor and some desk tops at noon', () => {
    const lit = litPolygons(WINDOW_PANES[0], (34 * Math.PI) / 180, 0, desks);
    expect(lit.some(([height]) => height === 0)).toBe(true);
    expect(lit.every(([, polygon]) => polygon.length >= 3)).toBe(true);
  });

  it('stays inside the room', () => {
    const lit = litPolygons(WINDOW_PANES[1], (15 * Math.PI) / 180, -0.75, desks);
    for (const [, polygon] of lit) {
      for (const [x, z] of polygon) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(6);
        expect(z).toBeGreaterThanOrEqual(0);
        expect(z).toBeLessThanOrEqual(3.8);
      }
    }
  });
});

describe('HOUR_SPEED', () => {
  it('crosses the whole day in about a second', () => {
    expect(12 / HOUR_SPEED).toBeLessThan(1);
  });
});
