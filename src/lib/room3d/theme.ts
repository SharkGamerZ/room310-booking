/**
 * The two room themes and their per-theme settings.
 *
 * Each theme ships its own glb assets under `public/room3d/<theme>/`:
 * `room.glb` for the room and `people/<key>.glb` for the seated avatars.
 * The config here is intentionally free of three.js imports so the app shell
 * can read the saved choice without pulling the 3D chunk into the main bundle.
 */

import { DIORAMA_ELEVATION, HABBO_ELEVATION } from './camera';

export type RoomTheme = 'habbo' | 'diorama';

export interface RoomThemeConfig {
  theme: RoomTheme;
  /** Asset base, with a trailing slash. */
  base: string;
  /** Orthographic camera elevation, radians. */
  elevation: number;
  /** Pixel-art post pass: habbo only. */
  pixelPass: boolean;
  /** Plain WebGL antialiasing: diorama only. */
  antialias: boolean;
  /**
   * Runtime head-node scale for the room view, applied around the neck pivot
   * after the person loads. The glb heads are authored realistic (scale 1) for
   * the character sheet close-ups; the room uses the classic slightly
   * oversized sprite head, the sheet's in-the-room row the same value.
   */
  headScale: number;
  /**
   * Pixel pass only: the people are drawn on an art grid this many times
   * finer than the room's, so faces keep eyes, glasses and beards at room
   * size while the furniture stays chunky.
   */
  avatarScale: number;
}

export const ROOM_THEMES: Record<RoomTheme, RoomThemeConfig> = {
  habbo: {
    theme: 'habbo',
    base: '/room3d/habbo/',
    elevation: HABBO_ELEVATION,
    pixelPass: true,
    antialias: false,
    headScale: 1.3,
    avatarScale: 2
  },
  diorama: {
    theme: 'diorama',
    base: '/room3d/diorama/',
    elevation: DIORAMA_ELEVATION,
    pixelPass: false,
    antialias: true,
    headScale: 1,
    avatarScale: 1
  }
};

export const THEME_STORAGE_KEY = 'room310.theme';
export const DEFAULT_THEME: RoomTheme = 'habbo';

export function isRoomTheme(value: unknown): value is RoomTheme {
  return value === 'habbo' || value === 'diorama';
}

export function themeConfig(theme: RoomTheme): RoomThemeConfig {
  return ROOM_THEMES[theme];
}

/** Linear RGB triple, as stored in a three.js Color (glTF baseColorFactor). */
export type LinearRgb = readonly [number, number, number];

/** Tone offsets in HSL lightness for the two-step habbo shading palette. */
export const HABBO_LIGHTEN = 0.12;
export const HABBO_DARKEN = 0.18;

function linearToSrgb(value: number): number {
  const clamped = Math.min(1, Math.max(0, value));
  return clamped <= 0.0031308
    ? clamped * 12.92
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max === min) {
    return [0, 0, lightness];
  }
  const delta = max - min;
  const saturation =
    lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue: number;
  if (max === r) {
    hue = (g - b) / delta + (g < b ? 6 : 0);
  } else if (max === g) {
    hue = (b - r) / delta + 2;
  } else {
    hue = (r - g) / delta + 4;
  }
  return [hue / 6, saturation, lightness];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    return [l, l, l];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number): number => {
    let value = t;
    if (value < 0) value += 1;
    if (value > 1) value -= 1;
    if (value < 1 / 6) return p + (q - p) * 6 * value;
    if (value < 1 / 2) return q;
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
    return p;
  };
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)];
}

function packRgb(r: number, g: number, b: number): number {
  const channel = (value: number): number =>
    Math.round(Math.min(1, Math.max(0, value)) * 255);
  return (channel(r) << 16) | (channel(g) << 8) | channel(b);
}

/**
 * Snap palette for the habbo pixel pass, built from the base colours of the
 * loaded glb materials instead of the old docs/art palette. Every colour gets
 * a lighter and a darker tone for the two-step toon shading. The values are
 * linear (as glTF stores them) and converted to sRGB hex exactly once.
 */
export function buildHabboPalette(colours: readonly LinearRgb[]): number[] {
  const palette: number[] = [];
  const seen = new Set<number>();

  function push(r: number, g: number, b: number): void {
    const hex = packRgb(r, g, b);
    if (!seen.has(hex)) {
      seen.add(hex);
      palette.push(hex);
    }
  }

  for (const [linearR, linearG, linearB] of colours) {
    const r = linearToSrgb(linearR);
    const g = linearToSrgb(linearG);
    const b = linearToSrgb(linearB);
    push(r, g, b);

    const [hue, saturation, lightness] = rgbToHsl(r, g, b);
    const lighter = hslToRgb(
      hue,
      saturation,
      Math.min(1, lightness + HABBO_LIGHTEN)
    );
    push(lighter[0], lighter[1], lighter[2]);

    const darker = hslToRgb(
      hue,
      saturation,
      Math.max(0, lightness - HABBO_DARKEN)
    );
    push(darker[0], darker[1], darker[2]);
  }

  return palette;
}

/** The theme folder plus a relative path, always with exactly one slash. */
export function themeAsset(theme: RoomTheme, path: string): string {
  return `${ROOM_THEMES[theme].base}${path.replace(/^\/+/, '')}`;
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Saved theme choice. A missing value, an unknown value or a storage that
 * throws (private mode, disabled cookies) falls back to habbo.
 */
export function readStoredTheme(
  storage: Pick<Storage, 'getItem'> | null = defaultStorage()
): RoomTheme {
  try {
    const value = storage?.getItem(THEME_STORAGE_KEY);
    return isRoomTheme(value) ? value : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** Save the choice; a failing storage must not break the room. */
export function storeTheme(
  theme: RoomTheme,
  storage: Pick<Storage, 'setItem'> | null = defaultStorage()
): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private mode or a full quota: keep the in-memory choice only.
  }
}
