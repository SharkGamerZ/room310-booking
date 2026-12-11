import { describe, expect, it } from 'vitest';
import {
  BOARD_COLOURS,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BRUSH_SIZES,
  DrawHistory,
  ERASER_WIDTH_FACTOR,
  MARKER_WIDTH_FACTOR,
  MIN_POINT_DISTANCE,
  addPoint,
  paintAll,
  strokePaint,
  strokeWidth,
  toBoardPoint,
  type Op,
  type Stroke
} from './whiteboard-draw';

function stroke(partial: Partial<Stroke> = {}): Stroke {
  return {
    type: 'stroke',
    tool: 'pen',
    colour: '#1f5fbf',
    size: 6,
    pressure: false,
    points: [
      { x: 10, y: 10, p: 0.5 },
      { x: 40, y: 30, p: 0.5 }
    ],
    ...partial
  };
}

/** A recording stand-in for a canvas context. */
function recorder() {
  const calls: string[] = [];
  const ctx = new Proxy(
    {},
    {
      get: (_t, name: string) => {
        if (name === 'save' || name === 'restore') return () => calls.push(name);
        return (...args: unknown[]) => calls.push(`${name}(${args.length})`);
      },
      set: (_t, name: string, value: unknown) => {
        calls.push(`${name}=${String(value)}`);
        return true;
      }
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe('tool set', () => {
  it('offers at least 8 colours and 3 brush sizes', () => {
    expect(BOARD_COLOURS.length).toBeGreaterThanOrEqual(8);
    expect(BRUSH_SIZES.length).toBeGreaterThanOrEqual(3);
    expect(BRUSH_SIZES.length).toBeLessThanOrEqual(4);
    const names = BOARD_COLOURS.map((c) => c.id);
    for (const required of ['black', 'blue', 'red', 'green']) {
      expect(names).toContain(required);
    }
    expect(new Set(BOARD_COLOURS.map((c) => c.hex)).size).toBe(BOARD_COLOURS.length);
  });

  it('sorts the brush sizes from fine to heavy', () => {
    const widths = BRUSH_SIZES.map((s) => s.width);
    expect([...widths].sort((a, b) => a - b)).toEqual(widths);
  });
});

describe('strokeWidth', () => {
  it('keeps a mouse pen constant and makes the marker and eraser wider', () => {
    expect(strokeWidth(stroke(), 0.1)).toBe(6);
    expect(strokeWidth(stroke(), 0.9)).toBe(6);
    expect(strokeWidth(stroke({ tool: 'marker' }))).toBeCloseTo(6 * MARKER_WIDTH_FACTOR);
    expect(strokeWidth(stroke({ tool: 'eraser' }))).toBeCloseTo(6 * ERASER_WIDTH_FACTOR);
  });

  it('follows the pressure of a real pen, within sane bounds', () => {
    const pen = stroke({ pressure: true });
    expect(strokeWidth(pen, 0)).toBeGreaterThan(0);
    expect(strokeWidth(pen, 0.2)).toBeLessThan(strokeWidth(pen, 0.8));
    expect(strokeWidth(pen, 2)).toBe(strokeWidth(pen, 1));
  });

  it('paints the eraser in the paper colour', () => {
    expect(strokePaint(stroke({ tool: 'eraser' }))).toBe('#ffffff');
    expect(strokePaint(stroke())).toBe('#1f5fbf');
  });
});

describe('addPoint and toBoardPoint', () => {
  it('drops points that are too close to the last one', () => {
    const s = stroke({ points: [{ x: 0, y: 0, p: 0.5 }] });
    expect(addPoint(s, { x: MIN_POINT_DISTANCE / 2, y: 0, p: 0.5 })).toBe(false);
    expect(addPoint(s, { x: MIN_POINT_DISTANCE * 2, y: 0, p: 0.5 })).toBe(true);
    expect(s.points).toHaveLength(2);
  });

  it('maps a pointer into board pixels and clamps to the board', () => {
    const rect = { left: 100, top: 50, width: 512, height: 330 };
    expect(toBoardPoint(100, 50, rect)).toEqual({ x: 0, y: 0 });
    expect(toBoardPoint(356, 215, rect)).toEqual({ x: BOARD_WIDTH / 2, y: BOARD_HEIGHT / 2 });
    expect(toBoardPoint(9999, 9999, rect)).toEqual({ x: BOARD_WIDTH, y: BOARD_HEIGHT });
    expect(toBoardPoint(-5, -5, rect)).toEqual({ x: 0, y: 0 });
  });
});

describe('DrawHistory', () => {
  it('undoes and redoes in order', () => {
    const h = new DrawHistory();
    const a = stroke();
    const b = stroke({ colour: '#d2382f' });
    h.push(a);
    h.push(b);
    expect(h.active()).toEqual([a, b]);
    expect(h.undo()).toBe(true);
    expect(h.active()).toEqual([a]);
    expect(h.canRedo()).toBe(true);
    expect(h.redo()).toBe(true);
    expect(h.active()).toEqual([a, b]);
    expect(h.redo()).toBe(false);
  });

  it('drops the redo list when something new is drawn', () => {
    const h = new DrawHistory();
    h.push(stroke());
    h.push(stroke());
    h.undo();
    h.push(stroke({ colour: '#26883f' }));
    expect(h.canRedo()).toBe(false);
    expect(h.length).toBe(2);
  });

  it('does nothing when there is nothing to undo', () => {
    const h = new DrawHistory();
    expect(h.undo()).toBe(false);
    expect(h.canUndo()).toBe(false);
  });

  it('knows when the picture changed since the last save', () => {
    const h = new DrawHistory();
    expect(h.dirty()).toBe(false);
    h.push(stroke());
    expect(h.dirty()).toBe(true);
    h.markSaved();
    expect(h.dirty()).toBe(false);
    h.undo();
    expect(h.dirty()).toBe(true);
    h.redo();
    expect(h.dirty()).toBe(false);
  });

  it('can undo a clear', () => {
    const h = new DrawHistory();
    h.push(stroke());
    h.push({ type: 'clear' });
    expect(h.active()).toHaveLength(2);
    h.undo();
    expect(h.active()).toHaveLength(1);
  });

  it('resets', () => {
    const h = new DrawHistory();
    h.push(stroke());
    h.reset();
    expect(h.length).toBe(0);
    expect(h.dirty()).toBe(false);
  });
});

describe('paintAll', () => {
  const base = {} as CanvasImageSource;

  it('paints paper, the base, then every stroke', () => {
    const { ctx, calls } = recorder();
    paintAll(ctx, base, [stroke(), stroke()]);
    expect(calls.filter((c) => c.startsWith('fillRect'))).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith('drawImage'))).toHaveLength(1);
    expect(calls.filter((c) => c.startsWith('stroke('))).toHaveLength(2);
  });

  it('a clear hides the base and everything before it', () => {
    const { ctx, calls } = recorder();
    const ops: Op[] = [stroke(), { type: 'clear' }, stroke({ colour: '#d2382f' })];
    paintAll(ctx, base, ops);
    expect(calls.some((c) => c.startsWith('drawImage'))).toBe(false);
    expect(calls.filter((c) => c.startsWith('stroke('))).toHaveLength(1);
  });

  it('paints the marker see-through and multiplied', () => {
    const { ctx, calls } = recorder();
    paintAll(ctx, null, [stroke({ tool: 'marker' })]);
    expect(calls).toContain('globalCompositeOperation=multiply');
    expect(calls.some((c) => c.startsWith('globalAlpha=0.'))).toBe(true);
  });

  it('paints a single tap as a dot', () => {
    const { ctx, calls } = recorder();
    paintAll(ctx, null, [stroke({ points: [{ x: 5, y: 5, p: 0.5 }] })]);
    expect(calls.some((c) => c.startsWith('arc('))).toBe(true);
    expect(calls.some((c) => c.startsWith('fill('))).toBe(true);
  });
});
