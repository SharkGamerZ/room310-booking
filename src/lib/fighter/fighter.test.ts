import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AVATAR_KEYS } from '../room3d/avatar';
import {
  colorOverridesOf,
  colorSlot,
  PERSON_COLOR_COUNT,
  PERSON_COLOR_NAMES,
  PERSON_COLOR_SLOTS,
  VISITOR_COLOR_NAMES,
  personColor
} from '../people-colors';
import { figureFor, FIGHTER_KEYS, fighterKey, portraitUrl, SILVIO_KEY } from './keys';

const PUBLIC = join(__dirname, '..', '..', '..', 'public');

describe('fighter keys', () => {
  it('maps names and aliases to the model keys, accents and case ignored', () => {
    expect(fighterKey('Lorenzo')).toBe('lorenzo');
    expect(fighterKey('  ELIA ')).toBe('elia');
    expect(fighterKey('Francesco')).toBe('ciz');
    expect(fighterKey('Ciz')).toBe('ciz');
    expect(fighterKey('Vladìmiro')).toBe('vladimiro');
  });

  it('never gives a visitor a fighter, and unknown names none', () => {
    expect(fighterKey('De Sensi')).toBeNull();
    expect(fighterKey('Pontarelli')).toBeNull();
    expect(fighterKey('Silvio')).toBeNull();
    expect(fighterKey('')).toBeNull();
    expect(FIGHTER_KEYS).not.toContain('desensi');
    expect(FIGHTER_KEYS).not.toContain('pontarelli');
  });

  it('every fighter key is a person of the 3D room and none is a visitor or the guest', () => {
    for (const key of FIGHTER_KEYS) expect(AVATAR_KEYS as readonly string[]).toContain(key);
    expect(FIGHTER_KEYS).toHaveLength(AVATAR_KEYS.length - 3);
  });

  it('picks the figure: the roster look, the new-character look, or initials', () => {
    expect(figureFor({ name: 'Matteo' })).toEqual({ kind: 'look', key: 'matteo' });
    expect(figureFor({ name: 'Francesco' })).toEqual({ kind: 'look', key: 'ciz' });
    // Anybody else is drawn from the new-character look; the old marker is not read any more.
    expect(figureFor({ name: 'Gigi' })).toEqual({ kind: 'default', key: SILVIO_KEY });
    expect(figureFor({ name: 'Gigi', defaultLook: 'berlusconi' } as { name: string })).toEqual({ kind: 'default', key: SILVIO_KEY });
    expect(figureFor({ name: '' })).toEqual({ kind: 'initials' });
    expect(portraitUrl({ kind: 'initials' })).toBeNull();
    expect(portraitUrl({ kind: 'default', key: SILVIO_KEY })).toBe('/fighters/silvio.png');
  });

  it('every portrait exists and stays small, and every fighter has a repo default look', () => {
    const looks = JSON.parse(
      readFileSync(join(PUBLIC, 'room3d', 'habbo', 'characters.json'), 'utf8')
    ) as { characters: Record<string, unknown> };
    for (const key of FIGHTER_KEYS) {
      const picture = join(PUBLIC, 'fighters', `${key}.png`);
      expect(existsSync(picture), picture).toBe(true);
      expect(statSync(picture).size).toBeLessThan(12 * 1024);
      expect(Object.keys(looks.characters), key).toContain(key);
    }
    const silvio = join(PUBLIC, 'fighters', 'silvio.png');
    expect(existsSync(silvio)).toBe(true);
    expect(statSync(silvio).size).toBeLessThan(12 * 1024);
  });

  it('a portrait is a real PNG', () => {
    const header = readFileSync(join(PUBLIC, 'fighters', 'elia.png')).subarray(0, 8);
    expect([...header]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });
});

describe('own colour', () => {
  const names = ['Lorenzo', 'Taha', 'Someone New'];

  it('without a pick the automatic colour stays exactly as it was', () => {
    for (const name of names) {
      expect(colorSlot(name, new Map())).toBe(colorSlot(name));
      expect(colorSlot(name, undefined)).toBe(colorSlot(name));
    }
    expect(personColor('Lorenzo')).toBe(`var(--pc${colorSlot('Lorenzo')})`);
  });

  it('a pick wins over the automatic colour, for every slot of the palette', () => {
    for (let slot = 0; slot < PERSON_COLOR_COUNT; slot += 1) {
      expect(colorSlot('Lorenzo', new Map([['Lorenzo', slot]]))).toBe(slot);
      expect(personColor('Lorenzo', { Lorenzo: slot })).toBe(`var(--pc${slot})`);
    }
  });

  it('ignores a pick outside the palette and picks of other people', () => {
    expect(colorSlot('Lorenzo', new Map([['Lorenzo', 11]]))).toBe(colorSlot('Lorenzo'));
    expect(colorSlot('Lorenzo', new Map([['Lorenzo', -1]]))).toBe(colorSlot('Lorenzo'));
    expect(colorSlot('Lorenzo', new Map([['Lorenzo', 2.5]]))).toBe(colorSlot('Lorenzo'));
    expect(colorSlot('Lorenzo', new Map([['Taha', 0]]))).toBe(colorSlot('Lorenzo'));
  });

  it('two people can share a colour', () => {
    const overrides = colorOverridesOf([
      { name: 'Lorenzo', color: 6 },
      { name: 'Taha', color: 6 },
      { name: 'Elia', color: null },
      { name: 'Marco' }
    ]);
    expect(colorSlot('Lorenzo', overrides)).toBe(6);
    expect(colorSlot('Taha', overrides)).toBe(6);
    expect([...overrides.keys()]).toEqual(['Lorenzo', 'Taha']);
  });

  it('has a name for each of the 11 hues, and no red among them', () => {
    expect(PERSON_COLOR_NAMES).toHaveLength(PERSON_COLOR_COUNT);
    for (const name of PERSON_COLOR_NAMES) expect(name).not.toMatch(/red|pink|rose|crimson/i);
  });

  it('the names follow the CSS palette (same slots in light and dark, the visitor ones included)', () => {
    const css = readFileSync(join(__dirname, '..', '..', 'app.css'), 'utf8');
    for (let slot = 0; slot < PERSON_COLOR_SLOTS; slot += 1) {
      expect(css.match(new RegExp(`--pc${slot}:`, 'g'))?.length ?? 0).toBeGreaterThanOrEqual(2);
    }
    expect(css).not.toMatch(new RegExp(`--pc${PERSON_COLOR_SLOTS}:`));
    expect(PERSON_COLOR_SLOTS).toBe(PERSON_COLOR_COUNT + VISITOR_COLOR_NAMES.length);
  });
});
