import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BAKE_GEOMETRY } from '../lib/tvbake/geometry';
import { BakeBook, RETRY_MS, bakedWalker, type LoadImage } from './bake-book';
import { Layout, type LayoutData } from './layout';
import type { ArtImage } from './render';
import type { PiPayload, SkinSpec, Stretch } from './schedule';
import { SkinBook, type Paint } from './skin-book';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = JSON.parse(readFileSync(path.join(ROOT, 'public/tv-pi/layout.json'), 'utf8')) as LayoutData;

const SEAT_SIZE = BAKE_GEOMETRY.seatAtlas;
const WALK_SIZE = BAKE_GEOMETRY.walk.atlas;
const image = (size: [number, number], tag = ''): ArtImage => ({ width: size[0], height: size[1], tag }) as unknown as ArtImage;

function setup(load?: LoadImage) {
  const layout = Layout.load(structuredClone(DATA));
  const images = new Map<string, ArtImage>();
  for (const person of Object.values(layout.people)) images.set(person.atlas, image([4, 4]));
  for (const walker of Object.values(layout.walkers)) images.set(walker.atlas, image([4, 4]));
  const asked: string[] = [];
  const dropped: string[] = [];
  const clock = { now: 1_000_000 };
  const loader: LoadImage =
    load ??
    (async (url) => {
      asked.push(url);
      return url.endsWith('/seat') ? image(SEAT_SIZE, url) : image(WALK_SIZE, url);
    });
  const book = new BakeBook({ layout, images }, loader, (file) => dropped.push(file), () => clock.now);
  return { layout, images, book, asked, dropped, clock };
}

const stretch = (name: string, sprite: string, extra: Partial<Stretch> = {}): Stretch => ({ seat: 4, name, sprite, from: 8, to: 17, ...extra });
const payload = (roster: Stretch[], skins?: Record<string, SkinSpec>): PiPayload =>
  ({ roster, nextRoster: [], skins }) as unknown as PiPayload;

const HASH = 'abcdef01234567';
const named = (...ids: string[]) => new Set(ids);

describe('BakeBook', () => {
  it('downloads both atlases of a hash and registers a person and a walker for it', async () => {
    const { layout, images, book, asked } = setup();
    expect(await book.prepare(named(HASH))).toBe(true);
    expect(book.has(HASH)).toBe(true);
    expect(asked.sort()).toEqual([`/api/tv/sprite/${HASH}/seat`, `/api/tv/sprite/${HASH}/walk`]);
    const sprite = layout.personSprite(HASH, 4)!;
    expect(sprite.at).toEqual(BAKE_GEOMETRY.seats['4'].at);
    expect(sprite.rect).toEqual(BAKE_GEOMETRY.seats['4'].rect);
    expect(images.has(sprite.atlas)).toBe(true);
    expect(layout.hasWalker(HASH)).toBe(true);
    // Frames: a heading per column, a pose per row, all one cell; no talking frame (it falls back to standing).
    const [cw, ch] = BAKE_GEOMETRY.walk.cell;
    expect(layout.walkerFrame(HASH, 3, 'w1')!.rect).toEqual([3 * cw, 2 * ch, cw, ch]);
    expect(layout.walkerFrame(HASH, 11, 'talk')!.rect).toEqual([3 * cw, 0, cw, ch]);
    // The registered art is its own: the pre-rendered people are untouched.
    expect(layout.people.francesco.atlas).toBe('seat-francesco.png');
  });

  it('puts the cell where the pre-rendered frames of the same foot are', () => {
    const layout = Layout.load(structuredClone(DATA));
    const walker = bakedWalker('x', layout);
    const [fx, fy] = layout.project(3, 0, 3);
    const frame = walker.frames['0'].stand!;
    expect(fx + frame.off[0]).toBeCloseTo(BAKE_GEOMETRY.walk.at[0], 6);
    expect(fy + frame.off[1]).toBeCloseTo(BAKE_GEOMETRY.walk.at[1], 6);
  });

  it('does not download a hash again while it stays named, and drops it when it is not', async () => {
    const { layout, book, asked, dropped } = setup();
    await book.prepare(named(HASH));
    expect(await book.prepare(named(HASH))).toBe(false);
    expect(asked).toHaveLength(2);
    expect(await book.prepare(named())).toBe(true);
    expect(book.has(HASH)).toBe(false);
    expect(layout.people[HASH]).toBeUndefined();
    expect(layout.walkers[HASH]).toBeUndefined();
    expect(dropped).toEqual([`bake-${HASH}-seat`, `bake-${HASH}-walk`]);
  });

  it('refuses a sprite that is not the size it must be', async () => {
    const { layout, book } = setup(async (url) => (url.endsWith('/seat') ? image([SEAT_SIZE[0], SEAT_SIZE[1] - 1]) : image(WALK_SIZE)));
    expect(await book.prepare(named(HASH))).toBe(false);
    expect(book.has(HASH)).toBe(false);
    expect(layout.people[HASH]).toBeUndefined();
  });

  it('tries a failed download again after a while, well within a minute', async () => {
    let up = false;
    const { book, clock } = setup(async (url) => {
      if (!up) throw new Error('offline');
      return url.endsWith('/seat') ? image(SEAT_SIZE) : image(WALK_SIZE);
    });
    expect(await book.prepare(named(HASH))).toBe(false);
    up = true;
    // The next poll is too soon: nothing is tried.
    clock.now += RETRY_MS - 1;
    expect(await book.prepare(named(HASH))).toBe(false);
    expect(book.has(HASH)).toBe(false);
    clock.now += 2;
    expect(await book.prepare(named(HASH))).toBe(true);
    expect(book.has(HASH)).toBe(true);
    expect(RETRY_MS).toBeLessThan(60_000);
  });

  it('collects the hashes a payload names, from today and the next day', () => {
    const body = { roster: [stretch('A', 'guest', { bake: 'aa' }), stretch('B', 'guest')], nextRoster: [stretch('C', 'guest', { bake: 'cc' })] };
    expect([...BakeBook.named(body as unknown as PiPayload)].sort()).toEqual(['aa', 'cc']);
  });
});

describe('what the screen draws for a person: bake, then repaint, then pre-rendered, then guest', () => {
  const SKIN: SkinSpec = { t: 'guest', c: [['#c98a5c', '#7a4a30']] };
  const ENTRY = stretch('Francesco', 'guest', { skin: 'guest~x', bake: HASH });

  function both() {
    const world = setup();
    const paint: Paint = () => image([4, 4], 'painted');
    const skins = new SkinBook(world.layout && { layout: world.layout, images: world.images }, paint);
    const show = (body: PiPayload): PiPayload => world.book.view(skins.view(body));
    return { ...world, skins, show };
  }

  it('is the pre-rendered art when nothing is ready', () => {
    const { show } = both();
    expect(show(payload([ENTRY], { 'guest~x': SKIN })).roster[0].sprite).toBe('guest');
  });

  it('is the repaint once it is painted, while the baked sprite is still loading', async () => {
    const { show, skins } = both();
    await skins.prepare({ 'guest~x': SKIN });
    expect(show(payload([ENTRY], { 'guest~x': SKIN })).roster[0].sprite).toBe('guest~x');
  });

  it('is the baked sprite as soon as it is loaded, over the repaint', async () => {
    const { show, skins, book } = both();
    await skins.prepare({ 'guest~x': SKIN });
    await book.prepare(named(HASH));
    expect(show(payload([ENTRY], { 'guest~x': SKIN })).roster[0].sprite).toBe(HASH);
  });

  it('falls back to the repaint when the baked sprite cannot be loaded', async () => {
    const world = setup(async () => {
      throw new Error('404');
    });
    const skins = new SkinBook({ layout: world.layout, images: world.images }, () => image([4, 4]));
    await skins.prepare({ 'guest~x': SKIN });
    await world.book.prepare(named(HASH));
    const view = world.book.view(skins.view(payload([ENTRY], { 'guest~x': SKIN })));
    expect(view.roster[0].sprite).toBe('guest~x');
  });

  it('leaves a stretch without a bake alone and returns the same payload when nothing is ready', () => {
    const { book } = setup();
    const body = payload([stretch('Lorenzo', 'lorenzo')]);
    expect(book.view(body)).toBe(body);
  });

  it('draws the baked sprite also in the roster of the next day', async () => {
    const { book } = setup();
    await book.prepare(named(HASH));
    const body = { roster: [], nextRoster: [ENTRY] } as unknown as PiPayload;
    expect(book.view(body).nextRoster[0].sprite).toBe(HASH);
  });
});
