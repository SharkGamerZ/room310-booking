import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Layout, type LayoutData } from './layout';
import type { ArtImage } from './render';
import type { PiPayload, SkinSpec, Stretch } from './schedule';
import { SkinBook, type Paint } from './skin-book';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = JSON.parse(readFileSync(path.join(ROOT, 'public/tv-pi/layout.json'), 'utf8')) as LayoutData;

function setup() {
  const layout = Layout.load(structuredClone(DATA));
  const images = new Map<string, ArtImage>();
  for (const person of Object.values(layout.people)) images.set(person.atlas, { width: 4, height: 4 } as ArtImage);
  for (const walker of Object.values(layout.walkers)) images.set(walker.atlas, { width: 4, height: 4 } as ArtImage);
  const painted: Array<{ pairs: string }> = [];
  const dropped: string[] = [];
  const paint: Paint = (_source, pairs) => {
    painted.push({ pairs: JSON.stringify(pairs) });
    return { width: 4, height: 4, tag: JSON.stringify(pairs) } as unknown as ArtImage;
  };
  const book = new SkinBook({ layout, images }, paint, (file) => dropped.push(file));
  return { layout, images, book, painted, dropped };
}

const stretch = (name: string, sprite: string, skin?: string): Stretch => ({
  seat: 1,
  name,
  sprite,
  ...(skin ? { skin } : {}),
  from: 8,
  to: 17
});

const payload = (roster: Stretch[], skins?: Record<string, SkinSpec>): PiPayload =>
  ({ roster, nextRoster: [], skins }) as unknown as PiPayload;

const SKIN: SkinSpec = { t: 'francesco', c: [['#e8b592', '#8d5a3a']] };

describe('SkinBook', () => {
  it('paints the seated and walker atlases of a skin and registers it as a person', async () => {
    const { layout, images, book, painted } = setup();
    expect(await book.prepare({ 'francesco~a': SKIN })).toBe(true);
    expect(book.has('francesco~a')).toBe(true);
    // Two atlases, the same pairs.
    expect(painted).toHaveLength(2);
    // Registered like any art key: same seats and frames as the template, an atlas of its own.
    expect(layout.people['francesco~a'].seats).toBe(layout.people.francesco.seats);
    expect(layout.people['francesco~a'].atlas).not.toBe(layout.people.francesco.atlas);
    expect(images.has(layout.people['francesco~a'].atlas)).toBe(true);
    expect(layout.hasWalker('francesco~a')).toBe(true);
    expect(layout.walkers['francesco~a'].frames).toBe(layout.walkers.francesco.frames);
    expect(images.has(layout.walkers['francesco~a'].atlas)).toBe(true);
    // The template is untouched.
    expect(layout.people.francesco.atlas).toBe('seat-francesco.png');
  });

  it('does not paint a skin again while it stays in the payload', async () => {
    const { book, painted } = setup();
    await book.prepare({ 'francesco~a': SKIN });
    expect(await book.prepare({ 'francesco~a': SKIN })).toBe(false);
    expect(painted).toHaveLength(2);
  });

  it('keeps working after a round that had nothing to paint (the screen polls every 15 s)', async () => {
    const { book, painted } = setup();
    await book.prepare({ 'francesco~a': SKIN });
    // Polls 2 and 3 bring the same skins: nothing to do, and the book must not get stuck on them.
    expect(await book.prepare({ 'francesco~a': SKIN })).toBe(false);
    expect(await book.prepare({ 'francesco~a': SKIN })).toBe(false);
    // Poll 4: the person changed their look.
    const next: SkinSpec = { t: 'francesco', c: [['#e8b592', '#c9a227']] };
    expect(await book.prepare({ 'francesco~b': next })).toBe(true);
    expect(book.has('francesco~b')).toBe(true);
    expect(book.has('francesco~a')).toBe(false);
    expect(painted).toHaveLength(4);
  });

  it('swaps the sprite of a stretch only once its skin is painted', async () => {
    const { book } = setup();
    const before = payload([stretch('Francesco', 'francesco', 'francesco~a'), stretch('Marco', 'marco')], { 'francesco~a': SKIN });
    expect(book.view(before)).toBe(before); // nothing painted yet: the pre-rendered art, same object
    await book.prepare(before.skins);
    const after = book.view(before);
    expect(after.roster.map((entry) => entry.sprite)).toEqual(['francesco~a', 'marco']);
    // The stretch keeps its skin id and the rest of its fields.
    expect(after.roster[0]).toMatchObject({ name: 'Francesco', skin: 'francesco~a', seat: 1, from: 8, to: 17 });
    expect(before.roster[0].sprite).toBe('francesco'); // the payload itself is not changed
  });

  it('picks up a look change: the new skin is painted and the old one dropped', async () => {
    const { layout, images, book, dropped } = setup();
    await book.prepare({ 'francesco~a': SKIN });
    const oldSeat = layout.people['francesco~a'].atlas;
    const next: SkinSpec = { t: 'francesco', c: [['#e8b592', '#c9a227']] };
    expect(await book.prepare({ 'francesco~b': next })).toBe(true);
    expect(book.has('francesco~b')).toBe(true);
    expect(book.has('francesco~a')).toBe(false);
    expect(layout.people['francesco~a']).toBeUndefined();
    expect(layout.walkers['francesco~a']).toBeUndefined();
    expect(images.has(oldSeat)).toBe(false);
    expect(dropped).toContain(oldSeat);
  });

  it('drops every skin when the payload has none (people changed back to the art)', async () => {
    const { layout, book } = setup();
    await book.prepare({ 'francesco~a': SKIN });
    expect(await book.prepare(undefined)).toBe(true);
    expect(book.has('francesco~a')).toBe(false);
    expect(Object.keys(layout.people).some((key) => key.includes('~'))).toBe(false);
  });

  it('skips a skin whose pre-rendered look the art does not have, and does not retry it', async () => {
    const { book, painted } = setup();
    const missing: SkinSpec = { t: 'nobody', c: [['#000000', '#ffffff']] };
    expect(await book.prepare({ 'nobody~x': missing })).toBe(false);
    expect(await book.prepare({ 'nobody~x': missing })).toBe(false);
    expect(book.has('nobody~x')).toBe(false);
    expect(painted).toHaveLength(0);
  });

  it('keeps the person on the pre-rendered art when painting throws', async () => {
    const layout = Layout.load(structuredClone(DATA));
    const images = new Map<string, ArtImage>(
      [...Object.values(layout.people), ...Object.values(layout.walkers)].map((entry) => [entry.atlas, { width: 4, height: 4 } as ArtImage])
    );
    const book = new SkinBook({ layout, images }, () => {
      throw new Error('no canvas');
    });
    expect(await book.prepare({ 'francesco~a': SKIN })).toBe(false);
    expect(book.has('francesco~a')).toBe(false);
    expect(layout.people['francesco~a']).toBeUndefined();
    const before = payload([stretch('Francesco', 'francesco', 'francesco~a')], { 'francesco~a': SKIN });
    expect(book.view(before).roster[0].sprite).toBe('francesco');
  });

  it('folds a prepare that arrives while one is running into the same run', async () => {
    const { book, painted } = setup();
    const first = book.prepare({ 'francesco~a': SKIN });
    const second = book.prepare({ 'francesco~a': SKIN, 'guest~b': { t: 'guest', c: [['#c98a5c', '#7a4a30']] } });
    await Promise.all([first, second]);
    expect(book.has('francesco~a')).toBe(true);
    expect(book.has('guest~b')).toBe(true);
    expect(painted).toHaveLength(4);
  });
});
