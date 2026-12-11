import { describe, expect, it } from 'vitest';
import {
  PERSON_TRIANGLE_BUDGET,
  QUALITY_STORAGE_KEY,
  QualityGovernor,
  ROOM_TRIANGLE_BUDGET,
  SCENE_TRIANGLE_BUDGET,
  TIER_SETTINGS,
  parseQuality,
  pickInitialTier,
  readStoredQuality
} from './quality';

const desktop = { width: 1280, height: 800, dpr: 1, cores: 8 };

describe('quality tiers', () => {
  it('gets cheaper from high to low', () => {
    expect(TIER_SETTINGS.high.dprCap).toBeGreaterThan(TIER_SETTINGS.medium.dprCap);
    expect(TIER_SETTINGS.medium.dprCap).toBeGreaterThan(TIER_SETTINGS.low.dprCap);
    expect(TIER_SETTINGS.high.bloom).toBe(true);
    expect(TIER_SETTINGS.medium.bloom).toBe(false);
    expect(TIER_SETTINGS.medium.tiltShift).toBe(true);
    expect(TIER_SETTINGS.low.samples).toBe(0);
    expect(TIER_SETTINGS.low.tiltShift).toBe(false);
  });

  it('states a triangle budget a full room fits', () => {
    expect(ROOM_TRIANGLE_BUDGET + 10 * PERSON_TRIANGLE_BUDGET).toBeGreaterThanOrEqual(SCENE_TRIANGLE_BUDGET);
    expect(SCENE_TRIANGLE_BUDGET).toBeLessThan(200_000);
  });

  it('parses a setting and falls back to auto', () => {
    expect(parseQuality('high')).toBe('high');
    expect(parseQuality('medium')).toBe('medium');
    expect(parseQuality('low')).toBe('low');
    expect(parseQuality('ultra')).toBe('auto');
    expect(parseQuality(null)).toBe('auto');
  });

  it('starts a desktop on high', () => {
    expect(pickInitialTier(desktop)).toBe('high');
  });

  it('starts a phone one tier down and a weak phone two', () => {
    expect(pickInitialTier({ width: 390, height: 844, dpr: 3, cores: 8, coarsePointer: true })).toBe(
      'medium'
    );
    expect(
      pickInitialTier({ width: 390, height: 844, dpr: 2, cores: 4, coarsePointer: true, deviceMemory: 2 })
    ).toBe('low');
  });

  it('honours the data saver and a huge backing store', () => {
    expect(pickInitialTier({ ...desktop, saveData: true })).toBe('medium');
    expect(pickInitialTier({ width: 3840, height: 2160, dpr: 2, cores: 16 })).toBe('medium');
  });

  it('reads the saved choice and survives a throwing storage', () => {
    expect(readStoredQuality({ getItem: () => 'low' })).toBe('low');
    expect(readStoredQuality({ getItem: (key) => (key === QUALITY_STORAGE_KEY ? 'bogus' : null) })).toBe('auto');
    expect(
      readStoredQuality({
        getItem: () => {
          throw new Error('denied');
        }
      })
    ).toBe('auto');
    expect(readStoredQuality(null)).toBe('auto');
  });
});

describe('QualityGovernor', () => {
  function feedAll(governor: QualityGovernor, ms: number, count: number) {
    let result: ReturnType<QualityGovernor['feed']> = null;
    for (let i = 0; i < count; i += 1) {
      result = governor.feed(ms) ?? result;
    }
    return result;
  }

  it('keeps the tier while frames are fast', () => {
    const governor = new QualityGovernor('high');
    expect(feedAll(governor, 16, 100)).toBeNull();
    expect(governor.current).toBe('high');
  });

  it('drops one tier per slow window and stops at low', () => {
    const governor = new QualityGovernor('high');
    expect(feedAll(governor, 40, 24)).toBe('medium');
    expect(feedAll(governor, 40, 24)).toBe('low');
    expect(feedAll(governor, 40, 24)).toBeNull();
    expect(governor.current).toBe('low');
  });

  it('ignores single spikes (the median decides) and bad samples', () => {
    const governor = new QualityGovernor('high');
    for (let i = 0; i < 24; i += 1) {
      governor.feed(i === 5 ? 200 : 16);
    }
    expect(governor.current).toBe('high');
    expect(governor.feed(Number.NaN)).toBeNull();
    expect(governor.feed(-3)).toBeNull();
    expect(governor.feed(9000)).toBeNull();
  });

  it('can be forced to a tier', () => {
    const governor = new QualityGovernor('high');
    governor.set('low');
    expect(governor.current).toBe('low');
  });
});
