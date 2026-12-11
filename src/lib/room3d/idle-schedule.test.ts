import { describe, expect, it } from 'vitest';
import {
  IDLE_ACTIVE_MS,
  IDLE_BURST_MS,
  IDLE_CALM_MS,
  IDLE_KOI_MS,
  idleInterval
} from './idle-schedule';

describe('idleInterval', () => {
  it('parks when nothing animates', () => {
    expect(idleInterval('none', false)).toBeNull();
  });

  it('runs breathing at the calm rate', () => {
    expect(idleInterval('calm', false)).toBe(IDLE_CALM_MS);
  });

  it('runs typing and head turns at the full rate', () => {
    expect(idleInterval('active', false)).toBe(IDLE_ACTIVE_MS);
    expect(idleInterval('active', true)).toBe(IDLE_ACTIVE_MS);
  });

  it('keeps the koi screen on time', () => {
    expect(idleInterval('none', true)).toBe(IDLE_KOI_MS);
    expect(idleInterval('calm', true)).toBe(IDLE_KOI_MS);
    expect(IDLE_KOI_MS).toBeLessThanOrEqual(250 / 2);
  });

  it('runs a short effect at 30 fps whatever else is going on', () => {
    expect(idleInterval('burst', false)).toBe(IDLE_BURST_MS);
    expect(idleInterval('burst', true, 500)).toBe(IDLE_BURST_MS);
  });

  it('lets the room life (snow, screens) wake the loop on its own', () => {
    expect(idleInterval('none', false, 160)).toBe(160);
    expect(idleInterval('calm', false, 400)).toBe(250);
    expect(idleInterval('active', false, 400)).toBe(IDLE_ACTIVE_MS);
    expect(idleInterval('none', false, null)).toBeNull();
  });
});
