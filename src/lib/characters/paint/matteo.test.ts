import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../../../../scripts/characters/png.mjs';
import { HABBO_DIR, LEGACY_PEOPLE_DIR } from '../assemble.fixture';
import { ATLAS_LAYOUT } from '../atlas';
import { paintAtlas, readCell } from '../paint';
import type { Look, SlimIndex } from '../types';

const SLIM: SlimIndex = JSON.parse(readFileSync(`${HABBO_DIR}/parts/index.slim.json`, 'utf8'));
const MATTEO: Look = JSON.parse(readFileSync('characters/room310/matteo.json', 'utf8'));

/** The atlas PNG embedded in the legacy Matteo glb (128 x 128, top row first). */
function legacyAtlas(): { width: number; height: number; data: Uint8Array } {
  const file = readFileSync(`${LEGACY_PEOPLE_DIR}/people/matteo.glb`);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8')) as {
    images: { bufferView: number }[];
    bufferViews: { byteOffset?: number; byteLength: number }[];
  };
  const view = json.bufferViews[json.images[0].bufferView];
  const start = 20 + jsonLength + 8 + (view.byteOffset ?? 0);
  return decodePng(file.subarray(start, start + view.byteLength));
}

describe('Matteo painter', () => {
  const legacy = legacyAtlas();
  const atlas = paintAtlas(MATTEO, SLIM);

  it('paints every jacket cell like the legacy atlas, texel for texel', () => {
    for (const name of ['torso-front', 'torso-back', 'side', 'shoulder', 'sleeve'] as const) {
      const cell = ATLAS_LAYOUT.top[name];
      expect(readCell(atlas, cell), name).toEqual(readCell(legacy, cell));
    }
  });

  it('keeps the face of the legacy atlas', () => {
    expect(readCell(atlas, ATLAS_LAYOUT.top.face)).toEqual(readCell(legacy, ATLAS_LAYOUT.top.face));
  });
});
