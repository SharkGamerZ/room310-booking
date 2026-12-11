/**
 * Pure state helpers for the room view: which of the four sides is shown,
 * the zoom range, and the gesture rules that decide whether a pointer ended
 * in a tap or a drag.
 */

import type { ViewIndex } from './camera';

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;

/** A pointer that travels more than this many CSS px is a drag, not a tap. */
export const TAP_MOVE_LIMIT = 6;

/** Quarter-turn animation length; taps are ignored until it ends. */
export const TURN_IGNORE_MS = 400;

/** Viewports narrower than this get the phone starting zoom. */
export const PHONE_WIDTH = 600;

/**
 * Phones start at the same fit-all zoom as desktop: the room fills the canvas
 * width with the standard small margin, and the controls live in a bar below
 * the canvas instead of covering it.
 */
export const PHONE_ZOOM = MIN_ZOOM;

export interface RoomViewState {
  view: ViewIndex;
  zoom: number;
}

export interface Point {
  x: number;
  y: number;
}

export function initialViewState(viewportWidth: number): RoomViewState {
  return {
    view: 0,
    zoom: viewportWidth < PHONE_WIDTH ? PHONE_ZOOM : MIN_ZOOM
  };
}

/** Step one view left (-1) or right (1), wrapping around 0..3. */
export function turnView(view: ViewIndex, direction: -1 | 1): ViewIndex {
  return ((view + direction + 4) % 4) as ViewIndex;
}

/** Keep the renderer zoom inside the 1..3 range; bad input falls back to 1. */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** True when the pointer travelled further than the tap threshold. */
export function movedPastTapLimit(start: Point, end: Point): boolean {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return Math.hypot(dx, dy) > TAP_MOVE_LIMIT;
}

/**
 * A tap is accepted unless a quarter turn started less than 400 ms ago.
 * `lastTurnAt` is a `performance.now()` timestamp, null before the first turn.
 */
export function tapAllowed(now: number, lastTurnAt: number | null): boolean {
  return lastTurnAt === null || now - lastTurnAt >= TURN_IGNORE_MS;
}
