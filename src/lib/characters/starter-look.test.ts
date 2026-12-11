import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NEW_CHARACTER_SLUG, starterLook, startingLook } from './starter-look';
import type { Look, SlimIndex } from './types';
import { validateLook } from './validate';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const index = JSON.parse(
  readFileSync(path.join(ROOT, 'public', 'room3d', 'habbo', 'parts', 'index.slim.json'), 'utf8')
) as SlimIndex;

describe('starterLook', () => {
  it('is valid against the real part index, with top and bottom worn', () => {
    const look = starterLook(index, 'bob', 'Bob');
    const result = validateLook(look, index, { source: 'stored' });
    expect(result.ok).toBe(true);
    expect(look.wear.top).toBeDefined();
    expect(look.wear.bottom).toBeDefined();
    expect(look.id).toBe('bob');
    expect(look.name).toBe('Bob');
  });

  it('falls back to the slug when the sign-in name is not a legal look name', () => {
    expect(starterLook(index, 'p-12', '🙂').name).toBe('p-12');
    expect(starterLook(index, 'p-12', '   ').name).toBe('p-12');
    expect(starterLook(index, 'x', 'A'.repeat(80)).name).toHaveLength(40);
  });

  it('never wears a skin channel colour (the body skin drives it)', () => {
    const look = starterLook(index, 'bob', 'Bob');
    for (const item of Object.values(look.wear)) {
      const part = index.parts[item!.id];
      for (const channel of Object.keys(item?.colors ?? {})) {
        expect(part.channels[channel].family).not.toBe('skin');
      }
    }
  });
});

describe('startingLook', () => {
  const rosterLook: Look = { ...starterLook(index, 'matteo', 'Matteo'), screen: 'code' };
  const suit: Look = { ...starterLook(index, NEW_CHARACTER_SLUG, 'New character'), screen: 'paper' };

  it('uses the repo default of the slug when there is one', () => {
    const look = startingLook({ matteo: rosterLook }, index, 'matteo', 'Matteo');
    expect(look.id).toBe('matteo');
    expect(look.screen).toBe('code');
  });

  it('uses the new-character default for a slug without one (the suit look, once it ships)', () => {
    const look = startingLook({ [NEW_CHARACTER_SLUG]: suit }, index, 'bob', 'Bob');
    expect(look.id).toBe('bob');
    expect(look.name).toBe('Bob');
    expect(look.screen).toBe('paper');
  });

  it('builds the plain starter otherwise', () => {
    const look = startingLook({}, index, 'bob', 'Bob');
    expect(validateLook(look, index, { source: 'stored' }).ok).toBe(true);
  });
});
