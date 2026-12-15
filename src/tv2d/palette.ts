/** The Sapienza palette of src/app.css (plain screens), the deep chrome of the two tabs and the night dims. */

export type Rgb = readonly [number, number, number];
export type Rgba = readonly [number, number, number, number];

export const PAGE: Rgb = [237, 232, 225];
export const SURFACE: Rgb = [255, 253, 250];
export const INK: Rgb = [36, 31, 32];
export const MUTED: Rgb = [95, 87, 80];
export const ACCENT: Rgb = [130, 36, 51];
export const ON_ACCENT: Rgb = [255, 255, 255];
export const SUCCESS: Rgb = [34, 97, 73];
export const DANGER: Rgb = [179, 50, 29];
export const STAGE: Rgb = [199, 201, 195]; // the art's own edge colour (layout.edge says the same)
export const CHIP: Rgba = [34, 20, 22, 255]; // opaque: whatever animates under a name never shows through it

export const OUT: Rgb = [44, 16, 22]; // outline of a tab
export const TITLE: Rgb = ACCENT;
export const TITLE_HI: Rgb = [172, 66, 82];
export const TITLE_LO: Rgb = [92, 22, 34];
export const BODY: Rgb = [255, 251, 244];
export const BODY_LINE: Rgb = [234, 218, 202];
export const BODY_SHADE: Rgb = [240, 226, 210];
export const TAB_INK: Rgb = [40, 28, 30];
export const TAB_MUTED: Rgb = [112, 88, 84];
export const CELL_OFF: Rgb = [238, 226, 210];
export const BAND: Rgba = [255, 206, 104, 190];
export const NOW_FILL: Rgb = [226, 62, 86];
export const WALL: Rgb = [56, 17, 28];
export const WALL_LINES: Rgb = [65, 21, 34];
export const FLAKE: Rgb = [250, 252, 255];
export const FLAKE_SHADE: Rgb = [170, 192, 222];

/** Light of the screens outside office hours: the room picture of the matching hour, multiplied by this. */
export const DIM_NIGHT: Rgb = [112, 120, 160];
export const DIM_DAY: Rgb = [178, 176, 190];

/** The sleeping screen (LEAVE_HOUR to WAKE_HOUR, weekends, closed days): multiply by this, then wash with SLEEP_WASH. */
export const SLEEP_TINT: Rgb = [66, 68, 92];
export const SLEEP_WASH: Rgb = [14, 8, 18];
export const SLEEP_WASH_ALPHA = 0.32;

/** Table geometry, in u. */
export const HEAT = {
  nameW: 108,
  nameSize: 20,
  cellW: 13,
  cellH: 19,
  gx: 2,
  gy: 3,
  axis: 22,
  axisSize: 16
} as const;

/** The day table shows at most this many lines; more people are summed up under it. */
export const MAX_ROWS = 10;

export function shade(color: Rgb, f: number): Rgb {
  return [Math.max(0, Math.min(255, Math.round(color[0] * f))), Math.max(0, Math.min(255, Math.round(color[1] * f))), Math.max(0, Math.min(255, Math.round(color[2] * f)))];
}

export function css(color: Rgb | Rgba, alpha = 1): string {
  return `rgba(${color[0]},${color[1]},${color[2]},${alpha})`;
}
