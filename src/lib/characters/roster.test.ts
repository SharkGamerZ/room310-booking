import { describe, expect, it } from 'vitest';
import { avatarKey } from '../room3d/avatar';
import { GUEST_SLUG, buildRoster, compactName, rosterFromLooks, slugFromName } from './roster';
import { BASE_LOOK } from './fixtures/looks';
import type { Look } from './types';

const PEOPLE = [
  ['lorenzo', 'Lorenzo', []],
  ['matteo', 'Matteo', []],
  ['chiara', 'Chiara', []],
  ['ciz', 'Ciz', ['Francesco']],
  ['vladimiro', 'Vladimiro', []],
  ['elia', 'Elia', []],
  ['marco', 'Marco', []],
  ['andrea', 'Andrea', []],
  ['taha', 'Taha', []],
  ['desensi', 'De Sensi', []],
  ['pontarelli', 'Pontarelli', []],
  ['saverio', 'Saverio', []],
  ['guest', 'Guest', []]
] as const;

const roster = buildRoster(PEOPLE.map(([id, name, aliases]) => ({ id, name, aliases: [...aliases] })));

describe('slugFromName', () => {
  it('matches the cases of avatarKey()', () => {
    expect(slugFromName(roster, 'Lorenzo')).toBe('lorenzo');
    expect(slugFromName(roster, 'VLADÌMIRO')).toBe('vladimiro');
    expect(slugFromName(roster, 'De Sensi')).toBe('desensi');
    expect(slugFromName(roster, 'Pontarelli')).toBe('pontarelli');
    expect(slugFromName(roster, '  Taha  ')).toBe('taha');
    expect(slugFromName(roster, 'Francesco')).toBe('ciz');
    expect(slugFromName(roster, 'Ciz')).toBe('ciz');
  });

  it('sends guests, blanks and strangers to guest', () => {
    expect(slugFromName(roster, 'Chiara', true)).toBe(GUEST_SLUG);
    expect(slugFromName(roster, 'Guest', true)).toBe(GUEST_SLUG);
    expect(slugFromName(roster, '')).toBe(GUEST_SLUG);
    expect(slugFromName(roster, null)).toBe(GUEST_SLUG);
    expect(slugFromName(roster, undefined)).toBe(GUEST_SLUG);
    expect(slugFromName(roster, 'Nobody Known')).toBe(GUEST_SLUG);
    expect(slugFromName(roster, '!!!')).toBe(GUEST_SLUG);
  });

  it('agrees with the hard-coded avatarKey() for many inputs', () => {
    const inputs = [
      'Lorenzo', 'matteo', 'CHIARA', 'Francesco', 'ciz', 'De Sensi', 'de-sensi', 'D. E. Sensi', 'Taha', 'Pontarelli',
      'Saverio', 'Elena', '', '  ', 'Guest', 'Vladìmiro', 'MARCO ', 'andrea'
    ];
    for (const name of inputs) {
      expect(slugFromName(roster, name), name).toBe(avatarKey(name));
      expect(slugFromName(roster, name, true), name).toBe(avatarKey(name, true));
    }
  });

  it('an alias never takes over somebody else slug', () => {
    const tricky = buildRoster([
      { id: 'anna', name: 'Anna', aliases: [] },
      { id: 'bea', name: 'Bea', aliases: ['Anna'] }
    ]);
    expect(slugFromName(tricky, 'Anna')).toBe('anna');
  });

  it('compactName strips accents and punctuation', () => {
    expect(compactName(" D'Arco-Müller ")).toBe('darcomuller');
  });

  it('builds a roster from looks', () => {
    const looks = { matteo: { ...BASE_LOOK, aliases: ['Matt'] } as unknown as Look };
    const fromLooks = rosterFromLooks(looks);
    expect(slugFromName(fromLooks, 'Matt')).toBe('matteo');
    expect(fromLooks.slugs.has('matteo')).toBe(true);
  });
});
