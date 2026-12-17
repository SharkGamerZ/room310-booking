import { describe, expect, it } from 'vitest';
import { cutCell, differenceMask, fillHoles, type Pixels } from './cut';

function picture(width: number, height: number, paint: (x: number, y: number) => [number, number, number] = () => [10, 20, 30]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = paint(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

describe('differenceMask', () => {
  it('marks the pixels where any colour channel differs', () => {
    const room = picture(4, 3);
    const frame = picture(4, 3, (x, y) => (x === 1 && y === 1 ? [10, 20, 31] : [10, 20, 30]));
    const mask = differenceMask(frame, room);
    expect([...mask].reduce((sum, v) => sum + v, 0)).toBe(1);
    expect(mask[1 * 4 + 1]).toBe(1);
  });

  it('refuses pictures of different sizes', () => {
    expect(() => differenceMask(picture(2, 2), picture(3, 2))).toThrow();
  });
});

describe('fillHoles', () => {
  const ring = (): Uint8Array => {
    // 5x5 with a 3x3 ring: the centre pixel is a hole.
    const mask = new Uint8Array(25);
    for (const [x, y] of [[1, 1], [2, 1], [3, 1], [1, 2], [3, 2], [1, 3], [2, 3], [3, 3]]) mask[y * 5 + x] = 1;
    return mask;
  };

  it('fills a hole no path reaches from the outside', () => {
    expect(fillHoles(ring(), 5, 5)[2 * 5 + 2]).toBe(1);
  });

  it('keeps a notch open to the outside', () => {
    const mask = ring();
    mask[1 * 5 + 2] = 0; // a gap in the top of the ring
    const filled = fillHoles(mask, 5, 5);
    expect(filled[1 * 5 + 2]).toBe(0);
    expect(filled[2 * 5 + 2]).toBe(0);
  });

  it('does nothing for an empty mask', () => {
    expect([...fillHoles(new Uint8Array(9), 3, 3)]).toEqual(new Array(9).fill(0));
  });
});

describe('cutCell', () => {
  it('copies what differs from the room into the cell, transparent elsewhere', () => {
    const room = picture(8, 8);
    const frame = picture(8, 8, (x, y) => (x >= 3 && x <= 4 && y >= 2 && y <= 3 ? [200, 100, 50] : [10, 20, 30]));
    const { rgba, inside, clipped } = cutCell(frame, room, { x: 2, y: 1, w: 4, h: 4 });
    expect(inside).toBe(4);
    expect(clipped).toBe(0);
    const at = (cx: number, cy: number) => [...rgba.slice((cy * 4 + cx) * 4, (cy * 4 + cx) * 4 + 4)];
    expect(at(1, 1)).toEqual([200, 100, 50, 255]);
    expect(at(0, 0)).toEqual([0, 0, 0, 0]);
  });

  it('counts what falls outside the cell instead of hiding it', () => {
    const room = picture(8, 8);
    const frame = picture(8, 8, (x, y) => (x >= 3 && x <= 6 && y === 3 ? [1, 2, 3] : [10, 20, 30]));
    const { inside, clipped } = cutCell(frame, room, { x: 2, y: 2, w: 3, h: 3 });
    expect(inside).toBe(2);
    expect(clipped).toBe(2);
  });

  it('fills a pixel of the person that happens to equal the room behind them', () => {
    const room = picture(7, 7);
    const frame = picture(7, 7, (x, y) => (x >= 2 && x <= 4 && y >= 2 && y <= 4 && !(x === 3 && y === 3) ? [90, 90, 90] : [10, 20, 30]));
    const { rgba, inside } = cutCell(frame, room, { x: 2, y: 2, w: 3, h: 3 });
    expect(inside).toBe(9);
    expect(rgba[(1 * 3 + 1) * 4 + 3]).toBe(255);
  });
});
