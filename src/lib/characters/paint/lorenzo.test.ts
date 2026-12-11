import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodePng } from '../../../../scripts/characters/png.mjs';
import { HABBO_DIR, LEGACY_PEOPLE_DIR } from '../assemble.fixture';
import { ATLAS_LAYOUT } from '../atlas';
import { paintAtlas, readCell } from '../paint';
import type { Look, SlimIndex } from '../types';

const SLIM: SlimIndex = JSON.parse(readFileSync(`${HABBO_DIR}/parts/index.slim.json`, 'utf8'));
const LORENZO: Look = JSON.parse(readFileSync('characters/room310/lorenzo.json', 'utf8'));

/** The atlas PNG embedded in the legacy Lorenzo glb (128 x 128, top row first). */
function legacyAtlas(): { width: number; height: number; data: Uint8Array } {
  const file = readFileSync(`${LEGACY_PEOPLE_DIR}/people/lorenzo.glb`);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8')) as {
    images: { bufferView: number }[];
    bufferViews: { byteOffset?: number; byteLength: number }[];
  };
  const view = json.bufferViews[json.images[0].bufferView];
  const start = 20 + jsonLength + 8 + (view.byteOffset ?? 0);
  return decodePng(file.subarray(start, start + view.byteLength));
}

describe('Lorenzo painters', () => {
  const legacy = legacyAtlas();
  const atlas = paintAtlas(LORENZO, SLIM);

  it('paints the heather tee cells like the legacy atlas, texel for texel', () => {
    for (const name of ['torso-front', 'torso-back', 'side', 'shoulder'] as const) {
      const cell = ATLAS_LAYOUT.top[name];
      expect(readCell(atlas, cell), name).toEqual(readCell(legacy, cell));
    }
  });

  it('paints the forearm ink like the legacy sleeve cell, texel for texel', () => {
    expect(readCell(atlas, ATLAS_LAYOUT.extras['tattoo-l'])).toEqual(
      readCell(legacy, ATLAS_LAYOUT.top.sleeve)
    );
  });

  it('keeps the face of the legacy atlas', () => {
    expect(readCell(atlas, ATLAS_LAYOUT.top.face)).toEqual(readCell(legacy, ATLAS_LAYOUT.top.face));
  });
});
