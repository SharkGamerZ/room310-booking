import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import {
  artPixelSize,
  backWalls,
  contentExtent,
  CONTROL_RESERVE_PX,
  FIT_MARGIN,
  fitZoom,
  HABBO_ELEVATION,
  PHONE_STAGE_BAND_PX,
  PHONE_STAGE_MARGIN,
  roomContentOffset,
  roomZoom,
  snapCameraTarget,
  viewAzimuth
} from './camera';
import { roomSpec, type RoomSpec } from './spec';

const spec = roomSpec();

/** Screen extent in metres of the room box seen from one view. */
function projectedExtent(
  room: RoomSpec,
  k: 0 | 1 | 2 | 3,
  elevation = HABBO_ELEVATION
): { width: number; height: number } {
  const azimuth = (45 + 90 * k) * (Math.PI / 180);
  const sinE = Math.sin(elevation);
  const cosE = Math.cos(elevation);
  const sinA = Math.sin(azimuth);
  const cosA = Math.cos(azimuth);
  const width = room.width / 100;
  const depth = room.depth / 100;
  const height = room.height / 100;
  return {
    width: width * Math.abs(sinA) + depth * Math.abs(cosA),
    height: width * Math.abs(cosA * sinE) + height * cosE + depth * Math.abs(sinA * sinE)
  };
}

describe('room camera', () => {
  it('back walls per view', () => {
    expect(backWalls(0)).toEqual(['n', 'w']);
    expect(backWalls(1)).toEqual(['n', 'e']);
    expect(backWalls(2)).toEqual(['s', 'e']);
    expect(backWalls(3)).toEqual(['s', 'w']);
  });

  it('art pixel size', () => {
    expect(artPixelSize(360)).toBe(2);
    expect(artPixelSize(599)).toBe(2);
    expect(artPixelSize(600)).toBe(3);
    expect(artPixelSize(1280)).toBe(3);
  });

  it('azimuths are 45 + 90k degrees', () => {
    for (const k of [0, 1, 2, 3] as const) {
      expect(viewAzimuth(k)).toBeCloseTo(((45 + 90 * k) * Math.PI) / 180, 10);
    }
  });

  it('fit zoom keeps the whole room inside the art pixel canvas', () => {
    const sizes: [number, number][] = [
      [1280, 800],
      [360, 780],
      [600, 600]
    ];
    for (const [canvasW, canvasH] of sizes) {
      const pixel = artPixelSize(canvasW);
      const lowW = canvasW / pixel;
      const lowH = canvasH / pixel;
      const zoom = fitZoom(spec, canvasW, canvasH, HABBO_ELEVATION);
      expect(zoom).toBeGreaterThan(0);
      for (const k of [0, 1, 2, 3] as const) {
        const extent = projectedExtent(spec, k);
        // At zoom 1 the vertical frustum is one metre tall, so the canvas
        // shows lowH * zoom art pixels per metre.
        const pixelsPerMetre = lowH * zoom;
        expect(extent.width * pixelsPerMetre).toBeLessThanOrEqual(lowW + 1e-6);
        expect(extent.height * pixelsPerMetre).toBeLessThanOrEqual(lowH + 1e-6);
      }
    }
  });

  it('fit zoom depends on the canvas aspect, not its resolution', () => {
    expect(fitZoom(spec, 1280, 800)).toBeCloseTo(fitZoom(spec, 640, 400), 10);
    // A portrait canvas is width limited, a landscape one height limited.
    expect(fitZoom(spec, 360, 780)).toBeLessThan(fitZoom(spec, 1280, 800));
  });

  it('fits the whole room width on a phone canvas with a small margin', () => {
    // 390 px wide phone; the canvas keeps a 1.15 aspect ratio above the
    // controls bar so the room always fits the width.
    const canvasW = 390;
    const canvasH = 390 / 1.15;
    const zoom = fitZoom(spec, canvasW, canvasH, HABBO_ELEVATION);
    for (const k of [0, 1, 2, 3] as const) {
      const extent = projectedExtent(spec, k);
      const widthPx = extent.width * canvasH * zoom;
      expect(widthPx).toBeLessThanOrEqual(canvasW + 1e-6);
      expect(widthPx).toBeGreaterThan(canvasW * 0.9);
    }
  });

  it('desktop keeps a 4% margin and clears the controls band', () => {
    const canvasW = 824;
    const canvasH = 578;
    const zoom = roomZoom(spec, canvasW, canvasH, HABBO_ELEVATION);
    const extent = contentExtent(spec, HABBO_ELEVATION);
    const contentW = extent.width * zoom * canvasH;
    const contentH = extent.height * zoom * canvasH;
    const offset = roomContentOffset(canvasW, canvasH);
    const top = canvasH / 2 - contentH / 2 - offset;
    const bottom = canvasH / 2 + contentH / 2 - offset;

    expect(contentW).toBeLessThanOrEqual(canvasW * FIT_MARGIN + 1e-6);
    expect(top).toBeGreaterThanOrEqual(((1 - FIT_MARGIN) / 2) * canvasH - 1e-6);
    expect(bottom).toBeLessThanOrEqual(canvasH - CONTROL_RESERVE_PX + 1e-6);
  });

  it('phone uses about 10% more area but still fits', () => {
    const canvasW = 356;
    const canvasH = canvasW / 1.15;
    const zoom = roomZoom(spec, canvasW, canvasH, HABBO_ELEVATION);
    const extent = contentExtent(spec, HABBO_ELEVATION);
    expect(extent.width * zoom * canvasH).toBeLessThanOrEqual(canvasW * 0.98 + 1e-6);
    expect(extent.height * zoom * canvasH).toBeLessThanOrEqual(canvasH * 0.98 + 1e-6);
    expect(zoom).toBeGreaterThan(fitZoom(spec, canvasW, canvasH) * 1.03);
    expect(roomContentOffset(canvasW, canvasH)).toBe(0);
  });

  it('phone stage fills the width and keeps the room above the bottom band', () => {
    // Portrait stage of a 390x844 phone: 390 x 638 px.
    for (const [canvasW, canvasH] of [[390, 638], [375, 466], [360, 560]]) {
      const zoom = roomZoom(spec, canvasW, canvasH, HABBO_ELEVATION, CONTROL_RESERVE_PX, PHONE_STAGE_BAND_PX);
      const extent = contentExtent(spec, HABBO_ELEVATION);
      const contentW = extent.width * zoom * canvasH;
      const contentH = extent.height * zoom * canvasH;
      const offset = roomContentOffset(canvasW, canvasH, CONTROL_RESERVE_PX, PHONE_STAGE_BAND_PX);
      const bottom = canvasH / 2 + contentH / 2 - offset;
      // Never wider than the stage: the whole floor, tips included, is in view by default...
      expect(contentW).toBeLessThanOrEqual(canvasW * PHONE_STAGE_MARGIN + 1e-6);
      expect(contentW).toBeLessThanOrEqual(canvasW);
      // ...and bigger than the old phone fit, unless the height is the limit.
      expect(zoom).toBeGreaterThanOrEqual(Math.min(
        roomZoom(spec, canvasW, canvasH, HABBO_ELEVATION),
        (canvasH - PHONE_STAGE_BAND_PX) / (canvasH * extent.height)
      ) - 1e-9);
      // The lowest pixel of the room stays above the band for the turn buttons.
      expect(bottom).toBeLessThanOrEqual(canvasH - PHONE_STAGE_BAND_PX + 1e-6);
      expect(offset).toBe(PHONE_STAGE_BAND_PX / 2);
    }
  });

  it('phone stage with a short canvas is limited by the height, never cropped at the top or bottom', () => {
    const canvasW = 390;
    const canvasH = 300; // seat sheet open: the stage above it is short
    const zoom = roomZoom(spec, canvasW, canvasH, HABBO_ELEVATION, CONTROL_RESERVE_PX, PHONE_STAGE_BAND_PX);
    const extent = contentExtent(spec, HABBO_ELEVATION);
    const contentH = extent.height * zoom * canvasH;
    const offset = roomContentOffset(canvasW, canvasH, CONTROL_RESERVE_PX, PHONE_STAGE_BAND_PX);
    expect(canvasH / 2 - contentH / 2 - offset).toBeGreaterThanOrEqual(-1e-6);
    expect(canvasH / 2 + contentH / 2 - offset).toBeLessThanOrEqual(canvasH - PHONE_STAGE_BAND_PX + 1e-6);
  });

  it('leaves room for both theme elevations', () => {
    for (const elevation of [HABBO_ELEVATION, (35 * Math.PI) / 180]) {
      const zoom = fitZoom(spec, 1280, 800, elevation);
      for (const k of [0, 1, 2, 3] as const) {
        const extent = projectedExtent(spec, k, elevation);
        const pixelsPerMetre = (800 / 3) * zoom;
        expect(extent.height * pixelsPerMetre).toBeLessThanOrEqual(800 / 3 + 1e-6);
      }
    }
  });
});

describe('art-pixel camera snapping', () => {
  const right = new Vector3(1, 0, 0);
  const up = new Vector3(0, 0.5, Math.sqrt(3) / 2).normalize();

  it('moves a target by less than half an art pixel onto the grid', () => {
    const step = 0.02;
    const snapped = snapCameraTarget(new Vector3(0.013, 0.4, 0.2), right, up, step);
    expect(Math.abs(right.dot(snapped) / step - Math.round(right.dot(snapped) / step))).toBeLessThan(1e-9);
    expect(Math.abs(up.dot(snapped) / step - Math.round(up.dot(snapped) / step))).toBeLessThan(1e-9);
    expect(snapped.distanceTo(new Vector3(0.013, 0.4, 0.2))).toBeLessThan((Math.SQRT2 / 2) * step + 1e-9);
  });

  it('leaves an already snapped target alone', () => {
    const step = 0.05;
    const onGrid = right.clone().multiplyScalar(2 * step).addScaledVector(up, -3 * step);
    expect(snapCameraTarget(onGrid, right, up, step).distanceTo(onGrid)).toBeLessThan(1e-9);
  });

  it('is a no-op for a bad step', () => {
    const target = new Vector3(1, 2, 3);
    expect(snapCameraTarget(target, right, up, 0).equals(target)).toBe(true);
    expect(snapCameraTarget(target, right, up, Number.NaN).equals(target)).toBe(true);
  });
});
