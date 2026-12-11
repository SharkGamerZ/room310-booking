/**
 * Room scene for a theme glb (`public/room3d/<theme>/room.glb`).
 *
 * The model already contains the floor, walls, desks, chairs and monitors.
 * This module adds the app-owned seat hotspots and cuts the two front walls
 * for the current view: the full wall node is hidden and its 12 cm cut stub
 * (`wall-<side>-low`) takes over, like the mockup's front walls. The
 * `ceiling` node is always hidden and the `tree` node follows the date
 * (December only). Name chips
 * are owned by the avatar layer (see labels.ts), not by the room model.
 */

import { Box3, Group, Vector3, type Object3D } from 'three';
import { backWalls, type ViewIndex, type WallSide } from './camera';
import {
  SEAT_CUSHION_HEIGHT,
  createSeatLayer,
  disposeObject,
  specSeatAnchor,
  type RoomScene,
  type SeatAnchor
} from './scene';
import type { RoomSpec } from './spec';
import { isTreeSeason } from './seasonal';

/** One `wall-<side>` node of the theme model, when present. */
type WallNodes = Partial<Record<WallSide, Object3D>>;

export function findWallNodes(model: Object3D, suffix = ''): WallNodes {
  const walls: WallNodes = {};
  for (const side of ['n', 'e', 's', 'w'] as const) {
    const node = model.getObjectByName(`wall-${side}${suffix}`);
    if (node) {
      walls[side] = node;
    }
  }
  return walls;
}

/**
 * Seat anchor from a `chair-<n>` node. The theme glbs bake the chair geometry
 * at its world position, so the node origin is not the chair: the bounding box
 * centre is. The cushion is a fixed 48 cm because the box also contains the
 * backrest; a missing or empty chair node falls back to the room spec.
 */
export function chairSeatAnchor(
  chair: Object3D | null,
  fallback: SeatAnchor,
  cushionHeight = SEAT_CUSHION_HEIGHT
): SeatAnchor {
  if (!chair) {
    return fallback;
  }
  const box = new Box3().setFromObject(chair);
  if (
    !Number.isFinite(box.min.x) ||
    !Number.isFinite(box.max.x) ||
    box.max.x - box.min.x < 0.01 ||
    box.max.z - box.min.z < 0.01
  ) {
    return fallback;
  }
  return {
    position: new Vector3(
      (box.min.x + box.max.x) / 2,
      0,
      (box.min.z + box.max.z) / 2
    ),
    facing: fallback.facing,
    height: cushionHeight
  };
}

export function themeSeatAnchors(
  spec: RoomSpec,
  model: Object3D
): Map<number, SeatAnchor> {
  const anchors = new Map<number, SeatAnchor>();
  model.updateMatrixWorld(true);
  for (const seat of spec.seats) {
    const chair = model.getObjectByName(`chair-${seat.number}`);
    anchors.set(
      seat.number,
      chairSeatAnchor(chair ?? null, specSeatAnchor(seat))
    );
  }
  return anchors;
}

/**
 * Build a RoomScene around an already-loaded theme glb. The gltf root keeps
 * its authored transform: metres, y up, north wall at z = 0, west wall at
 * x = 0, chairs named chair-1 .. chair-10.
 */
export function buildThemeRoomScene(spec: RoomSpec, model: Object3D): RoomScene {
  const root = new Group();
  root.name = 'room';
  root.add(model);

  const walls = findWallNodes(model);
  const lowWalls = findWallNodes(model, '-low');
  model.updateMatrixWorld(true);
  const anchors = themeSeatAnchors(spec, model);
  const seatLayer = createSeatLayer(root, spec, anchors);

  // Chairs are part of the theme model. Move each under its seat hotspot so a
  // tap on the chair resolves to seat-<n>, exactly like the furniture scene.
  for (const seat of spec.seats) {
    const group = root.getObjectByName(`seat-${seat.number}`);
    const chair = model.getObjectByName(`chair-${seat.number}`);
    if (group && chair) {
      group.attach(chair);
    }
  }

  function setView(k: ViewIndex): void {
    const back = backWalls(k);
    for (const side of ['n', 'e', 's', 'w'] as const) {
      const wall = walls[side];
      if (wall) {
        wall.visible = back.includes(side);
      }
      const low = lowWalls[side];
      if (low) {
        low.visible = !back.includes(side);
      }
    }
  }

  // The suspended ceiling is modelled for the photo comparisons; the room
  // view looks in from above, so it never shows.
  const ceiling = model.getObjectByName('ceiling');
  if (ceiling) {
    ceiling.visible = false;
  }

  // The Christmas tree stands in the room only in December.
  const tree = model.getObjectByName('tree');
  function setDate(date: string): void {
    if (tree) {
      tree.visible = isTreeSeason(date);
    }
  }

  for (const seat of spec.seats) {
    seatLayer.setSeatState(seat.number, 'free', false);
  }
  setView(0);
  setDate(new Date().toISOString().slice(0, 10));

  return {
    root,
    setView,
    setDate,
    setSeatState: seatLayer.setSeatState,
    setOccupied: seatLayer.setOccupied,
    seatAnchor: seatLayer.seatAnchor,
    dispose: () => disposeObject(root)
  };
}
