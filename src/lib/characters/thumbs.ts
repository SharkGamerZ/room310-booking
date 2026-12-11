/**
 * The part thumbnail atlas (task E3): one square picture per part, packed by
 * scripts/characters/render-thumbs.mjs into public/room3d/habbo/parts/thumbs.png
 * with the cell offsets in thumbs.json. The editor's part grid draws each card's
 * picture as a CSS background cut out of the atlas; a part without a cell (or an
 * atlas that did not load) keeps the placeholder icon.
 *
 * Pure parts: no three.js, no DOM except the optional image preload.
 */

export const THUMBS_JSON_URL = '/room3d/habbo/parts/thumbs.json';
const THUMBS_PNG_URL = '/room3d/habbo/parts/thumbs.png';

export interface ThumbAtlas {
  /** Edge of one square cell in atlas pixels. */
  size: number;
  /** Atlas size in pixels. */
  width: number;
  height: number;
  /** Content hash of the png, the cache buster in its URL. */
  hash: string;
  /** Part id to the top-left corner of its cell. */
  thumbs: Record<string, [number, number]>;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 16384;
}

/** The manifest as the script writes it, or null when it is not one (a stale or broken file). */
export function parseAtlas(raw: unknown): ThumbAtlas | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const file = raw as Record<string, unknown>;
  if (file.version !== 1 || !isCount(file.size) || !isCount(file.width) || !isCount(file.height)) return null;
  if (typeof file.thumbs !== 'object' || file.thumbs === null) return null;
  const thumbs: Record<string, [number, number]> = Object.create(null);
  for (const [id, offset] of Object.entries(file.thumbs)) {
    if (!Array.isArray(offset) || offset.length !== 2) return null;
    const [x, y] = offset as unknown[];
    if (typeof x !== 'number' || typeof y !== 'number' || x < 0 || y < 0) return null;
    if (x + file.size > file.width || y + file.size > file.height) return null;
    thumbs[id] = [x, y];
  }
  return {
    size: file.size,
    width: file.width,
    height: file.height,
    hash: typeof file.hash === 'string' ? file.hash : '',
    thumbs
  };
}

export function thumbImageUrl(atlas: ThumbAtlas): string {
  return atlas.hash ? `${THUMBS_PNG_URL}?v=${encodeURIComponent(atlas.hash)}` : THUMBS_PNG_URL;
}

/**
 * Inline style that shows the cell of `id` at `shown` CSS pixels, or null when the atlas has no
 * cell for it (the card then keeps its placeholder).
 */
export function thumbStyle(atlas: ThumbAtlas | null, id: string, shown: number): string | null {
  if (!atlas) return null;
  const offset = Object.prototype.hasOwnProperty.call(atlas.thumbs, id) ? atlas.thumbs[id] : undefined;
  if (!offset) return null;
  const k = shown / atlas.size;
  const px = (value: number): string => `${Math.round(value * k * 1000) / 1000}px`;
  return (
    `background-image:url("${thumbImageUrl(atlas)}");` +
    `background-size:${px(atlas.width)} ${px(atlas.height)};` +
    `background-position:-${px(offset[0])} -${px(offset[1])}`
  );
}

let cached: Promise<ThumbAtlas | null> | null = null;

function preload(url: string): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(true);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
  });
}

/**
 * Fetch the manifest and the picture once per page. Any failure gives null (placeholders stay) and is
 * not remembered, so the next editor open tries again.
 */
export function loadThumbAtlas(): Promise<ThumbAtlas | null> {
  if (cached) return cached;
  const attempt = (async () => {
    try {
      const response = await fetch(THUMBS_JSON_URL);
      if (!response.ok) return null;
      const atlas = parseAtlas(await response.json());
      if (!atlas) return null;
      return (await preload(thumbImageUrl(atlas))) ? atlas : null;
    } catch {
      return null;
    }
  })();
  cached = attempt;
  void attempt.then((atlas) => {
    if (atlas === null && cached === attempt) cached = null;
  });
  return attempt;
}
