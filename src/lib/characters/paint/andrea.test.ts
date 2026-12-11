import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../../../../scripts/characters/png.mjs';
import { HABBO_DIR, LEGACY_PEOPLE_DIR } from '../assemble.fixture';
import { ATLAS_LAYOUT } from '../atlas';
import { paintAtlas, readCell } from '../paint';
import type { Look, SlimIndex } from '../types';

const SLIM: SlimIndex = JSON.parse(readFileSync(`${HABBO_DIR}/parts/index.slim.json`, 'utf8'));
const ANDREA: Look = JSON.parse(readFileSync('characters/room310/andrea.json', 'utf8'));

/** The atlas PNG embedded in the legacy Andrea glb (128 x 128, top row first). */
function legacyAtlas(): { width: number; height: number; data: Uint8Array } {
  const file = readFileSync(`${LEGACY_PEOPLE_DIR}/people/andrea.glb`);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8')) as {
    images: { bufferView: number }[];
    bufferViews: { byteOffset?: number; byteLength: number }[];
  };
  const view = json.bufferViews[json.images[0].bufferView];
  const start = 20 + jsonLength + 8 + (view.byteOffset ?? 0);
  return decodePng(file.subarray(start, start + view.byteLength));
}

describe('Andrea painter', () => {
  const legacy = legacyAtlas();
  const atlas = paintAtlas(ANDREA, SLIM);

  it('paints the chest print like the legacy atlas, texel for texel', () => {
    // the legacy atlas paints only the sub-rectangle the print decal samples: x 6..58, y 6..23 of the cell
    const cell = ATLAS_LAYOUT.top['torso-front'];
    const mine = readCell(atlas, cell);
    const theirs = readCell(legacy, cell);
    let yellow = 0;
    for (let y = 6; y < 24; y += 1) {
      for (let x = 6; x < 59; x += 1) {
        expect(mine[y][x], `${x},${y}`).toEqual(theirs[y][x]);
        if (mine[y][x][2] < 100) {
          yellow += 1;
        }
      }
    }
    expect(yellow).toBeGreaterThan(40);
  });

  it('keeps the face of the legacy atlas', () => {
    expect(readCell(atlas, ATLAS_LAYOUT.top.face)).toEqual(readCell(legacy, ATLAS_LAYOUT.top.face));
  });
});
