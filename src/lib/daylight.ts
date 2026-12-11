/**
 * Window light for the map. The beam through the window, and a faint warm
 * wash over the floor, follow the hour that is shown: low and golden early,
 * brightest around noon, amber in the evening. Purely decorative, so it is
 * kept subtle and every colour still passes with it switched off.
 */
export interface Daylight {
  /** Floor wash colour. */
  tint: string;
  /** Floor wash strength, 0 to about 0.16. */
  tintOpacity: number;
  /** Multiplies the beam strength set by the theme, 0.35 to 1. */
  beamScale: number;
  /** Sideways travel of the beam in plan units (cm) along the window wall. */
  beamShift: number;
}

const OPEN = 8;
const SPAN = 12;

/** Daylight for the slot that starts at `hour` (08 to 19). */
export function daylightAt(hour: number): Daylight {
  const t = Math.min(1, Math.max(0, (hour + 0.5 - OPEN) / SPAN));
  const beamScale = 0.35 + 0.65 * Math.sin(Math.PI * t);
  const beamShift = Math.round(-70 + 140 * t);
  if (t < 0.3) {
    return { tint: '#FFC46E', tintOpacity: round(0.12 * (1 - t / 0.3)), beamScale: round(beamScale), beamShift };
  }
  if (t > 0.5) {
    const k = (t - 0.5) / 0.5;
    return { tint: '#FF9A4D', tintOpacity: round(0.16 * Math.pow(k, 1.3)), beamScale: round(beamScale), beamShift };
  }
  return { tint: '#FFFFFF', tintOpacity: 0, beamScale: round(beamScale), beamShift };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
