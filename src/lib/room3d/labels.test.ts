import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  chipFontSize,
  layoutNameChips,
  personFirstName,
  projectNameAnchor,
  type ChipLayout
} from './labels';

function camera(): OrthographicCamera {
  const view = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  view.position.set(0, 0, 5);
  view.up.set(0, 1, 0);
  view.lookAt(0, 0, 0);
  view.updateMatrixWorld(true);
  return view;
}

describe('name chips', () => {
  it('shows the first name and keeps a two-word surname whole', () => {
    expect(personFirstName('Lorenzo')).toBe('Lorenzo');
    expect(personFirstName('  De Sensi ')).toBe('De Sensi');
    expect(personFirstName('Lorenzo Rossi')).toBe('Lorenzo');
    expect(personFirstName('Guest')).toBe('Guest');
    expect(personFirstName('')).toBe('Guest');
  });

  it('drops the chip text to 10 px on a phone', () => {
    expect(chipFontSize(390)).toBe(10);
    expect(chipFontSize(599)).toBe(10);
    expect(chipFontSize(600)).toBe(11);
    expect(chipFontSize(1280)).toBe(11);
  });

  it('projects the head top to canvas pixels', () => {
    const point = projectNameAnchor(new Vector3(0, 0, 0), camera(), 200, 200);
    expect(point.x).toBeCloseTo(100);
    expect(point.y).toBeCloseTo(100);
    expect(point.visible).toBe(true);

    const corner = projectNameAnchor(new Vector3(0.5, 0.5, 0), camera(), 200, 200);
    expect(corner.x).toBeCloseTo(150);
    expect(corner.y).toBeCloseTo(50);
  });

  it('hides a chip whose head is off the canvas', () => {
    expect(projectNameAnchor(new Vector3(1.5, 0, 0), camera(), 200, 200).visible).toBe(false);
    expect(projectNameAnchor(new Vector3(0, -1.5, 0), camera(), 200, 200).visible).toBe(false);
  });

  it('nudges overlapping chips up, never sideways', () => {
    const chips: ChipLayout[] = [
      { x: 100, y: 200, width: 40, height: 18, visible: true },
      { x: 106, y: 203, width: 46, height: 18, visible: true },
      { x: 104, y: 300, width: 40, height: 18, visible: false }
    ];
    const laid = layoutNameChips(chips);
    expect(laid[0].x).toBeCloseTo(100);
    expect(laid[1].x).toBeCloseTo(106);
    // The lower chip keeps its head; the upper one is pushed further up.
    expect(laid[0].y).toBeLessThan(laid[1].y - 18);
    expect(laid[2].y).toBeCloseTo(300);
  });

  it('leaves separated chips alone', () => {
    const laid = layoutNameChips([
      { x: 100, y: 200, width: 40, height: 18, visible: true },
      { x: 105, y: 160, width: 40, height: 18, visible: true }
    ]);
    expect(laid[0].y).toBeCloseTo(200);
    expect(laid[1].y).toBeCloseTo(160);
  });

  it('keeps horizontally distant chips on the same row', () => {
    const laid = layoutNameChips([
      { x: 100, y: 200, width: 40, height: 18, visible: true },
      { x: 160, y: 200, width: 40, height: 18, visible: true }
    ]);
    expect(laid[1].y).toBeCloseTo(200);
  });
});
