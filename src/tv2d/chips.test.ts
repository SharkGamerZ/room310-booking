import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { placeChips, type ChipPerson } from './chips';
import { ART_BBOX, Layout, computeMetrics, type LayoutData } from './layout';
import { collides, contains, type Rect } from './rect';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const layout = Layout.load(JSON.parse(readFileSync(path.join(ROOT, 'public/tv-pi/layout.json'), 'utf8')) as LayoutData);

const FULL_ROSTER = [
  { seat: 1, name: 'Lorenzo', sprite: 'lorenzo' },
  { seat: 2, name: 'Chiara', sprite: 'chiara' },
  { seat: 3, name: 'Elia', sprite: 'elia' },
  { seat: 4, name: 'Francesco', sprite: 'ciz' },
  { seat: 5, name: 'Vladimiro', sprite: 'vladimiro' },
  { seat: 6, name: 'Matteo', sprite: 'matteo' },
  { seat: 7, name: 'Marco', sprite: 'marco' },
  { seat: 8, name: 'Taha', sprite: 'taha' },
  { seat: 9, name: 'Sara', sprite: 'guest' },
  { seat: 10, name: 'Saverio', sprite: 'saverio' }
];

/** A deliberate over-estimate of the bold label: a wider chip only makes the no-overlap rule stricter. */
function chipBox(name: string, u: number): { w: number; h: number } {
  const px = Math.max(8, Math.round(20 * u));
  return {
    w: Math.ceil(name.length * 0.62 * px) + 2 * Math.round(10 * u),
    h: Math.round(px * 1.13) + 2 * Math.round(3 * u)
  };
}

function peopleFor(size: [number, number], roster = FULL_ROSTER): { people: ChipPerson[]; bounds: Rect } {
  const m = computeMetrics(size[0], size[1], [layout.width, layout.height], ART_BBOX, layout.scale);
  const people = roster
    .map((entry) => {
      const sprite = layout.personSprite(entry.sprite, entry.seat);
      if (!sprite) throw new Error(`no sprite for ${entry.sprite} on ${entry.seat}`);
      const rect: Rect = {
        x: Math.round(m.artX + sprite.at[0] * m.k),
        y: Math.round(m.artY + sprite.at[1] * m.k),
        w: Math.max(1, Math.round(sprite.rect[2] * m.k)),
        h: Math.max(1, Math.round(sprite.rect[3] * m.k))
      };
      return { seat: entry.seat, rect, chip: chipBox(entry.name, m.u), depth: layout.seatDepth(entry.seat) };
    })
    .sort((a, b) => a.depth - b.depth)
    .map(({ seat, rect, chip }) => ({ seat, rect, chip }));
  return { people, bounds: { x: 0, y: 0, w: size[0], h: size[1] } };
}

function assertNoOverlap(size: [number, number], roster = FULL_ROSTER): void {
  const { people, bounds } = peopleFor(size, roster);
  const rects = placeChips(people, bounds, computeMetrics(size[0], size[1], [layout.width, layout.height], ART_BBOX, layout.scale).u);
  expect(rects).toHaveLength(people.length);
  rects.forEach((r, i) => {
    expect(contains(bounds, r), `chip ${people[i].seat} leaves the picture`).toBe(true);
    for (let j = i + 1; j < rects.length; j += 1) {
      expect(collides(r, rects[j]), `seat ${people[i].seat} overlaps seat ${people[j].seat} at ${size.join('x')}`).toBe(false);
    }
  });
}

describe('seated name chips', () => {
  it('never overlap when all ten seats are taken', () => {
    for (const size of [
      [1024, 768],
      [1280, 1024],
      [1920, 1080]
    ] as [number, number][]) {
      assertNoOverlap(size);
    }
  });

  it('never overlap for any group of neighbours', () => {
    const seats = FULL_ROSTER.map((entry) => entry.seat);
    for (const count of [6, 8, 9]) {
      let tried = 0;
      for (let mask = 1; mask < 1 << seats.length && tried < 30; mask += 1) {
        const chosen = seats.filter((_, i) => mask & (1 << i));
        if (chosen.length !== count) continue;
        tried += 1;
        assertNoOverlap([1280, 1024], FULL_ROSTER.filter((entry) => chosen.includes(entry.seat)));
      }
      expect(tried).toBeGreaterThan(0);
    }
  });
});
