/**
 * The recoloured people of the office screen. The payload of /api/tv/pi names, for each person whose look
 * has colours the pre-rendered art does not, a skin (`skins` in the payload, `skin` on the stretch): the
 * pre-rendered look it starts from and colour pairs (worker/tv-skin.ts). This book repaints that look's two
 * atlases (the seated sprites and the walker frames) once per skin, registers them as a person of their own
 * (`layout.people[id]`, `layout.walkers[id]`, the canvases in `art.images`) and swaps the stretch's sprite for
 * it. Nothing else of the scene knows about skins: a skin id is just another art key.
 *
 * A skin id is a hash of its template and pairs, so an unchanged look is never painted again (every poll
 * finds it in the book), a changed look gets a new id, and a skin nobody wears any more is dropped.
 * Painting is the one heavy step (a pass over two ~1.8 Mpx atlases): it runs between timer ticks, one atlas
 * at a time, and until it is done the person is drawn with the pre-rendered look.
 */

import type { Layout } from './layout';
import type { ArtImage } from './render';
import { recolorPixels, type SkinPair } from './skin';
import type { PiPayload, SkinSpec, Stretch } from './schedule';

export type { SkinSpec } from './schedule';

/** What the book needs of the art: the layout to register in and the image map to store the canvases in. */
export interface SkinArt {
  layout: Layout;
  images: Map<string, ArtImage>;
}

/** Paints one atlas: the source image with the pairs applied, as an image the scene can draw from. */
export type Paint = (source: ArtImage, pairs: readonly SkinPair[]) => ArtImage;

/** The browser's painter: draw the atlas on a canvas, repaint its pixels, give the canvas back. */
export const paintWithCanvas: Paint = (source, pairs) => {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx === null) throw new Error('Canvas 2D is not available');
  ctx.drawImage(source, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  recolorPixels(image.data, pairs);
  ctx.putImageData(image, 0, 0);
  return canvas;
};

const yieldToBrowser = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export class SkinBook {
  /** Skin ids whose people and walkers are registered. */
  private readonly ready = new Set<string>();
  /** The art files a skin added, to drop them with it. */
  private readonly files = new Map<string, string[]>();
  private working: Promise<boolean> | null = null;
  private wanted: Record<string, SkinSpec> = {};

  /** Skins that could not be painted (a template the art lacks): not tried again until they leave the payload. */
  private readonly failed = new Set<string>();

  constructor(
    private readonly art: SkinArt,
    private readonly paint: Paint = paintWithCanvas,
    /** Told about every art file the book drops, so the scene can let go of what it cut from it. */
    private readonly onDrop: (file: string) => void = () => {}
  ) {}

  has(id: string): boolean {
    return this.ready.has(id);
  }

  /** The payload with every stretch whose skin is painted drawn as that skin; the payload itself when none is. */
  view<T extends Pick<PiPayload, 'roster' | 'nextRoster'>>(payload: T): T {
    const swap = (list: readonly Stretch[]): Stretch[] =>
      list.map((entry) => (entry.skin !== undefined && this.ready.has(entry.skin) ? { ...entry, sprite: entry.skin } : entry));
    const known = (list: readonly Stretch[]): boolean => list.some((entry) => entry.skin !== undefined && this.ready.has(entry.skin));
    if (!known(payload.roster) && !known(payload.nextRoster ?? [])) return payload;
    return { ...payload, roster: swap(payload.roster), nextRoster: swap(payload.nextRoster ?? []) };
  }

  /**
   * Paint the skins of this payload that are not in the book and drop the ones it no longer names.
   * Resolves true when something was painted or dropped (the caller then shows the payload again).
   * Calls while one is running are folded into the next round.
   */
  prepare(skins: Record<string, SkinSpec> | undefined): Promise<boolean> {
    this.wanted = skins ?? {};
    if (this.working) return this.working;
    const run = async (): Promise<boolean> => {
      let changed = false;
      for (;;) {
        const target = this.wanted;
        for (const id of [...this.ready]) {
          if (id in target) continue;
          this.drop(id);
          changed = true;
        }
        for (const id of [...this.failed]) if (!(id in target)) this.failed.delete(id);
        const next = Object.keys(target).find((id) => !this.ready.has(id) && !this.failed.has(id));
        if (next === undefined) return changed;
        await yieldToBrowser();
        if (this.build(next, target[next])) changed = true;
      }
    };
    // Cleared by the promise, not inside the function: a round with nothing to paint ends before `working` is set.
    this.working = run().finally(() => {
      this.working = null;
    });
    return this.working;
  }

  private build(id: string, spec: SkinSpec): boolean {
    const { layout, images } = this.art;
    const person = layout.people[spec.t];
    const walker = layout.walkers[spec.t];
    const seatImage = person ? images.get(person.atlas) : undefined;
    if (!person || !seatImage) {
      this.failed.add(id);
      return false;
    }
    try {
      const files: string[] = [];
      const seatFile = `${person.atlas}~${id}`;
      images.set(seatFile, this.paint(seatImage, spec.c));
      files.push(seatFile);
      layout.people[id] = { ...person, atlas: seatFile };
      const walkImage = walker ? images.get(walker.atlas) : undefined;
      if (walker && walkImage) {
        const walkFile = `${walker.atlas}~${id}`;
        images.set(walkFile, this.paint(walkImage, spec.c));
        files.push(walkFile);
        layout.walkers[id] = { ...walker, atlas: walkFile };
      }
      this.files.set(id, files);
      this.ready.add(id);
      return true;
    } catch {
      this.drop(id);
      this.failed.add(id);
      return false;
    }
  }

  private drop(id: string): void {
    const { layout, images } = this.art;
    for (const file of this.files.get(id) ?? []) {
      images.delete(file);
      this.onDrop(file);
    }
    this.files.delete(id);
    delete layout.people[id];
    delete layout.walkers[id];
    this.ready.delete(id);
  }
}
