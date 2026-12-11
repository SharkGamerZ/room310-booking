import { KEEP_OUT } from '../../src/lib/room3d/keep-out';
import { planVisit, WALK_RADIUS } from '../../src/lib/room3d/walk';
import { roomSpec } from '../../src/lib/room3d/spec';

const round = (value: number): number => Math.round(value * 1e6) / 1e6;

/** The furniture footprints and the door-to-seat routes the walkers follow: tv-pi/tests/golden-paths.json. */
export function goldenPaths() {
  const routes: Record<string, { x: number; z: number }[] | null> = {};
  for (const seat of roomSpec().seats) {
    const plan = planVisit({ x: seat.x / 100, z: seat.y / 100 }, 30);
    routes[String(seat.number)] = plan ? plan.pathIn.map((p) => ({ x: round(p.x), z: round(p.z) })) : null;
  }
  const chat = planVisit(null, 30);
  routes.chat = chat ? chat.pathIn.map((p) => ({ x: round(p.x), z: round(p.z) })) : null;
  return {
    walkRadius: WALK_RADIUS,
    keepOut: KEEP_OUT.map((r) => ({ id: r.id, x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 })),
    routes
  };
}
