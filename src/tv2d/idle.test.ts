import { describe, expect, it } from 'vitest';
import { trackFor } from './anim';

/** A run of ordinary seat/art pairs, as in tv-pi/tests/test_anim.py. */
const PEOPLE: [string, number][] = [
  ['lorenzo', 1],
  ['lorenzo', 2],
  ['matteo', 6],
  ['chiara', 7],
  ['francesco', 8],
  ['guest', 3],
  ['guest', 4],
  ['matteo', 9]
];

/** The (body, screen) frame of a track sampled every dt seconds. */
function sig(track: ReturnType<typeof trackFor>, frames = 6, step = 0.5, seconds = 120, dt = 0.05): [string, number][] {
  return Array.from({ length: Math.trunc(seconds / dt) }, (_, i) => [track.bodyAt(i * dt), track.screenAt(i * dt, frames, step)]);
}

describe('idle schedule', () => {
  it('the same seed always gives the same loop', () => {
    const a = trackFor('matteo', 6);
    const b = trackFor('matteo', 6);
    expect(sig(a)).toEqual(sig(b));
    expect(a.nextChange(3.3)).toBe(b.nextChange(3.3));
  });

  it('no two people move in sync', () => {
    const tracks = PEOPLE.map(([key, seat]) => trackFor(key, seat));
    const sigs = tracks.map((track) => sig(track));
    for (let i = 0; i < sigs.length; i += 1) {
      for (let j = i + 1; j < sigs.length; j += 1) {
        const same = sigs[i].filter((frame, k) => frame[0] === sigs[j][k][0] && frame[1] === sigs[j][k][1]).length;
        expect(same / sigs[i].length).toBeLessThan(0.6);
        expect(sigs[i]).not.toEqual(sigs[j]);
      }
    }
  });

  it('nobody changes frame at the same moment as everybody', () => {
    const firsts = new Set(PEOPLE.map(([key, seat]) => trackFor(key, seat).nextChange(0).toFixed(3)));
    expect(firsts.size).toBeGreaterThan(Math.trunc(PEOPLE.length / 2));
  });

  it('a person shows every kind of movement in a minute', () => {
    const bodies = new Set<string>();
    for (const [key, seat] of PEOPLE) {
      const track = trackFor(key, seat);
      for (let i = 0; i < 600; i += 1) bodies.add(track.bodyAt(i * 0.1));
    }
    expect([...bodies].sort()).toEqual(['hl', 'hr', 'in', 'rest', 'ta', 'tb']);
  });

  it('the screens scroll', () => {
    const track = trackFor('matteo', 6);
    const frames = new Set(Array.from({ length: 40 }, (_, i) => track.screenAt(i * 0.25, 6, 0.5)));
    expect([...frames].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(track.screenAt(5, 1, 0.5)).toBe(0);
  });

  it('next change is the next real change', () => {
    const track = trackFor('chiara', 7);
    for (const start of [0, 1.37, 9.9, 33.3]) {
      const wait = track.nextChange(start);
      expect(wait).toBeGreaterThan(0);
      const before = [track.bodyAt(start), track.screenAt(start, 6, 0.5)];
      expect([track.bodyAt(start + wait - 0.001), track.screenAt(start + wait - 0.001, 6, 0.5)]).toEqual(before);
      const moved = Array.from({ length: 200 }, (_, i) =>
        track.bodyAt(start + wait + i * 0.01) !== before[0] || track.screenAt(start + wait + i * 0.01, 6, 0.5) !== before[1]
      ).some(Boolean);
      expect(moved).toBe(true);
    }
  });
});
