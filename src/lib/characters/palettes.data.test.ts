import { describe, expect, it } from 'vitest';
import { HEX_PATTERN } from './types';
import {
  CLOTHING,
  EYES,
  HAIR_DYED,
  HAIR_NATURAL,
  LIPS,
  METALS,
  PALETTES,
  SKIN,
  palettesFor
} from './palettes.data';

describe('curated palettes', () => {
  it('has unique ids and valid lowercase hex swatches with names', () => {
    const ids = PALETTES.map((palette) => palette.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const palette of PALETTES) {
      expect(palette.swatches.length).toBeGreaterThan(0);
      const hexes = palette.swatches.map((swatch) => swatch.hex);
      expect(new Set(hexes).size, palette.id).toBe(hexes.length);
      for (const swatch of palette.swatches) {
        expect(swatch.hex).toMatch(HEX_PATTERN);
        expect(swatch.name.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('offers twelve skin tones including the six T5 tones', () => {
    expect(SKIN.swatches).toHaveLength(12);
    const hexes = new Set(SKIN.swatches.map((swatch) => swatch.hex));
    for (const hex of ['#f6d2b4', '#e8b592', '#dda882', '#c08a63', '#9a5f45', '#4a2f22']) {
      expect(hexes.has(hex), hex).toBe(true);
    }
  });

  it('maps a picker target to its palettes', () => {
    expect(palettesFor('hair')).toEqual([HAIR_NATURAL, HAIR_DYED]);
    expect(palettesFor('skin')).toEqual([SKIN]);
    expect(palettesFor('eyes')).toEqual([EYES]);
    expect(palettesFor('mouth')).toEqual([LIPS]);
    expect(palettesFor('clothing')).toEqual([CLOTHING]);
    expect(palettesFor('metals')).toEqual([METALS]);
    expect(palettesFor('brows').length).toBe(1);
  });
});
