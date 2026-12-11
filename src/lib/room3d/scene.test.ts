import { Box3, Group, Mesh, Object3D, Vector3, type MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { findInteractiveName } from './renderer';
import { roomSpec } from './spec';
import {
  SEAT_DISC_X,
  SEAT_DISC_Z,
  SEAT_RING_RADIUS,
  buildRoomScene,
  type RoomScene
} from './scene';

const ASSET_KINDS = [
  'desk',
  'chair',
  'chair-black',
  'monitor-ultrawide',
  'keyboard',
  'plumjuice',
  'side-desk',
  'tree',
  'printer',
  'drawers',
  'fpga',
  'whiteboard',
  'cupboard',
  'coat-rack',
  'box',
  'door',
  'window-blinds'
];

/** Empty named nodes stand in for the glb; scene assembly is Node-only. */
function placeholderAssets(): Record<string, Object3D> {
  return Object.fromEntries(
    ASSET_KINDS.map((kind) => {
      const asset = new Object3D();
      asset.name = kind;
      return [kind, asset];
    })
  );
}

function scene(): { room: RoomScene; spec: ReturnType<typeof roomSpec> } {
  const spec = roomSpec();
  return { room: buildRoomScene(spec, placeholderAssets()), spec };
}

function discMaterial(room: RoomScene, n: number): MeshBasicMaterial {
  const disc = room.root.getObjectByName(`seat-${n}-disc`) as Mesh;
  expect(disc, `missing seat disc ${n}`).toBeDefined();
  return disc.material as MeshBasicMaterial;
}

describe('room scene', () => {
  it('one chair and one seat disc per seat, named', () => {
    const { room, spec } = scene();

    for (const seat of spec.seats) {
      const seatGroup = room.root.getObjectByName(`seat-${seat.number}`);
      expect(seatGroup, `missing seat-${seat.number}`).toBeInstanceOf(Group);
      expect(
        room.root.getObjectByName(`chair-${seat.number}`),
        `missing chair-${seat.number}`
      ).toBeDefined();
      const disc = room.root.getObjectByName(`seat-${seat.number}-disc`);
      expect(disc, `missing seat-${seat.number}-disc`).toBeInstanceOf(Mesh);
      expect(findInteractiveName(disc as Mesh)).toBe(`seat-${seat.number}`);
    }

    const chairs: string[] = [];
    const discs: string[] = [];
    room.root.traverse((object) => {
      if (/^chair-\d+$/.test(object.name)) {
        chairs.push(object.name);
      }
      if (/^seat-\d+-disc$/.test(object.name)) {
        discs.push(object.name);
      }
    });
    expect(chairs).toHaveLength(spec.seats.length);
    expect(discs).toHaveLength(spec.seats.length);
  });

  it('chair n sits at the spec seat centre, metres, y up', () => {
    const { room, spec } = scene();

    for (const seat of spec.seats) {
      const chair = room.root.getObjectByName(`chair-${seat.number}`);
      expect(chair).toBeDefined();
      const world = (chair as Object3D).getWorldPosition(new Vector3());
      expect(world.x).toBeCloseTo(seat.x / 100);
      expect(world.y).toBeCloseTo(0);
      expect(world.z).toBeCloseTo(seat.y / 100);

      const anchor = room.seatAnchor(seat.number);
      expect(anchor.position.x).toBeCloseTo(seat.x / 100);
      expect(anchor.position.y).toBeCloseTo(0);
      expect(anchor.position.z).toBeCloseTo(seat.y / 100);
      expect(anchor.facing).toBeCloseTo(seat.facing === 's' ? 0 : Math.PI);
    }
  });

  it('setView(2) hides north and west walls above 15 cm', () => {
    const { room } = scene();
    room.setView(2);

    for (const side of ['n', 'w']) {
      const full = room.root.getObjectByName(`wall-${side}-full`);
      const low = room.root.getObjectByName(`wall-${side}-low`);
      expect(full, `missing wall-${side}-full`).toBeDefined();
      expect(low, `missing wall-${side}-low`).toBeDefined();
      expect(full!.visible).toBe(false);
      expect(low!.visible).toBe(true);

      const lowSize = new Box3().setFromObject(low!).getSize(new Vector3());
      expect(lowSize.y).toBeCloseTo(0.15);
      const fullSize = new Box3().setFromObject(full!).getSize(new Vector3());
      expect(fullSize.y).toBeCloseTo(2.9);
    }
    for (const side of ['s', 'e']) {
      expect(room.root.getObjectByName(`wall-${side}-full`)!.visible).toBe(true);
      expect(room.root.getObjectByName(`wall-${side}-low`)!.visible).toBe(false);
    }

    room.setView(0);
    expect(room.root.getObjectByName('wall-n-full')!.visible).toBe(true);
    expect(room.root.getObjectByName('wall-w-full')!.visible).toBe(true);
    expect(room.root.getObjectByName('wall-s-full')!.visible).toBe(false);
    expect(room.root.getObjectByName('wall-e-full')!.visible).toBe(false);
  });

  it('uses a small floor ring and a large invisible tap target', () => {
    const { room } = scene();
    const ring = room.root.getObjectByName('seat-1-disc') as Mesh;
    const hit = room.root.getObjectByName('seat-1-hit') as Mesh;
    expect(ring.scale.x).toBeCloseTo(SEAT_RING_RADIUS);
    expect(ring.scale.z).toBeCloseTo(SEAT_RING_RADIUS);
    expect(hit.scale.x).toBeCloseTo(SEAT_DISC_X);
    expect(hit.scale.z).toBeCloseTo(SEAT_DISC_Z);
    expect((hit.material as MeshBasicMaterial).visible).toBe(false);
    expect((ring.material as MeshBasicMaterial).color.getHexString()).toBe(
      '267259'
    );
  });

  it('setSeatState changes only that disc', () => {
    const { room } = scene();
    const first = discMaterial(room, 1);
    const second = discMaterial(room, 2);
    const beforeFirst = first.color.getHexString();
    const beforeSecond = second.color.getHexString();

    room.setSeatState(1, 'fixed', true);

    expect(discMaterial(room, 1).color.getHexString()).not.toBe(beforeFirst);
    expect(discMaterial(room, 2).color.getHexString()).toBe(beforeSecond);
    expect(room.root.getObjectByName('seat-1-selected')!.visible).toBe(true);
    expect(room.root.getObjectByName('seat-2-selected')!.visible).toBe(false);

    room.setSeatState(1, 'taken', false);
    expect(room.root.getObjectByName('seat-1-selected')!.visible).toBe(false);
    expect(room.root.getObjectByName('seat-1-hatch')!.visible).toBe(true);

    // Materials are per seat, never shared between discs.
    expect((room.root.getObjectByName('seat-1-disc') as Mesh).material).not.toBe(
      (room.root.getObjectByName('seat-2-disc') as Mesh).material
    );
  });
});
