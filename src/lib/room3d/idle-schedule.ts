/**
 * How often the room redraws while nothing but the idle animation changes.
 *
 * The idle pose has three kinds of motion: breathing (a 1.5 % torso scale over
 * 3-4 s, well under an art pixel per tick), head turns (0.7 s) and typing
 * bursts (arms at ~3 Hz). Only the last two need the full 12 fps. A room with
 * no animated person, koi screen, snowing window or twinkling tree needs no
 * idle frames at all.
 */

/** Head turning or typing: the full idle rate, 12 fps. */
export const IDLE_ACTIVE_MS = 83;
/** Koi screen steps 4 times a second: 8 fps shows every step on time. */
export const IDLE_KOI_MS = 125;
/** Breathing only: 4 fps. */
export const IDLE_CALM_MS = 250;
/** Short one-off effects (pop-in, sparkles, hover lift): 30 fps for under a second. */
export const IDLE_BURST_MS = 33;

export type IdleActivity = 'none' | 'calm' | 'active' | 'burst';

/**
 * Milliseconds until the next idle tick, or null when nothing animates and the
 * loop can park until something else asks for a frame.
 */
export function idleInterval(
  activity: IdleActivity,
  koiAnimating: boolean,
  ambientMs: number | null = null
): number | null {
  if (activity === 'burst') {
    return IDLE_BURST_MS;
  }
  // The room's own life (screens, snow, tree lights, light fades) asks for its
  // own interval; the fastest request wins.
  const wants = [
    ambientMs,
    activity === 'active' ? IDLE_ACTIVE_MS : null,
    koiAnimating ? IDLE_KOI_MS : null,
    activity === 'calm' ? IDLE_CALM_MS : null
  ].filter((ms): ms is number => ms !== null);
  return wants.length > 0 ? Math.min(...wants) : null;
}
