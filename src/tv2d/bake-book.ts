/**
 * The baked people of the office screen. A stretch of the /api/tv/pi payload with a `bake` names a sprite a browser
 * with WebGL drew from the look the site shows (src/lib/tvbake, worker/tv-sprites.ts): two PNG atlases at
 * /api/tv/sprite/<hash>/seat and /walk with a fixed layout (BAKE_GEOMETRY). This book downloads them once per hash,
 * registers them as a person of their own (`layout.people[hash]`, `layout.walkers[hash]`, the images in `art.images`)
 * and swaps the stretch's sprite for it, so the scene just sees one more art key.
 *
 * The order of what the screen draws for a person is therefore: the baked sprite once it is loaded, else the
 * repainted pre-rendered look (skin-book.ts), else the pre-rendered look, else the guest. A sprite that cannot be
 * downloaded or is not the size it must be is dropped and tried again a little later while the payload still names it.
 */

import { BAKE_GEOMETRY, WALK_REF } from '../lib/tvbake/geometry';
import type { Layout, Person, Walker } from './layout';
import type { ArtImage } from './render';
import type { PiPayload, Stretch } from './schedule';

/** What the book needs of the art: the layout to register in and the image map to store the pictures in. */
export interface BakeArt {
  layout: Layout;
  images: Map<string, ArtImage>;
}

/** Loads one picture from a URL; rejects when it cannot. */
export type LoadImage = (url: string) => Promise<ArtImage>;

/** How long a sprite that failed to load waits before the next try. */
export const RETRY_MS = 30_000;

/** The seated sprites of a baked person: one cell per seat, as BAKE_GEOMETRY lays them out. */
export function bakedPerson(atlas: string): Person {
  const seats: Person['seats'] = {};
  for (const [seat, cell] of Object.entries(BAKE_GEOMETRY.seats)) {
    seats[seat] = { at: [cell.at[0], cell.at[1]], rect: [cell.rect[0], cell.rect[1], cell.rect[2], cell.rect[3]] };
  }
  return { atlas, seats };
}

/** The walking frames of a baked person: a heading per column, a pose per row, all cells of one size. */
export function bakedWalker(atlas: string, layout: Pick<Layout, 'project'>): Walker {
  const { walk } = BAKE_GEOMETRY;
  // `off` is where the cell's corner is from the foot, as in layout.json; the foot is that of WALK_REF.
  const [fx, fy] = layout.project(WALK_REF.x, 0, WALK_REF.z);
  const off: [number, number] = [walk.at[0] - fx, walk.at[1] - fy];
  const frames: Walker['frames'] = {};
  for (let heading = 0; heading < walk.headings; heading += 1) {
    const poses: Record<string, { off: [number, number]; rect: [number, number, number, number] }> = {};
    for (const [row, pose] of walk.poses.entries()) {
      poses[pose] = { off, rect: [heading * walk.cell[0], row * walk.cell[1], walk.cell[0], walk.cell[1]] };
    }
    frames[String(heading)] = poses;
  }
  return { atlas, frames };
}

const sizeOf = (image: ArtImage): [number, number] => {
  const source = image as { naturalWidth?: number; naturalHeight?: number; width: number; height: number };
  return [source.naturalWidth ?? source.width, source.naturalHeight ?? source.height];
};

export class BakeBook {
  /** Hashes whose person and walker are registered. */
  private readonly ready = new Set<string>();
  /** The art files a hash added, to drop them with it. */
  private readonly files = new Map<string, string[]>();
  /** Hashes that could not be loaded, and when; tried again after RETRY_MS. */
  private readonly failed = new Map<string, number>();
  private working: Promise<boolean> | null = null;
  private wanted: ReadonlySet<string> = new Set();

  constructor(
    private readonly art: BakeArt,
    private readonly load: LoadImage,
    /** Told about every art file the book drops, so the scene can let go of what it cut from it. */
    private readonly onDrop: (file: string) => void = () => {},
    private readonly now: () => number = () => Date.now()
  ) {}

  has(id: string): boolean {
    return this.ready.has(id);
  }

  /** The payload with every stretch whose baked sprite is loaded drawn as that sprite; the payload itself when none is. */
  view<T extends Pick<PiPayload, 'roster' | 'nextRoster'>>(payload: T): T {
    const swap = (list: readonly Stretch[]): Stretch[] =>
      list.map((entry) => (entry.bake !== undefined && this.ready.has(entry.bake) ? { ...entry, sprite: entry.bake } : entry));
    const known = (list: readonly Stretch[]): boolean => list.some((entry) => entry.bake !== undefined && this.ready.has(entry.bake));
    if (!known(payload.roster) && !known(payload.nextRoster ?? [])) return payload;
    return { ...payload, roster: swap(payload.roster), nextRoster: swap(payload.nextRoster ?? []) };
  }

  /** The hashes a payload names. */
  static named(payload: Pick<PiPayload, 'roster' | 'nextRoster'>): Set<string> {
    const out = new Set<string>();
    for (const entry of [...payload.roster, ...(payload.nextRoster ?? [])]) if (entry.bake !== undefined) out.add(entry.bake);
    return out;
  }

  /**
   * Load the sprites this payload names that are not in the book and drop the ones it no longer names. Resolves true
   * when something was loaded or dropped (the caller then shows the payload again). Calls while one is running are
   * folded into the next round.
   */
  prepare(named: ReadonlySet<string>): Promise<boolean> {
    this.wanted = named;
    if (this.working) return this.working;
    const run = async (): Promise<boolean> => {
      let changed = false;
      for (;;) {
        const target = this.wanted;
        for (const id of [...this.ready]) {
          if (target.has(id)) continue;
          this.drop(id);
          changed = true;
        }
        for (const id of [...this.failed.keys()]) if (!target.has(id)) this.failed.delete(id);
        const next = [...target].find((id) => {
          if (this.ready.has(id)) return false;
          const failedAt = this.failed.get(id);
          return failedAt === undefined || this.now() - failedAt >= RETRY_MS;
        });
        if (next === undefined) return changed;
        if (await this.build(next)) changed = true;
      }
    };
    this.working = run().finally(() => {
      this.working = null;
    });
    return this.working;
  }

  private async build(id: string): Promise<boolean> {
    const { layout, images } = this.art;
    const seatFile = `bake-${id}-seat`;
    const walkFile = `bake-${id}-walk`;
    try {
      const [seat, walk] = await Promise.all([
        this.load(`/api/tv/sprite/${id}/seat`),
        this.load(`/api/tv/sprite/${id}/walk`)
      ]);
      const [sw, sh] = sizeOf(seat);
      const [ww, wh] = sizeOf(walk);
      const wantSeat = BAKE_GEOMETRY.seatAtlas;
      const wantWalk = BAKE_GEOMETRY.walk.atlas;
      if (sw !== wantSeat[0] || sh !== wantSeat[1] || ww !== wantWalk[0] || wh !== wantWalk[1]) {
        throw new Error('a baked sprite is not the size it must be');
      }
      images.set(seatFile, seat);
      images.set(walkFile, walk);
      this.files.set(id, [seatFile, walkFile]);
      layout.people[id] = bakedPerson(seatFile);
      layout.walkers[id] = bakedWalker(walkFile, layout);
      this.ready.add(id);
      this.failed.delete(id);
      return true;
    } catch {
      this.failed.set(id, this.now());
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
