/**
 * The cut-out of the baker, a port of `cut` and `fill_holes` in scripts/tv-pi/pack_art.py: a sprite is what
 * differs between a picture with the person in it and the empty room it was drawn in, so it keeps the person,
 * their desk things and the furniture edges that hide them. A hole inside the sprite (a pixel of the person
 * that equals the room behind it) is filled. Pure functions on RGBA bytes; no DOM.
 */

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row by row. */
  data: Uint8ClampedArray | Uint8Array;
}

/** 1 where any colour channel of the two pictures differs. */
export function differenceMask(frame: Pixels, reference: Pixels): Uint8Array {
  if (frame.width !== reference.width || frame.height !== reference.height) throw new Error('pictures differ in size');
  const total = frame.width * frame.height;
  const mask = new Uint8Array(total);
  const a = frame.data;
  const b = reference.data;
  for (let i = 0, p = 0; i < total; i += 1, p += 4) {
    if (a[p] !== b[p] || a[p + 1] !== b[p + 1] || a[p + 2] !== b[p + 2]) mask[i] = 1;
  }
  return mask;
}

/**
 * Pixels of the mask's background that no path reaches from the border of its bounding box become part of the
 * mask. Works inside the bounding box only. Returns a new mask.
 */
export function fillHoles(mask: Uint8Array, width: number, height: number): Uint8Array {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!mask[y * width + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const out = mask.slice();
  if (x1 < 0) return out;
  // The box plus a one pixel frame, so the flood starts outside the person.
  const w = x1 - x0 + 3;
  const h = y1 - y0 + 3;
  const outside = new Uint8Array(w * h);
  const solid = (x: number, y: number): boolean => {
    const mx = x + x0 - 1;
    const my = y + y0 - 1;
    return mx >= x0 && mx <= x1 && my >= y0 && my <= y1 && mask[my * width + mx] === 1;
  };
  const stack = new Int32Array(w * h);
  let top = 0;
  stack[top++] = 0;
  outside[0] = 1;
  while (top > 0) {
    const cell = stack[--top];
    const x = cell % w;
    const y = (cell - x) / w;
    const around = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1]
    ];
    for (const [nx, ny] of around) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const index = ny * w + nx;
      if (outside[index] || solid(nx, ny)) continue;
      outside[index] = 1;
      stack[top++] = index;
    }
  }
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      out[y * width + x] = outside[(y - y0 + 1) * w + (x - x0 + 1)] ? 0 : 1;
    }
  }
  return out;
}

export interface CutResult {
  /** The cell, RGBA (w x h x 4): the frame where the sprite is, transparent elsewhere. */
  rgba: Uint8ClampedArray;
  /** Sprite pixels inside the cell. */
  inside: number;
  /** Sprite pixels that fall outside the cell and are lost (the cell margin was too small). */
  clipped: number;
}

/** The sprite of `frame` against `reference` (holes filled), copied into a cell of the art picture. */
export function cutCell(frame: Pixels, reference: Pixels, cell: { x: number; y: number; w: number; h: number }): CutResult {
  const mask = fillHoles(differenceMask(frame, reference), frame.width, frame.height);
  const rgba = new Uint8ClampedArray(cell.w * cell.h * 4);
  let inside = 0;
  let clipped = 0;
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      if (!mask[y * frame.width + x]) continue;
      const cx = x - cell.x;
      const cy = y - cell.y;
      if (cx < 0 || cy < 0 || cx >= cell.w || cy >= cell.h) {
        clipped += 1;
        continue;
      }
      const from = (y * frame.width + x) * 4;
      const to = (cy * cell.w + cx) * 4;
      rgba[to] = frame.data[from];
      rgba[to + 1] = frame.data[from + 1];
      rgba[to + 2] = frame.data[from + 2];
      rgba[to + 3] = 255;
      inside += 1;
    }
  }
  return { rgba, inside, clipped };
}
