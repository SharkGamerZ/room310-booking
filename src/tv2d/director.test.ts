import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { OfficeClock } from './clock';
import { Director, type Painter, type View, type WalkerPose } from './director';
import { Layout, type LayoutData } from './layout';
import type { Rect } from './rect';
import type { PiPayload, Stretch } from './schedule';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const layout = Layout.load(JSON.parse(readFileSync(path.join(ROOT, 'public/tv-pi/layout.json'), 'utf8')) as LayoutData);

const ROSTER: Stretch[] = [
  { seat: 1, name: 'Lorenzo', sprite: 'lorenzo', from: 8, to: 17 },
  { seat: 6, name: 'Matteo', sprite: 'matteo', from: 9, to: 18 }
];
const NEXT_ROSTER: Stretch[] = [{ seat: 2, name: 'Chiara', sprite: 'chiara', from: 9, to: 17 }];

function payload(overrides: Partial<PiPayload> = {}): PiPayload {
  return {
    v: 1,
    version: 7,
    serverTime: '2026-06-10T09:00:00Z',
    date: '2026-06-10',
    seconds: 11 * 3600,
    phase: 'open',
    open: [7, 19],
    next: '2026-06-11',
    closed: null,
    roster: ROSTER,
    nextRoster: NEXT_ROSTER,
    ...overrides
  };
}

class FakePainter implements Painter {
  width = 1280;
  height = 1024;
  full = 0;
  partial = 0;
  idleCalls = 0;
  messages = 0;
  idle = false;
  lastView: View | null = null;
  lastWalkers: readonly WalkerPose[] = [];

  buildBase(view: View): void {
    this.lastView = view;
    this.idle = view.present.length > 0;
    this.lastWalkers = [];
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
  }

  paintFull(walkers: readonly WalkerPose[]): void {
    this.full += 1;
    this.lastWalkers = walkers;
  }

  forgetWalkers(): void {
    this.lastWalkers = [];
  }

  dim = 0;
  setDim(level: number): void {
    this.dim = level;
  }

  message(): void {
    this.messages += 1;
  }
}

function makeDirector(initial: PiPayload): { director: Director; painter: FakePainter; clock: () => number; advance: (ms: number) => void } {
  let nowMs = 1_000_000;
  const clock = new OfficeClock(() => nowMs);
  const painter = new FakePainter();
  const director = new Director({ clock, painter, layout, nowMs: () => nowMs, animate: true });
  director.setPayload(initial);
  return {
    director,
    painter,
    clock: () => nowMs,
    advance: (ms: number) => {
      nowMs += ms;
    }
  };
}

describe('Director: what is on screen', () => {
  it('chooses the closed screen for the evening, the weekend and a closed day', () => {
    const { director, painter, advance } = makeDirector(payload({ seconds: 22 * 3600 }));
    director.tick();
    expect(director.drawnState).toBe('after');
    expect(painter.lastView?.showNow).toBe(false);
    expect(painter.lastView?.title).toBe('THURSDAY 11');
    expect(painter.lastView?.present).toEqual([]);

    advance(1000);
    director.setPayload(payload({ date: '2026-06-13', phase: 'closed', seconds: 11 * 3600, roster: [], next: '2026-06-15' }));
    director.tick();
    expect(director.drawnState).toBe('weekend');
    expect(painter.lastView?.title).toBe('MONDAY 15');

    advance(1000);
    director.setPayload(
      payload({ date: '2026-06-08', phase: 'closed', seconds: 11 * 3600, roster: [], closed: 'Festa', next: '2026-06-09' })
    );
    director.tick();
    expect(director.drawnState).toBe('closed');
    expect(painter.lastView?.ribbon).toBe('FESTA');
  });

  it('draws the open day with the people of the table hour', () => {
    const { director, painter } = makeDirector(payload());
    director.tick();
    expect(director.drawnState).toBe('day');
    expect(painter.lastView?.showNow).toBe(true);
    expect(painter.lastView?.present.map((p) => p.name)).toEqual(['Lorenzo', 'Matteo']);
    expect(painter.lastView?.free).toBe(8);
  });
});

describe('Director: a person whose look changes', () => {
  it('draws the same person with the new art at their seat, without a walk-out and walk-in', () => {
    const { director, painter, advance } = makeDirector(payload());
    director.tick();
    expect(painter.lastView?.present.map((p) => p.sprite)).toEqual(['lorenzo', 'matteo']);

    // The next poll: Lorenzo changed his character, his repaint is ready (a skin id is just another art key).
    advance(15_000);
    const changed: Stretch[] = [{ ...ROSTER[0], sprite: 'lorenzo~abc', skin: 'lorenzo~abc' }, ROSTER[1]];
    director.setPayload(payload({ roster: changed }));
    director.tick();
    expect(painter.lastView?.present.map((p) => `${p.name}:${p.sprite}`)).toEqual(['Lorenzo:lorenzo~abc', 'Matteo:matteo']);
    expect(director.animating()).toBe(true); // idle loops only: nobody is walking
    expect(painter.lastWalkers).toEqual([]);

    // And back to the art when the repaint goes away.
    advance(15_000);
    director.setPayload(payload());
    director.tick();
    expect(painter.lastView?.present.map((p) => p.sprite)).toEqual(['lorenzo', 'matteo']);
  });
});

describe('Director: the frame budget', () => {
  it('redraws nothing while the screen is still', () => {
    // A June night: no people, no snow, no tree, no walkers. Only the clock changes, once a minute.
    const { director, painter, advance } = makeDirector(payload({ seconds: 22 * 3600 }));
    director.tick();
    expect(painter.full).toBe(1);
    expect(painter.partial).toBe(0);
    for (let i = 0; i < 10; i += 1) {
      advance(5000);
      director.tick();
    }
    expect(painter.full).toBe(1); // the next minute of the clock has not come yet
    expect(painter.partial).toBe(0);
  });

  it('reads the clock again when the minute turns', () => {
    const { director, painter, advance } = makeDirector(payload({ seconds: 22 * 3600 }));
    director.tick();
    advance(60_000);
    director.tick();
    expect(painter.full).toBe(2);
    expect(painter.lastView?.clock).toBe('22:01');
  });

  it('draws seated idle loops at most six times a second', () => {
    const { director, painter, advance } = makeDirector(payload());
    director.tick();
    painter.idleCalls = 0;
    painter.partial = 0;
    // Two seconds of a 60 Hz loop asking for a paint continuously.
    for (let i = 0; i < 121; i += 1) {
      advance(16);
      director.tick();
    }
    expect(director.animating()).toBe(true);
    expect(painter.idleCalls).toBeGreaterThanOrEqual(6);
    expect(painter.idleCalls).toBeLessThanOrEqual(14);
    expect(painter.partial).toBe(painter.idleCalls);
  });
});
