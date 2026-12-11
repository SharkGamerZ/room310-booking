import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Vector3
} from 'three';
import { describe, expect, it } from 'vitest';
import { buildThemeRoomScene } from './theme-scene';
import { SEAT_DISC_X, SEAT_DISC_Z, SEAT_RING_RADIUS } from './scene';
import { roomSpec } from './spec';

const CHAIR_POSITION: Record<number, [number, number]> = {
  1: [0.45, 0.85],
  2: [1.25, 0.85],
  3: [4.02, 0.85],
  4: [4.82, 0.81],
  5: [5.6, 0.85],
  6: [0.45, 2.95],
  7: [1.25, 2.95],
  8: [4.02, 2.95],
  9: [4.86, 3.15],
  10: [5.6, 2.95]
};

function fakeRoom(missingChair?: number): Group {
  const model = new Group();
  model.name = 'theme-room';
  for (const side of ['n', 'e', 's', 'w']) {
    const wall = new Object3D();
    wall.name = `wall-${side}`;
    model.add(wall);
    const low = new Object3D();
    low.name = `wall-${side}-low`;
    model.add(low);
  }
  for (let seat = 1; seat <= 10; seat += 1) {
    if (seat === missingChair) continue;
    const [x, z] = CHAIR_POSITION[seat];
    const geometry = new BoxGeometry(0.56, 0.92, 0.56);
    // The exported glbs bake the chair position into the geometry and keep
    // the node at the origin, which is why the app reads the bounding box.
    geometry.translate(x, 0.46, z);
    const chair = new Mesh(geometry, new MeshBasicMaterial());
    chair.name = `chair-${seat}`;
    model.add(chair);
  }
  return model;
}

describe('theme room scene', () => {
  it('always hides the ceiling and shows the tree only in December', () => {
    const model = fakeRoom();
    for (const name of ['ceiling', 'tree']) {
      const node = new Object3D();
      node.name = name;
      model.add(node);
    }
    const room = buildThemeRoomScene(roomSpec(), model);
    expect(room.root.getObjectByName('ceiling')!.visible).toBe(false);
    room.setDate?.('2026-12-09');
    expect(room.root.getObjectByName('tree')!.visible).toBe(true);
    room.setDate?.('2027-01-07');
    expect(room.root.getObjectByName('tree')!.visible).toBe(false);
    room.setDate?.('2027-12-01');
    expect(room.root.getObjectByName('tree')!.visible).toBe(true);
  });

  it('hides the two front walls and keeps the back two', () => {
    const room = buildThemeRoomScene(roomSpec(), fakeRoom());
    room.setView(0);
    expect(room.root.getObjectByName('wall-n')!.visible).toBe(true);
    expect(room.root.getObjectByName('wall-w')!.visible).toBe(true);
    expect(room.root.getObjectByName('wall-s')!.visible).toBe(false);
    expect(room.root.getObjectByName('wall-e')!.visible).toBe(false);

    expect(room.root.getObjectByName('wall-s-low')!.visible).toBe(true);
    expect(room.root.getObjectByName('wall-e-low')!.visible).toBe(true);
    expect(room.root.getObjectByName('wall-n-low')!.visible).toBe(false);
    expect(room.root.getObjectByName('wall-w-low')!.visible).toBe(false);

    room.setView(2);
    expect(room.root.getObjectByName('wall-s')!.visible).toBe(true);
    expect(room.root.getObjectByName('wall-e')!.visible).toBe(true);
    expect(room.root.getObjectByName('wall-n')!.visible).toBe(false);
    expect(room.root.getObjectByName('wall-w')!.visible).toBe(false);
    expect(room.root.getObjectByName('wall-s-low')!.visible).toBe(false);
    expect(room.root.getObjectByName('wall-n-low')!.visible).toBe(true);
    expect(room.root.getObjectByName('wall-w-low')!.visible).toBe(true);
  });

  it('anchors every seat on its chair node, not the room spec', () => {
    const spec = roomSpec();
    const room = buildThemeRoomScene(spec, fakeRoom());
    for (const seat of spec.seats) {
      const [x, z] = CHAIR_POSITION[seat.number];
      const anchor = room.seatAnchor(seat.number);
      expect(anchor.position.x).toBeCloseTo(x);
      expect(anchor.position.y).toBe(0);
      expect(anchor.position.z).toBeCloseTo(z);
      expect(anchor.height).toBeCloseTo(0.48);
      expect(room.root.getObjectByName(`seat-${seat.number}`)!.position.x).toBeCloseTo(
        x
      );

      const ring = room.root.getObjectByName(`seat-${seat.number}-disc`) as Mesh;
      expect(ring).toBeInstanceOf(Mesh);
      expect(ring.scale.x).toBeCloseTo(SEAT_RING_RADIUS);
      expect(ring.scale.z).toBeCloseTo(SEAT_RING_RADIUS);
    }
  });

  it('falls back to the room spec when a chair node is missing', () => {
    const spec = roomSpec();
    const room = buildThemeRoomScene(spec, fakeRoom(7));
    const seat = spec.seats.find((candidate) => candidate.number === 7)!;
    const anchor = room.seatAnchor(7);
    expect(anchor.position.x).toBeCloseTo(seat.x / 100);
    expect(anchor.position.z).toBeCloseTo(seat.y / 100);
    expect(anchor.height).toBeCloseTo(0.45);
  });

  it('keeps the big tap target and the small ring separate', () => {
    const room = buildThemeRoomScene(roomSpec(), fakeRoom());
    const hit = room.root.getObjectByName('seat-4-hit') as Mesh;
    expect(hit).toBeInstanceOf(Mesh);
    expect(hit.scale.x).toBeCloseTo(SEAT_DISC_X);
    expect(hit.scale.z).toBeCloseTo(SEAT_DISC_Z);
    expect((hit.material as MeshBasicMaterial).visible).toBe(false);
  });

  it('moves a theme chair under its seat hotspot for tap picking', () => {
    const room = buildThemeRoomScene(roomSpec(), fakeRoom());
    const seat = room.root.getObjectByName('seat-4');
    const chair = room.root.getObjectByName('chair-4');
    expect(chair).toBeDefined();
    expect(seat).toBeDefined();
    expect(chair!.parent).toBe(seat);
    const box = new Box3().setFromObject(chair!);
    const centre = box.getCenter(new Vector3());
    const [x, z] = CHAIR_POSITION[4];
    expect(centre.x).toBeCloseTo(x);
    expect(centre.z).toBeCloseTo(z);
    expect(centre.y).toBeCloseTo(0.46);
  });

  it('hides every ring on an occupied seat', () => {
    const room = buildThemeRoomScene(roomSpec(), fakeRoom());
    room.setSeatState(3, 'mine', true);
    const ring = room.root.getObjectByName('seat-3-disc')!;
    const selected = room.root.getObjectByName('seat-3-selected')!;
    expect(ring.visible).toBe(true);
    expect(selected.visible).toBe(true);

    room.setOccupied(3, true);
    expect(ring.visible).toBe(false);
    expect(selected.visible).toBe(false);

    room.setOccupied(3, false);
    expect(ring.visible).toBe(true);
    expect(selected.visible).toBe(true);
  });
});
