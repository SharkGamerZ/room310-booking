import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ATLAS_LAYOUT } from './atlas';

// scripts/characters/lib/atlas.py is the Python side of the atlas; gen_reference.py writes
// atlas-layout.json from it. The two must agree cell for cell.
describe('atlas layout against atlas-layout.json (from Python)', () => {
  const file = JSON.parse(
    readFileSync(new URL('../../../scripts/characters/lib/atlas-layout.json', import.meta.url), 'utf8')
  ) as Record<string, unknown>;

  it('has the same size and cells', () => {
    expect(file.width).toBe(ATLAS_LAYOUT.width);
    expect(file.height).toBe(ATLAS_LAYOUT.height);
    expect(file.top).toEqual(ATLAS_LAYOUT.top);
    expect(file.outer).toEqual(ATLAS_LAYOUT.outer);
    expect(file.extras).toEqual(ATLAS_LAYOUT.extras);
  });
});
