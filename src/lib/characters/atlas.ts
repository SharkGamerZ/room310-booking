/**
 * Per-character atlas layout (spec 5.3). One atlas per assembled person,
 * 128 x 384 texels, nearest filtered, no mipmaps. Cells are
 * `[x0, y0, x1, y1]` in texels with the origin at the BOTTOM-left, the same
 * convention as TEX_CELLS in export.py (glTF UVs, v up). Band 1 holds today's six
 * cells at their legacy pixel positions, so the legacy painters port without
 * rescaling; band 2 repeats the same six shapes for the `outer` item; band 3
 * holds the extras. scripts/characters/lib/atlas-layout.json (written by T2)
 * must equal this table; docs/characters/FORMAT.md section 4 restates it.
 */

export const ATLAS_WIDTH = 128;
export const ATLAS_HEIGHT = 384;

export type AtlasCell = readonly [number, number, number, number];

/** Legacy TEX_CELLS (band 1). */
const BAND_1 = {
  face: [0, 0, 32, 64],
  sleeve: [32, 0, 64, 64],
  side: [64, 0, 96, 64],
  shoulder: [96, 0, 128, 64],
  'torso-front': [0, 64, 64, 128],
  'torso-back': [64, 64, 128, 128]
} as const;

function shiftBand(offset: number): Record<string, AtlasCell> {
  const out: Record<string, AtlasCell> = {};
  for (const [name, [x0, y0, x1, y1]] of Object.entries(BAND_1)) {
    out[name] = [x0, y0 + offset, x1, y1 + offset];
  }
  return out;
}

export const ATLAS_LAYOUT = {
  width: ATLAS_WIDTH,
  height: ATLAS_HEIGHT,
  /** Cells for the `top` item (and the painted face, which lives only in band 1). */
  top: shiftBand(0),
  /** The same six cell shapes for the `outer` item. */
  outer: shiftBand(128),
  /** Extras: bottom legs, tattoos, chest print. `spare` is reserved. */
  extras: {
    'bottom-front': [0, 256, 32, 320],
    'bottom-back': [32, 256, 64, 320],
    'tattoo-l': [64, 256, 96, 320],
    'tattoo-r': [96, 256, 128, 320],
    'chest-print': [0, 320, 64, 384],
    spare: [64, 320, 128, 384]
  } as Record<string, AtlasCell>
} as const;

export type AtlasBand = 'top' | 'outer' | 'extras';

export function atlasCell(band: AtlasBand, name: string): AtlasCell | undefined {
  return (ATLAS_LAYOUT[band] as Record<string, AtlasCell>)[name];
}

/** Every cell with its band, for tests and the layout JSON writer. */
export function allAtlasCells(): { band: AtlasBand; name: string; cell: AtlasCell }[] {
  const out: { band: AtlasBand; name: string; cell: AtlasCell }[] = [];
  for (const band of ['top', 'outer', 'extras'] as const) {
    for (const [name, cell] of Object.entries(ATLAS_LAYOUT[band] as Record<string, AtlasCell>)) {
      out.push({ band, name, cell });
    }
  }
  return out;
}
