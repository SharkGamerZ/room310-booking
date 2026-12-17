import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BASE_LOOK } from '../characters/fixtures/looks';
import { renderHash } from '../characters/hash';
import type { Look } from '../characters/types';
// @ts-expect-error plain .mjs next to the art build
import { deriveGeometry, renderGeometryFile } from '../../../scripts/tv-pi/bake-geometry.mjs';
import { BAKE_GEOMETRY, BAKE_HASH_PATTERN, BAKE_SEATS, BAKE_VERSION, bakeHash, expectedSize } from './geometry';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const base = (): Look => clone(BASE_LOOK) as unknown as Look;

describe('bakeHash', () => {
  it('is 14 hex digits and does not change between calls or between key orders', () => {
    const look = base();
    expect(bakeHash(look)).toMatch(BAKE_HASH_PATTERN);
    expect(bakeHash(look)).toBe(bakeHash(clone(look)));
    const shuffled = Object.fromEntries(Object.entries(look).reverse()) as unknown as Look;
    expect(bakeHash(shuffled)).toBe(bakeHash(look));
  });

  it('is pinned: a change here would make every stored sprite stale', () => {
    // If this fails on purpose (the look format or the bake changed), bump BAKE_VERSION and update the literal.
    expect(BAKE_VERSION).toBe(1);
    expect(bakeHash(base())).toBe('0bc16f70473f87');
  });

  it('ignores what does not change the drawn person: name, id, aliases', () => {
    const look = base();
    const other = { ...clone(look), id: 'someone-else', name: 'Someone Else', aliases: ['Else'] } as Look;
    expect(bakeHash(other)).toBe(bakeHash(look));
  });

  it('changes with a colour, a part, the body, a tattoo or the mug', () => {
    const look = base();
    const seen = new Set([bakeHash(look)]);
    const variants: Array<(l: Look) => void> = [
      (l) => (l.body.skin = '#112233'),
      (l) => (l.body.height = (l.body.height ?? 1.75) + 0.05),
      (l) => (l.wear.top = { id: 'crop' }),
      (l) => (l.wear.hair = { id: 'bob', colors: { main: '#e8e6de' } }),
      (l) => (l.wear.headband = { id: 'fun-cat-ears' }),
      (l) => (l.tattoos = [{ id: 'forearm-ink', side: 'right', color: '#552b4a' }] as unknown as Look['tattoos']),
      (l) => (l.mug = { color: '#00ff00' })
    ];
    for (const change of variants) {
      const next = clone(look);
      change(next);
      const hash = bakeHash(next);
      expect(seen.has(hash), change.toString()).toBe(false);
      seen.add(hash);
    }
  });

  it('depends on the render hash of the look and the bake version only', () => {
    const a = base();
    const b = clone(a);
    b.name = 'Renamed';
    expect(renderHash(a)).toBe(renderHash(b));
    expect(bakeHash(a)).toBe(bakeHash(b));
  });
});

describe('the baked geometry', () => {
  const layout = JSON.parse(readFileSync(new URL('../../../public/tv-pi/layout.json', import.meta.url), 'utf8'));

  it('is the one scripts/tv-pi/bake-geometry.mjs derives from public/tv-pi/layout.json', () => {
    // Stale after a new art build: run node scripts/tv-pi/bake-geometry.mjs.
    expect(deriveGeometry(layout)).toEqual(BAKE_GEOMETRY);
    expect(readFileSync(new URL('./geometry.data.ts', import.meta.url), 'utf8')).toBe(renderGeometryFile(deriveGeometry(layout)));
  });

  it('has a cell for each of the 10 seats inside the art picture, stacked without gaps or overlaps', () => {
    expect(BAKE_SEATS).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const [width, height] = BAKE_GEOMETRY.canvas;
    let y = 0;
    for (const seat of BAKE_SEATS) {
      const cell = BAKE_GEOMETRY.seats[String(seat)];
      expect(cell.at[0] + cell.rect[2]).toBeLessThanOrEqual(width);
      expect(cell.at[1] + cell.rect[3]).toBeLessThanOrEqual(height);
      expect(cell.rect[1]).toBe(y);
      expect(cell.rect[2]).toBeLessThanOrEqual(BAKE_GEOMETRY.seatAtlas[0]);
      y += cell.rect[3];
    }
    expect(BAKE_GEOMETRY.seatAtlas[1]).toBe(y);
  });

  it('holds every pre-rendered sprite of every person, with room to spare', () => {
    for (const person of Object.values(layout.people) as Array<{ seats: Record<string, { at: number[]; rect: number[] }> }>) {
      for (const [seat, sprite] of Object.entries(person.seats)) {
        const cell = BAKE_GEOMETRY.seats[seat];
        expect(sprite.at[0]).toBeGreaterThan(cell.at[0]);
        expect(sprite.at[1]).toBeGreaterThan(cell.at[1]);
        expect(sprite.at[0] + sprite.rect[2]).toBeLessThan(cell.at[0] + cell.rect[2]);
        expect(sprite.at[1] + sprite.rect[3]).toBeLessThan(cell.at[1] + cell.rect[3]);
      }
    }
  });

  it('holds every pre-rendered walker frame in one cell around the foot', () => {
    const { walk } = BAKE_GEOMETRY;
    const [ox, oy] = [walk.at[0] - walk.foot[0], walk.at[1] - walk.foot[1]];
    for (const walker of Object.values(layout.walkers) as Array<{ frames: Record<string, Record<string, { off: number[]; rect: number[] }>> }>) {
      for (const poses of Object.values(walker.frames)) {
        for (const frame of Object.values(poses)) {
          expect(frame.off[0]).toBeGreaterThan(ox);
          expect(frame.off[1]).toBeGreaterThan(oy);
          expect(frame.off[0] + frame.rect[2]).toBeLessThan(ox + walk.cell[0]);
          expect(frame.off[1] + frame.rect[3]).toBeLessThan(oy + walk.cell[1]);
        }
      }
    }
    expect(walk.atlas).toEqual([walk.cell[0] * walk.headings, walk.cell[1] * walk.poses.length]);
  });

  it('names the size every upload must have', () => {
    expect(expectedSize('seat')).toEqual(BAKE_GEOMETRY.seatAtlas);
    expect(expectedSize('walk')).toEqual(BAKE_GEOMETRY.walk.atlas);
  });
});
