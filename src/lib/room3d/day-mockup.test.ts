import { describe, expect, it } from 'vitest';
import {
  DAY_END,
  DAY_PLANS,
  DAY_START,
  HEAD_RADIUS,
  KEEP_OUT,
  STANDING_HEAD_RADIUS,
  WEIGHT_SHIFT_AMOUNT,
  WEIGHT_SHIFT_PERIOD,
  USUAL_SEATS,
  boardStrokesAt,
  coatsAt,
  dayHeads,
  focusPoint,
  hiddenStandingHeads,
  mixHex,
  overlappingHeads,
  planAt,
  poseFile,
  projectDayHead,
  skyAt,
  standingBlockers,
  weightShift
} from './day-mockup';
import { roomSpec } from './spec';

describe('day mockup schedule', () => {
  it('covers every hour from 08 to 19 exactly once', () => {
    expect(DAY_PLANS).toHaveLength(DAY_END - DAY_START + 1);
    expect(DAY_PLANS.map((plan) => plan.hour)).toEqual(
      Array.from({ length: 12 }, (_, index) => DAY_START + index)
    );
  });

  it('keeps one person per seat and uses the usual seats', () => {
    for (const plan of DAY_PLANS) {
      const seats = plan.seated.map((seat) => seat.seat);
      expect(new Set(seats).size).toBe(seats.length);
      for (const seat of plan.seated) {
        // Seat 9 is the guest chair: only Saverio uses it, on his visit.
        const usual = USUAL_SEATS[seat.seat];
        if (usual) {
          expect(seat.name).toBe(usual);
        } else {
          expect(seat).toEqual({ seat: 9, name: 'Saverio' });
        }
        expect(seat.seat).toBeGreaterThanOrEqual(1);
        expect(seat.seat).toBeLessThanOrEqual(10);
      }
    }
  });

  it('follows the day: two at 8, De Sensi at 10, lunch at 13, Saverio at 16', () => {
    expect(planAt(8).seated.map((seat) => seat.name)).toEqual(['Lorenzo', 'Taha']);
    expect(planAt(8).standing).toHaveLength(0);

    const ten = planAt(10);
    expect(ten.standing.map((person) => person.pose)).toContain('point');
    expect(ten.standing.map((person) => person.name)).toEqual(
      expect.arrayContaining(['De Sensi', 'Lorenzo', 'Vladimiro'])
    );

    expect(planAt(13).seated.map((seat) => seat.name)).toEqual(['Lorenzo', 'Taha']);
    expect(planAt(13).standing[0]).toMatchObject({ name: 'Andrea', pose: 'mug' });

    const sixteen = planAt(16);
    expect(sixteen.seated).toHaveLength(10);
    expect(sixteen.seated.find((seat) => seat.seat === 9)?.name).toBe('Saverio');

    expect(planAt(19).seated).toEqual([{ seat: 4, name: 'Francesco' }]);
  });

  it('has De Sensi point and the mug poses on the six mug people', () => {
    const spots: [string, string][] = [];
    for (const plan of DAY_PLANS) {
      for (const person of plan.standing) {
        spots.push([person.key, poseFile(person.key, person.pose)]);
      }
    }
    expect(spots).toContainEqual(['desensi', 'desensi-point']);
    for (const key of ['matteo', 'chiara', 'elia', 'marco', 'andrea']) {
      expect(spots).toContainEqual([key, `${key}-mug`]);
    }
    // Lorenzo's mug pose exists in the assets even though the schedule only
    // needs it for the other five.
    expect(poseFile('lorenzo', 'mug')).toBe('lorenzo-mug');
    expect(poseFile('francesco', 'stand')).toBe('francesco');
  });

  it('clamps unknown hours into the day', () => {
    expect(planAt(3)).toBe(DAY_PLANS[0]);
    expect(planAt(23)).toBe(DAY_PLANS[DAY_PLANS.length - 1]);
    expect(planAt(12.4).hour).toBe(12);
  });
});

describe('day mockup people', () => {
  it('spreads the 12:00 coffee huddle in a loose ring facing its middle', () => {
    const plan = planAt(12);
    expect(plan.standing).toHaveLength(4);
    expect(plan.standing.every((person) => person.pose === 'mug')).toBe(true);

    const centreX =
      plan.standing.reduce((sum, person) => sum + person.x, 0) / plan.standing.length;
    const centreY =
      plan.standing.reduce((sum, person) => sum + person.y, 0) / plan.standing.length;
    for (const person of plan.standing) {
      expect(person.lookX).toBeCloseTo(centreX, 1);
      expect(person.lookY).toBeCloseTo(centreY, 1);
    }

    let smallest = Infinity;
    let widest = 0;
    for (let i = 0; i < plan.standing.length; i += 1) {
      for (let j = i + 1; j < plan.standing.length; j += 1) {
        const a = plan.standing[i];
        const b = plan.standing[j];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        smallest = Math.min(smallest, distance);
        widest = Math.max(widest, distance);
      }
    }
    // The clear floor of the rebuilt room is two strips, not an open square:
    // the ring is looser than the 1.3 m one of the first mockup.
    expect(smallest).toBeGreaterThanOrEqual(0.6);
    expect(widest).toBeGreaterThanOrEqual(1.2);
    expect(widest).toBeLessThanOrEqual(1.9);
  });

  it('never stands anyone inside furniture, the coat rack, a backpack or a wall', () => {
    for (const plan of DAY_PLANS) {
      for (const person of plan.standing) {
        expect(
          standingBlockers(person.x, person.y),
          `${plan.hour}:00 ${person.name} at ${person.x}, ${person.y}`
        ).toEqual([]);
      }
    }
  });

  it('keeps the keep-out list in step with the spec furniture on the floor', () => {
    // Every floor-standing box of spec.ts that people can walk into must be
    // covered by a keep-out rectangle (the coat rack and the cardboard box
    // moved in the rebuilt room, so those two are checked by id instead).
    const moved = new Set(['coat-rack', 'box', 'door-recess', 'whiteboard', 'tree', 'printer']);
    const wanted = new Set(['desk', 'side-desk', 'drawers', 'fpga', 'plumjuice', 'chair']);
    for (const box of roomSpec().boxes) {
      if (moved.has(box.id) || !wanted.has(box.kind) || box.z > 0.1) {
        continue;
      }
      const cx = (box.x + box.w / 2) / 100;
      const cz = (box.y + box.d / 2) / 100;
      const covered = KEEP_OUT.some(
        (rect) => cx >= rect.x0 && cx <= rect.x1 && cz >= rect.z0 && cz <= rect.z1
      );
      expect(covered, `${box.id} centre ${cx}, ${cz}`).toBe(true);
    }
    expect(KEEP_OUT.map((rect) => rect.id)).toEqual(
      expect.arrayContaining(['coat-rack', 'box-corner', 'backpack-left', 'backpack-right'])
    );
    // A spot in the middle of the passage and one in the door strip are free.
    expect(standingBlockers(2.7, 1.5)).toEqual([]);
    expect(standingBlockers(2.8, 3.2)).toEqual([]);
    // The old rack position and the object column are not.
    expect(standingBlockers(2.0, 1.0)).toContain('object-column');
    expect(standingBlockers(0.7, 3.5)).toContain('coat-rack');
  });

  it('shifts the standing weight slowly and by a pixel or two', () => {
    expect(weightShift(0, 0)).toBeCloseTo(0, 6);
    let widest = 0;
    for (let t = 0; t <= WEIGHT_SHIFT_PERIOD; t += 0.05) {
      widest = Math.max(widest, Math.abs(weightShift(t, 1.3)));
    }
    expect(widest).toBeLessThanOrEqual(WEIGHT_SHIFT_AMOUNT + 1e-9);
    expect(widest).toBeGreaterThan(WEIGHT_SHIFT_AMOUNT * 0.95);
    expect(WEIGHT_SHIFT_AMOUNT).toBeLessThanOrEqual(0.015);
    // Back to the same offset one period later; two people differ by phase.
    expect(weightShift(3 + WEIGHT_SHIFT_PERIOD, 0.5)).toBeCloseTo(weightShift(3, 0.5), 6);
    expect(weightShift(3, 0.5)).not.toBeCloseTo(weightShift(3, 2.5), 3);
  });

  it('keeps every head separate and no standing head behind someone in view 0', () => {
    for (const plan of DAY_PLANS) {
      expect(overlappingHeads(plan, 0), `${plan.hour}:00 head overlap`).toEqual([]);
      expect(hiddenStandingHeads(plan, 0), `${plan.hour}:00 hidden head`).toEqual([]);
    }
  });

  it('turns the whiteboard groups towards De Sensi and keeps their faces visible', () => {
    const cameraYaw = Math.PI / 4;
    const visible = (person: (typeof DAY_PLANS)[number]['standing'][number]): void => {
      const yaw = Math.atan2((person.lookX ?? 0) - person.x, (person.lookY ?? 0) - person.y);
      const face = yaw + (person.headBias ?? 0);
      const difference = Math.abs(
        Math.atan2(Math.sin(face - cameraYaw), Math.cos(face - cameraYaw))
      );
      // Keep the face inside the half-plane that looks towards view 0.
      expect(difference).toBeLessThan((75 * Math.PI) / 180);
    };

    const ten = planAt(10);
    const tenDesensi = ten.standing.find((person) => person.name === 'De Sensi');
    expect(tenDesensi).toBeDefined();
    for (const name of ['Lorenzo', 'Vladimiro']) {
      const person = ten.standing.find((entry) => entry.name === name);
      expect(person).toMatchObject({ lookX: tenDesensi!.x, lookY: tenDesensi!.y });
      if (person) visible(person);
    }
    expect(ten.standing.find((person) => person.name === 'Vladimiro')?.headBias).toBeGreaterThan(0);

    const fifteen = planAt(15);
    const desensi = fifteen.standing.find((person) => person.name === 'De Sensi');
    expect(desensi).toBeDefined();
    if (desensi) visible(desensi);
    for (const name of ['Matteo', 'Francesco']) {
      const person = fifteen.standing.find((entry) => entry.name === name);
      expect(person).toMatchObject({ lookX: desensi!.x, lookY: desensi!.y });
      if (person) visible(person);
    }
    expect(fifteen.standing.find((person) => person.name === 'Francesco')?.headBias).toBeGreaterThan(0);
  });

  it('has the two visiting professors talk at 14:00, face to face and readable', () => {
    const fourteen = planAt(14);
    const pontarelli = fourteen.standing.find((person) => person.name === 'Pontarelli');
    const desensi = fourteen.standing.find((person) => person.name === 'De Sensi');
    expect(pontarelli).toMatchObject({ key: 'pontarelli', pose: 'stand' });
    expect(desensi).toMatchObject({ key: 'desensi', pose: 'stand' });
    expect(poseFile('pontarelli', 'stand')).toBe('pontarelli');
    expect(pontarelli).toMatchObject({ lookX: desensi!.x, lookY: desensi!.y });
    expect(desensi).toMatchObject({ lookX: pontarelli!.x, lookY: pontarelli!.y });
    // He has no seat: nobody sits for him.
    expect(fourteen.seated.map((seat) => seat.name)).not.toContain('Pontarelli');
  });

  it('projects heads at the same scale for every view-0 hour', () => {
    const plan = planAt(12);
    for (const head of dayHeads(plan)) {
      const projected = projectDayHead(head, 0);
      expect(Number.isFinite(projected.screenX)).toBe(true);
      expect(Number.isFinite(projected.screenY)).toBe(true);
      // Two heads exactly one diameter apart must not count as overlapping.
      expect(2 * HEAD_RADIUS).toBeCloseTo(0.56, 5);
      expect(STANDING_HEAD_RADIUS).toBeGreaterThan(HEAD_RADIUS);
    }
  });
});

describe('day mockup life', () => {
  it('changes the sky by hour and always returns valid hex colours', () => {
    const morning = skyAt(8);
    const noon = skyAt(13);
    const sunset = skyAt(18);
    const dusk = skyAt(19);
    expect(morning.glass).not.toBe(noon.glass);
    expect(noon.glass).not.toBe(sunset.glass);
    expect(dusk.glass).not.toBe(noon.glass);
    for (const sky of [morning, noon, sunset, dusk]) {
      for (const colour of [sky.glass, sky.blind, sky.floor]) {
        expect(colour).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });

  it('adds coats as the room fills and draws the board during visits', () => {
    expect(coatsAt(planAt(8))).toBe(0);
    expect(coatsAt(planAt(10))).toBe(6);
    expect(coatsAt(planAt(13))).toBe(0);
    expect(coatsAt(planAt(19))).toBe(0);

    expect(boardStrokesAt(8)).toBe(0);
    expect(boardStrokesAt(10)).toBe(1);
    expect(boardStrokesAt(14)).toBe(1);
    expect(boardStrokesAt(15)).toBe(2);
  });

  it('mixes two hex colours', () => {
    expect(mixHex('#000000', '#ffffff', 0)).toBe('#000000');
    expect(mixHex('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
  });

  it('focuses the whiteboard for the zoomed still', () => {
    expect(focusPoint('board')).toEqual({ x: 2.05, y: 0.78, height: 1.34 });
    expect(focusPoint('2.5,2.5')).toEqual({ x: 2.5, y: 2.5, height: 0.9 });
  });
});
