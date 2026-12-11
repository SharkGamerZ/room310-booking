import { describe, expect, it } from 'vitest';
import {
  relativeAzimuth,
  romeOffset,
  sunPatch,
  sunPosition,
  sunState,
  sunTimes
} from './sun';

function hhmm(hour: number | null): string {
  if (hour === null) return 'none';
  const total = Math.round(hour * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

describe('Europe/Rome offset', () => {
  it('is CET in winter and CEST in summer', () => {
    expect(romeOffset('2026-12-10')).toBe(1);
    expect(romeOffset('2027-01-15')).toBe(1);
    expect(romeOffset('2027-06-21')).toBe(2);
    expect(romeOffset('2026-08-01')).toBe(2);
  });

  it('switches on the last Sundays of March and October', () => {
    expect(romeOffset('2027-03-27', 12)).toBe(1);
    expect(romeOffset('2027-03-28', 12)).toBe(2);
    expect(romeOffset('2027-10-30', 12)).toBe(2);
    expect(romeOffset('2027-10-31', 12)).toBe(1);
  });
});

describe('sun times in Rome', () => {
  it('21 December: noon sun about 24.7 degrees, solar noon near 12:08 CET', () => {
    const times = sunTimes('2026-12-21');
    expect(times.solarNoon).toBeGreaterThan(12.0);
    expect(times.solarNoon).toBeLessThan(12.25);
    const noon = sunPosition('2026-12-21', times.solarNoon);
    expect(noon.elevation).toBeGreaterThan(24.4);
    expect(noon.elevation).toBeLessThan(25.0);
    expect(Math.abs(noon.azimuth - 180)).toBeLessThan(1);
  });

  it('21 June: noon sun about 71.6 degrees, solar noon near 13:12 CEST', () => {
    const times = sunTimes('2027-06-21');
    expect(Math.abs(times.solarNoon - 13.2)).toBeLessThan(0.06);
    const noon = sunPosition('2027-06-21', times.solarNoon);
    expect(noon.elevation).toBeGreaterThan(71.3);
    expect(noon.elevation).toBeLessThan(71.9);
  });

  it('sunset on 10 December is about 16:39 and sunrise about 07:27', () => {
    const times = sunTimes('2026-12-10');
    expect(Math.abs((times.sunset ?? 0) - (16 + 39 / 60))).toBeLessThan(0.05);
    expect(Math.abs((times.sunrise ?? 0) - (7 + 27 / 60))).toBeLessThan(0.05);
  });

  it('sunset on 21 June is about 20:50 CEST', () => {
    const times = sunTimes('2027-06-21');
    expect(hhmm(times.sunset)).toMatch(/^20:(4[5-9]|5[0-5])$/);
  });

  it('the sun is east of south in the morning and west of south in the afternoon', () => {
    expect(sunPosition('2026-12-10', 10).azimuth).toBeLessThan(180);
    expect(sunPosition('2026-12-10', 14).azimuth).toBeGreaterThan(180);
  });

  it('keeps the same sun across the DST change (clock hour moves, sun does not)', () => {
    // Noon CET on the Saturday before and noon CEST on the Monday after differ by
    // one clock hour of sun, not by a jump of two.
    const before = sunPosition('2027-03-27', 12);
    const after = sunPosition('2027-03-29', 13);
    expect(Math.abs(before.azimuth - after.azimuth)).toBeLessThan(2);
    expect(Math.abs(before.elevation - after.elevation)).toBeLessThan(2);
  });
});

describe('light in the room', () => {
  it('relative azimuth is 0 for a sun straight into the window', () => {
    expect(relativeAzimuth(225)).toBe(0);
    expect(relativeAzimuth(180)).toBe(-45);
    expect(relativeAzimuth(270)).toBe(45);
    expect(relativeAzimuth(0)).toBe(135);
  });

  it('no direct sun in the early morning of 10 December', () => {
    expect(sunState('2026-12-10', 8).intensity).toBe(0);
    expect(sunState('2026-12-10', 9).intensity).toBe(0);
  });

  it('full sun around noon, fading between 14:00 and 15:00, gone after', () => {
    const noon = sunState('2026-12-10', 12);
    expect(noon.intensity).toBeGreaterThan(0.9);
    expect(sunState('2026-12-10', 13).intensity).toBeGreaterThan(0.9);
    const at14 = sunState('2026-12-10', 14).intensity;
    const at1430 = sunState('2026-12-10', 14.5).intensity;
    const at15 = sunState('2026-12-10', 15).intensity;
    expect(at14).toBeGreaterThan(0.8);
    expect(at1430).toBeGreaterThan(0.1);
    expect(at1430).toBeLessThan(0.8);
    expect(at15).toBeLessThan(0.05);
    expect(sunState('2026-12-10', 16).intensity).toBe(0);
  });

  it('no light after sunset', () => {
    expect(sunState('2026-12-10', 17).intensity).toBe(0);
    expect(sunState('2027-06-21', 21).intensity).toBe(0);
  });

  it('summer sun stays above the building all afternoon', () => {
    expect(sunState('2027-06-21', 14.5).intensity).toBeGreaterThan(0.9);
    expect(sunState('2027-06-21', 17).intensity).toBeGreaterThan(0.9);
  });

  it('is symmetric about the window normal', () => {
    const left = sunPatch({ x0: 100, x1: 200, y: 0 }, -45, 30);
    const right = sunPatch({ x0: 100, x1: 200, y: 0 }, 45, 30);
    expect(left.dir[0]).toBeCloseTo(-right.dir[0], 6);
    expect(left.dir[1]).toBeCloseTo(right.dir[1], 6);
    expect(left.length).toBeCloseTo(right.length, 6);
  });

  it('the patch turns around the window as the sun moves, and shortens as it climbs', () => {
    const win = { x0: 303, x1: 421, y: 42 };
    const early = sunPatch(win, -70, 15);
    const mid = sunPatch(win, -45, 25);
    const late = sunPatch(win, -10, 15);
    // Direction rotates from rightwards to straight down.
    expect(early.dir[0]).toBeGreaterThan(mid.dir[0]);
    expect(mid.dir[0]).toBeGreaterThan(late.dir[0]);
    expect(early.dir[1]).toBeLessThan(late.dir[1]);
    // Higher sun, shorter patch.
    const high = sunPatch(win, -45, 60);
    expect(high.length).toBeLessThan(mid.length);
    // The near edge stays on the window wall.
    expect(mid.points[0][1]).toBeGreaterThanOrEqual(win.y);
  });
});
