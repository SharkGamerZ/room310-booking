import { describe, expect, it } from 'vitest';
import { Group, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import {
  BOARD_FACE,
  BOARD_FACE_HEIGHT,
  BOARD_FACE_WIDTH,
  WHITEBOARD_HIT_NAME,
  boardVisibleInView,
  createWhiteboardLayer
} from './whiteboard';
import { findInteractiveName } from './renderer';
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../../worker/whiteboard';

const fakeImage = { width: BOARD_WIDTH, height: BOARD_HEIGHT } as unknown as HTMLCanvasElement;

function shoot(layer: ReturnType<typeof createWhiteboardLayer>, x: number, y: number) {
  layer.group.updateMatrixWorld(true);
  const raycaster = new Raycaster(new Vector3(x, y, 3), new Vector3(0, 0, -1));
  return raycaster.intersectObject(layer.group, true);
}

describe('board geometry', () => {
  it('keeps the saved picture ratio equal to the board face ratio', () => {
    expect(BOARD_FACE_WIDTH / BOARD_FACE_HEIGHT).toBeCloseTo(BOARD_WIDTH / BOARD_HEIGHT, 2);
  });

  it('sits in front of the painted marks and behind nothing else', () => {
    expect(BOARD_FACE.z).toBeGreaterThan(0.0753);
    expect(BOARD_FACE.z).toBeLessThan(0.09);
  });

  it('is on the north wall: shown in views 0 and 1 only', () => {
    expect([0, 1, 2, 3].map((k) => boardVisibleInView(k as 0 | 1 | 2 | 3))).toEqual([
      true,
      true,
      false,
      false
    ]);
  });

});

describe('whiteboard layer', () => {
  it('keeps the painted board until a drawing arrives', () => {
    const parent = new Group();
    const layer = createWhiteboardLayer(parent);
    const face = layer.group.getObjectByName('whiteboard-face') as Mesh;
    expect(face.visible).toBe(false);
    expect(layer.hasImage()).toBe(false);
    layer.setImage(fakeImage);
    expect(face.visible).toBe(true);
    expect((face.material as MeshBasicMaterial).map).not.toBeNull();
    layer.setImage(null);
    expect(face.visible).toBe(false);
    expect((face.material as MeshBasicMaterial).map).toBeNull();
    layer.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('hides the drawing plane in the views where the north wall is a near wall', () => {
    // Regression: the plane floated over the people at the north desks (Lorenzo half covered)
    // in the views where the wall is cut to its 12 cm stub.
    const layer = createWhiteboardLayer(new Group());
    const face = layer.group.getObjectByName('whiteboard-face') as Mesh;
    layer.setImage(fakeImage);
    for (const k of [0, 1, 2, 3] as const) {
      layer.setView(k);
      expect(face.visible, `view ${k}`).toBe(boardVisibleInView(k));
    }
    // A drawing that arrives while a near-wall view is shown stays hidden until the turn.
    layer.setView(2);
    layer.setImage(null);
    layer.setImage(fakeImage);
    expect(face.visible).toBe(false);
    layer.setView(0);
    expect(face.visible).toBe(true);
    layer.dispose();
  });

  it('adds only the drawing face and the click target, no second board', () => {
    const layer = createWhiteboardLayer(new Group());
    expect(layer.group.getObjectByName('whiteboard-frame')).toBeUndefined();
    expect(layer.group.getObjectByName('whiteboard-tray')).toBeUndefined();
  });

  it('hits the face from the room side and misses outside it', () => {
    const layer = createWhiteboardLayer(new Group());
    const middle = shoot(layer, 1.2, 1.4);
    expect(middle.map((hit) => hit.object.name)).toEqual([WHITEBOARD_HIT_NAME]);
    expect(shoot(layer, 3, 1.4)).toHaveLength(0);
    expect(shoot(layer, 1.2, 0.5)).toHaveLength(0);
  });

  it('cannot be hit while the north wall is cut away', () => {
    const layer = createWhiteboardLayer(new Group());
    layer.setView(2);
    expect(layer.active()).toBe(false);
    expect(shoot(layer, 1.2, 1.4)).toHaveLength(0);
    layer.setView(1);
    expect(layer.active()).toBe(true);
    expect(shoot(layer, 1.2, 1.4)).toHaveLength(1);
  });

  it('shows the hover frame only while the board can be clicked', () => {
    const layer = createWhiteboardLayer(new Group());
    const frame = layer.group.getObjectByName('whiteboard-hover') as Group;
    layer.setHover(true);
    expect(frame.visible).toBe(true);
    layer.setView(3);
    expect(frame.visible).toBe(false);
    layer.setHover(true);
    expect(frame.visible).toBe(false);
  });

  it('resolves a hit on the click target to the interactive name', () => {
    const layer = createWhiteboardLayer(new Group());
    const hit = layer.group.getObjectByName(WHITEBOARD_HIT_NAME);
    expect(findInteractiveName(hit ?? null)).toBe(WHITEBOARD_HIT_NAME);
  });
});
