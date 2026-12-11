import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  TAP_MOVE_LIMIT,
  TURN_IGNORE_MS,
  clampZoom,
  initialViewState,
  movedPastTapLimit,
  tapAllowed,
  turnView
} from './view-state';

describe('room view state', () => {
  it('turns in steps of one and wraps 3 -> 0 and 0 -> 3', () => {
    expect(turnView(0, 1)).toBe(1);
    expect(turnView(1, 1)).toBe(2);
    expect(turnView(2, 1)).toBe(3);
    expect(turnView(3, 1)).toBe(0);
    expect(turnView(0, -1)).toBe(3);
    expect(turnView(3, -1)).toBe(2);
  });

  it('clamps zoom between 1 and 3', () => {
    expect(MIN_ZOOM).toBe(1);
    expect(MAX_ZOOM).toBe(3);
    expect(clampZoom(0.4)).toBe(1);
    expect(clampZoom(1)).toBe(1);
    expect(clampZoom(2.4)).toBe(2.4);
    expect(clampZoom(3)).toBe(3);
    expect(clampZoom(7)).toBe(3);
    expect(clampZoom(Number.NaN)).toBe(1);
  });

  it('treats a pointer move of more than 6 CSS px as a drag', () => {
    expect(TAP_MOVE_LIMIT).toBe(6);
    expect(movedPastTapLimit({ x: 0, y: 0 }, { x: 6, y: 0 })).toBe(false);
    expect(movedPastTapLimit({ x: 0, y: 0 }, { x: 0, y: -6 })).toBe(false);
    expect(movedPastTapLimit({ x: 0, y: 0 }, { x: 6.1, y: 0 })).toBe(true);
    expect(movedPastTapLimit({ x: 5, y: 5 }, { x: 11, y: 11 })).toBe(true);
  });

  it('drops a tap during the 0.4 s turn animation', () => {
    expect(TURN_IGNORE_MS).toBe(400);
    expect(tapAllowed(1000, null)).toBe(true);
    expect(tapAllowed(1000, 1000)).toBe(false);
    expect(tapAllowed(1399, 1000)).toBe(false);
    expect(tapAllowed(1400, 1000)).toBe(true);
  });

  it('starts every viewport at the fit-all zoom', () => {
    expect(initialViewState(360).zoom).toBe(1);
    expect(initialViewState(599).zoom).toBe(1);
    expect(initialViewState(600).zoom).toBe(1);
    expect(initialViewState(1280).zoom).toBe(1);
    expect(initialViewState(360).view).toBe(0);
  });
});
