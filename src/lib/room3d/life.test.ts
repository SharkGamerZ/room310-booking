import { describe, expect, it } from 'vitest';
import {
  ARRIVE_SECONDS,
  LEAVE_SECONDS,
  arriveScale,
  leaveScale,
  SNOW_MS,
  SPARKLE_SECONDS,
  TWINKLE_MS,
  flakePosition,
  glanceYaw,
  lightIsOn,
  sparkleAt,
  treeLightPosition
} from './life';

describe('flakePosition', () => {
  it('stays inside the window glass and falls over time', () => {
    for (let i = 0; i < 24; i += 1) {
      for (const t of [0, 1.3, 12.7, 90]) {
        const { x, y } = flakePosition(i, t);
        expect(x).toBeGreaterThan(2.45);
        expect(x).toBeLessThan(3.55);
        expect(y).toBeGreaterThanOrEqual(0.9);
        expect(y).toBeLessThanOrEqual(2.33);
      }
    }
  });

  it('is deterministic', () => {
    expect(flakePosition(3, 5)).toEqual(flakePosition(3, 5));
  });

  it('snows at a calm stepped rate', () => {
    expect(SNOW_MS).toBeGreaterThanOrEqual(100);
    expect(TWINKLE_MS).toBeGreaterThan(SNOW_MS);
  });
});

describe('tree lights', () => {
  it('sit around the tree above its base', () => {
    for (let i = 0; i < 18; i += 1) {
      const p = treeLightPosition(i, 2, 0.5, 1.8);
      expect(p.y).toBeGreaterThan(0.5);
      expect(Math.hypot(p.x - 2, p.z - 1.8)).toBeLessThan(0.4);
    }
  });

  it('twinkle: each light is on part of the time and off the rest', () => {
    for (let i = 0; i < 18; i += 1) {
      let on = 0;
      for (let t = 0; t < 12; t += 0.1) {
        if (lightIsOn(i, t)) on += 1;
      }
      expect(on).toBeGreaterThan(20);
      expect(on).toBeLessThan(110);
    }
  });
});

describe('sparkleAt', () => {
  it('starts and ends at zero size and blooms in between', () => {
    for (let k = 0; k < 7; k += 1) {
      expect(sparkleAt(4, k, 0).size).toBe(0);
      expect(sparkleAt(4, k, 1).size).toBe(0);
    }
    const peak = Math.max(
      ...[0.3, 0.45, 0.6, 0.75].map((t) => sparkleAt(4, 1, t).size)
    );
    expect(peak).toBeGreaterThan(0.5);
  });

  it('rises and drifts outward', () => {
    const early = sparkleAt(2, 0, 0.3);
    const late = sparkleAt(2, 0, 0.9);
    expect(late.y).toBeGreaterThan(early.y);
    expect(SPARKLE_SECONDS).toBeLessThan(1.2);
  });
});

const DEG = Math.PI / 180;

describe('glances at the neighbour', () => {
  it('does nothing without a neighbour', () => {
    for (let t = 0; t < 120; t += 0.5) {
      expect(glanceYaw('taha', t, 0)).toBe(0);
    }
  });

  it('turns towards the target now and then, never past 50 degrees', () => {
    let glancing = 0;
    let longest = 0;
    let run = 0;
    for (let t = 0; t < 120; t += 0.1) {
      const yaw = glanceYaw('elia', t, 1.4);
      expect(Math.abs(yaw)).toBeLessThanOrEqual(50 * DEG + 1e-9);
      if (yaw !== 0) {
        glancing += 1;
        run += 1;
        longest = Math.max(longest, run);
      } else {
        run = 0;
      }
    }
    // 120 s at one glance every 17-30 s: a handful, each about 2.4 s long.
    expect(glancing).toBeGreaterThan(30);
    expect(glancing).toBeLessThan(160);
    expect(longest).toBeLessThanOrEqual(25);
  });

  it('turns the other way for a target on the other side', () => {
    let seen = 0;
    for (let t = 0; t < 40; t += 0.1) {
      const left = glanceYaw('chiara', t, -1);
      const right = glanceYaw('chiara', t, 1);
      expect(left).toBeCloseTo(-right, 9);
      if (right !== 0) seen += 1;
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('arrival and departure', () => {
  it('pops in from nothing, overshoots a little and settles at 1', () => {
    expect(arriveScale(0)).toBeCloseTo(0, 6);
    expect(arriveScale(ARRIVE_SECONDS)).toBeCloseTo(1, 6);
    const peak = Math.max(
      ...Array.from({ length: 40 }, (_, i) => arriveScale((i / 39) * ARRIVE_SECONDS))
    );
    expect(peak).toBeGreaterThan(1.03);
    expect(peak).toBeLessThan(1.25);
    expect(arriveScale(5)).toBeCloseTo(1, 6);
  });

  it('shrinks away on the way out', () => {
    expect(leaveScale(0)).toBe(1);
    expect(leaveScale(LEAVE_SECONDS)).toBe(0);
    expect(leaveScale(LEAVE_SECONDS / 2)).toBeGreaterThan(0.5);
    expect(leaveScale(-1)).toBe(1);
  });
});
