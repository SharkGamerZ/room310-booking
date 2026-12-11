import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Entrance } from './anim';
import { Layout, type LayoutData } from './layout';
import { DOOR_FX, TURN_SECONDS, Visit, walkFrame, type Point } from './walk';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const layout = Layout.load(JSON.parse(readFileSync(path.join(ROOT, 'public/tv-pi/layout.json'), 'utf8')) as LayoutData);
const golden = JSON.parse(readFileSync(path.join(ROOT, 'tv-pi/tests/golden-paths.json'), 'utf8')) as {
  walkRadius: number;
  keepOut: { id: string; x0: number; x1: number; z0: number; z1: number }[];
  routes: Record<string, { x: number; z: number }[] | null>;
};

function blockers(rects: typeof golden.keepOut, x: number, z: number, radius: number): string[] {
  const out: string[] = [];
  for (const r of rects) {
    const dx = Math.max(r.x0 - x, 0, x - r.x1);
    const dz = Math.max(r.z0 - z, 0, z - r.z1);
    if (Math.hypot(dx, dz) < radius) out.push(r.id);
  }
  return out;
}

function visitFor(seat: number | null): Visit {
  const entry = layout.pathFor(seat);
  if (!entry) throw new Error(`no path for ${seat}`);
  const points: Point[] = entry.path.map((p) => [p.x, p.z]);
  return new Visit('desensi', points, [entry.look.x, entry.look.z], 30);
}

describe('walk routes', () => {
  it('the shipped art has the planner routes', () => {
    for (const [key, route] of Object.entries(golden.routes)) {
      const seat = key === 'chat' ? null : Number(key);
      const entry = layout.pathFor(seat);
      expect(entry, key).not.toBeNull();
      const got = entry!.path.map((p) => [Math.round(p.x * 1e6) / 1e6, Math.round(p.z * 1e6) / 1e6]);
      expect(got, key).toEqual((route ?? []).map((p) => [p.x, p.z]));
    }
  });

  it('every route point in and out is outside all furniture', () => {
    const furniture = golden.keepOut.filter((r) => !r.id.startsWith('wall-'));
    const walls = golden.keepOut.filter((r) => r.id.startsWith('wall-'));
    const margin = golden.walkRadius - 0.01;
    for (const seat of [...Array.from({ length: 10 }, (_, i) => i + 1), null]) {
      const entry = layout.pathFor(seat)!;
      for (const kind of ['arrive', 'leave'] as const) {
        const run = new Entrance(
          kind,
          'guest',
          entry.path.map((p) => [p.x, p.z] as Point),
          [entry.look.x, entry.look.z]
        );
        for (let t = 0; t < run.duration; t += 0.03) {
          const pose = run.pose(t);
          if (pose.state === 'gone') continue;
          expect(blockers(furniture, pose.x, pose.z, margin), `seat ${seat} ${kind} t=${t.toFixed(2)}`).toEqual([]);
          const indoors = !(pose.x >= 2.6 && pose.x <= 3.4 && pose.z >= 3.3 && pose.z <= 4.4);
          if (indoors) {
            expect(blockers(walls, pose.x, pose.z, margin), `seat ${seat} ${kind} t=${t.toFixed(2)}`).toEqual([]);
          }
        }
      }
    }
  });

  it('the timeline phases come in order', () => {
    const visit = visitFor(6);
    expect(visit.pose(-1).state).toBe('gone');
    expect(visit.pose(0.1).state).toBe('arriving');
    const states: string[] = [];
    for (let t = 0; t < visit.duration + 1; t += 0.1) {
      const state = visit.pose(t).state;
      if (states.length === 0 || states[states.length - 1] !== state) states.push(state);
    }
    expect(states).toEqual(['arriving', 'walking-in', 'standing', 'walking-out', 'leaving', 'gone']);
  });

  it('walks from the door to the stop and back', () => {
    const visit = visitFor(1);
    const start = visit.pose(DOOR_FX + 0.01);
    expect(start.x).toBeCloseTo(visit.pathIn[0][0], 1);
    expect(start.z).toBeCloseTo(visit.pathIn[0][1], 1);
    const standing = visit.pose(DOOR_FX + visit.walkIn + 1);
    expect([standing.x, standing.z]).toEqual(visit.stop);
    expect(['stand', 'talk']).toContain(standing.frame);
    expect(standing.heading).toBeGreaterThanOrEqual(0);
    expect(standing.heading).toBeLessThan(8);
  });

  it('next change is a frame while moving and longer when standing', () => {
    const visit = visitFor(6);
    expect(visit.nextChange(DOOR_FX + 0.5, 12)).toBeCloseTo(1 / 12);
    const standFrom = DOOR_FX + visit.walkIn;
    expect(visit.nextChange(standFrom + TURN_SECONDS + 0.1, 12)).toBeGreaterThan(1 / 12);
    expect(visit.nextChange(visit.duration + 1, 12)).toBeNull();
  });

  it('walk frames cover the cycle', () => {
    expect(['w0', 'w1', 'w2']).toContain(walkFrame(0));
    expect(new Set(Array.from({ length: 40 }, (_, x) => walkFrame(x * 0.3)))).toEqual(new Set(['w0', 'w1', 'w2']));
  });
});
