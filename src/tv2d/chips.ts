/**
 * Seated name chips: dark label above the person, never two chips touching (render.py `_place` and
 * `_free_chip_spot`). Pixel rectangles, no canvas: the sizes come from the caller.
 */

import { clampInside, collides, inflate, move, type Rect } from './rect';

export interface ChipBox {
  w: number;
  h: number;
}

export interface ChipPerson {
  seat: number;
  /** The person's sprite rectangle on the screen. */
  rect: Rect;
  chip: ChipBox;
}

/**
 * `rect`, or the nearest spot beside it (above, below, left or right of a chip in the way) where no two
 * chips touch: seated names never cover each other. `gap` is in screen pixels.
 */
export function freeChipSpot(target: Rect, taken: readonly Rect[], bounds: Rect, gap = 2): Rect {
  const clashes = (r: Rect): boolean => taken.some((other) => collides(inflate(r, gap, gap), other));
  let rect = { ...target };
  if (!clashes(rect)) return rect;
  for (let round = 0; round < 4; round += 1) {
    const options: Rect[] = [];
    for (const other of taken) {
      const moves: ((candidate: Rect) => void)[] = [
        (c) => {
          c.y = other.y - gap - c.h;
        },
        (c) => {
          c.y = other.y + other.h + gap;
        },
        (c) => {
          c.x = other.x - gap - c.w;
        },
        (c) => {
          c.x = other.x + other.w + gap;
        }
      ];
      for (const apply of moves) {
        const candidate = { ...rect };
        apply(candidate);
        const clamped = clampInside(candidate, bounds);
        if (!clashes(clamped)) options.push(clamped);
      }
    }
    if (options.length > 0) {
      const distance = (r: Rect): number =>
        Math.abs(r.x + Math.trunc(r.w / 2) - (rect.x + Math.trunc(rect.w / 2))) +
        2 * Math.abs(r.y + Math.trunc(r.h / 2) - (rect.y + Math.trunc(rect.h / 2)));
      return options.reduce((best, r) => (distance(r) < distance(best) ? r : best));
    }
    rect = clampInside(move(rect, 0, -rect.h), bounds); // nothing free around: climb and look again
  }
  return rect;
}

/**
 * Put a chip on every person. `people` is already in draw order (depth); the returned rectangles are in
 * the same order. `u` is the display unit, used for the 6 u lift above the sprite.
 */
export function placeChips(
  people: readonly ChipPerson[],
  bounds: Rect,
  u: number,
  gap = 2
): Rect[] {
  const taken: Rect[] = [];
  const out: Rect[] = [];
  for (const person of people) {
    let rect: Rect = {
      x: person.rect.x + Math.trunc(person.rect.w / 2) - Math.trunc(person.chip.w / 2),
      y: person.rect.y + Math.round(6 * u) - person.chip.h,
      w: person.chip.w,
      h: person.chip.h
    };
    rect = clampInside(rect, bounds);
    rect = freeChipSpot(rect, taken, bounds, gap);
    taken.push(rect);
    out.push(rect);
  }
  return out;
}
