import { describe, expect, it } from 'vitest';
import { roomSpec } from './spec';
import {
  CHAT_SPOT,
  DOOR_FX,
  DOOR_INSIDE,
  DOOR_OUTSIDE,
  headingTo,
  isWalkable,
  lineIsFree,
  pathLength,
  planDuration,
  planPath,
  planVisit,
  pointAlong,
  STOP_RADIUS,
  stopNearSeat,
  visitPose,
  WALK_SPEED
} from './walk';

const seatPoint = (number: number) => {
  const seat = roomSpec().seats.find((entry) => entry.number === number)!;
  return { x: seat.x / 100, z: seat.y / 100 };
};

describe('floor', () => {
  it('has free floor at the door and the chat spot, none inside furniture', () => {
    expect(isWalkable(DOOR_OUTSIDE.x, DOOR_OUTSIDE.z)).toBe(true);
    expect(isWalkable(DOOR_INSIDE.x, DOOR_INSIDE.z)).toBe(true);
    expect(isWalkable(CHAT_SPOT.x, CHAT_SPOT.z)).toBe(true);
    expect(isWalkable(0.8, 1.9)).toBe(false); // desks A/B
    expect(isWalkable(4.0, 1.9)).toBe(false); // desk C
    expect(isWalkable(3.0, 3.7)).toBe(true); // doorway
    expect(isWalkable(1.0, 3.7)).toBe(false); // wall beside the door
  });
});

describe('planPath', () => {
  it('goes from the door to the chat spot on free floor only', () => {
    const path = planPath(DOOR_OUTSIDE, CHAT_SPOT)!;
    expect(path[0]).toEqual(DOOR_OUTSIDE);
    expect(path[path.length - 1]).toEqual(CHAT_SPOT);
    for (let k = 1; k < path.length; k += 1) {
      expect(lineIsFree(path[k - 1], path[k])).toBe(true);
    }
    // Straight line is 2.1 m; a path through the doorway cannot be much longer.
    expect(pathLength(path)).toBeLessThan(2.8);
  });

  it('is symmetric in length', () => {
    const there = planPath(DOOR_OUTSIDE, CHAT_SPOT)!;
    const back = planPath(CHAT_SPOT, DOOR_OUTSIDE)!;
    expect(Math.abs(pathLength(there) - pathLength(back))).toBeLessThan(0.25);
  });

  it('returns null for a goal that cannot be reached at all', () => {
    expect(planPath(DOOR_OUTSIDE, { x: 40, z: 40 })).toBeNull(); // far outside the room
  });
});

describe('stopNearSeat', () => {
  it('finds a free, reachable spot near almost every seat', () => {
    let found = 0;
    for (const seat of roomSpec().seats) {
      const point = seatPoint(seat.number);
      const stop = stopNearSeat(point, DOOR_OUTSIDE);
      if (!stop) continue; // seat 10 is walled in by its chair and the east wall
      found += 1;
      expect(isWalkable(stop.spot.x, stop.spot.z, STOP_RADIUS), `seat ${seat.number}`).toBe(true);
      expect(Math.hypot(stop.spot.x - point.x, stop.spot.z - point.z)).toBeLessThanOrEqual(1.36);
      for (let k = 1; k < stop.path.length; k += 1) {
        expect(lineIsFree(stop.path[k - 1], stop.path[k])).toBe(true);
      }
    }
    expect(found).toBeGreaterThanOrEqual(8);
  });

  it('plans fast: the whole table of seats in well under a second', () => {
    const t0 = performance.now();
    for (const seat of roomSpec().seats) stopNearSeat(seatPoint(seat.number), DOOR_OUTSIDE);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe('visit timeline', () => {
  const plan = planVisit(seatPoint(6), 20)!;

  it('plans every seat and the chat spot', () => {
    for (const seat of roomSpec().seats) expect(planVisit(seatPoint(seat.number), 10)).not.toBeNull();
    expect(planVisit(null, 10)).not.toBeNull();
  });

  it('pops in at the door, walks, stands, walks back and shrinks out', () => {
    const lengthIn = pathLength(plan.pathIn);
    const walkIn = lengthIn / WALK_SPEED;
    expect(visitPose(plan, -1).state).toBe('gone');
    expect(visitPose(plan, 0).scale).toBe(0);
    expect(visitPose(plan, DOOR_FX / 2).state).toBe('arriving');
    expect(visitPose(plan, DOOR_FX / 2).scale).toBeGreaterThan(0);
    expect(visitPose(plan, DOOR_FX + walkIn / 2)).toMatchObject({ state: 'walking-in', walking: true });
    const standing = visitPose(plan, DOOR_FX + walkIn + 5);
    expect(standing).toMatchObject({ state: 'standing', walking: false, scale: 1 });
    expect(standing.standFor).toBeCloseTo(5, 5);
    const outStart = DOOR_FX + walkIn + plan.stay;
    expect(visitPose(plan, outStart + 1).state).toBe('walking-out');
    const total = planDuration(plan);
    expect(visitPose(plan, total - DOOR_FX / 2).state).toBe('leaving');
    expect(visitPose(plan, total + 1)).toMatchObject({ state: 'gone', scale: 0 });
  });

  it('starts and ends at the door and stands where the plan says', () => {
    const start = visitPose(plan, DOOR_FX);
    expect(start.x).toBeCloseTo(DOOR_OUTSIDE.x, 3);
    expect(start.z).toBeCloseTo(DOOR_OUTSIDE.z, 3);
    const stop = plan.pathIn[plan.pathIn.length - 1];
    const standing = visitPose(plan, DOOR_FX + pathLength(plan.pathIn) / WALK_SPEED + 1);
    expect(standing.x).toBeCloseTo(stop.x, 3);
    expect(standing.z).toBeCloseTo(stop.z, 3);
  });

  it('turns to face the seat while standing', () => {
    const stop = plan.pathIn[plan.pathIn.length - 1];
    const standing = visitPose(plan, DOOR_FX + pathLength(plan.pathIn) / WALK_SPEED + 3);
    const wanted = headingTo(stop, plan.look);
    const delta = Math.atan2(Math.sin(standing.yaw - wanted), Math.cos(standing.yaw - wanted));
    expect(Math.abs(delta)).toBeLessThan(0.01);
  });

  it('never leaves the floor: every sampled pose is on free floor or in the doorway', () => {
    const total = planDuration(plan);
    for (let t = 0; t <= total; t += 0.25) {
      const pose = visitPose(plan, t);
      expect(isWalkable(pose.x, pose.z), `t=${t}`).toBe(true);
    }
  });

  it('pointAlong clamps to the ends', () => {
    const path = [{ x: 0, z: 0 }, { x: 3, z: 4 }];
    expect(pointAlong(path, -1)).toEqual({ x: 0, z: 0 });
    expect(pointAlong(path, 2.5)).toEqual({ x: 1.5, z: 2 });
    expect(pointAlong(path, 99)).toEqual({ x: 3, z: 4 });
  });
});
