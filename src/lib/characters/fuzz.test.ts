import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { nodeLibrary } from './assemble.fixture';
import { FUZZ_BASE, coverageReport, runFuzz } from './fuzz';
import type { SlimIndex } from './types';

/**
 * Variety acceptance (task T21): a smaller version of `npm run characters:fuzz` that runs in CI.
 * Fifty seeded looks must validate, assemble in both poses without a missing node or part and stay
 * inside the triangle cap. The launch coverage check runs here too.
 */

const INDEX = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../public/room3d/habbo/parts/index.slim.json', import.meta.url)), 'utf8')
) as SlimIndex;

describe('variety acceptance', () => {
  it('runs 50 seeded random looks through validateLook and the assembler', async () => {
    const result = await runFuzz({
      count: 50,
      seed: 't21-vitest',
      index: INDEX,
      library: nodeLibrary(),
      base: FUZZ_BASE
    });
    expect(result.failures).toEqual([]);
    expect(result.passed).toBe(50);
    expect(result.maxTris).toBeLessThanOrEqual(3600);
  }, 120_000);

  it('meets the launch coverage targets', () => {
    const rows = coverageReport(INDEX);
    expect(rows.map((row) => row.key).sort()).toEqual(
      ['accessories', 'clothing', 'facial-hair', 'hair']
    );
    for (const row of rows) {
      expect(row.count, `${row.label} parts`).toBeGreaterThanOrEqual(row.target);
    }
  });
});
