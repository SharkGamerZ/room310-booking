/**
 * Loads the pre-rendered art of tv-pi once: layout.json plus every PNG it names. The files are the same
 * ones the Raspberry Pi client and /tv-pi serve from public/tv-pi/ (no art is copied or rebuilt here).
 */

import { Layout, type LayoutData } from './layout';
import type { Art, ArtImage } from './render';

const BASE = '/tv-pi/';

export function decodeImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`could not load ${url}`));
    image.src = url;
  });
}

function artFiles(layout: Layout): string[] {
  const files = new Set<string>();
  for (const hour of layout.hours) files.add(`bg-h${String(hour).padStart(2, '0')}.png`);
  for (const person of Object.values(layout.people)) files.add(person.atlas);
  for (const walker of Object.values(layout.walkers)) files.add(walker.atlas);
  if (layout.december) files.add(layout.december.atlas);
  files.add(layout.occ.file);
  return [...files];
}

export async function loadArt(): Promise<Art> {
  const response = await fetch(`${BASE}layout.json`, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`layout.json ${response.status}`);
  const layout = new Layout((await response.json()) as LayoutData);
  const names = artFiles(layout);
  const images = new Map<string, ArtImage>();
  await Promise.all(
    names.map(async (name) => {
      images.set(name, await decodeImage(`${BASE}${name}`));
    })
  );
  return { layout, images };
}
