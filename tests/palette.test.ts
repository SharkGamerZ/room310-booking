import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Colour rules of the Sapienza palette, read straight from src/app.css (light and dark). */
const css = readFileSync(join(__dirname, '..', 'src', 'app.css'), 'utf8');

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no block ${selector}`);
  return css.slice(start, css.indexOf('\n}\n', start));
}

function tokens(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of text.matchAll(/--([\w-]+):\s*([^;]+);/g)) map.set(match[1], match[2].trim());
  return map;
}

const light = tokens(block(':root'));
const dark = new Map([...light, ...tokens(block(':root[data-theme="dark"]'))]);

function rgb(value: string): [number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (!hex) throw new Error(`not a plain colour: ${value}`);
  const n = parseInt(hex[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lin = (c: number): number => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (value: string): number => {
  const [r, g, b] = rgb(value).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** CIE L* (0..100) of a colour: steps of equal L* look equally far apart. */
const lstar = (value: string): number => {
  const y = luminance(value);
  return y <= 216 / 24389 ? (y * 24389) / 27 : 116 * Math.cbrt(y) - 16;
};

const themes: Array<[string, Map<string, string>]> = [
  ['light', light],
  ['dark', dark]
];

describe.each(themes)('%s theme', (_name, t) => {
  const get = (key: string): string => {
    const value = t.get(key);
    if (!value) throw new Error(`missing --${key}`);
    return value;
  };

  it('text on every surface is AA (4.5:1)', () => {
    for (const [fg, bg] of [
      ['ink', 'surface'], ['ink', 'page'], ['ink', 'surface-2'], ['muted', 'surface'], ['muted', 'page'], ['muted', 'surface-2'],
      ['on-accent', 'accent'], ['accent', 'surface'], ['accent-soft-ink', 'accent-soft'], ['danger', 'surface'], ['danger', 'danger-soft'],
      ['success', 'surface'], ['gold-ink', 'gold-soft'], ['toast-text', 'toast-bg'], ['toast-action', 'toast-bg']
    ]) {
      expect(contrast(get(fg), get(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('seat tiles are readable and their outlines are visible on the floor', () => {
    expect(contrast(get('s-free-ink'), get('s-free'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('s-free-num'), get('s-free'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('s-taken-ink'), get('s-taken'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('s-mine-ink'), get('s-mine'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('s-free-line'), get('m-floor'))).toBeGreaterThanOrEqual(3);
    expect(contrast(get('s-mine'), get('m-floor'))).toBeGreaterThanOrEqual(3);
  });

  it('free, taken and yours differ in brightness, not only in hue', () => {
    const free = luminance(get('s-free'));
    const taken = luminance(get('s-taken'));
    const mine = luminance(get('s-mine'));
    // each pair at least 1.4:1 apart in brightness, so greyscale and colour-blind eyes can tell them
    const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio(free, taken)).toBeGreaterThanOrEqual(1.4);
    expect(ratio(taken, mine)).toBeGreaterThanOrEqual(1.4);
    expect(ratio(free, mine)).toBeGreaterThanOrEqual(1.4);
  });

  /** A translucent white wash (rgba) laid over the floor, as the plan draws a free tile. */
  const washed = (wash: string): string => {
    const m = /^rgba\(255,\s*255,\s*255,\s*([\d.]+)\)$/.exec(wash);
    if (!m) throw new Error(`not a white wash: ${wash}`);
    const a = Number(m[1]);
    const floor = rgb(get('m-floor'));
    return `#${floor.map((c) => Math.round(c * (1 - a) + 255 * a).toString(16).padStart(2, '0')).join('')}`;
  };

  it('free tiles are quiet but readable: AA text on the wash, a visible thin line, clearly not a taken tile', () => {
    const free = washed(get('p-free-fill'));
    const away = washed(get('p-away-fill'));
    expect(contrast(get('p-free-num'), free), 'free number').toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('p-free-ink'), free), 'free label').toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('s-free-ink'), away), 'away label').toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('s-sub'), away), 'away sub text').toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('p-free-line'), get('m-floor')), 'free line').toBeGreaterThanOrEqual(3);
    expect(contrast(get('p-away-line'), get('m-floor')), 'away line').toBeGreaterThanOrEqual(3);
    // free is a wash close to the floor; taken is a solid, clearly different block
    expect(contrast(free, get('m-floor')), 'free wash vs floor').toBeLessThan(1.25);
    expect(contrast(get('s-taken'), get('m-floor')), 'taken vs floor').toBeGreaterThan(1.1);
  });

  it('person colours: a 3 px outline that reads on the taken tile, white or dark initials, and never red', () => {
    // 11 hues a member can pick, plus Magenta and Slate for the two visitors
    const slots = Array.from({ length: 13 }, (_, index) => get(`pc${index}`));
    expect(new Set(slots).size).toBe(13);
    const hue = (value: string): number => {
      const [r, g, b] = rgb(value).map((c) => c / 255);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      if (d === 0) return 0;
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (h * 60 + 360) % 360;
    };
    const apart = (a: number, b: number): number => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    for (const colour of slots) {
      expect(contrast(colour, get('s-taken')), `${colour} outline on the taken tile`).toBeGreaterThanOrEqual(3);
      expect(contrast(get('pc-ink'), colour), `${colour} initials`).toBeGreaterThanOrEqual(4.5);
      // "yours" is Sapienza red (pink in dark): no person colour sits within 45 degrees of it
      expect(apart(hue(colour), hue(get('s-mine'))), `${colour} vs yours`).toBeGreaterThanOrEqual(45);
    }
  });

  it('hours taken by someone else in the day strip are a neutral grey, never the brand colour', () => {
    const [r, g, b] = rgb(get('b-taken'));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(24);
    expect(contrast(get('b-taken-ink'), get('b-taken'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(get('b-past-ink'), get('b-past'))).toBeGreaterThanOrEqual(4.5);
    const [ar, ag, ab] = rgb(get('accent'));
    expect(Math.max(ar, ag, ab) - Math.min(ar, ag, ab)).toBeGreaterThan(60);
  });

  it('the heat ramp has 11 steps, each with AA text, and each step is clearly different from the next', () => {
    const steps = Array.from({ length: 11 }, (_, n) => get(`h${n}`));
    const inks = Array.from({ length: 11 }, (_, n) => get(`hk${n}`));
    steps.forEach((step, n) => expect(contrast(inks[n], step), `step ${n}`).toBeGreaterThanOrEqual(4.5));
    const marks = steps.map(lstar);
    const direction = Math.sign(marks[10] - marks[0]);
    for (let n = 1; n < 11; n += 1) {
      const delta = (marks[n] - marks[n - 1]) * direction;
      // a difference of one person must be visible: at least 5 L* steps, and no step much bigger than the others
      expect(delta, `step ${n - 1} to ${n}`).toBeGreaterThanOrEqual(5);
      expect(delta, `step ${n - 1} to ${n}`).toBeLessThanOrEqual(11);
    }
  });
});
