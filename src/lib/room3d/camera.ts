/**
 * Camera maths for the isometric room view.
 *
 * The room is modelled with z up (centimetres, see spec.ts). The renderer maps
 * it to three.js as x -> x, z -> y (up), y -> z, so the north wall sits at
 * z = 0 and the south wall at z = depth.
 *
 * The camera is orthographic with an azimuth of 45 + 90k degrees. The
 * elevation is 30 degrees (the Habbo angle). The
 * frustum is one metre tall at zoom 1, so `fitZoom` returns a three.js camera
 * zoom.
 */

import type { RoomSpec } from './spec';
import { Vector3 } from 'three';

export type ViewIndex = 0 | 1 | 2 | 3;
export type WallSide = 'n' | 'e' | 's' | 'w';

/** Habbo camera elevation: exactly 30 degrees. */
export const HABBO_ELEVATION = (30 * Math.PI) / 180;

/** Fallback elevation for callers that do not pass a theme. */
export const ELEVATION = HABBO_ELEVATION;

/**
 * Top of the room glb used for framing. Since the 2026-12-09 model round the
 * walls stand at the real 2.90 m (the ceiling step over the door wall
 * needs them; caps reach 2.93 m).
 */
export const MODEL_HEIGHT = 2.93;

/** Keep about 4% air on every canvas edge: 0.92 of the width and height. */
export const FIT_MARGIN = 0.92;

/** Phone framing: about 10% more room area than the old 0.94 fit. */
const PHONE_FIT_MARGIN = 0.98;

/**
 * The fixed bottom-right controls are 46 px tall, 12 px above the canvas
 * edge; another 0 px of air separates them from the room's lowest pixel.
 * Desktop framing reserves that band instead of letting the controls cover
 * the floor.
 */
export const CONTROL_RESERVE_PX = 58;

/** Below this canvas width the phone layout fits the whole room instead. */
const DESKTOP_MIN_WIDTH = 600;

/**
 * Phone stage framing (the 3D room fills the phone stage edge to edge, the
 * controls sit in a band at its bottom). The room is a diamond on screen whose
 * width is the same in all four views, so the width is what limits the zoom on
 * a portrait phone: 0.98 of the canvas width shows the whole floor, left and
 * right tips included, with about 1% of air on each side. (1.06, used until
 * 2026-12-11, cut off a cupboard and a wall column at the edges.) Pinch and pan
 * start from this framing.
 */
export const PHONE_STAGE_MARGIN = 0.98;

/** Bottom band of the phone stage kept free for the turn buttons (44 px + 12 px air). */
export const PHONE_STAGE_BAND_PX = 56;

/** The two walls behind the room for a view: full height, the others are cut. */
export function backWalls(k: ViewIndex): [WallSide, WallSide] {
  switch (k) {
    case 0:
      return ['n', 'w'];
    case 1:
      return ['n', 'e'];
    case 2:
      return ['s', 'e'];
    case 3:
      return ['s', 'w'];
  }
}

/** Art pixel size in CSS px: 2 below 600 px viewport width, 3 from 600. */
export function artPixelSize(viewportWidth: number): 2 | 3 {
  return viewportWidth < 600 ? 2 : 3;
}

/**
 * Art pixel size in CSS px for a device pixel ratio: two device pixels per art
 * pixel, so a DPR 3 phone keeps three times the detail of a DPR 1 screenshot
 * instead of drawing chunky 6 device-pixel blocks. The value stays at or above
 * 0.5 CSS px.
 */
export function artPixelCss(pixelRatio: number): number {
  const ratio = Math.max(1, pixelRatio);
  return Math.max(0.5, 2 / ratio);
}

/** Azimuth of view k in radians: 45 + 90k degrees. */
export function viewAzimuth(k: ViewIndex): number {
  return ((45 + 90 * k) * Math.PI) / 180;
}

/**
 * Screen extent in metres of the room box for one view. The room is a box, so
 * the extent is the sum of the projected axes. Mirrors the camera basis used
 * by the renderer: right = (sin a, 0, -cos a), up = (-cos a sin e, cos e, -sin a sin e).
 */
export function projectedExtent(
  spec: RoomSpec,
  k: ViewIndex,
  elevation = ELEVATION,
  contentHeight = MODEL_HEIGHT
): { width: number; height: number } {
  const azimuth = viewAzimuth(k);
  const sinA = Math.sin(azimuth);
  const cosA = Math.cos(azimuth);
  const sinE = Math.sin(elevation);
  const cosE = Math.cos(elevation);
  const width = spec.width / 100;
  const depth = spec.depth / 100;
  const height = contentHeight;
  return {
    width: width * Math.abs(sinA) + depth * Math.abs(cosA),
    height: width * Math.abs(cosA * sinE) + height * cosE + depth * Math.abs(sinA * sinE)
  };
}

/** Projected size of the room box, door recess included, over all views. */
export function contentExtent(
  spec: RoomSpec,
  elevation = ELEVATION,
  contentHeight = MODEL_HEIGHT
): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const k of [0, 1, 2, 3] as const) {
    const extent = projectedExtent(spec, k, elevation, contentHeight);
    width = Math.max(width, extent.width);
    height = Math.max(height, extent.height);
  }
  return { width, height };
}

/**
 * Camera zoom that fits the whole room, at every view, inside the canvas.
 * The result is a three.js orthographic zoom (the frustum is one metre tall
 * at zoom 1), so it depends on the canvas aspect ratio and not on its pixel
 * resolution; the art pixel size only changes the low resolution target.
 */
export function fitZoom(
  spec: RoomSpec,
  canvasW: number,
  canvasH: number,
  elevation = ELEVATION
): number {
  const aspect = Math.max(1, canvasW) / Math.max(1, canvasH);
  const extent = contentExtent(spec, elevation);
  const zoom = Math.min(aspect / extent.width, 1 / extent.height);
  return Math.max(0.0001, zoom * FIT_MARGIN);
}

/**
 * Zoom for the canvas. Phones fit the whole room with a hair of margin (about
 * 10% more area than the old 0.94 fit). Desktops keep the same 4% side
 * margins, but the bottom edge stops above the fixed controls; nothing of the
 * room, door recess included, is cropped.
 */
export function roomZoom(
  spec: RoomSpec,
  canvasW: number,
  canvasH: number,
  elevation = ELEVATION,
  controlReservePx = CONTROL_RESERVE_PX,
  phoneBandPx = 0
): number {
  const width = Math.max(1, canvasW);
  const height = Math.max(1, canvasH);
  const aspect = width / height;
  const extent = contentExtent(spec, elevation);

  if (width < DESKTOP_MIN_WIDTH) {
    if (phoneBandPx > 0) {
      // Immersive phone stage: as wide as the stage allows, lifted clear of the bottom band.
      const usable = Math.max(1, height - phoneBandPx);
      return Math.max(
        0.0001,
        Math.min(
          (PHONE_STAGE_MARGIN * aspect) / extent.width,
          (usable * PHONE_FIT_MARGIN) / (height * extent.height)
        )
      );
    }
    return Math.max(
      0.0001,
      Math.min(aspect / extent.width, 1 / extent.height) * PHONE_FIT_MARGIN
    );
  }

  const top = ((1 - FIT_MARGIN) / 2) * height;
  const usableHeight = Math.max(1, height - top - controlReservePx);
  const zoomWide = (FIT_MARGIN * aspect) / extent.width;
  const zoomTall = usableHeight / (height * extent.height);
  return Math.max(0.0001, Math.min(zoomWide, zoomTall));
}

/**
 * CSS pixels the room is lifted so its bottom edge clears the controls on
 * desktop. The renderer converts this to its camera-plane offset.
 */
export function roomContentOffset(
  canvasW: number,
  canvasH: number,
  controlReservePx = CONTROL_RESERVE_PX,
  phoneBandPx = 0
): number {
  if (canvasW < DESKTOP_MIN_WIDTH) {
    // Centre the room in the part of the stage above the bottom band.
    return phoneBandPx > 0 ? phoneBandPx / 2 : 0;
  }
  const top = ((1 - FIT_MARGIN) / 2) * canvasH;
  const bottom = canvasH - controlReservePx;
  return canvasH / 2 - (top + bottom) / 2;
}

/**
 * Nudge an orthographic camera target onto the art-pixel grid.
 *
 * The pixel pass samples the scene at one point per art pixel, so an
 * arbitrary camera position makes an edge crawl between two screens of
 * pixel-art: the model shimmers when the camera pans. Snapping the target
 * (and the camera with it, since the view direction is unchanged) by less
 * than one art pixel keeps every world edge on the same art-pixel boundary.
 * `worldPerArtPixel` is one art pixel in metres: the frustum height over the
 * art-pixel height.
 */
export function snapCameraTarget(
  target: Vector3,
  right: Vector3,
  up: Vector3,
  worldPerArtPixel: number
): Vector3 {
  if (!Number.isFinite(worldPerArtPixel) || worldPerArtPixel <= 0) {
    return target.clone();
  }
  const r = right.dot(target);
  const u = up.dot(target);
  return target
    .clone()
    .addScaledVector(right, Math.round(r / worldPerArtPixel) * worldPerArtPixel - r)
    .addScaledVector(up, Math.round(u / worldPerArtPixel) * worldPerArtPixel - u);
}
