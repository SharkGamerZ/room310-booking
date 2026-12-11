import { describe, expect, it } from 'vitest';
import schema from '../../../characters/schema/character-1.schema.json';
import { BAD_CASES, BASE_LOOK, VALID_MUTATIONS } from './fixtures/looks';
import { FIXTURE_INDEX } from './fixtures/slim-index';
import { canonicalJson } from './hash';
import { firstIssueMessage, validateLook } from './validate';
import {
  BROW_STYLES,
  BUILDS,
  EYE_STYLES,
  FACE_EXTRAS,
  HEAD_SHAPES,
  HEX_PATTERN,
  ID_PATTERN,
  LEG_LENGTHS,
  MAX_HEIGHT,
  MAX_LOOK_BYTES,
  MIN_HEIGHT,
  MOUTH_STYLES,
  NOSE_STYLES,
  PATTERN_IDS,
  SCREEN_KINDS,
  SLOTS,
  TATTOO_SIDES,
  type SlimIndex
} from './types';
import type { ScreenKind } from '../room3d/screens';

const fresh = () => structuredClone(BASE_LOOK) as unknown as Record<string, any>;

describe('validateLook: valid looks', () => {
  for (const { name, mutate, options } of VALID_MUTATIONS) {
    it(name, () => {
      const result = validateLook(mutate(fresh()), FIXTURE_INDEX, { source: 'repo', ...options });
      if (!result.ok) {
        throw new Error(result.errors.map((issue) => `${issue.path}: ${issue.message}`).join('\n'));
      }
      expect(result.bytes).toBeLessThanOrEqual(MAX_LOOK_BYTES);
      expect(result.tris).toBeGreaterThan(0);
    });
  }

  it('returns the stored form without $schema and empty optional fields', () => {
    const look = fresh();
    look.aliases = [];
    look.tattoos = [];
    look.face.extras = [];
    look.wear.hair = { id: 'short-crop', colors: {}, options: {} };
    const result = validateLook(look, FIXTURE_INDEX, { source: 'repo' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect('$schema' in result.look).toBe(false);
      expect(result.look.aliases).toBeUndefined();
      expect(result.look.tattoos).toBeUndefined();
      expect(result.look.face.extras).toBeUndefined();
      expect(result.look.wear.hair).toEqual({ id: 'short-crop' });
    }
  });

  it('accepts consent: true where consent is required', () => {
    const look = fresh();
    look.consent = true;
    const result = validateLook(look, FIXTURE_INDEX, { source: 'repo', requireConsent: true });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.look.consent).toBe(true);
  });

  it('counts the larger pose for the tri budget', () => {
    const result = validateLook(fresh(), FIXTURE_INDEX, { source: 'repo' });
    expect(result.ok && result.tris).toBe(3044);
  });
});

describe('validateLook: rejections', () => {
  for (const bad of BAD_CASES) {
    it(`rejects: ${bad.name} (${bad.code})`, () => {
      const result = validateLook(bad.mutate(fresh()), FIXTURE_INDEX, { source: 'repo', ...bad.options });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.map((issue) => issue.code)).toContain(bad.code);
        for (const issue of result.errors) {
          expect(issue.message.length).toBeGreaterThan(5);
        }
      }
    });
  }

  it('rejects a look over the byte cap', () => {
    const channels = Object.fromEntries(
      Array.from({ length: 60 }, (_, position) => [`c${position}`, { default: '#000000', family: 'cloth' as const }])
    );
    const slots = ['hair', 'hat', 'top', 'bottom', 'outer', 'shoes', 'back', 'waist'] as const;
    const index: SlimIndex = {
      version: 1,
      baseTris: { seated: 0, stand: 0 },
      parts: {
        many: {
          id: 'many',
          name: 'Many channels',
          category: 'top',
          slots: [...SLOTS],
          channels,
          tris: { seated: 1, stand: 1 }
        }
      }
    };
    const colors = Object.fromEntries(Object.keys(channels).map((channel) => [channel, '#123456']));
    const look = fresh();
    delete look.tattoos;
    look.wear = Object.fromEntries(slots.map((slot) => [slot, { id: 'many', colors }]));
    const result = validateLook(look, index, { source: 'repo' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.map((issue) => issue.code)).toContain('too-big');
    }
  });

  it('refuses a huge input without walking it', () => {
    const look = fresh();
    look.wear.hair.colors = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`c${i}`, '#000000']));
    const result = validateLook(look, FIXTURE_INDEX, { source: 'repo' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.code).toBe('too-big');
    }
  });

  it('never throws on junk and caps the error list', () => {
    const junk: unknown[] = [null, undefined, 3, 'x', [], [1, 2], { wear: null, body: [], face: 5 }, { wear: { hair: null } }];
    for (const value of junk) {
      expect(() => validateLook(value, FIXTURE_INDEX)).not.toThrow();
      expect(validateLook(value, FIXTURE_INDEX).ok).toBe(false);
    }
    const noisy = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k${i}`, 1]));
    const result = validateLook({ ...fresh(), ...noisy }, FIXTURE_INDEX, { source: 'repo' });
    expect(result.ok === false && result.errors.length).toBeLessThanOrEqual(50);
  });

  it('gives a readable first message', () => {
    const look = fresh();
    look.wear.hair = { id: 'no-such-hair' };
    const message = firstIssueMessage(validateLook(look, FIXTURE_INDEX, { source: 'repo' }));
    expect(message).toContain('no-such-hair');
    expect(message).toContain('not a known part');
    expect(firstIssueMessage(validateLook(fresh(), FIXTURE_INDEX, { source: 'repo' }))).toBeNull();
  });

  it('does not let a part id act as a path or code', () => {
    for (const id of ['../x', 'a/b', '__proto__', 'constructor', 'toString', 'A', '']) {
      const look = fresh();
      look.wear.hair = { id };
      const result = validateLook(look, FIXTURE_INDEX, { source: 'repo' });
      expect(result.ok).toBe(false);
    }
  });
});

describe('schema and constants agree', () => {
  const props = (schema as any).properties;
  it('enums', () => {
    expect(props.body.properties.build.enum).toEqual([...BUILDS]);
    expect(props.body.properties.legs.enum).toEqual([...LEG_LENGTHS]);
    expect(props.body.properties.head.enum).toEqual([...HEAD_SHAPES]);
    expect(props.face.properties.eyes.properties.style.enum).toEqual([...EYE_STYLES]);
    expect(props.face.properties.brows.properties.style.enum).toEqual([...BROW_STYLES]);
    expect(props.face.properties.mouth.properties.style.enum).toEqual([...MOUTH_STYLES]);
    expect(props.face.properties.nose.enum).toEqual([...NOSE_STYLES]);
    expect(props.face.properties.extras.items.enum).toEqual([...FACE_EXTRAS]);
    expect(props.screen.enum).toEqual([...SCREEN_KINDS]);
    expect(props.tattoos.items.properties.side.enum).toEqual([...TATTOO_SIDES]);
    expect((schema as any).definitions.item.properties.pattern.properties.id.enum).toEqual([...PATTERN_IDS]);
  });

  it('slots, in order', () => {
    expect(Object.keys(props.wear.properties)).toEqual([...SLOTS]);
  });

  it('patterns and ranges', () => {
    expect((schema as any).definitions.hex.pattern).toBe(HEX_PATTERN.source);
    expect((schema as any).definitions.id.pattern).toBe(ID_PATTERN.source);
    expect(props.body.properties.height.minimum).toBe(MIN_HEIGHT);
    expect(props.body.properties.height.maximum).toBe(MAX_HEIGHT);
  });

  it('screen kinds match the runtime ScreenKind type', () => {
    const kinds: ScreenKind[] = [...SCREEN_KINDS];
    expect(kinds).toHaveLength(6);
  });

  it('every wear slot is described and every top-level key is documented', () => {
    for (const slot of SLOTS) {
      expect(props.wear.properties[slot].description, slot).toBeTruthy();
    }
    for (const key of Object.keys(props)) {
      expect(props[key].description, key).toBeTruthy();
    }
  });
});

// The cross-check uses ajv as a devDependency only (task C1 adds it). Until it
// is installed the suite is skipped; set AJV_PATH to an installed copy to run it now.
async function loadAjv(): Promise<any | null> {
  const where = process.env.AJV_PATH ?? 'ajv';
  try {
    const mod: any = await import(/* @vite-ignore */ where);
    return mod.default?.default ?? mod.default ?? mod;
  } catch {
    return null;
  }
}

const Ajv = await loadAjv();

describe.skipIf(!Ajv)('JSON Schema and validateLook agree (needs ajv: skipped until C1 adds it, or set AJV_PATH)', () => {
  const ajv = Ajv ? new Ajv({ strict: true, allErrors: true }) : null;
  const validate = ajv?.compile(schema);

  it('compiles', () => {
    expect(validate).toBeTruthy();
  });

  for (const { name, mutate } of VALID_MUTATIONS) {
    it(`schema accepts: ${name}`, () => {
      const ok = validate(mutate(fresh()));
      expect(ok, JSON.stringify(validate.errors)).toBe(true);
    });
  }
  for (const bad of BAD_CASES) {
    it(`schema ${bad.schemaRejects ? 'rejects' : 'accepts (semantic only)'}: ${bad.name}`, () => {
      const ok = validate(bad.mutate(fresh()));
      expect(ok, JSON.stringify(validate.errors)).toBe(!bad.schemaRejects);
    });
  }
});

it('canonical JSON of the base look is stable', () => {
  expect(canonicalJson(fresh())).toBe(canonicalJson(structuredClone(fresh())));
});
