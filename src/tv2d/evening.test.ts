import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EVENING_STAGGER_SECONDS, planEveningLeave, presentMap, type Entry } from './anim';
import { OfficeClock } from './clock';
import { DIM_FADE_SECONDS, Director, type Painter, type View, type WalkerPose } from './director';
import { Layout, type LayoutData } from './layout';
import type { Rect } from './rect';
import {
  LEAVE_HOUR,
  WAKE_HOUR,
  closedScreen,
  dimmedAt,
  isLeaveTime,
  secondsToDimChange,
  type PiPayload,
  type Stretch
} from './schedule';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const layout = Layout.load(JSON.parse(readFileSync(path.join(ROOT, 'public/tv-pi/layout.json'), 'utf8')) as LayoutData);

const h = (hour: number, minute = 0, second = 0): number => hour * 3600 + minute * 60 + second;

// Six people booked until 20:00 (the end of the booking day) and one who goes home at 17:00.
const ROSTER: Stretch[] = [
  { seat: 1, name: 'Lorenzo', sprite: 'lorenzo', from: 8, to: 20 },
  { seat: 2, name: 'Chiara', sprite: 'chiara', from: 8, to: 20 },
  { seat: 3, name: 'Matteo', sprite: 'matteo', from: 8, to: 20 },
  { seat: 6, name: 'Taha', sprite: 'taha', from: 8, to: 20 },
  { seat: 7, name: 'Elia', sprite: 'elia', from: 8, to: 20 },
  { seat: 9, name: 'Marco', sprite: 'marco', from: 8, to: 20 },
  { seat: 4, name: 'Andrea', sprite: 'andrea', from: 8, to: 17 }
];

// Wednesday 10 June 2026, Rome; next day Thursday.
function makePayload(overrides: Partial<PiPayload> = {}): PiPayload {
  return {
    v: 1,
    version: 7,
    serverTime: '2026-06-10T09:00:00Z',
    date: '2026-06-10',
    seconds: h(11),
    phase: 'open',
    open: [8, 20],
    next: '2026-06-11',
    closed: null,
    roster: ROSTER,
    nextRoster: [{ seat: 2, name: 'Chiara', sprite: 'chiara', from: 9, to: 17 }],
    ...overrides
  };
}

class FakePainter implements Painter {
  width = 1280;
  height = 1024;
  full = 0;
  partial = 0;
  idleCalls = 0;
  idle = false;
  dim = 0;
  maxDim = 0;
  levels: number[] = [];
  lastView: View | null = null;
  lastWalkers: readonly WalkerPose[] = [];
  seenWalkers = 0;

  buildBase(view: View): void {
    this.lastView = view;
    this.idle = view.present.length > 0;
  }
  setPeople(): Rect[] {
    return [];
  }
  tickIdle(): Rect[] {
    this.idleCalls += 1;
    return this.idle ? [{ x: 10, y: 10, w: 20, h: 20 }] : [];
  }
  ambientTick(): Rect[] {
    return [];
  }
  ambientNextDue(): number | null {
    return null;
  }
  nextIdleDue(): number | null {
    return this.idle ? 0.02 : null;
  }
  paint(_dirty: readonly Rect[], walkers: readonly WalkerPose[]): void {
    this.partial += 1;
    this.lastWalkers = walkers;
    this.seenWalkers = Math.max(this.seenWalkers, walkers.length);
  }
  paintFull(walkers: readonly WalkerPose[]): void {
    this.full += 1;
    this.lastWalkers = walkers;
    this.seenWalkers = Math.max(this.seenWalkers, walkers.length);
  }
  setDim(level: number): void {
    this.dim = level;
    this.maxDim = Math.max(this.maxDim, level);
    this.levels.push(level);
  }
  forgetWalkers(): void {
    this.lastWalkers = [];
  }
  message(): void {}
}

function setup(initial: PiPayload) {
  let nowMs = 1_000_000;
  const clock = new OfficeClock(() => nowMs);
  const painter = new FakePainter();
  let fetches = 0;
  const director = new Director({ clock, painter, layout, nowMs: () => nowMs, animate: true, onNeedFetch: () => (fetches += 1) });
  director.setPayload(initial);
  /** Run the loop for `seconds`, the way app.ts does: tick, then sleep until the next due moment. */
  const run = (seconds: number): number => {
    const end = nowMs + seconds * 1000;
    let ticks = 0;
    while (nowMs < end) {
      director.tick();
      ticks += 1;
      const wait = director.nextDue() * 1000;
      nowMs = Math.min(end, nowMs + (director.animating() ? Math.max(16, wait) : Math.max(50, wait)));
    }
    return ticks;
  };
  return { director, painter, run, fetches: () => fetches };
}

describe('the display schedule: leave and wake hours', () => {
  const payload = makePayload;
  it('keeps the display constants apart from the booking hours', () => {
    expect(LEAVE_HOUR).toBe(19);
    expect(WAKE_HOUR).toBe(7);
  });

  it('dims from LEAVE_HOUR to WAKE_HOUR on an office day', () => {
    const p = payload();
    expect(dimmedAt(p, '2026-06-10', h(6, 59, 59))).toBe(true);
    expect(dimmedAt(p, '2026-06-10', h(7))).toBe(false);
    expect(dimmedAt(p, '2026-06-10', h(12))).toBe(false);
    expect(dimmedAt(p, '2026-06-10', h(18, 59, 59))).toBe(false);
    expect(dimmedAt(p, '2026-06-10', h(19))).toBe(true);
    expect(dimmedAt(p, '2026-06-10', h(23, 59))).toBe(true);
  });

  it('dims all day on a weekend and on a closed day', () => {
    const weekend = payload({ date: '2026-06-13', phase: 'closed', roster: [], next: '2026-06-15' });
    expect(dimmedAt(weekend, '2026-06-13', h(12))).toBe(true);
    const festa = payload({ phase: 'closed', closed: 'Festa', roster: [] });
    expect(dimmedAt(festa, '2026-06-10', h(10))).toBe(true);
    // Sunday as the clock rolls over, before the next poll: still closed.
    expect(dimmedAt(payload({ next: '2026-06-15' }), '2026-06-14', h(12))).toBe(true);
    expect(dimmedAt(null, '2026-06-10', h(12))).toBe(true);
  });

  it('starts the walk-out only on an open day at or after LEAVE_HOUR', () => {
    const p = payload();
    expect(isLeaveTime(p, '2026-06-10', h(18, 59, 59))).toBe(false);
    expect(isLeaveTime(p, '2026-06-10', h(19))).toBe(true);
    expect(isLeaveTime(p, '2026-06-10', h(19, 59, 59))).toBe(true);
    expect(isLeaveTime(p, '2026-06-10', h(21))).toBe(true); // nobody is left to send out, but the day is not closed
    expect(isLeaveTime(payload({ date: '2026-06-13', phase: 'closed' }), '2026-06-13', h(19, 30))).toBe(false);
  });

  it('counts the seconds to the next change of the dim', () => {
    expect(secondsToDimChange(h(3))).toBe(h(4));
    expect(secondsToDimChange(h(7))).toBe(h(12));
    expect(secondsToDimChange(h(18, 59, 30))).toBe(30);
    expect(secondsToDimChange(h(23))).toBe(h(8));
  });

  it('shows the after-hours screen for the room emptied at LEAVE_HOUR', () => {
    const info = closedScreen(payload(), '2026-06-10', h(19, 5), true);
    expect(info.kind).toBe('after');
    expect(info.ribbon).toBe('CLOSED FOR TODAY');
    expect(info.night).toBe(true);
    expect(info.title).toBe('THURSDAY 11');
  });
});

describe('the evening walk-out plan', () => {
  const people = presentMap(ROSTER as Entry[]);

  it('sends everyone out, however many, one after another', () => {
    const plan = planEveningLeave(people);
    expect(plan).toHaveLength(ROSTER.length);
    expect(plan.every((tr) => tr.kind === 'leave' && tr.animated)).toBe(true);
    const delays = plan.map((tr) => tr.delay);
    for (let i = 1; i < delays.length; i += 1) expect(delays[i]).toBeGreaterThan(delays[i - 1] + EVENING_STAGGER_SECONDS - 0.61);
    expect(delays[0]).toBeLessThan(0.6);
  });
});

describe.each([
  [8, 20],
  [7, 19]
])('Director: the evening walk-out and the night dim, booking day %i to %i', (opens, closes) => {
  const payload = (overrides: Partial<PiPayload> = {}): PiPayload => makePayload({ open: [opens, closes], ...overrides });
  it('shows the people of the bookings before LEAVE_HOUR', () => {
    const { director, painter, run } = setup(payload({ seconds: h(18, 30) }));
    run(5);
    expect(director.drawnState).toBe('day');
    expect(painter.lastView?.present).toHaveLength(7 - 1); // Andrea went home at 17:00
    expect(painter.dim).toBe(0);
  });

  it('starts the walk-out at 19:00 and keeps the room lit while people leave', () => {
    const { director, painter, run } = setup(payload({ seconds: h(18, 59, 50) }));
    run(5);
    expect(painter.lastView?.present).toHaveLength(6);
    expect(painter.seenWalkers).toBe(0);
    run(10); // 19:00:05
    expect(director.drawnState).toBe('day');
    expect(painter.dim).toBe(0);
    expect(painter.seenWalkers).toBeGreaterThan(0);
    // Not a teleport: nobody is gone from the picture before they walked.
    expect(director.animating()).toBe(true);
  });

  it('empties the room one at a time, then fades to the dimmed night look', () => {
    const { director, painter, run } = setup(payload({ seconds: h(18, 59, 50) }));
    run(10 + 0.5);
    let most = 0;
    for (let i = 0; i < 400 && director.drawnState === 'day'; i += 1) {
      run(0.25);
      most = Math.max(most, painter.lastWalkers.length);
    }
    expect(director.drawnState).toBe('after');
    expect(painter.lastView?.present).toEqual([]);
    expect(painter.lastView?.ribbon).toBe('CLOSED FOR TODAY');
    expect(most).toBeGreaterThanOrEqual(2); // two people on the floor at once: a stream of leavers, not a wave
    expect(painter.dim).toBeLessThan(1); // the fade has only just begun
    run(DIM_FADE_SECONDS + 1);
    expect(painter.dim).toBe(1);
    expect(painter.lastWalkers).toEqual([]);
  });

  it('fades through the levels in between, not in one step', () => {
    const { painter, run } = setup(payload({ seconds: h(18, 59, 50) }));
    run(120);
    const between = painter.levels.filter((level) => level > 0.02 && level < 0.98);
    expect(between.length).toBeGreaterThanOrEqual(8);
    expect(painter.dim).toBe(1);
    for (let i = 1; i < painter.levels.length; i += 1) {
      if (painter.levels[i] !== 0) expect(painter.levels[i]).toBeGreaterThanOrEqual(painter.levels[i - 1]);
    }
  });

  it('goes straight to the dimmed empty room on a late load after 19:00', () => {
    const { director, painter, run } = setup(payload({ seconds: h(19, 30) }));
    director.tick();
    expect(director.drawnState).toBe('after');
    expect(painter.dim).toBe(1);
    expect(painter.lastView?.present).toEqual([]);
    expect(painter.seenWalkers).toBe(0);
    expect(painter.full).toBe(1);
    expect(painter.partial).toBe(0);
    run(30);
    expect(painter.seenWalkers).toBe(0);
    expect(painter.maxDim).toBe(1);
  });

  it('also goes straight to the dimmed room when the page loads at 19:00:05 with people booked', () => {
    const { painter, director } = setup(payload({ seconds: h(19, 0, 5) }));
    director.tick();
    expect(painter.dim).toBe(1);
    expect(painter.seenWalkers).toBe(0);
  });

  it('wakes at 07:00 with a fade back to the normal look', () => {
    const { director, painter, run, fetches } = setup(payload({ seconds: h(6, 59, 50) }));
    run(1);
    expect(painter.dim).toBe(1);
    expect(painter.lastView?.ribbon).toBe(`OPENS AT ${String(opens).padStart(2, '0')}:00`);
    const before = fetches();
    run(10 + DIM_FADE_SECONDS + 1);
    expect(painter.dim).toBe(0);
    expect(fetches()).toBeGreaterThan(before); // the roster is fetched at once in the morning
    expect(director.drawnState).toBe(opens === 8 ? 'before' : 'day');
  });

  it('shows people arriving as today once the office opens', () => {
    const { director, painter, run } = setup(payload({ seconds: h(8) - 10 }));
    run(1);
    expect(painter.dim).toBe(0);
    expect(director.drawnState).toBe(opens === 8 ? 'before' : 'day');
    run(30);
    expect(director.drawnState).toBe('day');
    expect(painter.seenWalkers).toBeGreaterThan(0);
  });

  it('is dimmed all day on Saturday and on a closed day', () => {
    const saturday = setup(payload({ date: '2026-06-13', phase: 'closed', seconds: h(12), roster: [], next: '2026-06-15' }));
    saturday.director.tick();
    expect(saturday.painter.dim).toBe(1);
    expect(saturday.director.drawnState).toBe('weekend');
    expect(saturday.painter.lastView?.present).toEqual([]);

    const festa = setup(payload({ phase: 'closed', closed: 'Festa', seconds: h(10), roster: [] }));
    festa.director.tick();
    expect(festa.painter.dim).toBe(1);
    expect(festa.director.drawnState).toBe('closed');
  });

  it('redraws about once a minute while dimmed and keeps no timer busy in between', () => {
    const { director, painter, run } = setup(payload({ seconds: h(21, 0, 5) }));
    director.tick();
    const fullBefore = painter.full;
    const idleBefore = painter.idleCalls;
    const ticks = run(10 * 60);
    expect(painter.full - fullBefore).toBeGreaterThanOrEqual(9);
    expect(painter.full - fullBefore).toBeLessThanOrEqual(11); // one redraw a minute, for the clock
    expect(painter.partial).toBe(0);
    expect(painter.idleCalls - idleBefore).toBeLessThanOrEqual(painter.full - fullBefore); // no idle loop, only each rebuild's own call
    expect(ticks).toBeLessThanOrEqual(25); // the loop sleeps between the minutes
    expect(director.animating()).toBe(false);
    expect(painter.lastView?.clock).toBe('21:10');
  });
});
