import { describe, expect, it } from 'vitest';
import { lookDiff, LOOK_DIFF_MAX_LINES } from './look-diff';

const base = {
  version: 1,
  id: 'matteo',
  name: 'Matteo',
  body: { height: 1.8, skin: '#c68642' },
  face: { eyes: 'round', mouth: 'smile' },
  wear: { head: { id: 'cap', colors: { main: '#112233' } }, top: { id: 'tee' } },
  tattoos: [{ id: 'star' }]
};

describe('lookDiff', () => {
  it('says nothing when nothing changed', () => {
    expect(lookDiff(JSON.stringify(base), structuredClone(base))).toEqual([]);
  });

  it('reads a swapped, added and removed worn part', () => {
    const next = structuredClone(base) as Record<string, any>;
    next.wear.head = { id: 'beanie' };
    delete next.wear.top;
    next.wear.neck = { id: 'scarf' };
    expect(lookDiff(JSON.stringify(base), next)).toEqual([
      'wear.head: cap > beanie',
      '+wear.neck: scarf',
      '-wear.top'
    ]);
  });

  it('shows a changed setting and a recolour with the path', () => {
    const next = structuredClone(base) as Record<string, any>;
    next.face.eyes = 'wide';
    next.wear.head.colors.main = '#445566';
    expect(lookDiff(JSON.stringify(base), next)).toEqual([
      'face.eyes: round > wide',
      'wear.head.colors.main: #112233 > #445566'
    ]);
  });

  it('counts a list instead of printing it', () => {
    const next = structuredClone(base) as Record<string, any>;
    next.tattoos.push({ id: 'moon' });
    expect(lookDiff(JSON.stringify(base), next)).toEqual(['tattoos: 1 > 2 items']);
  });

  it('ignores repo-only fields and caps the number and length of lines', () => {
    const next = structuredClone(base) as Record<string, any>;
    next.$schema = 'x';
    next.version = 2;
    for (let i = 0; i < 30; i += 1) next.face[`f${i}`] = 'v'.repeat(200);
    const lines = lookDiff(JSON.stringify(base), next);
    expect(lines).toHaveLength(LOOK_DIFF_MAX_LINES);
    expect(lines.at(-1)).toMatch(/^\+\d+ more$/);
    expect(lines.every((line) => line.length <= 70)).toBe(true);
    expect(lines.some((line) => line.includes('$schema') || line.includes('version'))).toBe(false);
  });

  it('marks a first save when there is nothing to compare with', () => {
    expect(lookDiff(null, base)).toEqual(['first saved look']);
  });
});

describe('lookDiff noise', () => {
  it('treats a missing field and an empty list as the same', () => {
    const next = structuredClone(base) as Record<string, any>;
    next.face.extras = [];
    next.mug = {};
    expect(lookDiff(JSON.stringify(base), next)).toEqual([]);
  });
});
