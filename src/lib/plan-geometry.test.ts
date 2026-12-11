import { describe, expect, it } from 'vitest';
import { PLAN_ROOM_W, planGeometry, planSeats, referenceFit, windowOpening, type PlanRect } from './plan-geometry';
import { sunPatch, sunState } from './sun';

function overlap(a: PlanRect, b: PlanRect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function inPolygon(x: number, y: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

describe('seat tiles', () => {
  for (const mode of ['wide', 'phone'] as const) {
    it(`${mode}: ten equal tiles, five per row, seats 3-5 and 8-10 at equal gaps`, () => {
      const seats = planGeometry[mode].seats;
      expect(seats).toHaveLength(10);
      expect(new Set(seats.map((s) => `${s.w}x${s.h}`)).size).toBe(1);
      for (const row of [seats.slice(2, 5), seats.slice(7, 10)]) {
        // Along the row: x on the wide plan, y on the rotated phone plan.
        const key = mode === 'wide' ? 'x' : 'y';
        const size = mode === 'wide' ? 'w' : 'h';
        const sorted = [...row].sort((a, b) => a[key] - b[key]);
        const gaps = sorted.slice(1).map((s, i) => s[key] - (sorted[i][key] + sorted[i][size]));
        expect(gaps.every((gap) => Math.abs(gap - gaps[0]) < 1e-6)).toBe(true);
        expect(gaps[0]).toBeGreaterThan(5);
      }
    });
  }

  it('numbers row by row: 1-5 on top, 6-10 on the bottom', () => {
    expect(planSeats.slice(0, 5).map((s) => s.n)).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(planSeats.slice(0, 5).map((s) => s.y)).size).toBe(1);
    expect(new Set(planSeats.slice(5).map((s) => s.y)).size).toBe(1);
    expect(planSeats[5].y).toBeGreaterThan(planSeats[0].y);
    expect(planSeats.every((s) => s.x >= 0 && s.x + s.w <= PLAN_ROOM_W)).toBe(true);
  });

  it('every tile sits over its desk and clears the room objects', () => {
    const g = planGeometry.wide;
    const [a, b, c, d, e] = g.desks;
    const onto = (seat: number, desk: PlanRect) => {
      const tile = g.seats[seat - 1];
      const shadow = { x: tile.x, y: desk.y, w: tile.w, h: desk.h };
      return overlap(shadow, desk) / (tile.w * desk.h);
    };
    for (const seat of [1, 2, 6, 7]) expect(onto(seat, seat < 6 ? a : b)).toBeGreaterThan(0.6);
    for (const seat of [3, 8]) expect(onto(seat, c)).toBeGreaterThan(0.75);
    for (const seat of [4, 5, 9, 10]) expect(onto(seat, seat < 6 ? d : e)).toBeGreaterThan(0.6);
    for (const tile of g.seats) {
      for (const obj of g.objects) expect(overlap(tile, obj)).toBe(0);
      for (const desk of g.desks) expect(overlap(tile, desk)).toBe(0);
    }
    for (let i = 0; i < g.objects.length; i += 1) {
      for (let j = i + 1; j < g.objects.length; j += 1) expect(overlap(g.objects[i], g.objects[j])).toBe(0);
      for (const desk of g.desks) expect(overlap(g.objects[i], desk)).toBe(0);
    }
  });

  it('phone: tiles are wider for names, still clear of desks and objects, and inside the room', () => {
    const g = planGeometry.phone;
    const wide = planGeometry.wide.seats[0];
    // wide tiles are 70 x 92 (rotated on the phone: 92 high becomes the width), the phone tile grew towards the wall
    expect(g.seats[0].w).toBeGreaterThan(wide.h);
    for (const tile of g.seats) {
      for (const obj of g.objects) expect(overlap(tile, obj)).toBe(0);
      for (const desk of g.desks) expect(overlap(tile, desk)).toBe(0);
      expect(tile.x).toBeGreaterThanOrEqual(0);
      expect(tile.x + tile.w).toBeLessThanOrEqual(380) /* the 3.8 m room depth is the phone plan width */;
    }
  });

  it('keeps the real 6.0 x 3.8 m room and fits the page boxes', () => {
    const vb = planGeometry.wide.viewBox;
    expect(PLAN_ROOM_W).toBe(600);
    expect(vb.w / vb.h).toBeGreaterThan(1.25);
    expect(referenceFit('wide')).toBeCloseTo(624 / vb.w, 6);
    // The phone plan still fits the 474 x 624 stage.
    const pv = planGeometry.phone.viewBox;
    expect(pv.w * referenceFit('phone')).toBeLessThanOrEqual(474 + 1e-6);
    expect(pv.h * referenceFit('phone')).toBeLessThanOrEqual(624 + 1e-6);
  });
});

describe('window and sun on the plan', () => {
  it('the window is at its real place and seat 3 sits at the middle of desk C', () => {
    expect((windowOpening.x0 + windowOpening.x1) / 2).toBe(304);
    const seat3 = planSeats[2];
    const c = planGeometry.wide.desks[2];
    expect(seat3.x + seat3.w / 2).toBe(c.x + c.w / 2);
  });

  it('on 10 December the patch reaches seat 3 around noon', () => {
    const sun = sunState('2026-12-10', 12);
    const patch = sunPatch(windowOpening, sun.relative, sun.elevation);
    const seat3 = planSeats[2];
    const samples: Array<[number, number]> = [];
    for (let i = 1; i < 10; i += 1) for (let j = 1; j < 10; j += 1) samples.push([seat3.x + (seat3.w * i) / 10, seat3.y + (seat3.h * j) / 10]);
    const lit = samples.filter(([x, y]) => inPolygon(x, y, patch.points)).length;
    expect(lit / samples.length).toBeGreaterThan(0.15);
  });

  it('the patch lands on the right side of the plan in the morning and swings to the window normal by 14:00', () => {
    const morning = sunState('2026-12-10', 10);
    const afternoon = sunState('2026-12-10', 14);
    const a = sunPatch(windowOpening, morning.relative, morning.elevation);
    const b = sunPatch(windowOpening, afternoon.relative, afternoon.elevation);
    expect(a.dir[0]).toBeGreaterThan(0.8);
    expect(b.dir[0]).toBeLessThan(0.4);
    expect(b.dir[1]).toBeGreaterThan(0.9);
  });
});
