import { describe, expect, it } from 'vitest';
import { devMode } from './dev-flag';

describe('devMode', () => {
  it('is off for a normal address', () => {
    expect(devMode('')).toBe(false);
    expect(devMode('?d=2026-12-14')).toBe(false);
  });
  it('is on with ?dev=1', () => {
    expect(devMode('?dev=1')).toBe(true);
    expect(devMode('?x=1&dev')).toBe(true);
  });
});
