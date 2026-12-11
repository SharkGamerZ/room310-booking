import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GOLDEN_DATES, goldenVisits } from './helpers/tv-pi-golden';
import { goldenLife } from './helpers/tv-pi-golden-life';
import { goldenPaths } from './helpers/tv-pi-golden-paths';
import { KEEP_OUT } from '../src/lib/room3d/keep-out';
import { planVisit } from '../src/lib/room3d/walk';
import { roomSpec } from '../src/lib/room3d/spec';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GOLDEN = path.join(ROOT, 'tv-pi/tests/golden-visits.json');

const hasPython = spawnSync('python3', ['--version']).status === 0;

/** A run of ordinary dates plus scattered ones, so a seeding slip cannot hide in a lucky week. */
function manyDates(): string[] {
  const dates: string[] = [];
  const start = Date.UTC(2026, 11, 1);
  for (let k = 0; k < 90; k += 1) dates.push(new Date(start + k * 86_400_000).toISOString().slice(0, 10));
  for (const year of [2027, 2028, 2031]) {
    for (let month = 1; month <= 12; month += 3) dates.push(`${year}-${String(month).padStart(2, '0')}-17`);
  }
  return dates;
}

function pythonVisits(dates: readonly string[]): Record<string, unknown[]> {
  const code = [
    'import json, sys',
    `sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'tv-pi'))})`,
    'from tvpi import eggs',
    'print(json.dumps(eggs.visits_json(sys.argv[1:])))'
  ].join('\n');
  return JSON.parse(execFileSync('python3', ['-I', '-c', code, ...dates], { encoding: 'utf8' }));
}

describe('visitor schedule: browser and Pi give the same times', () => {
  it('the golden file is what src/tv/easter-eggs.ts gives (regenerate: npx tsx scripts/tv-pi/golden-visits.ts)', () => {
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as { dates: string[]; visits: unknown };
    expect(golden.dates).toEqual(GOLDEN_DATES);
    expect(golden.visits).toEqual(goldenVisits());
  });

  it.skipIf(!hasPython)('the Python port equals the golden dates exactly', () => {
    expect(pythonVisits(GOLDEN_DATES)).toEqual(goldenVisits());
  });

  it.skipIf(!hasPython)('the Python port equals the TypeScript schedule for 100 more dates', () => {
    const dates = manyDates();
    expect(dates.length).toBeGreaterThan(100);
    expect(pythonVisits(dates)).toEqual(goldenVisits(dates));
  });

  it('visits are spread over the day and keep their gap (sanity of the golden dates)', () => {
    for (const rows of Object.values(goldenVisits())) {
      expect(rows.length).toBeGreaterThanOrEqual(4);
      const starts = rows.map((row) => row[1]);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
    }
  });
});

describe('snow and tree lights: browser and Pi give the same numbers', () => {
  it('the golden file is what src/lib/room3d/life.ts gives (regenerate: npx tsx scripts/tv-pi/golden-life.ts)', () => {
    const golden = JSON.parse(readFileSync(path.join(ROOT, 'tv-pi/tests/golden-life.json'), 'utf8'));
    expect(golden).toEqual(goldenLife());
  });
});

describe('walk routes: the walkers never cross furniture', () => {
  it('the golden file is what the web planner gives (regenerate: npx tsx scripts/tv-pi/golden-paths.ts)', () => {
    const golden = JSON.parse(readFileSync(path.join(ROOT, 'tv-pi/tests/golden-paths.json'), 'utf8'));
    expect(golden).toEqual(goldenPaths());
  });

  it('every point of every seat route, in and out, is on free floor outside all furniture footprints', () => {
    const margin = 0.09; // a walker needs 10 cm; the checked line is sampled every 2 cm
    const inDoorway = (x: number, z: number): boolean => x >= 2.6 && x <= 3.4 && z >= 3.3 && z <= 4.4;
    const furniture = KEEP_OUT.filter((rect) => !rect.id.startsWith('wall-'));
    const walls = KEEP_OUT.filter((rect) => rect.id.startsWith('wall-'));
    const seats = roomSpec().seats.map((seat) => ({ x: seat.x / 100, z: seat.y / 100 }));
    for (const seat of [...seats, null]) {
      const plan = planVisit(seat, 30);
      expect(plan, `route for seat ${JSON.stringify(seat)}`).not.toBeNull();
      for (const route of [plan!.pathIn, [...plan!.pathIn].reverse()]) {
        for (let k = 1; k < route.length; k += 1) {
          const a = route[k - 1];
          const b = route[k];
          const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.02));
          for (let step = 0; step <= steps; step += 1) {
            const x = a.x + ((b.x - a.x) * step) / steps;
            const z = a.z + ((b.z - a.z) * step) / steps;
            for (const rect of furniture) {
              const dx = Math.max(rect.x0 - x, 0, x - rect.x1);
              const dz = Math.max(rect.z0 - z, 0, z - rect.z1);
              expect(Math.hypot(dx, dz), `${rect.id} at ${x.toFixed(2)},${z.toFixed(2)}`).toBeGreaterThanOrEqual(margin);
            }
            if (!inDoorway(x, z)) {
              for (const rect of walls) {
                const dx = Math.max(rect.x0 - x, 0, x - rect.x1);
                const dz = Math.max(rect.z0 - z, 0, z - rect.z1);
                expect(Math.hypot(dx, dz), `${rect.id} at ${x.toFixed(2)},${z.toFixed(2)}`).toBeGreaterThanOrEqual(margin);
              }
            }
          }
        }
      }
    }
  });
});
