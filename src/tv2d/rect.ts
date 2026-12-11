/** Integer rectangles, the same behaviour as the pygame.Rect calls of tv-pi/tvpi/render.py. */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rect(x: number, y: number, w: number, h: number): Rect {
  return { x, y, w, h };
}

export function right(r: Rect): number {
  return r.x + r.w;
}

export function bottom(r: Rect): number {
  return r.y + r.h;
}

export function center(r: Rect): [number, number] {
  return [r.x + Math.trunc(r.w / 2), r.y + Math.trunc(r.h / 2)];
}

export function centerX(r: Rect): number {
  return r.x + Math.trunc(r.w / 2);
}

export function centerY(r: Rect): number {
  return r.y + Math.trunc(r.h / 2);
}

export function isEmpty(r: Rect): boolean {
  return r.w <= 0 || r.h <= 0;
}

/** pygame.Rect.colliderect: edge contact is not an overlap. */
export function collides(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** pygame.Rect.clip: the shared area, maybe empty. */
export function clip(a: Rect, b: Rect): Rect {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** pygame.Rect.union. */
export function union(a: Rect, b: Rect): Rect {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** pygame.Rect.inflate: grow by `dw`/`dh` in total, half on each side (truncated like pygame). */
export function inflate(r: Rect, dw: number, dh: number): Rect {
  const dx = Math.trunc(dw / 2);
  const dy = Math.trunc(dh / 2);
  return { x: r.x - dx, y: r.y - dy, w: r.w + dw, h: r.h + dh };
}

export function move(r: Rect, dx: number, dy: number): Rect {
  return { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h };
}

/** pygame.Rect.clamp_ip: slide the rectangle inside `bounds` without resizing it. */
export function clampInside(r: Rect, bounds: Rect): Rect {
  const x = Math.min(Math.max(r.x, bounds.x), Math.max(bounds.x, bounds.x + bounds.w - r.w));
  const y = Math.min(Math.max(r.y, bounds.y), Math.max(bounds.y, bounds.y + bounds.h - r.h));
  return { x, y, w: r.w, h: r.h };
}

export function contains(bounds: Rect, r: Rect): boolean {
  return r.x >= bounds.x && r.y >= bounds.y && r.x + r.w <= bounds.x + bounds.w && r.y + r.h <= bounds.y + bounds.h;
}

/**
 * The same area as fewer rectangles: overlapping ones are joined (render.py `_merge`).
 * Sorted output keeps the dirty lists deterministic.
 */
export function mergeRects(rects: readonly Rect[]): Rect[] {
  const merged = rects.filter((r) => r.w > 0 && r.h > 0).map((r) => ({ ...r }));
  let again = true;
  while (again && merged.length > 1) {
    again = false;
    for (let i = 0; i < merged.length; i += 1) {
      const hit = merged.findIndex((other, j) => j > i && collides(merged[i], other));
      if (hit !== -1) {
        merged[i] = union(merged[i], merged[hit]);
        merged.splice(hit, 1);
        again = true;
        break;
      }
    }
  }
  return merged.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** pygame.Rect.collidelist: index of the first rectangle hit, or -1. */
export function collidesAny(r: Rect, others: readonly Rect[]): boolean {
  return others.some((other) => collides(r, other));
}
