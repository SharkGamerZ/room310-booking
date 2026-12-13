import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveWear } from './assemble';
import { HABBO_DIR } from './assemble.fixture';
import { conflictingWorn } from './editor-state';
import { randomizeLook } from './randomize';
import type { Look, SlimIndex } from './types';
import { validateLook } from './validate';

/**
 * Hair x hat and hair x headband fit (round 1212, stream W20). Hats and headbands no longer hide the hair crown: the
 * hair sits inside the hat. Hair that does not fit is listed in the hat's `conflicts` (scripts/characters/lib/hairfit.py).
 * The contact sheets are in design-shots/round-1212/W20.
 */

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const index = JSON.parse(readFileSync(path.join(HABBO_DIR, 'parts', 'index.slim.json'), 'utf8')) as SlimIndex;

function looksIn(dir: string): [string, Look][] {
  return readdirSync(path.join(ROOT, dir))
    .filter((file) => file.endsWith('.json'))
    .map((file) => [`${dir}/${file}`, JSON.parse(readFileSync(path.join(ROOT, dir, file), 'utf8')) as Look]);
}

function blocked(hair: string, head: string): boolean {
  const look = { wear: { hair: { id: hair }, [index.parts[head].slots[0]]: { id: head } } } as unknown as Look;
  return conflictingWorn(look, index.parts[head], index).length > 0;
}

describe('hair and head wear fit', () => {
  it('no hat or headband hides the hair crown any more', () => {
    const hiding = Object.values(index.parts).filter(
      (part) => (part.category === 'hat' || part.category === 'headband') && (part.hides ?? []).includes('hair-crown')
    );
    expect(hiding.map((part) => part.id)).toEqual(['bandana-tied']);
  });

  it('the three known bad pairs are blocked or no longer exist', () => {
    const wear = (hair: string, head: string) => ({ wear: { hair: { id: hair }, [index.parts[head].slots[0]]: { id: head } } }) as unknown as Look;
    // beehive under the beanie and the high ponytail under the crown are blocked
    expect(conflictingWorn(wear('fun-beehive', 'fun-beanie'), index.parts['fun-beanie'], index).length).toBe(1);
    expect(conflictingWorn(wear('high-ponytail', 'fun-crown'), index.parts['fun-crown'], index).length).toBe(1);
    // short-round under the bucket hat is fixed by geometry: the hair sits inside the hat, so it is not blocked
    expect(conflictingWorn(wear('short-round', 'fun-bucket-hat'), index.parts['fun-bucket-hat'], index).length).toBe(0);
  });

  it('each closed hat has its own blocked list (round W20c)', () => {
    // the undercut's long front lock shows through every closed hat
    for (const hat of ['cap-baseball', 'fun-bucket-hat', 'fun-cowboy-hat', 'fun-top-hat', 'fun-beanie', 'fun-beret']) {
      expect(blocked('undercut', hat), `undercut under ${hat}`).toBe(true);
    }
    // these fit (checked on the contact sheets): the taller top hat and cowboy crown take the ponytail knot, the puffs and the spikes
    const fits: [string, string][] = [
      ['fun-top-hat', 'high-ponytail'], ['fun-top-hat', 'fun-clown-puff'], ['fun-top-hat', 'fun-liberty-spikes'],
      ['fun-cowboy-hat', 'spiky'], ['fun-cowboy-hat', 'high-ponytail'], ['fun-cowboy-hat', 'fun-liberty-spikes'],
      ['fun-bucket-hat', 'fun-side-shave'], ['cap-baseball', 'high-ponytail'], ['fun-beret', 'high-ponytail']
    ];
    for (const [hat, hair] of fits) expect(blocked(hair, hat), `${hair} under ${hat}`).toBe(false);
    // these still poke through: the beret takes no crew cut, the cowboy no spiky anime crop, the bucket hat no spiky crop
    const stays: [string, string][] = [
      ['fun-beret', 'crew'], ['fun-cowboy-hat', 'fun-spiky-anime'], ['fun-bucket-hat', 'spiky'], ['fun-top-hat', 'spiky'],
      ['fun-top-hat', 'fun-side-shave'], ['fun-cowboy-hat', 'fun-clown-puff'], ['fun-beanie', 'high-ponytail'],
      ['fun-top-hat', 'afro'], ['cap-baseball', 'top-knot']
    ];
    for (const [hat, hair] of stays) {
      if (index.parts[hair]) expect(blocked(hair, hat), `${hair} under ${hat}`).toBe(true);
    }
  });

  it('every conflict entry names a real part or a tag that a part carries', () => {
    const tags = new Set(Object.values(index.parts).flatMap((part) => part.tags ?? []));
    for (const part of Object.values(index.parts)) {
      for (const entry of part.conflicts ?? []) {
        if (entry.startsWith('tag:')) expect(tags.has(entry.slice(4)), `${part.id}: ${entry}`).toBe(true);
        else expect(index.parts[entry], `${part.id}: ${entry}`).toBeDefined();
      }
    }
  });

  it('no built-in look, default look or demo look wears a blocked pair', () => {
    const looks = [...looksIn('characters/room310'), ...looksIn('characters/_wip'), ...looksIn('characters').filter(([file]) => !file.includes('_template'))];
    expect(looks.length).toBeGreaterThan(13);
    for (const [file, look] of looks) {
      for (const item of Object.values(look.wear ?? {})) {
        const part = item ? index.parts[item.id] : undefined;
        if (!part) continue;
        const clash = conflictingWorn(look, part, index).map((other) => `${part.id}+${other.id}`);
        expect(clash, file).toEqual([]);
      }
    }
  });

  it('a saved look that wears a blocked pair still validates the rest and reports one conflict', () => {
    const look = JSON.parse(readFileSync(path.join(ROOT, 'characters/room310/marco.json'), 'utf8')) as Look;
    look.wear.hair = { id: 'afro' };
    look.wear.hat = { id: 'fun-beanie' };
    delete look.wear.headband;
    const result = validateLook(look, index, { source: 'repo' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issues = result.errors.filter((issue) => issue.code === 'conflict');
      expect(issues.length).toBe(1);
      expect(result.errors.length).toBe(1);
    }
  });

  it('a saved look that wears a blocked pair still resolves both parts for the room (nothing dropped)', () => {
    const look = JSON.parse(readFileSync(path.join(ROOT, 'characters/room310/marco.json'), 'utf8')) as Look;
    look.wear.hair = { id: 'afro' };
    look.wear.hat = { id: 'fun-beanie' };
    delete look.wear.headband;
    const { worn, missing } = resolveWear(look, index);
    expect(missing).toEqual([]);
    expect(worn.map((entry) => entry.part.id)).toEqual(expect.arrayContaining(['afro', 'fun-beanie']));
  });

  it('the random look never wears a blocked pair', () => {
    const base = JSON.parse(readFileSync(path.join(ROOT, 'characters/room310/marco.json'), 'utf8')) as Look;
    for (let seed = 1; seed <= 40; seed += 1) {
      const look = randomizeLook(base, index, { seed });
      for (const item of Object.values(look.wear)) {
        const part = item ? index.parts[item.id] : undefined;
        if (part) expect(conflictingWorn(look, part, index), `seed ${seed}`).toEqual([]);
      }
    }
  });
});
