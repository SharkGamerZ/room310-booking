/**
 * Where people can stand in the rebuilt habbo room (metres, x along the window
 * wall, z towards the door). Shared by the dev-only day mockup (day-mockup.ts)
 * and the wall display's walking visitors; kept in its own tiny module so the
 * display does not pull the mockup in.
 */

/** Floor footprint a standing person needs, metres (half the body width). */
export const STANDING_RADIUS = 0.17;

/**
 * Where nobody can stand in the rebuilt room: axis-aligned floor rectangles in
 * metres, measured from the room.glb geometry (everything between 5 cm and
 * 1.5 m above the floor, 5 cm cells), then padded by a few cm. The coat rack
 * and the backpack beside it sit at x 0.45..1.0, which `spec.ts` does not know
 * about. Chairs are listed even when empty.
 */
export const KEEP_OUT: readonly { id: string; x0: number; x1: number; z0: number; z1: number }[] = [
  { id: 'box-corner', x0: 0.0, x1: 0.6, z0: 0.0, z1: 0.32 },
  { id: 'chair-1', x0: 0.15, x1: 0.8, z0: 0.45, z1: 1.1 },
  { id: 'chair-2', x0: 0.95, x1: 1.6, z0: 0.45, z1: 1.15 },
  { id: 'chair-3', x0: 3.7, x1: 4.35, z0: 0.55, z1: 1.25 },
  { id: 'chair-4', x0: 4.5, x1: 5.15, z0: 0.55, z1: 1.25 },
  { id: 'chair-5', x0: 5.3, x1: 5.95, z0: 0.55, z1: 1.25 },
  { id: 'desks-AB', x0: 0.0, x1: 1.7, z0: 1.05, z1: 2.75 },
  { id: 'desk-C', x0: 3.45, x1: 4.45, z0: 1.05, z1: 2.8 },
  { id: 'desks-DE', x0: 4.4, x1: 6.0, z0: 1.05, z1: 2.95 },
  { id: 'object-column', x0: 1.55, x1: 2.35, z0: 0.55, z1: 2.85 },
  { id: 'drawers-column', x0: 3.05, x1: 3.7, z0: 0.85, z1: 2.8 },
  { id: 'chair-6', x0: 0.15, x1: 0.8, z0: 2.65, z1: 3.3 },
  { id: 'chair-7', x0: 0.95, x1: 1.6, z0: 2.65, z1: 3.3 },
  { id: 'chair-8', x0: 3.7, x1: 4.35, z0: 2.75, z1: 3.4 },
  { id: 'chair-9', x0: 4.5, x1: 5.2, z0: 2.85, z1: 3.55 },
  { id: 'chair-10', x0: 5.3, x1: 5.95, z0: 2.75, z1: 3.4 },
  { id: 'coat-rack', x0: 0.4, x1: 1.05, z0: 3.2, z1: 3.8 },
  { id: 'backpack-left', x0: 1.55, x1: 1.8, z0: 2.95, z1: 3.2 },
  { id: 'backpack-right', x0: 4.3, x1: 4.55, z0: 3.0, z1: 3.25 },
  // Walls: the window wall, the cupboards along the door wall, both side walls.
  { id: 'wall-n', x0: -1, x1: 7, z0: -1, z1: 0.05 },
  { id: 'wall-s', x0: -1, x1: 7, z0: 3.65, z1: 5 },
  { id: 'wall-w', x0: -1, x1: 0.05, z0: -1, z1: 5 },
  { id: 'wall-e', x0: 5.95, x1: 7, z0: -1, z1: 5 }
];

/** Names of the obstacles a standing person at (x, z) would stand inside. */
export function standingBlockers(x: number, z: number, radius = STANDING_RADIUS): string[] {
  return KEEP_OUT.filter((rect) => {
    const dx = Math.max(rect.x0 - x, 0, x - rect.x1);
    const dz = Math.max(rect.z0 - z, 0, z - rect.z1);
    return Math.hypot(dx, dz) < radius;
  }).map((rect) => rect.id);
}
