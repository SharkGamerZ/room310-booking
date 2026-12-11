import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../../../../scripts/characters/png.mjs';
import { HABBO_DIR, LEGACY_PEOPLE_DIR } from '../assemble.fixture';
import { ATLAS_LAYOUT } from '../atlas';
import { paintAtlas, readCell } from '../paint';
import type { Look, SlimIndex } from '../types';

const SLIM: SlimIndex = JSON.parse(readFileSync(`${HABBO_DIR}/parts/index.slim.json`, 'utf8'));
const ELIA: Look = JSON.parse(readFileSync('characters/room310/elia.json', 'utf8'));

/** The atlas PNG embedded in the legacy Elia glb (128 x 128, top row first). */
function legacyAtlas(): { width: number; height: number; data: Uint8Array } {
  const file = readFileSync(`${LEGACY_PEOPLE_DIR}/people/elia.glb`);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8')) as {
    images: { bufferView: number }[];
    bufferViews: { byteOffset?: number; byteLength: number }[];
  };
  const view = json.bufferViews[json.images[0].bufferView];
  const start = 20 + jsonLength + 8 + (view.byteOffset ?? 0);
  return decodePng(file.subarray(start, start + view.byteLength));
}

describe('Elia painter', () => {
  const legacy = legacyAtlas();
  const atlas = paintAtlas(ELIA, SLIM);

  it('paints the flannel check like the legacy atlas, texel for texel', () => {
    let burgundy = 0;
    for (const name of ['torso-front', 'torso-back', 'side', 'shoulder'] as const) {
      const cell = ATLAS_LAYOUT.top[name];
      const mine = readCell(atlas, cell);
      const theirs = readCell(legacy, cell);
      expect(mine.length, name).toBe(theirs.length);
      for (let y = 0; y < mine.length; y += 1) {
        for (let x = 0; x < mine[y].length; x += 1) {
          expect(mine[y][x], `${name} ${x},${y}`).toEqual(theirs[y][x]);
          if (mine[y][x][0] > 100 && mine[y][x][1] < 100) {
            burgundy += 1;
          }
        }
      }
    }
    expect(burgundy).toBeGreaterThan(1000);
  });

  it('keeps the face of the legacy atlas', () => {
    expect(readCell(atlas, ATLAS_LAYOUT.top.face)).toEqual(readCell(legacy, ATLAS_LAYOUT.top.face));
  });
});
