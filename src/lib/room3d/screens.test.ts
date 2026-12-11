import { describe, expect, it } from 'vitest';
import {
  SCREEN_BY_PERSON,
  SCREEN_MS,
  drawScreen,
  lineLength,
  rng,
  screenKind,
  type ScreenKind,
  type Surface
} from './screens';
import { AVATAR_KEYS } from './avatar';

function recorder(width: number, height: number): {
  surface: Surface;
  rects: [number, number, number, number][];
} {
  const rects: [number, number, number, number][] = [];
  const surface: Surface = {
    fillStyle: '#000',
    fillRect(x, y, w, h) {
      rects.push([x, y, w, h]);
    }
  };
  void width;
  void height;
  return { surface, rects };
}

describe('screenKind', () => {
  it('gives every person a screen and unknown people a browser', () => {
    for (const key of AVATAR_KEYS) {
      expect(SCREEN_BY_PERSON[key]).toBeDefined();
    }
    expect(screenKind('nobody')).toBe('browser');
  });
});

describe('screen drawings', () => {
  const kinds: ScreenKind[] = ['code', 'terminal', 'slides', 'paper', 'plot', 'browser'];

  it.each(kinds)('%s draws something inside the canvas, every second', (kind) => {
    for (const t of [0, 1.5, 7.2, 100]) {
      const { surface, rects } = recorder(48, 20);
      drawScreen(kind, surface, 48, 20, t, 17);
      expect(rects.length).toBeGreaterThan(3);
      for (const [x, y, w, h] of rects) {
        expect(w).toBeGreaterThanOrEqual(0);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(x).toBeGreaterThanOrEqual(-0.0001);
        expect(y).toBeGreaterThanOrEqual(-0.0001);
        expect(x + w).toBeLessThanOrEqual(48.0001);
        expect(y + h).toBeLessThanOrEqual(20.0001);
      }
    }
  });

  it('moves: a code screen differs between two seconds', () => {
    const a = recorder(48, 20);
    const b = recorder(48, 20);
    drawScreen('code', a.surface, 48, 20, 0, 5);
    drawScreen('code', b.surface, 48, 20, 3, 5);
    expect(JSON.stringify(a.rects)).not.toBe(JSON.stringify(b.rects));
  });

  it('is deterministic for the same seed and time', () => {
    const a = recorder(48, 20);
    const b = recorder(48, 20);
    drawScreen('plot', a.surface, 48, 20, 4, 9);
    drawScreen('plot', b.surface, 48, 20, 4, 9);
    expect(a.rects).toEqual(b.rects);
  });

  it('redraws at 4 fps', () => {
    expect(SCREEN_MS).toBe(250);
  });
});

describe('helpers', () => {
  it('rng is repeatable', () => {
    const a = rng(1);
    const b = rng(1);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('lineLength stays within the width', () => {
    for (let row = 0; row < 40; row += 1) {
      const len = lineLength(3, row, 30);
      expect(len).toBeGreaterThanOrEqual(0);
      expect(len).toBeLessThanOrEqual(30);
    }
  });
});
