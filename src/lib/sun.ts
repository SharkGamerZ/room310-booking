/**
 * Sun for the floor plan: a small NOAA solar position (no library), Rome
 * (41.90 N, 12.50 E), and the patch of light the window casts on the floor.
 *
 * Times are local Europe/Rome (CET UTC+1, CEST UTC+2). `hour` is a decimal
 * local hour, so 14.5 is 14:30. Azimuth is in degrees clockwise from north.
 */

export const ROME = { lat: 41.9, lon: 12.5 } as const;

/** Compass bearing the window faces (south-west). */
export const WINDOW_AZIMUTH = 225;
/** No direct sun once the sun is this far from the window normal. */
export const WINDOW_HALF_ANGLE = 85;
/** Below this elevation (degrees) there is no direct sun in the room. */
export const MIN_ELEVATION = 5;

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;

export interface SunPosition {
  /** Degrees clockwise from north, 0 to 360. */
  azimuth: number;
  /** Degrees above the horizon, with a small refraction correction. */
  elevation: number;
}

export interface SunTimes {
  /** Decimal local hours, or null when the sun does not rise / set (never in Rome). */
  sunrise: number | null;
  sunset: number | null;
  solarNoon: number;
}

/* ---------- Europe/Rome offset ---------- */

function lastSundayUtc(year: number, month: number): number {
  // 01:00 UTC on the last Sunday of the month (month is 0-based).
  const last = new Date(Date.UTC(year, month + 1, 0, 1));
  last.setUTCDate(last.getUTCDate() - last.getUTCDay());
  return last.getTime();
}

/** Offset of Europe/Rome from UTC in hours at a UTC instant: 1 (CET) or 2 (CEST). */
export function romeOffsetAtUtc(utcMs: number): 1 | 2 {
  const year = new Date(utcMs).getUTCFullYear();
  return utcMs >= lastSundayUtc(year, 2) && utcMs < lastSundayUtc(year, 9) ? 2 : 1;
}

function parseDate(date: string): { y: number; m: number; d: number } {
  const [y, m, d] = date.split('-').map(Number);
  return { y, m, d };
}

/** UTC instant of a Rome wall-clock time. */
export function romeToUtcMs(date: string, hour: number): number {
  const { y, m, d } = parseDate(date);
  const base = Date.UTC(y, m - 1, d) + hour * 3_600_000;
  const cet = base - 3_600_000;
  return romeOffsetAtUtc(cet) === 1 ? cet : base - 7_200_000;
}

/** Offset (1 or 2) in force in Rome at a local date and hour. */
export function romeOffset(date: string, hour = 12): 1 | 2 {
  return romeOffsetAtUtc(romeToUtcMs(date, hour));
}

/* ---------- NOAA solar calculations ---------- */

interface Solar {
  /** Declination, degrees. */
  decl: number;
  /** Equation of time, minutes. */
  eot: number;
}

function solarParameters(julianDay: number): Solar {
  const t = (julianDay - 2451545) / 36525;
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const mr = m * RAD;
  const c =
    Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * mr) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * mr) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const apparent = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const meanObliq = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliq = meanObliq + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(obliq * RAD) * Math.sin(apparent * RAD)) / RAD;
  const y = Math.tan((obliq * RAD) / 2) ** 2;
  const eot =
    4 *
    (y * Math.sin(2 * l0 * RAD) -
      2 * e * Math.sin(mr) +
      4 * e * y * Math.sin(mr) * Math.cos(2 * l0 * RAD) -
      0.5 * y * y * Math.sin(4 * l0 * RAD) -
      1.25 * e * e * Math.sin(2 * mr)) /
    RAD;
  return { decl, eot };
}

function julianDay(utcMs: number): number {
  return utcMs / DAY_MS + 2440587.5;
}

/** Atmospheric refraction in degrees for a geometric elevation (NOAA). */
function refraction(elevation: number): number {
  if (elevation > 85) return 0;
  const tanEl = Math.tan(elevation * RAD);
  let arcsec: number;
  if (elevation > 5) {
    arcsec = 58.1 / tanEl - 0.07 / tanEl ** 3 + 0.000086 / tanEl ** 5;
  } else if (elevation > -0.575) {
    arcsec =
      1735 + elevation * (-518.2 + elevation * (103.4 + elevation * (-12.79 + elevation * 0.711)));
  } else {
    arcsec = -20.772 / tanEl;
  }
  return arcsec / 3600;
}

/** Solar azimuth and elevation in Rome at a local date and decimal hour. */
export function sunPosition(date: string, hour: number): SunPosition {
  const utc = romeToUtcMs(date, hour);
  const { decl, eot } = solarParameters(julianDay(utc));
  const utcMinutes = (((utc % DAY_MS) + DAY_MS) % DAY_MS) / 60_000;
  const trueSolarMinutes = (((utcMinutes + eot + 4 * ROME.lon) % 1440) + 1440) % 1440;
  let hourAngle = trueSolarMinutes / 4 - 180;
  if (hourAngle < -180) hourAngle += 360;
  const lat = ROME.lat * RAD;
  const d = decl * RAD;
  const h = hourAngle * RAD;
  const cosZenith = Math.sin(lat) * Math.sin(d) + Math.cos(lat) * Math.cos(d) * Math.cos(h);
  const zenith = Math.acos(Math.min(1, Math.max(-1, cosZenith)));
  const geometric = 90 - zenith / RAD;
  const sinZenith = Math.sin(zenith);
  let azimuth: number;
  if (sinZenith < 1e-9) {
    azimuth = 180;
  } else {
    const cosAz = (Math.sin(lat) * Math.cos(zenith) - Math.sin(d)) / (Math.cos(lat) * sinZenith);
    const base = Math.acos(Math.min(1, Math.max(-1, cosAz))) / RAD;
    azimuth = hourAngle > 0 ? (base + 180) % 360 : (540 - base) % 360;
  }
  return { azimuth, elevation: geometric + refraction(geometric) };
}

/** Sunrise, sunset and solar noon in Rome for a date, as decimal local hours. */
export function sunTimes(date: string): SunTimes {
  const offset = romeOffset(date, 12);
  // Parameters at local noon are accurate to well under a minute for the day.
  const noonUtc = romeToUtcMs(date, 12);
  const { decl, eot } = solarParameters(julianDay(noonUtc));
  const lat = ROME.lat * RAD;
  const d = decl * RAD;
  const cosHa =
    (Math.cos(90.833 * RAD) - Math.sin(lat) * Math.sin(d)) / (Math.cos(lat) * Math.cos(d));
  const noonMinutesUtc = 720 - 4 * ROME.lon - eot;
  const solarNoon = (noonMinutesUtc / 60 + offset) % 24;
  if (cosHa > 1 || cosHa < -1) return { sunrise: null, sunset: null, solarNoon };
  const ha = Math.acos(cosHa) / RAD;
  return {
    sunrise: ((noonMinutesUtc - 4 * ha) / 60 + offset) % 24,
    sunset: ((noonMinutesUtc + 4 * ha) / 60 + offset) % 24,
    solarNoon
  };
}

/* ---------- Light in the room ---------- */

function smooth(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Roofline of the building across the street seen from the window, degrees
 * above the horizon by compass azimuth. Calibrated on December: the sun clears
 * it until about 14:00 and is behind it by 15:00. In summer the sun is far
 * higher, so the roofline never matters.
 */
export function roofline(azimuth: number): number {
  return 16.5 - Math.min(8.5, Math.max(0, (200 - azimuth) * 0.3));
}

/** Window-relative bearing: 0 is straight into the window, negative is the left of the plan. */
export function relativeAzimuth(azimuth: number): number {
  return ((((azimuth - WINDOW_AZIMUTH) % 360) + 540) % 360) - 180;
}

export interface SunState {
  azimuth: number;
  elevation: number;
  /** Azimuth relative to the window normal, -180..180 (negative: sun to the left on the plan). */
  relative: number;
  /** Direct light strength 0..1: 0 blocked, below the horizon, outside the window angle or after sunset. */
  intensity: number;
}

/** Sun and light strength for the room at a local date and decimal hour. */
export function sunState(date: string, hour: number): SunState {
  const { azimuth, elevation } = sunPosition(date, hour);
  const relative = relativeAzimuth(azimuth);
  const { sunset, sunrise } = sunTimes(date);
  const afterSunset = sunset !== null && hour >= sunset;
  const beforeSunrise = sunrise !== null && hour < sunrise;
  const horizon = smooth(MIN_ELEVATION, MIN_ELEVATION + 8, elevation);
  const angle = 1 - smooth(WINDOW_HALF_ANGLE - 12, WINDOW_HALF_ANGLE, Math.abs(relative));
  // Building across the street: fades over 8 degrees around the roofline.
  const open = smooth(-4, 4, elevation - roofline(azimuth));
  const intensity = afterSunset || beforeSunrise ? 0 : horizon * angle * open;
  return { azimuth, elevation, relative, intensity };
}

export interface WindowOpening {
  /** Plan x of the window's left and right edge. */
  x0: number;
  x1: number;
  /** Plan y of the window wall. */
  y: number;
}

export interface SunPatch {
  /** Parallelogram corners in plan units: near-left, near-right, far-right, far-left. */
  points: Array<[number, number]>;
  /** Unit direction the light travels across the plan. */
  dir: [number, number];
  /** Distance from the window to the far edge of the patch. */
  length: number;
}

/** Height range of the glass above the floor, cm. */
export const GLASS = { bottom: 80, top: 240 } as const;
/** Plane the patch is drawn on: just under desk height, so it lands on floor and desks alike. */
const PATCH_PLANE = 70;
const MAX_LENGTH = 1600;

/**
 * The window opening projected along the sun ray onto the floor. Plan "up" is
 * the window's outward normal (south-west), so a sun at relative bearing r
 * sends light in direction (-sin r, cos r): sun to the left, light to the right.
 * Length grows as the sun gets lower; the shape turns around the window as the
 * azimuth changes.
 */
export function sunPatch(window: WindowOpening, relative: number, elevation: number): SunPatch {
  const r = Math.max(-WINDOW_HALF_ANGLE, Math.min(WINDOW_HALF_ANGLE, relative)) * RAD;
  const el = Math.max(MIN_ELEVATION, elevation) * RAD;
  const dir: [number, number] = [-Math.sin(r), Math.cos(r)];
  const reach = (z: number) => Math.min(MAX_LENGTH, Math.max(0, (z - PATCH_PLANE) / Math.tan(el)));
  const near = reach(GLASS.bottom);
  const far = reach(GLASS.top);
  const at = (x: number, length: number): [number, number] => [
    x + dir[0] * length,
    window.y + dir[1] * length
  ];
  return {
    points: [at(window.x0, near), at(window.x1, near), at(window.x1, far), at(window.x0, far)],
    dir,
    length: far
  };
}
