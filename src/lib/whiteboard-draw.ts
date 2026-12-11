/**
 * Drawing model for the whiteboard overlay: tools, colours, strokes, the
 * undo/redo history and the canvas painting. The Svelte component only wires
 * pointer events to this file, so the rules stay testable without a DOM.
 *
 * The picture is a list of operations on top of a base image (the board as
 * last saved). Undo and redo move a pointer through the list and the canvas
 * is repainted from the base, so a history step costs a stroke, not a bitmap.
 */

import { BOARD_HEIGHT, BOARD_WIDTH } from '../../worker/whiteboard';

export { BOARD_HEIGHT, BOARD_MAX_BYTES, BOARD_WIDTH } from '../../worker/whiteboard';

export type ToolId = 'pen' | 'marker' | 'eraser';

export interface BoardColour {
  id: string;
  label: string;
  hex: string;
}

/** The usual whiteboard marker set, plus a few. */
export const BOARD_COLOURS: readonly BoardColour[] = [
  { id: 'black', label: 'Black', hex: '#1d1f22' },
  { id: 'blue', label: 'Blue', hex: '#1f5fbf' },
  { id: 'red', label: 'Red', hex: '#d2382f' },
  { id: 'green', label: 'Green', hex: '#26883f' },
  { id: 'orange', label: 'Orange', hex: '#ee8416' },
  { id: 'purple', label: 'Purple', hex: '#7b3fb3' },
  { id: 'pink', label: 'Pink', hex: '#d9508d' },
  { id: 'brown', label: 'Brown', hex: '#7a4b2a' },
  { id: 'grey', label: 'Grey', hex: '#7b8288' }
];

export interface BrushSize {
  id: string;
  label: string;
  /** Pen width in board pixels (the board is 1024 px wide). */
  width: number;
}

export const BRUSH_SIZES: readonly BrushSize[] = [
  { id: 'fine', label: 'Fine', width: 3 },
  { id: 'medium', label: 'Medium', width: 6 },
  { id: 'bold', label: 'Bold', width: 12 },
  { id: 'heavy', label: 'Heavy', width: 22 }
];

export const BOARD_PAPER = '#ffffff';

/** The marker is a wide see-through highlighter; the eraser is a wide white pen. */
export const MARKER_WIDTH_FACTOR = 2.6;
export const MARKER_ALPHA = 0.36;
export const ERASER_WIDTH_FACTOR = 3.6;

export interface StrokePoint {
  x: number;
  y: number;
  /** 0..1 pen pressure, or 0.5 when the device has none. */
  p: number;
}

export interface Stroke {
  type: 'stroke';
  tool: ToolId;
  colour: string;
  /** Base width in board pixels, before the tool factor. */
  size: number;
  /** True for a real pressure-sensitive pen: the width follows the pressure. */
  pressure: boolean;
  points: StrokePoint[];
}

export interface ClearOp {
  type: 'clear';
}

export type Op = Stroke | ClearOp;

/** Width actually painted for a stroke at pressure `p`. */
export function strokeWidth(stroke: Pick<Stroke, 'tool' | 'size' | 'pressure'>, p = 0.5): number {
  if (stroke.tool === 'marker') return stroke.size * MARKER_WIDTH_FACTOR;
  if (stroke.tool === 'eraser') return stroke.size * ERASER_WIDTH_FACTOR;
  if (!stroke.pressure) return stroke.size;
  // A light touch is thinner, a firm one up to 1.6 x; never below a third.
  const clamped = Math.min(1, Math.max(0, p));
  return stroke.size * (0.35 + 1.25 * clamped);
}

/** Paint colour of a stroke (the eraser paints the paper colour). */
export function strokePaint(stroke: Pick<Stroke, 'tool' | 'colour'>): string {
  return stroke.tool === 'eraser' ? BOARD_PAPER : stroke.colour;
}

/** Undo/redo list. Pure data: the canvas is repainted from it. */
export class DrawHistory {
  private ops: Op[] = [];
  /** Number of operations currently applied; the rest can be redone. */
  private applied = 0;
  /** `applied` at the last save (or load). */
  private savedAt = 0;

  /** Add an operation; anything that was undone is dropped. */
  push(op: Op): void {
    this.ops.length = this.applied;
    this.ops.push(op);
    this.applied = this.ops.length;
  }

  canUndo(): boolean {
    return this.applied > 0;
  }

  canRedo(): boolean {
    return this.applied < this.ops.length;
  }

  undo(): boolean {
    if (!this.canUndo()) return false;
    this.applied -= 1;
    return true;
  }

  redo(): boolean {
    if (!this.canRedo()) return false;
    this.applied += 1;
    return true;
  }

  /** The operations to paint now. */
  active(): readonly Op[] {
    return this.ops.slice(0, this.applied);
  }

  /** Mark the current state as saved. */
  markSaved(): void {
    this.savedAt = this.applied;
  }

  /** True when the picture differs from the last saved one. */
  dirty(): boolean {
    return this.applied !== this.savedAt;
  }

  /** Forget everything, e.g. after the base picture was reloaded. */
  reset(): void {
    this.ops = [];
    this.applied = 0;
    this.savedAt = 0;
  }

  get length(): number {
    return this.applied;
  }
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function fillPaper(ctx: Context): void {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = BOARD_PAPER;
  ctx.fillRect(0, 0, BOARD_WIDTH, BOARD_HEIGHT);
  ctx.restore();
}

/** Midpoint of two points: the control-point trick for smooth strokes. */
function mid(a: StrokePoint, b: StrokePoint): { x: number; y: number } {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Paint one stroke. Safe to call for a stroke that is still being drawn. */
export function paintStroke(ctx: Context, stroke: Stroke): void {
  const points = stroke.points;
  if (points.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const paint = strokePaint(stroke);
  ctx.strokeStyle = paint;
  ctx.fillStyle = paint;
  const marker = stroke.tool === 'marker';
  if (marker) {
    ctx.globalAlpha = MARKER_ALPHA;
    // Multiply so the highlighter darkens the ink beneath instead of hiding it.
    ctx.globalCompositeOperation = 'multiply';
  }

  if (points.length === 1) {
    const only = points[0];
    ctx.beginPath();
    ctx.arc(only.x, only.y, strokeWidth(stroke, only.p) / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (stroke.pressure && stroke.tool === 'pen') {
    // Width follows the pressure: one smooth piece per input point.
    const n = points.length;
    for (let i = 1; i < n; i += 1) {
      const a = i === 1 ? points[0] : mid(points[i - 1], points[i]);
      const b = i === n - 1 ? points[n - 1] : mid(points[i], points[i + 1]);
      ctx.lineWidth = strokeWidth(stroke, points[i].p);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(points[i].x, points[i].y, b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // One path for the whole stroke: a see-through marker must not darken where
  // it crosses itself, and a constant-width line is just one stroke() call.
  ctx.lineWidth = strokeWidth(stroke);
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i += 1) {
    const m = mid(points[i], points[i + 1]);
    ctx.quadraticCurveTo(points[i].x, points[i].y, m.x, m.y);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Repaint the canvas: the base picture (or paper), then the applied
 * operations. A clear wipes everything painted before it.
 */
export function paintAll(
  ctx: Context,
  base: CanvasImageSource | null,
  ops: readonly Op[]
): void {
  let start = 0;
  for (let i = ops.length - 1; i >= 0; i -= 1) {
    if (ops[i].type === 'clear') {
      start = i + 1;
      base = null;
      break;
    }
  }
  fillPaper(ctx);
  if (base) {
    ctx.drawImage(base, 0, 0, BOARD_WIDTH, BOARD_HEIGHT);
  }
  for (let i = start; i < ops.length; i += 1) {
    const op = ops[i];
    if (op.type === 'stroke') paintStroke(ctx, op);
  }
}

/** Squared distance between two points. */
export function distanceSquared(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** Skip input points closer than this (board pixels): keeps the path light. */
export const MIN_POINT_DISTANCE = 1.2;

/** Add a point to a stroke unless it is too close to the previous one. */
export function addPoint(stroke: Stroke, point: StrokePoint): boolean {
  const last = stroke.points[stroke.points.length - 1];
  if (last && distanceSquared(last, point) < MIN_POINT_DISTANCE * MIN_POINT_DISTANCE) {
    return false;
  }
  stroke.points.push(point);
  return true;
}

/** Map a pointer position inside the canvas rectangle to board pixels. */
export function toBoardPoint(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): { x: number; y: number } {
  const x = ((clientX - rect.left) / rect.width) * BOARD_WIDTH;
  const y = ((clientY - rect.top) / rect.height) * BOARD_HEIGHT;
  return {
    x: Math.min(BOARD_WIDTH, Math.max(0, x)),
    y: Math.min(BOARD_HEIGHT, Math.max(0, y))
  };
}

/** Encoding attempts, best quality first: PNG, then WebP at falling quality. */
export const ENCODE_STEPS: readonly { type: 'image/png' | 'image/webp'; quality?: number }[] = [
  { type: 'image/png' },
  { type: 'image/webp', quality: 0.92 },
  { type: 'image/webp', quality: 0.8 },
  { type: 'image/webp', quality: 0.65 }
];
