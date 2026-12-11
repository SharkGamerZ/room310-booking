import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../../../../scripts/characters/png.mjs';
import { HABBO_DIR, LEGACY_PEOPLE_DIR } from '../assemble.fixture';
import { ATLAS_LAYOUT } from '../atlas';
import { paintAtlas, readCell } from '../paint';
import type { Look, SlimIndex } from '../types';

const SLIM: SlimIndex = JSON.parse(readFileSync(`${HABBO_DIR}/parts/index.slim.json`, 'utf8'));
const DESENSI: Look = JSON.parse(readFileSync('characters/room310/desensi.json', 'utf8'));

/** The atlas PNG embedded in the legacy De Sensi glb (128 x 128, top row first). */
function legacyAtlas(): { width: number; height: number; data: Uint8Array } {
  const file = readFileSync(`${LEGACY_PEOPLE_DIR}/people/desensi.glb`);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8')) as {
    images: { bufferView: number }[];
    bufferViews: { byteOffset?: number; byteLength: number }[];
  };
  const view = json.bufferViews[json.images[0].bufferView];
  const start = 20 + jsonLength + 8 + (view.byteOffset ?? 0);
  return decodePng(file.subarray(start, start + view.byteLength));
}

describe('De Sensi painter', () => {
  const legacy = legacyAtlas();
  const atlas = paintAtlas(DESENSI, SLIM);

  it.each(['torso-front', 'torso-back', 'side', 'shoulder', 'sleeve'] as const)(
    'paints the flannel check of the %s cell like the legacy atlas, texel for texel',
    (name) => {
      const cell = ATLAS_LAYOUT.top[name];
      expect(readCell(atlas, cell)).toEqual(readCell(legacy, cell));
    }
  );

  it('paints the navy bands and the light line of the check', () => {
    const cell = readCell(atlas, ATLAS_LAYOUT.top['torso-front']);
    // one period is twelve texels: three navy, then ochre with the light line on the ninth texel
    expect(cell[0][0]).toEqual([0x1e, 0x2a, 0x40, 255]);
    expect(cell[0][5]).toEqual([0x2c, 0x3a, 0x55, 255]);
    expect(cell[4][4]).toEqual([0xb0, 0x7a, 0x2e, 255]);
    expect(cell[4][8]).toEqual([0xd2, 0xa4, 0x5c, 255]);
  });

  it('keeps the face of the legacy atlas, except that the moustache stripe takes the beard colour', () => {
    const mine = readCell(atlas, ATLAS_LAYOUT.top.face);
    const theirs = readCell(legacy, ATLAS_LAYOUT.top.face);
    const legacyStripe = [0x4a, 0x39, 0x2c, 255]; // the legacy stripe was the hair colour
    const beardStripe = [0x3b, 0x2d, 0x23, 255];
    let stripe = 0;
    mine.forEach((row, y) =>
      row.forEach((texel, x) => {
        if (JSON.stringify(texel) === JSON.stringify(theirs[y][x])) {
          return;
        }
        expect(texel, `${x},${y}`).toEqual(beardStripe);
        expect(theirs[y][x], `${x},${y}`).toEqual(legacyStripe);
        stripe += 1;
      })
    );
    // two art pixels of four by four texels in the upper lip row, and nothing else
    expect(stripe).toBeLessThanOrEqual(32);
  });
});
