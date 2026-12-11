import { describe, expect, it } from 'vitest';
import { validateLook } from '../src/lib/characters/validate';
import type { Bindings } from './env';
import { currentLooksRev } from './looks';
import { LOOKS_DEFAULTS, LOOKS_INDEX } from './looks-data';

describe('worker/looks-data (the real generated files)', () => {
  it('carries the live part index', () => {
    expect(Object.keys(LOOKS_INDEX.parts).length).toBeGreaterThan(50);
  });

  it('every repo default validates against that index, so saving a copy of it is accepted', () => {
    const slugs = Object.keys(LOOKS_DEFAULTS);
    expect(slugs.length).toBeGreaterThan(0);
    for (const slug of slugs) {
      const result = validateLook(LOOKS_DEFAULTS[slug], LOOKS_INDEX, { source: 'repo' });
      expect(result.ok, `${slug}: ${JSON.stringify(result.ok ? [] : result.errors)}`).toBe(true);
    }
  });
});

describe('currentLooksRev (the week payload counter)', () => {
  const db = (first: () => Promise<{ rev: number } | null>): Bindings['DB'] =>
    ({ prepare: () => ({ first }) }) as unknown as Bindings['DB'];

  it('is the highest history id', async () => {
    expect(await currentLooksRev(db(async () => ({ rev: 7 })))).toBe(7);
  });

  it('is 0 for an empty history', async () => {
    expect(await currentLooksRev(db(async () => null))).toBe(0);
  });

  it('is 0, not an error, while migration 0004 is not applied (the week must keep loading)', async () => {
    expect(
      await currentLooksRev(
        db(async () => {
          throw new Error('no such table: character_look_history');
        })
      )
    ).toBe(0);
  });
});
