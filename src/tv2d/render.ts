/**
 * Drawing the display with a plain Canvas 2D: the browser port of tv-pi/tvpi/render.py.
 *
 * The room is pre-rendered art: a background per hour, the people on their seats as cut-out sprites,
 * and visitors in 8 headings. The room takes the whole monitor, on a deep red wallpaper, as large as it
 * goes; two tabs sit over the empty corners: the clock (top right) and the day table (bottom left).
 * Everything, tabs included, is drawn into one picture (`base`), so a walking visitor is redrawn from
 * it and never erases a tab. Only dirty rectangles are copied to the visible canvas.
 *
 * Sizes are in units of u (1 u = 1/1024 of the width or 1/768 of the height, whichever is smaller),
 * so 1024x768, 1280x1024 and 1920x1080 all fit.
 */

import {
  FLAKES,
  FLAKE_H,
  FLAKE_W,
  LIGHT_COLOURS,
  LIGHT_SIZE,
  SNOW_MS,
  SNOW_X0,
  SNOW_X1,
  SNOW_Y0,
  SNOW_Y1,
  SNOW_Z,
  TWINKLE_MS,
  flakePosition,
  glowAt,
  lightIsOn,
  snowStep,
  trackFor,
  treeLightFacesCamera,
  twinkleStep,
  type IdleTrack
} from './anim';
import { boardGeometry, type BoardGeometry } from './board';
import { placeChips, type ChipBox } from './chips';
import type { Painter, View, WalkerPose } from './director';
import {
  computeMetrics,
  OCCLUDE_MARGIN,
  type Box,
  type Layout,
  type Metrics
} from './layout';
import {
  BAND,
  BODY,
  BODY_LINE,
  BODY_SHADE,
  CELL_OFF,
  CHIP,
  FLAKE,
  FLAKE_SHADE,
  HEAT,
  MAX_ROWS,
  NOW_FILL,
  ON_ACCENT,
  OUT,
  SUCCESS,
  PAGE,
  SLEEP_TINT,
  SLEEP_WASH,
  SLEEP_WASH_ALPHA,
  SURFACE,
  TAB_INK,
  TAB_MUTED,
  TITLE,
  TITLE_HI,
  TITLE_LO,
  WALL,
  WALL_LINES,
  css,
  shade,
  type Rgb
} from './palette';
import {
  clip,
  collides,
  inflate,
  isEmpty,
  mergeRects,
  rect as makeRect,
  type Rect
} from './rect';

/** A picture the scene can cut from: a loaded PNG, or the canvas a recoloured copy of one was painted on. */
export type ArtImage = HTMLImageElement | HTMLCanvasElement;

export interface Art {
  layout: Layout;
  images: Map<string, ArtImage>;
}

type Canvas = HTMLCanvasElement;
type Ctx = CanvasRenderingContext2D;

const FONT_FAMILY = '"Liberation Sans", "DejaVu Sans", "Noto Sans", Arial, sans-serif';

function canvasOf(w: number, h: number): Canvas {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  return canvas;
}

function context(canvas: Canvas, readFrequently = false): Ctx {
  const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: readFrequently });
  if (ctx === null) throw new Error('Canvas 2D is not available');
  return ctx;
}

/** Scale pixel art by a non-integer factor: double it with nearest neighbour first when growing, then filter. */

/** A rounded rectangle path with arcTo (works in every Chromium, unlike Path2D.roundRect). */
function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function scaleCrisp(source: CanvasImageSource, sw: number, sh: number, tw: number, th: number): Canvas {
  const out = canvasOf(tw, th);
  const ctx = context(out);
  if (tw === sw && th === sh) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0, sw, sh, 0, 0, tw, th);
    return out;
  }
  let src = source;
  let srcW = sw;
  let srcH = sh;
  if (tw > sw) {
    const doubled = canvasOf(sw * 2, sh * 2);
    const dctx = context(doubled);
    dctx.imageSmoothingEnabled = false;
    dctx.drawImage(source, 0, 0, sw, sh, 0, 0, sw * 2, sh * 2);
    src = doubled;
    srcW = sw * 2;
    srcH = sh * 2;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(src, 0, 0, srcW, srcH, 0, 0, tw, th);
  return out;
}

function scaleSmooth(source: CanvasImageSource, sw: number, sh: number, tw: number, th: number): Canvas {
  const out = canvasOf(tw, th);
  const ctx = context(out);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(source, 0, 0, sw, sh, 0, 0, tw, th);
  return out;
}

function pixelLine(ctx: Ctx, color: string, x0: number, y0: number, x1: number, y1: number): void {
  let x = Math.round(x0);
  let y = Math.round(y0);
  const endX = Math.round(x1);
  const endY = Math.round(y1);
  const dx = Math.abs(endX - x);
  const dy = -Math.abs(endY - y);
  const sx = x < endX ? 1 : -1;
  const sy = y < endY ? 1 : -1;
  let err = dx + dy;
  ctx.fillStyle = color;
  for (;;) {
    ctx.fillRect(x, y, 1, 1);
    if (x === endX && y === endY) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** A picture kept as a palette-cut frame. Tinting for the light of the hour only touches the frame. */
class Sheet {
  readonly image: ArtImage;
  k: number;
  private tintKey = '';
  private tint: readonly [number, number, number] | null = null;
  private artFrames = new Map<string, Canvas>();
  private screenFrames = new Map<string, Canvas>();

  constructor(image: ArtImage, k: number) {
    this.image = image;
    this.k = k;
  }

  setTint(tint: readonly [number, number, number] | null): void {
    const key = tint === null ? 'none' : tint.map((v) => v.toFixed(4)).join(',');
    if (key === this.tintKey) return;
    this.tintKey = key;
    this.tint = tint;
    this.artFrames.clear();
    this.screenFrames.clear();
  }

  /** The frame cut from the atlas and tinted, at art resolution. */
  artFrame(source: readonly [number, number, number, number]): Canvas {
    const [x, y, w, h] = source;
    const key = `${x},${y},${w},${h}`;
    const found = this.artFrames.get(key);
    if (found) return found;
    const out = canvasOf(w, h);
    const ctx = context(out);
    ctx.drawImage(this.image, x, y, w, h, 0, 0, w, h);
    if (this.tint && this.tint.some((value) => Math.abs(value - 1) > 1e-4)) {
      const [tr, tg, tb] = this.tint;
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgb(${Math.min(255, Math.round(255 * tr))},${Math.min(255, Math.round(255 * tg))},${Math.min(255, Math.round(255 * tb))})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(this.image, x, y, w, h, 0, 0, w, h);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (this.artFrames.size > 120) this.artFrames.clear();
    this.artFrames.set(key, out);
    return out;
  }

  /** The frame at screen size (crisp: nearest doubling, then a smooth scale). */
  screenFrame(source: readonly [number, number, number, number]): Canvas {
    const [x, y, w, h] = source;
    const key = `${x},${y},${w},${h}`;
    const found = this.screenFrames.get(key);
    if (found) return found;
    const art = this.artFrame(source);
    const out =
      this.k === 1 ? art : scaleCrisp(art, w, h, Math.max(1, Math.round(w * this.k)), Math.max(1, Math.round(h * this.k)));
    if (this.screenFrames.size > 120) this.screenFrames.clear();
    this.screenFrames.set(key, out);
    return out;
  }
}

interface ChipRect {
  surface: Canvas;
  size: ChipBox;
}

interface Placed {
  seat: number;
  rect: Rect;
  surface: Canvas;
  depth: number;
  name: string;
  art: string;
  track: IdleTrack | null;
  body: string;
  screen: number;
  chip: Canvas | null;
  chipRect: Rect | null;
}

/** December's own life: snow falling past the window and the tree lights twinkling (render.py Ambient). */
class Ambient {
  private readonly scene: Scene;
  active = false;
  snowStep = -1;
  twinkleStep = -1;
  readonly flakeW: number;
  readonly flakeH: number;
  readonly lightSize: number;
  readonly snowRect: Rect;
  readonly treeRect: Rect;
  readonly lights: { index: number; x: number; y: number }[] = [];

  constructor(scene: Scene) {
    this.scene = scene;
    const layout = scene.layout;
    const k = scene.m.k;
    const ex = layout.data.project.ex;
    const ey = layout.data.project.ey;
    this.flakeW = Math.max(2, Math.round(FLAKE_W * Math.abs(ex[0]) * k));
    this.flakeH = Math.max(2, Math.round(FLAKE_H * Math.abs(ey[1]) * k * 0.7));
    this.lightSize = Math.max(2, Math.round(LIGHT_SIZE * Math.abs(ex[0]) * k));
    const corners = [
      [SNOW_X0, SNOW_Y0],
      [SNOW_X1, SNOW_Y0],
      [SNOW_X0, SNOW_Y1],
      [SNOW_X1, SNOW_Y1]
    ].map(([x, y]) => scene.toPanel(...layout.project(x, y, SNOW_Z)));
    const left = Math.min(...corners.map((c) => c[0]));
    const top = Math.min(...corners.map((c) => c[1]));
    const right = Math.max(...corners.map((c) => c[0]));
    const bottom = Math.max(...corners.map((c) => c[1]));
    const pad = this.flakeW + 2;
    this.snowRect = makeRect(
      Math.round(left) - pad,
      Math.round(top) - pad,
      Math.round(right - left) + 2 * pad,
      Math.round(bottom - top) + 2 * pad
    );
    if (layout.tree) {
      layout.tree.lights.forEach(([ax, ay], index) => {
        if (!treeLightFacesCamera(index)) return;
        const [x, y] = scene.toPanel(ax, ay);
        this.lights.push({ index, x: Math.round(x), y: Math.round(y) });
      });
    }
    if (this.lights.length > 0) {
      const xs = this.lights.map((p) => p.x);
      const ys = this.lights.map((p) => p.y);
      const lpad = this.lightSize + 2;
      this.treeRect = makeRect(
        Math.min(...xs) - lpad,
        Math.min(...ys) - lpad,
        Math.max(...xs) - Math.min(...xs) + 2 * lpad,
        Math.max(...ys) - Math.min(...ys) + 2 * lpad
      );
    } else {
      this.treeRect = makeRect(0, 0, 0, 0);
    }
  }

  configure(december: boolean): void {
    this.active = Boolean(december && this.scene.animated && this.lights.length > 0);
    this.snowStep = -1;
    this.twinkleStep = -1;
  }

  rects(): Rect[] {
    return this.active ? [this.snowRect, this.treeRect] : [];
  }

  tick(t: number): Rect[] {
    if (!this.active) return [];
    const out: Rect[] = [];
    const snow = snowStep(t);
    if (snow !== this.snowStep) {
      this.snowStep = snow;
      out.push(this.snowRect);
    }
    const twinkle = twinkleStep(t);
    if (twinkle !== this.twinkleStep) {
      this.twinkleStep = twinkle;
      out.push(this.treeRect);
    }
    return out;
  }

  nextDue(t: number): number | null {
    if (!this.active) return null;
    const snow = ((this.snowStep + 1) * SNOW_MS) / 1000 - t;
    const twinkle = ((this.twinkleStep + 1) * TWINKLE_MS) / 1000 - t;
    return Math.max(0.001, Math.min(snow, twinkle));
  }

  draw(ctx: Ctx, hour: number): void {
    if (!this.active) return;
    const layout = this.scene.layout;
    const seconds = Math.max(0, this.snowStep) * (SNOW_MS / 1000);
    for (let index = 0; index < FLAKES; index += 1) {
      const [x, y] = flakePosition(index, seconds);
      const [px0, py0] = this.scene.toPanel(...layout.project(x, y, SNOW_Z));
      const px = Math.round(px0);
      const py = Math.round(py0);
      ctx.fillStyle = css(FLAKE_SHADE);
      ctx.fillRect(px + 1, py + 1, this.flakeW, this.flakeH);
      ctx.fillStyle = css(FLAKE);
      ctx.fillRect(px, py, this.flakeW, this.flakeH);
    }
    const twinkleSeconds = Math.max(0, this.twinkleStep) * (TWINKLE_MS / 1000);
    const glow = glowAt(hour);
    const size = this.lightSize;
    for (const light of this.lights) {
      const on = lightIsOn(light.index, twinkleSeconds);
      const level = (on ? 1 : 0.28) * (0.55 + 0.45 * glow);
      const colour = LIGHT_COLOURS[light.index % LIGHT_COLOURS.length];
      ctx.fillStyle = css([Math.round(colour[0] * level), Math.round(colour[1] * level), Math.round(colour[2] * level)]);
      const x = light.x - Math.trunc(size / 2);
      const y = light.y - Math.trunc(size / 2);
      ctx.fillRect(x, y, size, size);
      if (on && glow > 0.3 && size >= 3) {
        ctx.fillStyle = 'rgb(255,255,235)';
        ctx.fillRect(x + 1, y + 1, size - 2, size - 2);
      }
    }
  }
}

/** Font size (u) of the big clock. The clock tab stays short enough to end above the window of the room. */
const CLOCK_SIZE = 78;

/** The clock tab, the day table tab and the plain screens (render.py Ui). */
class Ui {
  readonly scene: Scene;
  claims: { name: string; area: Rect }[] = [];

  constructor(scene: Scene) {
    this.scene = scene;
  }

  private u(value: number): number {
    return Math.round(value * this.scene.m.u);
  }

  private blitText(
    ctx: Ctx,
    sizeU: number,
    text: string,
    color: Rgb,
    x: number,
    y: number,
    anchor: Anchor = 'topleft',
    shadow: Rgb | null = null
  ): Rect {
    return this.scene.drawText(ctx, text, sizeU, color, x, y, anchor, shadow);
  }

  private spaced(
    ctx: Ctx,
    text: string,
    sizeU: number,
    color: Rgb,
    x: number,
    y: number,
    anchor: Anchor = 'midleft',
    gap = 1.5,
    shadow: Rgb | null = null,
    maxWidth: number | null = null
  ): Rect {
    return this.scene.drawSpaced(ctx, text, sizeU, color, x, y, anchor, gap, shadow, maxWidth);
  }

  tab(ctx: Ctx, area: Rect, title: string, name: string, right: string | null = null): Rect {
    const b = Math.max(2, this.u(2));
    const off = this.u(5);
    this.scene.fillNotched(ctx, { ...area, x: area.x + off, y: area.y + off }, [0, 0, 0, 120]);
    this.scene.fillNotched(ctx, area, OUT);
    const inner = makeRect(area.x + b, area.y + b, area.w - 2 * b, area.h - 2 * b);
    const bar = makeRect(inner.x, inner.y, inner.w, this.u(32));
    this.scene.fillNotched(ctx, bar, TITLE, [1]);
    ctx.fillStyle = css(TITLE_HI);
    ctx.fillRect(bar.x + 1, bar.y + 1, bar.w - 2, Math.max(1, this.u(2)));
    ctx.fillStyle = css(TITLE_LO);
    ctx.fillRect(bar.x, bar.y + bar.h - Math.max(2, this.u(3)), bar.w, Math.max(2, this.u(3)));
    ctx.fillStyle = css(OUT);
    ctx.fillRect(bar.x, bar.y + bar.h, bar.w, Math.max(1, this.u(2)));
    const body = makeRect(
      inner.x,
      bar.y + bar.h + Math.max(1, this.u(2)),
      inner.w,
      inner.y + inner.h - (bar.y + bar.h) - Math.max(1, this.u(2))
    );
    ctx.fillStyle = css(BODY);
    ctx.fillRect(body.x, body.y, body.w, body.h);
    ctx.fillStyle = css(BODY_SHADE);
    ctx.fillRect(body.x, body.y + body.h - this.u(4), body.w, this.u(4));
    const frame = inflate(body, -this.u(8), -this.u(8));
    frame.h -= this.u(2);
    ctx.fillStyle = css(BODY_LINE);
    ctx.fillRect(frame.x, frame.y, frame.w, 1);
    ctx.fillRect(frame.x, frame.y + frame.h - 1, frame.w, 1);
    ctx.fillRect(frame.x, frame.y, 1, frame.h);
    ctx.fillRect(frame.x + frame.w - 1, frame.y, 1, frame.h);
    let rightW = 0;
    if (right) {
      const rightRect = this.blitText(ctx, 17, right, [255, 226, 190], bar.x + bar.w - this.u(12), bar.y + Math.trunc(bar.h / 2) - this.u(1), 'midright');
      rightW = rightRect.w + this.u(12);
    }
    this.spaced(
      ctx,
      title,
      17,
      [255, 246, 232],
      bar.x + this.u(12),
      bar.y + Math.trunc(bar.h / 2) - this.u(1),
      'midleft',
      1.5,
      TITLE_LO,
      bar.w - this.u(24) - rightW
    );
    this.claims.push({ name, area: inflate(area, this.u(10), this.u(10)) });
    return body;
  }

  heatSize(columns: number, rows: number): [number, number] {
    const st = HEAT;
    const width = this.u(st.nameW) + columns * this.u(st.cellW + st.gx) - this.u(st.gx);
    const height = rows * this.u(st.cellH + st.gy) - this.u(st.gy) + this.u(st.axis);
    return [width, height];
  }

  cell(ctx: Ctx, area: Rect, booked: boolean, now: boolean): void {
    if (booked) {
      const color = now ? NOW_FILL : TITLE;
      ctx.fillStyle = css(shade(color, 0.5));
      ctx.fillRect(area.x, area.y, area.w, area.h);
      ctx.fillStyle = css(color);
      ctx.fillRect(area.x + 1, area.y + 1, area.w - 2, area.h - 2);
      ctx.fillStyle = css(shade(color, 1.4));
      ctx.fillRect(area.x + 1, area.y + 1, area.w - 2, 1);
    } else {
      ctx.fillStyle = css(CELL_OFF);
      ctx.fillRect(area.x, area.y, area.w, area.h);
      ctx.fillStyle = css(shade(CELL_OFF, 0.9));
      ctx.fillRect(area.x, area.y + area.h - 1, area.w, 1);
    }
  }

  heat(ctx: Ctx, view: View, rows: readonly { name: string; from: number; to: number }[], x: number, y: number): Rect {
    const st = HEAT;
    const first = view.firstHour;
    const end = view.endHour;
    const cols = end - first;
    const cw = this.u(st.cellW);
    const ch = this.u(st.cellH);
    const gx = this.u(st.gx);
    const gy = this.u(st.gy);
    const nameW = this.u(st.nameW);
    const gridX = x + nameW;
    const gridH = rows.length * (ch + gy) - gy;
    const nowCol = view.showNow ? view.hour - first : -1;
    const minutes = Number(view.clock.split(':')[1] ?? 0);
    if (nowCol >= 0 && nowCol < cols) {
      const pad = this.u(3);
      const band = makeRect(gridX + nowCol * (cw + gx) - Math.trunc(gx / 2) - pad, y - this.u(5), cw + 2 * pad, gridH + this.u(10));
      ctx.fillStyle = css(BAND, BAND[3] / 255);
      ctx.fillRect(band.x, band.y, band.w, band.h);
    }
    rows.forEach((entry, r) => {
      const ry = y + r * (ch + gy);
      const inside = view.showNow && entry.from <= view.hour && view.hour < entry.to;
      const color: Rgb = inside || !view.showNow ? TAB_INK : [130, 108, 104];
      const size = this.scene.fitSize(entry.name, st.nameSize, nameW - this.u(6));
      if (view.inOffice?.has(entry.name)) {
        // in the office now (opt-in presence): a green dot before the name
        ctx.fillStyle = css(SUCCESS);
        ctx.beginPath();
        ctx.arc(x - this.u(9), ry + Math.trunc(ch / 2), this.u(3.5), 0, 2 * Math.PI);
        ctx.fill();
      }
      this.blitText(ctx, size, entry.name, color, x, ry + Math.trunc(ch / 2), 'midleft');
      for (let c = 0; c < cols; c += 1) {
        const hour = first + c;
        const cellRect = makeRect(gridX + c * (cw + gx), ry, cw, ch);
        this.cell(ctx, cellRect, entry.from <= hour && hour < entry.to, hour === view.hour && view.showNow);
      }
    });
    const ay = y + gridH + this.u(5);
    for (let c = 0; c < cols; c += 1) {
      const hour = first + c;
      if (hour % 2 === 0) {
        this.blitText(ctx, st.axisSize, `${String(hour).padStart(2, '0')}`, TAB_MUTED, gridX + c * (cw + gx) + Math.trunc(cw / 2), ay, 'midtop');
      }
    }
    if (nowCol >= 0 && nowCol < cols) {
      this.blitText(ctx, st.axisSize + 1, 'now', TITLE, gridX + nowCol * (cw + gx) + Math.trunc(cw / 2), y - this.u(9), 'midbottom');
      const fx = gridX + nowCol * (cw + gx) + Math.round((cw * minutes) / 60);
      const width = Math.max(2, this.u(2));
      ctx.fillStyle = css(OUT);
      ctx.fillRect(fx, y - this.u(5), width, gridH + this.u(5) + this.u(3));
    }
    const [w, h] = this.heatSize(cols, rows.length);
    return makeRect(x, y, w, h);
  }

  paint(ctx: Ctx, view: View): void {
    this.claims = [];
    this.clockTab(ctx, view);
    this.dayTab(ctx, view);
    if (view.offline) {
      this.blitText(
        ctx,
        16,
        'offline',
        [255, 226, 190],
        this.scene.m.width - this.u(14),
        this.scene.m.height - this.u(8),
        'bottomright'
      );
    }
  }

  clockTab(ctx: Ctx, view: View): void {
    const m = this.u(8);
    const tw = this.scene.measure(view.clock, CLOCK_SIZE).w;
    const pad = this.u(24);
    const win = makeRect(0, 0, tw + 2 * pad, this.u(150));
    win.x = this.scene.m.width - m - win.w;
    win.y = m;
    // The state (CLOSED, WEEKEND, OPENS AT ...) replaces the title of the bar: the tab keeps one height, so it
    // never grows down over the window of the room.
    const body = this.tab(ctx, win, view.ribbon || 'ROOM 310 CLOCK', 'clock');
    this.blitText(ctx, CLOCK_SIZE, view.clock, TITLE, body.x + Math.trunc(body.w / 2), body.y - this.u(4), 'midtop', [236, 214, 196]);
    const dateSize = this.scene.fitSize(view.longDate, 24, body.w - this.u(16));
    this.blitText(ctx, dateSize, view.longDate, TAB_INK, body.x + Math.trunc(body.w / 2), body.y + body.h - this.u(13), 'midbottom');
  }

  dayTab(ctx: Ctx, view: View): void {
    const m = this.u(14);
    let rows = [...view.roster];
    const more = Math.max(0, rows.length - MAX_ROWS);
    rows = rows.slice(0, MAX_ROWS);
    const columns = view.endHour - view.firstHour;
    const also = view.alsoIn?.length ? `also in: ${view.alsoIn.join(', ')}` : '';
    let w: number;
    let h: number;
    let content: number;
    if (rows.length > 0) {
      [w, h] = this.heatSize(columns, rows.length);
      content = h + this.u(26) + (more || also ? this.u(22) : 0);
    } else {
      [w, h] = this.heatSize(columns, 3);
      content = this.u(58) + (also ? this.u(22) : 0);
    }
    const win = makeRect(0, 0, w + this.u(40), this.u(32) + this.u(2) + this.u(8) + content + this.u(10) + this.u(4));
    win.x = m;
    win.y = this.scene.m.height - m - win.h;
    const pill = view.pill || `${view.free} free seat${view.free === 1 ? '' : 's'}`;
    const body = this.tab(ctx, win, view.title, 'today', pill);
    if (rows.length === 0) {
      this.blitText(ctx, 22, 'Nobody booked.', TAB_MUTED, body.x + Math.trunc(body.w / 2), body.y + Math.trunc(body.h / 2) - this.u(also ? 14 : 2), 'center');
      if (also) this.blitText(ctx, 17, also, TAB_MUTED, body.x + Math.trunc(body.w / 2), body.y + body.h - this.u(14), 'center');
      return;
    }
    this.heat(ctx, view, rows, body.x + this.u(18), body.y + this.u(26));
    if (more) {
      this.blitText(ctx, 17, `+ ${more} more`, TAB_MUTED, body.x + body.w - this.u(16), body.y + body.h - this.u(14), 'bottomright');
    }
    if (also) {
      const room = body.w - this.u(36) - (more ? this.u(90) : 0);
      this.blitText(ctx, this.scene.fitSize(also, 17, room), also, TAB_MUTED, body.x + this.u(18), body.y + body.h - this.u(14), 'bottomleft');
    }
  }

  message(ctx: Ctx, title: string, lines: readonly string[]): void {
    ctx.fillStyle = css(PAGE);
    ctx.fillRect(0, 0, this.scene.m.width, this.scene.m.height);
    const m = this.scene.m;
    this.blitText(ctx, 56, title, TITLE, Math.trunc(m.width / 2), Math.trunc(m.height / 2) - this.u(60 + 22 * lines.length), 'center');
    let y = Math.trunc(m.height / 2) - this.u(20);
    for (const line of lines) {
      this.blitText(ctx, 28, line, TAB_INK, Math.trunc(m.width / 2), y, 'center');
      y += this.u(44);
    }
  }
}

export type Anchor = 'topleft' | 'midleft' | 'center' | 'midtop' | 'midbottom' | 'midright' | 'bottomright' | 'bottomleft';

export class Scene implements Painter {
  readonly art: Art;
  readonly layout: Layout;
  readonly visible: Canvas;
  private ctx: Ctx;
  private base!: Canvas;
  private baseCtx!: Ctx;
  private back!: Canvas;
  private backCtx!: Ctx;
  m!: Metrics;
  readonly animated: boolean;

  private bbox: Box;
  private maskNatural!: Canvas;
  private maskScreen!: Canvas;
  private wallCanvas: Canvas | null = null;
  private bgs = new Map<number, Canvas>();
  private sheets = new Map<string, Sheet>();
  private treeSheet: Sheet | null = null;
  private occData!: Uint8ClampedArray;
  private occW = 0;
  private occH = 0;
  private composites = new Map<string, Canvas>();
  private chipCache = new Map<string, Canvas>();
  private tabs: { area: Rect; snapshot: Canvas }[] = [];
  private lastRects: Rect[] = [];
  private boardSprite: Canvas | null = null;
  private boardGeo: BoardGeometry;
  private boardShot: { key: string; canvas: Canvas } | null = null;
  placed: Placed[] = [];
  /** The night look over the whole picture: 0 = none, 1 = full (see applyDim). */
  private dim = 0;
  private painting = false;
  hour = 12;
  ui!: Ui;
  ambient!: Ambient;

  constructor(art: Art, canvas: Canvas, animated = true) {
    this.art = art;
    this.layout = art.layout;
    this.visible = canvas;
    this.ctx = context(canvas, true);
    this.animated = animated;
    this.boardGeo = boardGeometry(art.layout);
    this.bbox = this.measureRoom();
    this.resize(canvas.width || 1280, canvas.height || 1024);
    this.ctx = context(canvas, true);
  }

  get width(): number {
    return this.m.width;
  }

  get height(): number {
    return this.m.height;
  }

  ambientTick(t: number): Rect[] {
    return this.ambient.tick(t);
  }

  ambientNextDue(t: number): number | null {
    return this.ambient.nextDue(t);
  }

  /** Where the room is inside the art picture: every pixel that is not the stage colour. */
  private measureRoom(): Box {
    const img = this.image(`bg-h${String(this.layout.nearestHour(12)).padStart(2, '0')}.png`);
    const natural = canvasOf(this.layout.width, this.layout.height);
    const nctx = context(natural, true);
    nctx.drawImage(img, 0, 0);
    const data = nctx.getImageData(0, 0, this.layout.width, this.layout.height);
    const [er, eg, eb] = this.layout.edge;
    const mask = new ImageData(this.layout.width, this.layout.height);
    let minX = this.layout.width;
    let minY = this.layout.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < this.layout.height; y += 1) {
      for (let x = 0; x < this.layout.width; x += 1) {
        const i = (y * this.layout.width + x) * 4;
        const differs =
          Math.abs(data.data[i] - er) > 3 || Math.abs(data.data[i + 1] - eg) > 3 || Math.abs(data.data[i + 2] - eb) > 3;
        if (differs) {
          mask.data[i + 3] = 255;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    const masked = canvasOf(this.layout.width, this.layout.height);
    context(masked).putImageData(mask, 0, 0);
    this.maskNatural = masked;
    if (maxX < 0) return { x: 0, y: 0, w: this.layout.width, h: this.layout.height };
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  resize(width: number, height: number): void {
    this.visible.width = Math.max(1, Math.round(width));
    this.visible.height = Math.max(1, Math.round(height));
    this.ctx = context(this.visible, true);
    this.m = computeMetrics(this.visible.width, this.visible.height, [this.layout.width, this.layout.height], this.bbox, this.layout.scale);
    this.base = canvasOf(this.m.width, this.m.height);
    this.baseCtx = context(this.base, true);
    this.back = canvasOf(this.m.width, this.m.height);
    this.backCtx = context(this.back, true);
    this.wallCanvas = null;
    this.boardShot = null;
    this.bgs.clear();
    this.sheets.clear();
    this.treeSheet = null;
    this.composites.clear();
    this.chipCache.clear();
    this.tabs = [];
    this.lastRects = [];
    this.placed = [];
    this.hour = 12;
    this.prepareMaskAndDepth();
    this.ui = new Ui(this);
    this.ambient = new Ambient(this);
  }

  private prepareMaskAndDepth(): void {
    const maskScreen = canvasOf(this.m.artW, this.m.artH);
    const mctx = context(maskScreen);
    mctx.imageSmoothingEnabled = false;
    mctx.drawImage(this.maskNatural, 0, 0, this.layout.width, this.layout.height, 0, 0, this.m.artW, this.m.artH);
    this.maskScreen = maskScreen;

    const occImage = this.image(this.layout.occ.file);
    const occCanvas = canvasOf(this.m.artW, this.m.artH);
    const octx = context(occCanvas, true);
    octx.imageSmoothingEnabled = false;
    octx.drawImage(occImage, 0, 0, this.m.artW, this.m.artH);
    const data = octx.getImageData(0, 0, this.m.artW, this.m.artH);
    this.occData = data.data;
    this.occW = this.m.artW;
    this.occH = this.m.artH;
  }

  image(name: string): ArtImage {
    const image = this.art.images.get(name);
    if (!image) throw new Error(`art file not loaded: ${name}`);
    return image;
  }

  // ---- the room's outline -------------------------------------------------------------------
  private wallpaper(): Canvas {
    if (this.wallCanvas) return this.wallCanvas;
    const w = this.m.width;
    const h = this.m.height;
    const canvas = canvasOf(w, h);
    const ctx = context(canvas);
    ctx.fillStyle = css(WALL);
    ctx.fillRect(0, 0, w, h);
    const step = Math.max(8, Math.round(24 * this.m.u));
    const lines = css(WALL_LINES);
    for (let ix = -Math.floor(h / step); ix <= Math.floor(w / step) + Math.floor(h / step) + 2; ix += 1) {
      const x0 = ix * step;
      pixelLine(ctx, lines, x0, 0, x0 + h, h);
      pixelLine(ctx, lines, x0 + h, 0, x0, h);
    }
    const shadow = canvasOf(w, h);
    const sctx = context(shadow);
    sctx.globalAlpha = 120 / 255;
    sctx.drawImage(this.maskScreen, this.m.artX + Math.round(7 * this.m.u), this.m.artY + Math.round(9 * this.m.u));
    ctx.drawImage(shadow, 0, 0);
    this.wallCanvas = canvas;
    return canvas;
  }

  // ---- loading ------------------------------------------------------------------------------
  /** The room of this hour on a transparent layer (the stage colour around it is cut away). */
  background(hour: number): Canvas {
    const nearest = this.layout.nearestHour(hour);
    const found = this.bgs.get(nearest);
    if (found) return found;
    if (this.bgs.size >= 2) {
      const farthest = [...this.bgs.keys()].sort((a, b) => Math.abs(b - nearest) - Math.abs(a - nearest))[0];
      this.bgs.delete(farthest);
    }
    const img = this.image(`bg-h${String(nearest).padStart(2, '0')}.png`);
    const scaled = scaleCrisp(img, this.layout.width, this.layout.height, this.m.artW, this.m.artH);
    const out = canvasOf(this.m.artW, this.m.artH);
    const ctx = context(out);
    ctx.drawImage(scaled, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(this.maskScreen, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    this.bgs.set(nearest, out);
    return out;
  }

  /** Let go of what was cut from an art file that is gone (a recoloured person nobody wears any more). */
  forgetAtlas(atlas: string): void {
    this.sheets.delete(atlas);
    this.composites.clear();
  }

  sheet(atlas: string, hour: number): Sheet {
    let found = this.sheets.get(atlas);
    if (!found) {
      found = new Sheet(this.image(atlas), this.m.k);
      this.sheets.set(atlas, found);
    }
    found.setTint(this.layout.tintAt(hour));
    return found;
  }

  private treePatch(hour: number): { surface: Canvas; at: [number, number] } | null {
    const december = this.layout.december;
    if (!december) return null;
    const rect = december.hours[String(this.layout.nearestHour(hour))];
    if (!rect) return null;
    if (!this.treeSheet) this.treeSheet = new Sheet(this.image(december.atlas), this.m.k);
    this.treeSheet.setTint(null);
    return { surface: this.treeSheet.screenFrame(rect), at: december.at };
  }

  // ---- the shared whiteboard ----------------------------------------------------------------
  /** Put the site's whiteboard drawing (a sprite from pixelateBoard) on the wall, or null for the painted board. */
  setBoard(sprite: Canvas | null): void {
    this.boardSprite = sprite;
    this.boardShot = null;
  }

  /** The drawing at screen size and lit like the hour: rebuilt only when the light or the scale moves. */
  private boardPatch(hour: number): Canvas | null {
    const sprite = this.boardSprite;
    if (!sprite) return null;
    const tint = this.layout.tintAt(hour);
    const key = `${this.m.k}|${tint.map((v) => v.toFixed(3)).join(',')}`;
    if (this.boardShot && this.boardShot.key === key) return this.boardShot.canvas;
    let lit: Canvas = sprite;
    if (tint.some((value) => Math.abs(value - 1) > 1e-3)) {
      lit = canvasOf(sprite.width, sprite.height);
      const lctx = context(lit);
      lctx.drawImage(sprite, 0, 0);
      lctx.globalCompositeOperation = 'multiply';
      lctx.fillStyle = `rgb(${tint.map((v) => Math.min(255, Math.round(255 * v))).join(',')})`;
      lctx.fillRect(0, 0, lit.width, lit.height);
      lctx.globalCompositeOperation = 'destination-in';
      lctx.drawImage(sprite, 0, 0);
    }
    const k = this.m.k;
    const canvas =
      k === 1 ? lit : scaleCrisp(lit, lit.width, lit.height, Math.max(1, Math.round(lit.width * k)), Math.max(1, Math.round(lit.height * k)));
    this.boardShot = { key, canvas };
    return canvas;
  }

  // ---- the picture --------------------------------------------------------------------------
  toPanel(artX: number, artY: number): [number, number] {
    return [this.m.artX + artX * this.m.k, this.m.artY + artY * this.m.k];
  }

  private blend(ctx: Ctx, low: Canvas, high: Canvas | null, mix: number, at: [number, number]): void {
    ctx.drawImage(low, at[0], at[1]);
    if (high && mix > 0.004) {
      ctx.globalAlpha = mix;
      ctx.drawImage(high, at[0], at[1]);
      ctx.globalAlpha = 1;
    }
  }

  buildBack(hour: number, december: boolean, dim: readonly [number, number, number] | null): void {
    this.hour = hour;
    const hours = this.layout.hours;
    const low = Math.max(hours[0], Math.min(hours[hours.length - 1], Math.trunc(Math.floor(hour))));
    const high = hours.includes(low + 1) ? low + 1 : null;
    const mix = Math.min(1, Math.max(0, hour - low));
    const ctx = this.backCtx;
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.wallpaper(), 0, 0);
    this.blend(ctx, this.background(low), high !== null ? this.background(high) : null, mix, [this.m.artX, this.m.artY]);
    if (december) {
      const near = this.treePatch(low);
      if (near) {
        const other = high !== null && mix > 0.004 ? this.treePatch(high) : null;
        const [x, y] = this.toPanel(near.at[0], near.at[1]);
        this.blend(ctx, near.surface, other ? other.surface : null, mix, [Math.round(x), Math.round(y)]);
      }
    }
    const board = this.boardPatch(hour);
    if (board) {
      const [bx, by] = this.toPanel(this.boardGeo.x, this.boardGeo.y);
      ctx.drawImage(board, Math.round(bx), Math.round(by));
    }
    if (dim) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = css(dim);
      ctx.fillRect(0, 0, this.m.width, this.m.height);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  buildBase(view: View): void {
    const hour = view.light || view.hour;
    this.buildBack(hour, view.december, view.dim);
    this.baseCtx.globalCompositeOperation = 'source-over';
    this.baseCtx.drawImage(this.back, 0, 0);
    this.composites.clear();
    this.placed = [];
    this.place(view.present);
    for (const placed of this.placed) this.baseCtx.drawImage(placed.surface, placed.rect.x, placed.rect.y);
    for (const placed of this.placed) {
      if (placed.chip && placed.chipRect) this.baseCtx.drawImage(placed.chip, placed.chipRect.x, placed.chipRect.y);
    }
    this.ui.paint(this.baseCtx, view);
    this.tabs = [];
    for (const claim of this.ui.claims) {
      const area = clip(claim.area, makeRect(0, 0, this.m.width, this.m.height));
      if (isEmpty(area)) continue;
      const snapshot = canvasOf(area.w, area.h);
      context(snapshot).drawImage(this.base, area.x, area.y, area.w, area.h, 0, 0, area.w, area.h);
      this.tabs.push({ area, snapshot });
    }
    this.lastRects = [];
    this.ambient.configure(view.december);
  }

  // ---- the seated people --------------------------------------------------------------------
  private composite(placed: Placed): Canvas {
    const key = `${placed.art}|${placed.seat}|${placed.body}|${placed.screen}`;
    const found = this.composites.get(key);
    if (found) return found;
    const person = this.layout.people[placed.art] ?? this.layout.people.guest;
    const info = person.seats[String(placed.seat)];
    const sheet = this.sheet(person.atlas, this.hour);
    const [x, y, w, h] = info.rect;
    const out = canvasOf(w, h);
    const ctx = context(out);
    ctx.drawImage(sheet.artFrame(info.rect), 0, 0);
    const idle = info.idle ?? {};
    const layers: [keyof typeof idle, string][] = [
      ['body', placed.body],
      ['screen', placed.screen > 0 ? `s${placed.screen}` : '0']
    ];
    for (const [layer, name] of layers) {
      const part = idle[layer];
      if (!part || name === 'rest' || name === '0') continue;
      // The art names monitor frames s1..s5; older packs used the bare number.
      const frame = part.frames[name] ?? (layer === 'screen' ? part.frames[String(placed.screen)] : undefined);
      if (!frame) continue;
      const lx = part.at[0] - info.at[0];
      const ly = part.at[1] - info.at[1];
      ctx.clearRect(lx, ly, part.size[0], part.size[1]);
      ctx.drawImage(sheet.artFrame(frame), lx, ly);
    }
    const scaled =
      this.m.k === 1
        ? out
        : scaleCrisp(out, w, h, Math.max(1, Math.round(w * this.m.k)), Math.max(1, Math.round(h * this.m.k)));
    if (this.composites.size > 400) this.composites.clear();
    this.composites.set(key, scaled);
    return scaled;
  }

  private makePlaced(entry: View['present'][number]): Placed | null {
    const art = entry.sprite in this.layout.people ? entry.sprite : 'guest';
    const sprite = this.layout.personSprite(art, entry.seat);
    if (!sprite) return null;
    const [x, y] = this.toPanel(sprite.at[0], sprite.at[1]);
    const w = sprite.rect[2];
    const h = sprite.rect[3];
    const placed: Placed = {
      seat: entry.seat,
      rect: makeRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w * this.m.k)), Math.max(1, Math.round(h * this.m.k))),
      surface: canvasOf(1, 1),
      depth: this.layout.seatDepth(entry.seat),
      name: entry.name,
      art,
      track: trackFor(art, entry.seat),
      body: 'rest',
      screen: 0,
      chip: null,
      chipRect: null
    };
    placed.surface = this.composite(placed);
    placed.rect.w = placed.surface.width;
    placed.rect.h = placed.surface.height;
    return placed;
  }

  /** Put these people on their seats (no drawing) and lay out their name chips. */
  private place(entries: readonly View['present'][number][]): void {
    const bySeat = new Map<number, Placed>();
    for (const entry of entries) {
      const art = entry.sprite in this.layout.people ? entry.sprite : 'guest';
      // The same person is kept only while they wear the same art (a changed look is drawn at once).
      const old = this.placed.find((p) => p.seat === entry.seat && p.name === entry.name && p.art === art);
      const placed = old ?? this.makePlaced(entry);
      if (placed) bySeat.set(entry.seat, placed);
    }
    this.placed = [...bySeat.values()].sort((a, b) => a.depth - b.depth);
    const chips: ChipRect[] = this.placed.map((placed) => {
      const surface = this.chipSurface(placed.name);
      return { surface, size: { w: surface.width, h: surface.height } };
    });
    const bounds = makeRect(0, 0, this.m.width, this.m.height);
    const rects = placeChips(
      this.placed.map((placed, i) => ({ seat: placed.seat, rect: placed.rect, chip: chips[i].size })),
      bounds,
      this.m.u
    );
    this.placed.forEach((placed, i) => {
      placed.chip = chips[i].surface;
      placed.chipRect = rects[i];
    });
  }

  setPeople(entries: readonly View['present'][number][]): Rect[] {
    const before = new Map<number, string>();
    for (const placed of this.placed) {
      before.set(
        placed.seat,
        JSON.stringify([placed.name, placed.rect, placed.chipRect])
      );
    }
    this.place(entries);
    const after = new Map<number, string>();
    for (const placed of this.placed) {
      after.set(placed.seat, JSON.stringify([placed.name, placed.rect, placed.chipRect]));
    }
    let dirty: Rect[] = [];
    for (const seat of new Set([...before.keys(), ...after.keys()])) {
      if (before.get(seat) === after.get(seat)) continue;
      for (const placed of this.placed.filter((p) => p.seat === seat)) {
        dirty.push(placed.rect);
        if (placed.chipRect) dirty.push(placed.chipRect);
      }
      const old = before.get(seat);
      if (old) {
        const [, r, c] = JSON.parse(old) as [string, Rect, Rect | null];
        dirty.push(r);
        if (c) dirty.push(c);
      }
    }
    dirty = mergeRects(dirty);
    for (const area of dirty) this.redrawPeople(area);
    return dirty;
  }

  /** Rebuild this rectangle of `base`: the bare room, the people and chips over it, the tabs. */
  redrawPeople(area: Rect): void {
    const clipRect = clip(area, makeRect(0, 0, this.m.width, this.m.height));
    if (isEmpty(clipRect)) return;
    const ctx = this.baseCtx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipRect.x, clipRect.y, clipRect.w, clipRect.h);
    ctx.clip();
    ctx.drawImage(this.back, clipRect.x, clipRect.y, clipRect.w, clipRect.h, clipRect.x, clipRect.y, clipRect.w, clipRect.h);
    for (const placed of this.placed) {
      if (collides(placed.rect, clipRect)) ctx.drawImage(placed.surface, placed.rect.x, placed.rect.y);
    }
    for (const placed of this.placed) {
      if (placed.chip && placed.chipRect && collides(placed.chipRect, clipRect)) {
        ctx.drawImage(placed.chip, placed.chipRect.x, placed.chipRect.y);
      }
    }
    for (const tab of this.tabs) {
      if (collides(tab.area, clipRect)) ctx.drawImage(tab.snapshot, tab.area.x, tab.area.y);
    }
    ctx.restore();
  }

  tickIdle(t: number, screenFrames: number, screenStep: number): Rect[] {
    const poses = new Set(this.layout.idlePoses);
    let dirty: Rect[] = [];
    for (const placed of this.placed) {
      if (!placed.track) continue;
      let body = placed.track.bodyAt(t);
      if (!poses.has(body)) body = 'rest';
      const hasScreen = this.layout.idleLayers(placed.art, placed.seat).screen !== undefined;
      const screen = hasScreen ? placed.track.screenAt(t, screenFrames, screenStep) : 0;
      if (body !== placed.body || screen !== placed.screen) {
        placed.body = body;
        placed.screen = screen;
        placed.surface = this.composite(placed);
        dirty.push(placed.rect);
      }
    }
    if (dirty.length === 0) return dirty;
    dirty = mergeRects(dirty);
    for (const area of dirty) this.redrawPeople(area);
    return dirty;
  }

  nextIdleDue(t: number): number | null {
    if (this.layout.idlePoses.length === 0) return null;
    const waits = this.placed.filter((p) => p.track !== null).map((p) => p.track!.nextChange(t, this.layout.screenStep));
    return waits.length > 0 ? Math.min(...waits) : null;
  }

  // ---- text ---------------------------------------------------------------------------------
  private fontPx(sizeU: number): number {
    return Math.max(8, Math.round(sizeU * this.m.u));
  }

  private font(sizeU: number): string {
    return `bold ${this.fontPx(sizeU)}px ${FONT_FAMILY}`;
  }

  private metrics(ctx: Ctx, text: string, sizeU: number): { w: number; h: number; ascent: number; descent: number } {
    ctx.font = this.font(sizeU);
    const m = ctx.measureText(text);
    const ascent = Math.round(m.fontBoundingBoxAscent ?? this.fontPx(sizeU) * 0.9);
    const descent = Math.round(m.fontBoundingBoxDescent ?? this.fontPx(sizeU) * 0.22);
    return { w: Math.ceil(m.width), h: ascent + descent, ascent, descent };
  }

  measure(text: string, sizeU: number): { w: number; h: number } {
    const m = this.metrics(this.ctx, text, sizeU);
    return { w: m.w, h: m.h };
  }

  fitSize(text: string, sizeU: number, maxWidth: number): number {
    let size = sizeU;
    while (size > 8) {
      if (this.measure(text, size).w <= maxWidth) return size;
      size -= 1;
    }
    return 8;
  }

  private anchored(rect: Rect, x: number, y: number, anchor: Anchor): void {
    switch (anchor) {
      case 'topleft':
        rect.x = x;
        rect.y = y;
        break;
      case 'midleft':
        rect.x = x;
        rect.y = y - Math.trunc(rect.h / 2);
        break;
      case 'center':
        rect.x = x - Math.trunc(rect.w / 2);
        rect.y = y - Math.trunc(rect.h / 2);
        break;
      case 'midtop':
        rect.x = x - Math.trunc(rect.w / 2);
        rect.y = y;
        break;
      case 'midbottom':
        rect.x = x - Math.trunc(rect.w / 2);
        rect.y = y - rect.h;
        break;
      case 'midright':
        rect.x = x - rect.w;
        rect.y = y - Math.trunc(rect.h / 2);
        break;
      case 'bottomright':
        rect.x = x - rect.w;
        rect.y = y - rect.h;
        break;
      case 'bottomleft':
        rect.x = x;
        rect.y = y - rect.h;
        break;
    }
  }

  drawText(
    ctx: Ctx,
    text: string,
    sizeU: number,
    color: Rgb,
    x: number,
    y: number,
    anchor: Anchor = 'topleft',
    shadow: Rgb | null = null
  ): Rect {
    const m = this.metrics(ctx, text, sizeU);
    const rect = makeRect(0, 0, m.w, m.h);
    this.anchored(rect, x, y, anchor);
    ctx.font = this.font(sizeU);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    if (shadow) {
      const off = Math.max(1, Math.round(2 * this.m.u));
      ctx.fillStyle = css(shadow);
      ctx.fillText(text, rect.x + off, rect.y + m.ascent + off);
    }
    ctx.fillStyle = css(color);
    ctx.fillText(text, rect.x, rect.y + m.ascent);
    return rect;
  }

  drawSpaced(
    ctx: Ctx,
    text: string,
    sizeU: number,
    color: Rgb,
    x: number,
    y: number,
    anchor: Anchor = 'midleft',
    gap = 1.5,
    shadow: Rgb | null = null,
    maxWidth: number | null = null
  ): Rect {
    let size = sizeU;
    let gapPx = Math.round(gap * this.m.u);
    const charWidths = (): number[] => [...text].map((ch) => this.measure(ch, size).w);
    let widths = charWidths();
    while (maxWidth !== null && size > 10) {
      const total = widths.reduce((a, b) => a + b, 0) + gapPx * (widths.length - 1);
      if (total <= maxWidth) break;
      size -= 1;
      gapPx = Math.round(gap * this.m.u);
      widths = charWidths();
    }
    const total = widths.reduce((a, b) => a + b, 0) + gapPx * (widths.length - 1);
    const m = this.metrics(ctx, text, size);
    const rect = makeRect(0, 0, total, m.h);
    this.anchored(rect, x, y, anchor);
    ctx.font = this.font(size);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    let cx = rect.x;
    const chars = [...text];
    for (let i = 0; i < chars.length; i += 1) {
      if (shadow) {
        ctx.fillStyle = css(shadow);
        ctx.fillText(chars[i], cx, rect.y + m.ascent + Math.max(1, Math.round(1.5 * this.m.u)));
      }
      ctx.fillStyle = css(color);
      ctx.fillText(chars[i], cx, rect.y + m.ascent);
      cx += widths[i] + gapPx;
    }
    return rect;
  }

  // ---- chips --------------------------------------------------------------------------------
  chipSurface(name: string): Canvas {
    const found = this.chipCache.get(name);
    if (found) return found;
    const u = this.m.u;
    const label = this.metrics(this.ctx, name, 20);
    const padX = Math.round(10 * u);
    const padY = Math.round(3 * u);
    const w = label.w + 2 * padX;
    const h = label.h + 2 * padY;
    const box = canvasOf(w, h);
    const ctx = context(box);
    const radius = Math.round(4 * u);
    ctx.beginPath();
    roundedRect(ctx, 0.5, 0.5, w - 1, h - 1, radius);
    ctx.fillStyle = css(CHIP, CHIP[3] / 255);
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1.5 * u);
    ctx.strokeStyle = css(SURFACE);
    ctx.stroke();
    ctx.font = this.font(20);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = css(ON_ACCENT);
    ctx.fillText(name, padX, padY + label.ascent);
    this.chipCache.set(name, box);
    return box;
  }

  chip(ctx: Ctx, name: string, cx: number, bottomEdge: number, bounds?: Rect): Rect {
    const box = this.chipSurface(name);
    const rect = makeRect(0, 0, box.width, box.height);
    rect.x = cx - Math.trunc(rect.w / 2);
    rect.y = bottomEdge - rect.h;
    const area = bounds ?? makeRect(0, 0, this.m.width, this.m.height);
    const x = Math.max(area.x, Math.min(rect.x, area.x + area.w - rect.w));
    const y = Math.max(area.y, Math.min(rect.y, area.y + area.h - rect.h));
    ctx.drawImage(box, x, y);
    return makeRect(x, y, rect.w, rect.h);
  }

  // ---- painting on the display ---------------------------------------------------------------
  fillNotched(ctx: Ctx, area: Rect, color: Rgb | readonly [number, number, number, number], cut: readonly number[] = [2, 1]): void {
    ctx.fillStyle = color.length === 4 ? css(color as readonly [number, number, number, number], (color as readonly [number, number, number, number])[3] / 255) : css(color as Rgb);
    const rows: Rect[] = [];
    cut.forEach((inset, i) => {
      rows.push(makeRect(area.x + inset, area.y + i, area.w - 2 * inset, 1));
    });
    cut.forEach((inset, i) => {
      rows.push(makeRect(area.x + inset, area.y + area.h - 1 - i, area.w - 2 * inset, 1));
    });
    rows.push(makeRect(area.x, area.y + cut.length, area.w, area.h - 2 * cut.length));
    for (const row of rows) ctx.fillRect(row.x, row.y, row.w, row.h);
  }

  private restoreOverlays(regions: readonly Rect[]): void {
    const overlays: Rect[] = [];
    for (const placed of this.placed) if (placed.chipRect) overlays.push(placed.chipRect);
    for (const tab of this.tabs) overlays.push(tab.area);
    for (const overlay of overlays) {
      for (const region of regions) {
        const part = clip(overlay, region);
        if (isEmpty(part)) continue;
        this.ctx.drawImage(this.base, part.x, part.y, part.w, part.h, part.x, part.y, part.w, part.h);
      }
    }
  }

  setDim(level: number): void {
    this.dim = Math.min(1, Math.max(0, level));
  }

  /**
   * The night look of the monitor that never switches off (burn-in): the whole picture, clock and table
   * included, multiplied towards a deep blue-grey and washed with a flat dark colour, which also takes the
   * contrast down. The clock stays readable.
   */
  private applyDim(): void {
    if (this.dim <= 0.002) return;
    const level = this.dim;
    const ctx = this.ctx;
    const tint = SLEEP_TINT.map((v) => Math.round(255 - (255 - v) * level));
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${tint[0]},${tint[1]},${tint[2]})`;
    ctx.fillRect(0, 0, this.m.width, this.m.height);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = css(SLEEP_WASH, SLEEP_WASH_ALPHA * level);
    ctx.fillRect(0, 0, this.m.width, this.m.height);
  }

  paintFull(walkers: readonly WalkerPose[]): void {
    this.ctx.drawImage(this.base, 0, 0);
    this.ambient.draw(this.ctx, this.hour);
    this.restoreOverlays([makeRect(0, 0, this.m.width, this.m.height)]);
    this.lastRects = [];
    this.painting = true;
    this.paint([], walkers);
    this.painting = false;
    this.applyDim();
  }

  paint(dirty: readonly Rect[], walkers: readonly WalkerPose[]): Rect[] {
    if (this.dim > 0.002 && !this.painting) {
      // A partial repaint cannot know which pixels the dim already covers: repaint the picture.
      this.paintFull(walkers);
      return [makeRect(0, 0, this.m.width, this.m.height)];
    }
    const area = makeRect(0, 0, this.m.width, this.m.height);
    const drawn: { rect: Rect; surface: Canvas; pose: WalkerPose['pose']; name: string }[] = [];
    const regions: Rect[] = [...dirty, ...this.lastRects];
    for (const walker of walkers) {
      const pose = walker.pose;
      if (pose.state === 'gone' || pose.scale <= 0.02) continue;
      let entry = this.layout.walkerFrame(walker.key, pose.heading, pose.frame);
      if (!entry && !this.layout.hasWalker(walker.key)) entry = this.layout.walkerFrame('guest', pose.heading, pose.frame);
      if (!entry) continue;
      const sheet = this.sheet(entry.atlas, this.hour);
      let surface = sheet.screenFrame(entry.rect);
      let off: [number, number] = [entry.off[0], entry.off[1]];
      const foot = this.layout.project(pose.x, 0, pose.z);
      const fx = Math.round(foot[0] / 2) * 2; // the art is drawn on a 2 art-px grid
      const fy = Math.round(foot[1] / 2) * 2;
      if (pose.scale < 0.999) {
        const w = Math.max(1, Math.round(surface.width * pose.scale));
        const h = Math.max(1, Math.round(surface.height * pose.scale));
        surface = scaleSmooth(surface, surface.width, surface.height, w, h);
        off = [off[0] * pose.scale, off[1] * pose.scale];
      }
      const [px, py] = this.toPanel(fx + off[0], fy + off[1]);
      const rect = makeRect(Math.round(px), Math.round(py), surface.width, surface.height);
      drawn.push({ rect, surface, pose, name: walker.name });
      regions.push(inflate(rect, Math.round(60 * this.m.u), Math.round(40 * this.m.u)));
    }

    const clipped = mergeRects(regions.map((r) => clip(r, area)).filter((r) => !isEmpty(r)));
    for (const region of clipped) {
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.rect(region.x, region.y, region.w, region.h);
      this.ctx.clip();
      this.ctx.drawImage(this.base, region.x, region.y, region.w, region.h, region.x, region.y, region.w, region.h);
      this.ambient.draw(this.ctx, this.hour);
      this.ctx.restore();
    }

    for (const item of drawn) {
      this.ctx.drawImage(item.surface, item.rect.x, item.rect.y);
      this.occlude(item.rect, item.pose);
    }
    const walkerRects: Rect[] = drawn.map((item) => clip(inflate(item.rect, Math.round(60 * this.m.u), Math.round(40 * this.m.u)), area));
    for (const item of drawn) {
      if (item.pose.scale >= 0.9 && item.pose.state !== 'gone') {
        const chipRect = this.chip(
          this.ctx,
          item.name,
          item.rect.x + Math.trunc(item.rect.w / 2),
          item.rect.y + Math.round(4 * this.m.u),
          area
        );
        walkerRects.push(chipRect);
      }
    }
    this.lastRects = mergeRects(walkerRects);
    this.restoreOverlays([...clipped, ...this.lastRects]);
    return mergeRects([...clipped, ...this.lastRects]);
  }

  /** Put back what stands nearer the camera than the visitor: desks, monitors, seated people. */
  private occlude(rect: Rect, pose: WalkerPose['pose']): void {
    const depth = (pose.x + pose.z) / Math.SQRT2;
    const threshold = Math.trunc((depth + OCCLUDE_MARGIN) * this.layout.occ.scale);
    const visible = clip(rect, makeRect(0, 0, this.m.width, this.m.height));
    if (isEmpty(visible)) return;
    if (threshold < 255) {
      const screenPixels = this.ctx.getImageData(visible.x, visible.y, visible.w, visible.h);
      const basePixels = this.baseCtx.getImageData(visible.x, visible.y, visible.w, visible.h);
      const out = screenPixels.data;
      const src = basePixels.data;
      for (let sy = 0; sy < visible.h; sy += 1) {
        const artY = visible.y + sy - this.m.artY;
        if (artY < 0 || artY >= this.occH) continue;
        for (let sx = 0; sx < visible.w; sx += 1) {
          const artX = visible.x + sx - this.m.artX;
          if (artX < 0 || artX >= this.occW) continue;
          const occ = this.occData[(artY * this.occW + artX) * 4];
          if (occ > threshold) {
            const i = (sy * visible.w + sx) * 4;
            out[i] = src[i];
            out[i + 1] = src[i + 1];
            out[i + 2] = src[i + 2];
            out[i + 3] = src[i + 3];
          }
        }
      }
      this.ctx.putImageData(screenPixels, visible.x, visible.y);
    }
    for (const placed of this.placed) {
      if (placed.depth > depth + 0.2 && collides(placed.rect, visible)) {
        const part = clip(placed.rect, visible);
        if (isEmpty(part)) continue;
        this.ctx.drawImage(
          placed.surface,
          part.x - placed.rect.x,
          part.y - placed.rect.y,
          part.w,
          part.h,
          part.x,
          part.y,
          part.w,
          part.h
        );
      }
    }
  }

  forgetWalkers(): void {
    this.lastRects = [];
  }

  message(title: string, lines: readonly string[]): void {
    this.ui.message(this.ctx, title, lines);
  }
}
