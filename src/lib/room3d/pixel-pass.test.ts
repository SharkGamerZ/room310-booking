import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AVATAR_SUPERSAMPLE_MAX_ART_PIXELS,
  avatarSupersample,
  DETAIL_DEPTH_TOLERANCE,
  FEATURE_CLEAN_PIXEL_M,
  featureCleanup,
  FRAME_SMALL_MAX_LIGHTNESS,
  frameSmallness,
  isFeatureLightness,
  HAIR_TONE_DARK,
  HAIR_TONE_LIGHT,
  hairToneScale,
  nearestPaletteIndex,
  prioritySampleIndex,
  SKIN_OUTLINE_MAX_LIGHTNESS,
  SKIN_OUTLINE_MIN_LIGHTNESS,
  skinOutlineHsl,
  skinToneFor
} from './pixel-pass';

/** Linear depth of the app's 0.1..100 m orthographic camera, in metres. */
const METRE = 1 / 99.9;

const testPalette = [
  0x000000, 0xffffff, 0xf2e8d5, 0xd9c7a7, 0x8a6f4d, 0x6b4f2a, 0xb33a3a, 0xd95f4a,
  0x2f6f4f, 0x5fa37a, 0x2f4f7f, 0x5b86c4, 0xe0b23a, 0x8f8f8f, 0xcfcfcf, 0x3b2f2a
];

describe('pixel pass palette', () => {
  it('nearest palette colour', () => {
    expect(nearestPaletteIndex([250, 250, 250], [0x000000, 0xffffff])).toBe(1);
  });

  it('exact palette colours map to themselves', () => {
    testPalette.forEach((colour, index) => {
      const rgb: [number, number, number] = [
        (colour >> 16) & 0xff,
        (colour >> 8) & 0xff,
        colour & 0xff
      ];
      expect(nearestPaletteIndex(rgb, testPalette)).toBe(index);
    });
  });

  it('picks the closest colour, not just the first one', () => {
    expect(nearestPaletteIndex([10, 10, 10], testPalette)).toBe(0);
    expect(nearestPaletteIndex([190, 60, 60], testPalette)).toBe(6);
    expect(nearestPaletteIndex([80, 140, 110], testPalette)).toBe(9);
  });

  it('breaks a tie towards the lower index', () => {
    expect(nearestPaletteIndex([64, 64, 64], [0x000000, 0x808080])).toBe(0);
  });
});

describe('pixel pass priority downsample', () => {
  const CLEAR = 1;

  it('picks the nearest ordinary sample', () => {
    expect(
      prioritySampleIndex([
        { depth: 0.4, detail: false },
        { depth: 0.2, detail: false },
        { depth: 0.3, detail: false },
        { depth: 0.5, detail: false }
      ])
    ).toBe(1);
  });

  it('lets a detail pixel win over skin at the same depth', () => {
    expect(
      prioritySampleIndex([
        { depth: 0.2, detail: false },
        { depth: 0.2, detail: true },
        { depth: 0.2, detail: false },
        { depth: 0.2, detail: false }
      ])
    ).toBe(1);
  });

  it('keeps a hand in front of the face in front', () => {
    expect(
      prioritySampleIndex([
        { depth: 0.1, detail: false },
        { depth: 0.2, detail: true },
        { depth: 0.2, detail: false },
        { depth: 0.2, detail: false }
      ])
    ).toBe(0);
  });

  it('accepts a detail sample inside the depth tolerance only', () => {
    expect(
      prioritySampleIndex([
        { depth: 0.2, detail: false },
        { depth: 0.20004, detail: true },
        { depth: 0.4, detail: false },
        { depth: 0.6, detail: false }
      ])
    ).toBe(1);
    expect(
      prioritySampleIndex([
        { depth: 0.2, detail: false },
        { depth: 0.201, detail: true },
        { depth: 0.4, detail: false },
        { depth: 0.6, detail: false }
      ])
    ).toBe(0);
  });

  it('falls back to the first sample on an empty pixel', () => {
    expect(
      prioritySampleIndex([
        { depth: CLEAR, detail: false },
        { depth: CLEAR, detail: false },
        { depth: CLEAR, detail: false },
        { depth: CLEAR, detail: false }
      ])
    ).toBe(0);
  });

  it('lets a painted eye win over a glasses rim about 1 cm in front', () => {
    expect(
      prioritySampleIndex([
        { depth: 0.2, detail: false },
        { depth: 0.2 + 0.01 * METRE, detail: true },
        { depth: 0.2 + 0.01 * METRE, detail: false },
        { depth: 0.2 + 0.01 * METRE, detail: false }
      ])
    ).toBe(1);
  });

  it('keeps the detail window well under a hand 3 cm in front', () => {
    expect(DETAIL_DEPTH_TOLERANCE).toBeLessThan(0.02 * METRE);
    expect(
      prioritySampleIndex([
        { depth: 0.2, detail: false },
        { depth: 0.2 + 0.03 * METRE, detail: true },
        { depth: 0.2 + 0.03 * METRE, detail: false },
        { depth: 0.2 + 0.03 * METRE, detail: false }
      ])
    ).toBe(0);
  });
});

describe('pixel pass glasses frames at room size', () => {
  const skin = { depth: 0.2, detail: true };
  const eye = { depth: 0.2, detail: true, feature: true };
  const rim = (cm: number) => ({ depth: 0.2 - cm * 0.01 * METRE, detail: true, frame: true });

  it('switches on between close-up and room-size art pixels', () => {
    // close-ups: about 0.5 cm per art pixel; phone 1.2 cm; desktop 2.3 cm
    expect(frameSmallness(0.005)).toBe(0);
    expect(frameSmallness(0.012)).toBe(1);
    expect(frameSmallness(1 / 44)).toBe(1);
    // desktop avatar grid: 0.9 cm
    expect(frameSmallness(0.009)).toBe(1);
    const mid = frameSmallness(0.0065);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(FRAME_SMALL_MAX_LIGHTNESS).toBeLessThan(0.45);
  });

  it('counts iris, brow and eye white as features, skin and lips not', () => {
    expect(isFeatureLightness(0.14)).toBe(true);
    expect(isFeatureLightness(0.97)).toBe(true);
    expect(isFeatureLightness(0.57)).toBe(false);
    expect(isFeatureLightness(0.69)).toBe(false);
    expect(isFeatureLightness(0.42)).toBe(false);
  });

  it('lets a rim beat the painted skin it crosses, whatever the sample order', () => {
    expect(prioritySampleIndex([skin, skin, skin, rim(0.5)], DETAIL_DEPTH_TOLERANCE, true)).toBe(3);
    // close-ups keep the old first-detail rule
    expect(prioritySampleIndex([skin, skin, skin, rim(0.5)])).toBe(0);
  });

  it('keeps the eye inside the frame even when the rim stands 2 cm off the face', () => {
    expect(prioritySampleIndex([rim(2), eye, skin, skin], DETAIL_DEPTH_TOLERANCE, true)).toBe(1);
    // without the room-size rule the rim, outside the window, hides the eye
    expect(prioritySampleIndex([rim(2), eye, skin, skin])).toBe(0);
  });

  it('leaves blocks without a frame on the plain rule (clothes prints)', () => {
    const print = { depth: 0.2, detail: true };
    const darkPrint = { depth: 0.2, detail: true, feature: true };
    expect(prioritySampleIndex([print, darkPrint, print, print], DETAIL_DEPTH_TOLERANCE, true)).toBe(0);
  });

  it('never lets the face win over a hand in front of it', () => {
    const hand = { depth: 0.2 - 0.03 * METRE, detail: false };
    expect(prioritySampleIndex([hand, eye, skin, rim(0.5)], DETAIL_DEPTH_TOLERANCE, true)).toBe(0);
  });
});

describe('pixel pass hair tones', () => {
  it('gives dark hair the strong highlight and light hair the gentle one', () => {
    expect(hairToneScale(0.15)).toBe(HAIR_TONE_DARK);
    expect(hairToneScale(0.6)).toBe(HAIR_TONE_LIGHT);
    expect(HAIR_TONE_DARK).toBeGreaterThan(HAIR_TONE_LIGHT);
  });

  it('blends smoothly and never leaves the two ends', () => {
    let previous = hairToneScale(0);
    for (let l = 0; l <= 1.0001; l += 0.02) {
      const scale = hairToneScale(l);
      expect(scale).toBeLessThanOrEqual(previous + 1e-9);
      expect(scale).toBeGreaterThanOrEqual(HAIR_TONE_LIGHT);
      expect(scale).toBeLessThanOrEqual(HAIR_TONE_DARK);
      previous = scale;
    }
    const mid = hairToneScale(0.32);
    expect(mid).toBeGreaterThan(HAIR_TONE_LIGHT);
    expect(mid).toBeLessThan(HAIR_TONE_DARK);
  });
});

describe('pixel pass flat skin at room size', () => {
  it('gives the face plane and the 45-degree cheek side the same tone', () => {
    // body diagonals a box head presents to the camera at the two app views
    const front: [number, number, number] = [0, 0, 1];
    const right: [number, number, number] = [1, 0, 0];
    const left: [number, number, number] = [-1, 0, 0];
    expect(skinToneFor(front)).toBe(1);
    expect(skinToneFor(right)).toBe(1);
    expect(skinToneFor(left)).toBe(1);
  });

  it('keeps only the upward face one step lighter', () => {
    expect(skinToneFor([0, 1, 0])).toBe(0);
    expect(skinToneFor([0, -1, 0])).toBe(1);
    expect(skinToneFor([0, 0.44, 0.9])).toBe(1);
  });

  it('tones the painted face decal like the head skin around it (no light or dark face rectangle)', () => {
    // The resolve shader is a template string; the face decal (flag 0.55) must share the head-skin rule.
    const source = readFileSync(fileURLToPath(new URL('./pixel-pass.ts', import.meta.url)), 'utf8');
    expect(source).toMatch(/\(isHeadSkin\(flag\) \|\| isFace\(flag\)\) \? skinToneFor\(normal\)/);
  });
});

describe('pixel pass pattern cleanup scale', () => {
  it('leaves the 44 px/m desktop and the 83 px/m phone detail alone', () => {
    expect(featureCleanup(1 / 44)).toBe(0);
    expect(featureCleanup(1 / 83)).toBe(0);
  });

  it('simplifies painted patterns at the 29 px/m phone-at-1x scale', () => {
    expect(featureCleanup(1 / 29)).toBe(1);
    const mid = (FEATURE_CLEAN_PIXEL_M[0] + FEATURE_CLEAN_PIXEL_M[1]) / 2;
    const value = featureCleanup(mid);
    expect(value).toBeGreaterThan(0.4);
    expect(value).toBeLessThan(0.6);
  });
});

describe('pixel pass skin sel-out', () => {
  const skinTones = [
    // linear-ish sRGB HSL of the light, tan and dark skin groups
    { hue: 0.05, saturation: 0.62, lightness: 0.74 },
    { hue: 0.06, saturation: 0.55, lightness: 0.69 },
    { hue: 0.06, saturation: 0.5, lightness: 0.57 }
  ];

  it('is darker than every skin tone but never black', () => {
    for (const skin of skinTones) {
      const [, , lightness] = skinOutlineHsl(skin.hue, skin.saturation, skin.lightness);
      expect(lightness).toBeLessThan(skin.lightness - 0.15);
      expect(lightness).toBeGreaterThanOrEqual(SKIN_OUTLINE_MIN_LIGHTNESS);
      expect(lightness).toBeLessThanOrEqual(SKIN_OUTLINE_MAX_LIGHTNESS);
    }
  });

  it('is a muted brown, not the saturated orange of the skin', () => {
    const [hue, saturation, lightness] = skinOutlineHsl(0.027, 0.63, 0.74);
    expect(hue).toBeGreaterThan(0.03);
    expect(hue).toBeLessThan(0.08);
    expect(saturation).toBeLessThan(0.3);
    expect(lightness).toBeLessThan(0.45);
  });
});

describe('pixel pass avatar grid', () => {
  it('supersamples a desktop-sized avatar grid and drops to one sample on huge ones', () => {
    expect(avatarSupersample(1280 * 800)).toBe(2);
    expect(avatarSupersample(AVATAR_SUPERSAMPLE_MAX_ART_PIXELS + 1)).toBe(1);
    expect(avatarSupersample(2560 * 1600)).toBe(1);
  });
});
