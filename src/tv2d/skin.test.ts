import { describe, expect, it } from 'vitest';
import { parseHex, recolorPixels } from './skin';

/** RGBA bytes of the given #rrggbb pixels (opaque), or null for a transparent one. */
function pixels(colors: Array<string | null>): Uint8ClampedArray {
  const data = new Uint8ClampedArray(colors.length * 4);
  colors.forEach((hex, i) => {
    const rgb = hex ? parseHex(hex)! : [0, 0, 0];
    data.set([rgb[0], rgb[1], rgb[2], hex ? 255 : 0], i * 4);
  });
  return data;
}

function read(data: Uint8ClampedArray): string[] {
  const out: string[] = [];
  for (let i = 0; i < data.length; i += 4) {
    out.push(data[i + 3] === 0 ? '-' : `#${[data[i], data[i + 1], data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  }
  return out;
}

const luminance = (hex: string): number => {
  const [r, g, b] = parseHex(hex)!;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('recolorPixels', () => {
  it('repaints the pixels of a colour and leaves the others alone', () => {
    const data = pixels(['#c98a5c', '#1f2c4c', '#14110f']);
    recolorPixels(data, [['#c98a5c', '#7a4a30']]);
    const out = read(data);
    expect(out[0]).toBe('#7a4a30');
    expect(out[1]).toBe('#1f2c4c');
    expect(out[2]).toBe('#14110f');
  });

  it('repaints the shades of a material with the same lightness steps', () => {
    // Hair in the art: a main colour, a lit step and a shadow step of one hue.
    const main = '#2e1d14';
    const lit = '#54352a';
    const shadow = '#1d130e';
    const data = pixels([main, lit, shadow]);
    recolorPixels(data, [[main, '#d9a521']]);
    const [m, l, s] = read(data);
    expect(m).toBe('#d9a521');
    // Same order of brightness as before, and still the new hue (yellowish: red above blue).
    expect(luminance(l)).toBeGreaterThan(luminance(m));
    expect(luminance(s)).toBeLessThan(luminance(m));
    for (const colour of [l, s]) {
      const [r, , b] = parseHex(colour)!;
      expect(r).toBeGreaterThan(b);
    }
  });

  it('never touches transparent pixels', () => {
    const data = pixels([null, '#c98a5c']);
    data.set([201, 138, 92, 0], 0);
    recolorPixels(data, [['#c98a5c', '#000000']]);
    expect([...data.slice(0, 4)]).toEqual([201, 138, 92, 0]);
    expect(read(data)[1]).toBe('#000000');
  });

  it('keeps a colour the pair says to keep, even when a changed pair is close to it', () => {
    // Jacket and trousers of the suit look share one navy: the pair that comes first claims it.
    const navy = '#1f2c4c';
    const data = pixels([navy]);
    recolorPixels(data, [
      [navy, navy],
      [navy, '#7a1f2b']
    ]);
    expect(read(data)[0]).toBe(navy);
  });

  it('keeps cream floor shadows out of a white shirt, with the shirt pair next to a cream pair', () => {
    const shirt = '#dcdbd3';
    const cream = '#d2c9a8';
    const data = pixels([shirt, cream]);
    recolorPixels(data, [[shirt, '#d04040']]);
    const [s, c] = read(data);
    expect(s).toBe('#d04040');
    expect(c).toBe(cream);
  });

  it('exact pairs repaint only that colour, before the shaded pairs', () => {
    // The iris of a dark-haired person is a dark brown a hair pair would also catch.
    const iris = '#1a1512';
    const hair = '#2e1d14';
    const brow = '#22170f';
    const data = pixels([iris, hair, brow]);
    recolorPixels(data, [
      [iris, '#2a5a9a', 1],
      [brow, brow, 1],
      [hair, '#d9a521']
    ]);
    expect(read(data)).toEqual(['#2a5a9a', '#d9a521', brow]);
  });

  it('never repaints the flat face colours (eye whites, teeth) even for a white shirt', () => {
    const data = pixels(['#fbfbf6', '#e9dfcc', '#f3f1ea']);
    recolorPixels(data, [['#f3f1ea', '#3050a0']]);
    const out = read(data);
    expect(out[0]).toBe('#fbfbf6');
    expect(out[1]).toBe('#e9dfcc');
    expect(out[2]).toBe('#3050a0');
  });

  it('does nothing without pairs or with pairs that change nothing', () => {
    const data = pixels(['#c98a5c', '#1f2c4c']);
    const before = [...data];
    recolorPixels(data, []);
    recolorPixels(data, [['#c98a5c', '#c98a5c']]);
    expect([...data]).toEqual(before);
  });

  it('ignores pairs that are not colours', () => {
    const data = pixels(['#c98a5c']);
    recolorPixels(data, [['red', '#000000'], ['#c98a5c', 'nope']]);
    expect(read(data)[0]).toBe('#c98a5c');
  });
});
