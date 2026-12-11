import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HABBO_DARKEN, HABBO_LIGHTEN } from '../room3d/theme';
import { ATLAS_HEIGHT, ATLAS_WIDTH, allAtlasCells, atlasCell } from './atlas';
import { BASE_LOOK } from './fixtures/looks';
import { FIXTURE_INDEX } from './fixtures/slim-index';
import { canonicalJson, hashString, lookHash, normalizeLook, renderHash, utf8Length } from './hash';
import { MIGRATIONS, migrateLook, resolveLook } from './migrate';
import {
  TONE_DARKEN,
  TONE_LIGHTEN,
  deriveTone,
  shadowTone,
  veilTone,
  SHADOW_MIX,
  isHex,
  materialName,
  normalizeHex
} from './palettes';
import type { Look } from './types';
import { validateLook } from './validate';

const base = () => structuredClone(BASE_LOOK) as unknown as Look;

describe('hash', () => {
  it('canonical JSON sorts keys and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: undefined, c: [2, { z: 1, y: 2 }] } })).toBe('{"a":{"c":[2,{"y":2,"z":1}]},"b":1}');
  });

  it('counts UTF-8 bytes', () => {
    expect(utf8Length('abc')).toBe(3);
    expect(utf8Length('è')).toBe(2);
    expect(utf8Length('€')).toBe(3);
    expect(utf8Length('😀')).toBe(4);
    expect(utf8Length('😀')).toBe(new TextEncoder().encode('😀').length);
  });

  it('hashes are stable, 14 hex characters, and key-order independent', () => {
    const one = base();
    const two = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(one).reverse()))) as Look;
    expect(lookHash(one)).toMatch(/^[0-9a-f]{14}$/);
    expect(lookHash(one)).toBe(lookHash(two));
    expect(hashString('a')).not.toBe(hashString('b'));
  });

  it('lookHash ignores $schema and empty fields but sees real changes', () => {
    const one = base();
    const two = base();
    delete two.$schema;
    two.tattoos = [...(two.tattoos ?? [])];
    expect(lookHash(one)).toBe(lookHash(two));
    two.body.height = 1.76;
    expect(lookHash(one)).not.toBe(lookHash(two));
  });

  it('renderHash ignores name, aliases, github and screen', () => {
    const one = base();
    const two = base();
    two.name = 'Other';
    two.aliases = ['x'];
    two.github = 'someone';
    two.screen = 'code';
    expect(renderHash(one)).toBe(renderHash(two));
    two.wear.hair = { id: 'swept-back-bun' };
    expect(renderHash(one)).not.toBe(renderHash(two));
  });

  it('normalizeLook is idempotent', () => {
    const once = normalizeLook(base());
    expect(canonicalJson(normalizeLook(once))).toBe(canonicalJson(once));
  });
});

describe('palettes', () => {
  it('tone offsets equal the habbo theme', () => {
    expect(TONE_LIGHTEN).toBe(HABBO_LIGHTEN);
    expect(TONE_DARKEN).toBe(HABBO_DARKEN);
  });

  it('derives one dark and one light step', () => {
    expect(deriveTone('#808080', 'l1')).toBe('#9f9f9f');
    expect(deriveTone('#808080', 'd1')).toBe('#525252');
    expect(deriveTone('#000000', 'd1')).toBe('#000000');
    expect(deriveTone('#ffffff', 'l1')).toBe('#ffffff');
  });

  it('derives the shadow tone: the colour mixed a little into dark brown, still in its own hue', () => {
    expect(SHADOW_MIX).toBe(0.12);
    expect(shadowTone('#e8b592')).toBe('#d2a384');
    expect(shadowTone('#2e211c')).toBe('#2e211c');
    // a dark skin stays darker than a light one, both stay lighter than a dark beard colour
    expect(shadowTone('#c08a63') < shadowTone('#e8b592')).toBe(true);
    expect(shadowTone('#e8b592') > '#3a2418').toBe(true);
    // `d1` on the same skin turns it orange: the shadow tone is much closer to the skin
    const green = (hex: string): number => Number.parseInt(hex.slice(3, 5), 16);
    expect(green(shadowTone('#e8b592'))).toBeGreaterThan(green(deriveTone('#e8b592', 'd1')));
  });

  it('derives the veil tones: the hair colour mixed into the wearer\'s skin', () => {
    // dark beard on light skin: a mid brown, between the two
    expect(veilTone('#3a2a23', '#e8b592', 'v1')).toBe('#a27d66');
    // v2 is darker than v1, and a blond veil is lighter than a dark one, on any skin
    expect(veilTone('#3a2a23', '#e8b592', 'v2') < veilTone('#3a2a23', '#e8b592', 'v1')).toBe(true);
    expect(veilTone('#d8b56a', '#c08a63', 'v1') > veilTone('#3a2a23', '#c08a63', 'v1')).toBe(true);
    // same colour as the skin: no change
    expect(veilTone('#e8b592', '#e8b592', 'v2')).toBe('#e8b592');
  });

  it('hex helpers', () => {
    expect(isHex('#a1b2c3')).toBe(true);
    expect(isHex('#A1B2C3')).toBe(false);
    expect(normalizeHex('ABC')).toBe('#aabbcc');
    expect(normalizeHex(' #A1B2C3 ')).toBe('#a1b2c3');
    expect(normalizeHex('zz')).toBeNull();
  });

  it('material names carry the family the pixel pass reacts to', () => {
    expect(materialName('hair', 'hair', '#4d3427')).toBe('hair-4d3427');
    expect(materialName('skin', 'top', '#e8b592')).toBe('habbo-skin-e8b592');
    expect(materialName('frame', 'eyewear', '#c9a227')).toBe('detail-glasses-c9a227');
    expect(materialName('cloth', 'top', '#dedfd8')).toBe('cloth-top-dedfd8');
  });
});

describe('migrateLook', () => {
  it('accepts the current version unchanged', () => {
    const result = migrateLook(base());
    expect(result.ok && result.migrated).toBe(false);
  });

  it('refuses versions out of range and non-objects', () => {
    expect(migrateLook({ version: 2 }).ok).toBe(false);
    expect(migrateLook({ version: 0 }).ok).toBe(false);
    expect(migrateLook({ version: '1' }).ok).toBe(false);
    expect(migrateLook({}).ok).toBe(false);
    expect(migrateLook(null).ok).toBe(false);
    expect(migrateLook([]).ok).toBe(false);
  });

  it('has no migrations yet', () => {
    expect(Object.keys(MIGRATIONS)).toHaveLength(0);
  });
});

describe('resolveLook', () => {
  it('drops unknown parts and parts in the wrong slot, keeps the rest', () => {
    const look = base();
    look.wear.hair = { id: 'vanished' };
    look.wear.hat = { id: 'tee-crew' };
    const { look: resolved, warnings } = resolveLook(look, FIXTURE_INDEX);
    expect(resolved.wear.hair).toBeUndefined();
    expect(resolved.wear.hat).toBeUndefined();
    expect(resolved.wear.top?.id).toBe('tee-crew');
    expect(warnings.map((warning) => warning.reason).sort()).toEqual(['unknown-part', 'wrong-slot']);
  });

  it('follows renames and survives alias cycles', () => {
    const look = base();
    look.wear.hair = { id: 'old-crop' };
    expect(resolveLook(look, FIXTURE_INDEX).look.wear.hair?.id).toBe('short-crop');
    const cyclic = { ...FIXTURE_INDEX, aliases: { a: 'b', b: 'a' } };
    look.wear.hair = { id: 'a' };
    expect(resolveLook(look, cyclic).warnings).toHaveLength(1);
  });

  it('keeps deprecated parts', () => {
    const look = base();
    look.wear.outer = { id: 'old-parka' };
    expect(resolveLook(look, FIXTURE_INDEX).look.wear.outer?.id).toBe('old-parka');
  });
});

describe('atlas layout', () => {
  it('keeps every cell inside the atlas and no two cells overlap', () => {
    const cells = allAtlasCells();
    expect(cells.length).toBe(6 + 6 + 6);
    for (const { cell } of cells) {
      const [x0, y0, x1, y1] = cell;
      expect(x0).toBeGreaterThanOrEqual(0);
      expect(y0).toBeGreaterThanOrEqual(0);
      expect(x1).toBeLessThanOrEqual(ATLAS_WIDTH);
      expect(y1).toBeLessThanOrEqual(ATLAS_HEIGHT);
      expect(x1).toBeGreaterThan(x0);
      expect(y1).toBeGreaterThan(y0);
    }
    for (let first = 0; first < cells.length; first += 1) {
      for (let second = first + 1; second < cells.length; second += 1) {
        const a = cells[first]!.cell;
        const b = cells[second]!.cell;
        const overlap = a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
        expect(overlap, `${cells[first]!.name} overlaps ${cells[second]!.name}`).toBe(false);
      }
    }
  });

  it('band 1 is the legacy TEX_CELLS table', () => {
    // T2 moved the table from export.py into the people library.
    const source = readFileSync(new URL('../../../scripts/characters/lib/tex.py', import.meta.url), 'utf8');
    const block = /TEX_CELLS = \{([^}]*)\}/.exec(source)?.[1] ?? '';
    const legacy = [...block.matchAll(/'([a-z-]+)': \((\d+), (\d+), (\d+), (\d+)\)/g)];
    expect(legacy).toHaveLength(6);
    for (const [, name, x0, y0, x1, y1] of legacy) {
      expect(atlasCell('top', name!)).toEqual([Number(x0), Number(y0), Number(x1), Number(y1)]);
    }
  });

  it('outer repeats the six shapes 128 texels higher', () => {
    const face = atlasCell('top', 'face')!;
    expect(atlasCell('outer', 'face')).toEqual([face[0], face[1] + 128, face[2], face[3] + 128]);
  });
});

describe('pure modules', () => {
  const files = ['types', 'validate', 'migrate', 'body', 'palettes', 'roster', 'hash', 'atlas'];
  for (const file of files) {
    it(`${file}.ts imports no three.js, room3d or DOM`, () => {
      const source = readFileSync(new URL(`./${file}.ts`, import.meta.url), 'utf8');
      expect(source).not.toMatch(/from ['"]three/);
      expect(source).not.toMatch(/from ['"][^'"]*room3d/);
      expect(source).not.toMatch(/\b(window|document|localStorage)\b/);
    });
  }
});

describe('characters folder', () => {
  it('_template.json validates against the fixture index', () => {
    const template = JSON.parse(readFileSync(new URL('../../../characters/_template.json', import.meta.url), 'utf8'));
    const result = validateLook(template, FIXTURE_INDEX, { source: 'repo' });
    expect(result.ok, JSON.stringify(result.ok ? [] : result.errors)).toBe(true);
  });

  it('README.md is generated from the schema', () => {
    const script = new URL('../../../scripts/characters/gen-readme.mjs', import.meta.url).pathname;
    expect(() => execFileSync('node', [script, '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});
