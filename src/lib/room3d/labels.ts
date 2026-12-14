/**
 * Name chips over the seated people.
 *
 * The mockup draws the tags as screen-space text, not as geometry: a
 * pixel-font plate in the 3D scene turns into unreadable boxes once the pixel
 * pass shrinks it. The avatar layer therefore reports one anchor per seated
 * person (the top of the head) and this module projects it every frame,
 * keeping one DOM chip centred 8 px above it.
 *
 * Chips are hidden when the head is off the canvas, never take pointer
 * events, and are nudged apart vertically when two heads line up.
 *
 * The pure helpers (first name, projection, overlap layout) are separated from
 * the DOM layer so they can be unit tested in node.
 */

import { Vector3, type Camera } from 'three';

export interface NameAnchor {
  /** Stable chip id, e.g. `seat-3`; the same id keeps its DOM element. */
  id: string;
  /** Text on the chip: the person's first name, or the guest name. */
  text: string;
  /** Top of the head in world space, metres, y up. */
  position: Vector3;
  /** Hint chips for the app (a "+" over a free chair, the whiteboard label); plain name chips leave it out. */
  kind?: 'free' | 'board';
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

export interface ChipLayout {
  /** Centre of the chip in CSS px. */
  x: number;
  /** Top edge of the chip in CSS px (the head top projection minus 8 px). */
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

export interface NameChipLayer {
  update(camera: Camera, anchors: readonly NameAnchor[]): void;
  /** Fade every chip out (during a turn) or back in. */
  setDimmed?(dimmed: boolean): void;
  dispose(): void;
}

const ROOM_WIDTH = 6;
const ROOM_DEPTH = 3.8;
const HEAD_GAP = 8;
const CHIP_GAP = 2;
const PHONE_WIDTH = 600;

const PARTICLES = new Set(['de', 'di', 'da', 'del', 'della', 'der', 'van', 'von']);

/** Chip text size: 11 px, 10 px on a phone (viewport under 600 px). */
export function chipFontSize(viewportWidth: number): 10 | 11 {
  return viewportWidth < PHONE_WIDTH ? 10 : 11;
}

/**
 * Chip text for an occupant name: the first name, as the app shows it. Two-word
 * surnames that start with a particle ("De Sensi") stay whole instead of
 * reading as "De".
 */
export function personFirstName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return 'Guest';
  }
  if (words.length > 1 && PARTICLES.has(words[0].toLowerCase())) {
    return words.join(' ');
  }
  return words[0];
}

/** Project a world anchor to CSS pixels over the canvas. */
export function projectNameAnchor(
  position: Vector3,
  camera: Camera,
  width: number,
  height: number
): ScreenPoint {
  const ndc = position.clone().project(camera);
  const x = (ndc.x * 0.5 + 0.5) * width;
  const y = (-ndc.y * 0.5 + 0.5) * height;
  const visible =
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    ndc.z >= -1 &&
    ndc.z <= 1 &&
    x >= 0 &&
    x <= width &&
    y >= 0 &&
    y <= height;
  return { x, y, visible };
}

/**
 * Keep chips from stacking on top of each other: when two heads line up in
 * screen space the upper chip is nudged further up until both read.
 */
export function layoutNameChips<T extends ChipLayout>(
  chips: readonly T[],
  gap = CHIP_GAP
): T[] {
  const out = chips.map((chip) => ({ ...chip }));
  const order = out
    .map((chip, index) => ({ chip, index }))
    .filter((entry) => entry.chip.visible)
    .sort((a, b) => b.chip.y - a.chip.y || a.index - b.index);

  for (let i = 0; i < order.length; i += 1) {
    const current = out[order[i].index];
    for (let attempt = 0; attempt < 12; attempt += 1) {
      let moved = false;
      for (let j = 0; j < i; j += 1) {
        const previous = out[order[j].index];
        const horizontal =
          Math.abs(current.x - previous.x) <
          (current.width + previous.width) / 2 + gap;
        if (!horizontal) continue;
        const overlap =
          (current.height + previous.height) / 2 + gap -
          Math.abs(current.y - previous.y);
        if (overlap > 0) {
          current.y -= overlap;
          moved = true;
        }
      }
      if (!moved) break;
    }
  }
  return out;
}

/**
 * DOM chip layer over the canvas. Chips are created on demand for the anchors
 * the avatar layer reports and removed when a seat empties; no pointer events,
 * no focus.
 */
export function createNameChipLayer(canvas: HTMLCanvasElement): NameChipLayer {
  const parent = canvas.parentElement;
  if (!parent) {
    return { update: () => undefined, dispose: () => undefined };
  }

  const layer = document.createElement('div');
  layer.className = 'room-names';
  layer.setAttribute('aria-hidden', 'true');
  parent.append(layer);

  interface Chip {
    element: HTMLSpanElement;
    width: number;
    height: number;
    font: number;
    /** Last style written, so an unchanged chip costs no style recalculation. */
    style: string;
  }
  const chips = new Map<string, Chip>();
  let disposed = false;

  function createChip(): Chip {
    const element = document.createElement('span');
    element.className = 'room-name';
    layer.append(element);
    return { element, width: 0, height: 0, font: 0, style: '' };
  }

  function prune(anchors: readonly NameAnchor[]): void {
    if (chips.size <= anchors.length) return;
    const keep = new Set(anchors.map((anchor) => anchor.id));
    for (const [id, chip] of chips) {
      if (!keep.has(id)) {
        chip.element.remove();
        chips.delete(id);
      }
    }
  }

  function update(camera: Camera, anchors: readonly NameAnchor[]): void {
    if (disposed) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    prune(anchors);

    const font = chipFontSize(width);
    const entries = anchors.map((anchor) => {
      let chip = chips.get(anchor.id);
      if (!chip) {
        chip = createChip();
        if (anchor.kind) chip.element.classList.add(`room-${anchor.kind}`);
        chips.set(anchor.id, chip);
      }
      if (chip.element.textContent !== anchor.text) {
        chip.element.textContent = anchor.text;
        chip.width = 0;
      }
      if (chip.font !== font) {
        chip.element.style.fontSize = `${font}px`;
        chip.font = font;
        chip.width = 0;
      }
      if (chip.width === 0) {
        chip.width = chip.element.offsetWidth;
        chip.height = chip.element.offsetHeight;
      }
      const point = projectNameAnchor(anchor.position, camera, width, height);
      return {
        chip,
        x: point.x,
        y: point.y - HEAD_GAP - chip.height,
        width: chip.width,
        height: chip.height,
        visible: point.visible
      };
    });

    const layout = layoutNameChips(entries);
    const margin = 2;
    layout.forEach((entry) => {
      const element = entry.chip.element;
      if (entry.visible) {
        entry.x = Math.min(
          Math.max(entry.x, entry.width / 2 + margin),
          width - entry.width / 2 - margin
        );
        entry.y = Math.max(entry.y, margin);
      }
      const style = `${entry.visible ? 1 : 0}|${entry.x}|${entry.y}`;
      if (style === entry.chip.style) {
        return;
      }
      entry.chip.style = style;
      element.style.opacity = entry.visible ? '1' : '0';
      element.style.visibility = entry.visible ? 'visible' : 'hidden';
      element.style.transform = `translate3d(${entry.x}px, ${entry.y}px, 0) translate(-50%, 0)`;
    });
  }

  layer.style.transition = 'opacity 180ms ease';
  let dimmed = false;

  return {
    update,
    setDimmed: (next: boolean) => {
      if (next !== dimmed) {
        dimmed = next;
        layer.style.opacity = next ? '0' : '1';
      }
    },
    dispose: () => {
      disposed = true;
      layer.remove();
      chips.clear();
    }
  };
}
