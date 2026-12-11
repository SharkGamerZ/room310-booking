import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME,
  HABBO_DARKEN,
  HABBO_LIGHTEN,
  ROOM_THEMES,
  THEME_STORAGE_KEY,
  buildHabboPalette,
  isRoomTheme,
  readStoredTheme,
  storeTheme,
  themeAsset,
  themeConfig,
  type RoomTheme
} from './theme';

const DEG = Math.PI / 180;

function memoryStorage(initial: Record<string, string> = {}): {
  values: Record<string, string>;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
} {
  const values = { ...initial };
  return {
    values,
    getItem: (key) => values[key] ?? null,
    setItem: (key, value) => {
      values[key] = value;
    }
  };
}

describe('room themes', () => {
  it('has the two themes with their asset bases', () => {
    expect(Object.keys(ROOM_THEMES).sort()).toEqual(['diorama', 'habbo']);
    expect(ROOM_THEMES.habbo.base).toBe('/room3d/habbo/');
    expect(ROOM_THEMES.diorama.base).toBe('/room3d/diorama/');
    expect(themeConfig('habbo')).toBe(ROOM_THEMES.habbo);
    expect(themeAsset('diorama', 'people/ciz.glb')).toBe(
      '/room3d/diorama/people/ciz.glb'
    );
    expect(themeAsset('habbo', '/room.glb')).toBe('/room3d/habbo/room.glb');
  });

  it('uses exactly 30 degrees for habbo and 35 for diorama', () => {
    expect(ROOM_THEMES.habbo.elevation).toBeCloseTo(30 * DEG, 12);
    expect(ROOM_THEMES.diorama.elevation).toBeCloseTo(35 * DEG, 12);
    expect(ROOM_THEMES.habbo.elevation).not.toBeCloseTo(
      Math.atan(0.5),
      6
    );
  });

  it('runs the pixel pass only on habbo and antialiases diorama', () => {
    expect(ROOM_THEMES.habbo.pixelPass).toBe(true);
    expect(ROOM_THEMES.habbo.antialias).toBe(false);
    expect(ROOM_THEMES.diorama.pixelPass).toBe(false);
    expect(ROOM_THEMES.diorama.antialias).toBe(true);
  });

  it('grows the room head only for the habbo sprites', () => {
    expect(ROOM_THEMES.habbo.headScale).toBeCloseTo(1.3);
    expect(ROOM_THEMES.diorama.headScale).toBe(1);
    expect(ROOM_THEMES.habbo.avatarScale).toBe(2);
    expect(ROOM_THEMES.diorama.avatarScale).toBe(1);
  });

  it('validates theme names', () => {
    expect(isRoomTheme('habbo')).toBe(true);
    expect(isRoomTheme('diorama')).toBe(true);
    expect(isRoomTheme('pixel')).toBe(false);
    expect(isRoomTheme(null)).toBe(false);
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

describe('theme storage', () => {
  it('defaults to habbo when nothing is stored', () => {
    expect(DEFAULT_THEME).toBe('habbo');
    expect(readStoredTheme(memoryStorage())).toBe('habbo');
    expect(THEME_STORAGE_KEY).toBe('room310.theme');
  });

  it('reads and writes the saved choice', () => {
    const storage = memoryStorage({ [THEME_STORAGE_KEY]: 'diorama' });
    expect(readStoredTheme(storage)).toBe('diorama');
    storeTheme('habbo', storage);
    expect(storage.values[THEME_STORAGE_KEY]).toBe('habbo');
  });

  it('falls back to habbo for unknown values and failing storage', () => {
    expect(readStoredTheme(memoryStorage({ [THEME_STORAGE_KEY]: 'neon' }))).toBe(
      'habbo'
    );
    const throwing = {
      getItem(): string | null {
        throw new Error('blocked');
      },
      setItem(): void {
        throw new Error('blocked');
      }
    };
    expect(readStoredTheme(throwing)).toBe('habbo');
    expect(() => storeTheme('diorama', throwing)).not.toThrow();
    expect(readStoredTheme(null)).toBe('habbo');
    expect(() => storeTheme('diorama' as RoomTheme, null)).not.toThrow();
  });
});
