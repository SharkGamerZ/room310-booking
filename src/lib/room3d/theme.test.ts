import { describe, expect, it } from 'vitest';
import {
  HABBO_DARKEN,
  HABBO_LIGHTEN,
  ROOM_THEMES,
  buildHabboPalette,
  themeAsset,
  themeConfig
} from './theme';

const DEG = Math.PI / 180;

describe('room theme', () => {
  it('has habbo as the only theme, with its asset base', () => {
    expect(Object.keys(ROOM_THEMES)).toEqual(['habbo']);
    expect(ROOM_THEMES.habbo.base).toBe('/room3d/habbo/');
    expect(themeConfig('habbo')).toBe(ROOM_THEMES.habbo);
    expect(themeAsset('habbo', '/room.glb')).toBe('/room3d/habbo/room.glb');
  });

  it('uses exactly 30 degrees', () => {
    expect(ROOM_THEMES.habbo.elevation).toBeCloseTo(30 * DEG, 12);
    expect(ROOM_THEMES.habbo.elevation).not.toBeCloseTo(Math.atan(0.5), 6);
  });

  it('runs the pixel pass', () => {
    expect(ROOM_THEMES.habbo.pixelPass).toBe(true);
  });

  it('grows the room head for the habbo sprites', () => {
    expect(ROOM_THEMES.habbo.headScale).toBeCloseTo(1.3);
    expect(ROOM_THEMES.habbo.avatarScale).toBe(2);
  });
});

describe('habbo palette', () => {
  it('converts glb linear colours to sRGB once and adds two tones', () => {
    // 0.21404114 linear is exactly #808080 in sRGB.
    const palette = buildHabboPalette([
      [0.21404114048223255, 0.21404114048223255, 0.21404114048223255]
    ]);
    expect(palette).toHaveLength(3);
    expect(palette[0]).toBe(0x808080);
    expect(palette[1]).toBe(0x9e9e9e);
    expect(palette[2]).toBe(0x525252);
    expect(HABBO_LIGHTEN).toBeCloseTo(0.12);
    expect(HABBO_DARKEN).toBeCloseTo(0.18);
  });

  it('keeps the authored skin and chair colours, not the old palette', () => {
    const skin = buildHabboPalette([[0.80695224, 0.46207699, 0.28744083]]);
    expect(skin[0]).toBe(0xe8b592);
    expect(skin.length).toBe(3);
    expect(skin[0]).not.toBe(0xf2c9a8);
    const chair = buildHabboPalette([[0.39157248, 0.09305897, 0.08437621]]);
    expect(chair[0]).toBe(0xa85652);
    expect(chair.length).toBe(3);
  });

  it('deduplicates the same material colour and handles black', () => {
    expect(buildHabboPalette([[0, 0, 0], [0, 0, 0]])).toEqual([
      0x000000, 0x1f1f1f
    ]);
  });
});
