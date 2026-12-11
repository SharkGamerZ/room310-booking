import type { IssueCode, ValidateOptions } from '../types';

/** A valid repo-file look for the fixture index (every field used once). */
export const BASE_LOOK = {
  $schema: '../schema/character-1.schema.json',
  version: 1,
  id: 'matteo',
  name: 'Matteo',
  aliases: ['Matt'],
  github: 'matteo-dev',
  body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: '#e8b592' },
  face: {
    eyes: { style: 'round', color: '#3b2a20' },
    brows: { style: 'straight', color: '#2e201a' },
    mouth: { style: 'smile', color: '#9a4b3c' },
    nose: 'small',
    extras: ['blush']
  },
  wear: {
    hair: { id: 'short-crop', colors: { main: '#4d3427' } },
    beard: { id: 'short-full', options: { length: 'medium' } },
    eyewear: { id: 'round-gold' },
    'ear-l': { id: 'stud' },
    top: { id: 'tee-crew', colors: { main: '#dedfd8' }, pattern: { id: 'stripes-h', colors: { a: '#dedfd8', b: '#1c2b4a' } } },
    outer: { id: 'track-jacket', colors: { main: '#dedfd8', accent: '#7a9395' }, pattern: { id: 'colourblock' } },
    bottom: { id: 'jeans-straight', colors: { main: '#3a5a45' } },
    shoes: { id: 'sneakers-low', colors: { main: '#e3e3db', sole: '#b0b1a9' } }
  },
  tattoos: [{ id: 'forearm-ink', side: 'left', color: '#2b2f4a' }],
  mug: { color: '#d9b13b' },
  screen: 'slides'
} as const;

export type Mutation = (look: Record<string, any>) => unknown;

export interface BadCase {
  name: string;
  mutate: Mutation;
  /** First error code the semantic validator must report. */
  code: IssueCode;
  /** True when the JSON Schema also rejects it (structural problems). */
  schemaRejects: boolean;
  options?: ValidateOptions;
}

export const VALID_MUTATIONS: { name: string; mutate: Mutation; options?: ValidateOptions }[] = [
  { name: 'base look', mutate: (look) => look },
  {
    name: 'minimal look (no optional fields)',
    mutate: (look) => {
      delete look.$schema;
      delete look.aliases;
      delete look.github;
      delete look.tattoos;
      delete look.mug;
      delete look.screen;
      delete look.face.extras;
      look.wear = { top: { id: 'tee-crew' }, bottom: { id: 'jeans-straight' } };
      return look;
    },
    options: { source: 'stored' }
  },
  {
    name: 'one-piece dress fills top and bottom',
    mutate: (look) => {
      look.wear = { bottom: { id: 'dress-short', pattern: { id: 'dots' } } };
      return look;
    }
  },
  {
    name: 'deprecated part still validates',
    mutate: (look) => {
      look.wear.outer = { id: 'old-parka' };
      return look;
    }
  },
  {
    name: 'renamed part through the alias table',
    mutate: (look) => {
      look.wear.hair = { id: 'old-crop' };
      return look;
    }
  },
  {
    name: 'earrings in both ears',
    mutate: (look) => {
      look.wear['ear-r'] = { id: 'stud', colors: { main: '#d4af37' } };
      return look;
    }
  },
  {
    name: 'stored form without repo-only fields',
    mutate: (look) => {
      delete look.$schema;
      delete look.github;
      return look;
    },
    options: { source: 'stored' }
  }
];

export const BAD_CASES: BadCase[] = [
  { name: 'not an object', mutate: () => 'a string', code: 'not-object', schemaRejects: true },
  { name: 'unknown top-level key', mutate: (look) => ({ ...look, nickname: 'x' }), code: 'unknown-key', schemaRejects: true },
  { name: 'missing version', mutate: (look) => { delete look.version; return look; }, code: 'missing', schemaRejects: true },
  { name: 'version too new', mutate: (look) => { look.version = 2; return look; }, code: 'bad-version', schemaRejects: true },
  { name: 'version zero', mutate: (look) => { look.version = 0; return look; }, code: 'bad-version', schemaRejects: true },
  { name: 'version not an integer', mutate: (look) => { look.version = 1.5; return look; }, code: 'bad-version', schemaRejects: true },
  { name: 'id with capitals', mutate: (look) => { look.id = 'Matteo'; return look; }, code: 'bad-id', schemaRejects: true },
  { name: 'id starting with a hyphen', mutate: (look) => { look.id = '-matteo'; return look; }, code: 'bad-id', schemaRejects: true },
  { name: 'name with angle brackets', mutate: (look) => { look.name = '<b>Matteo</b>'; return look; }, code: 'bad-name', schemaRejects: true },
  { name: 'name too long', mutate: (look) => { look.name = 'x'.repeat(41); return look; }, code: 'bad-name', schemaRejects: true },
  { name: 'too many aliases', mutate: (look) => { look.aliases = Array.from({ length: 9 }, (_, i) => `Alias ${i}`); return look; }, code: 'too-many', schemaRejects: true },
  { name: 'height too small', mutate: (look) => { look.body.height = 1.3; return look; }, code: 'out-of-range', schemaRejects: true },
  { name: 'height too tall', mutate: (look) => { look.body.height = 2.2; return look; }, code: 'out-of-range', schemaRejects: true },
  { name: 'height with three decimals', mutate: (look) => { look.body.height = 1.755; return look; }, code: 'out-of-range', schemaRejects: false },
  { name: 'height as text', mutate: (look) => { look.body.height = '1.75'; return look; }, code: 'wrong-type', schemaRejects: true },
  { name: 'unknown build', mutate: (look) => { look.body.build = 'giant'; return look; }, code: 'bad-enum', schemaRejects: true },
  { name: 'skin in capitals', mutate: (look) => { look.body.skin = '#E8B592'; return look; }, code: 'bad-hex', schemaRejects: true },
  { name: 'skin without hash', mutate: (look) => { look.body.skin = 'e8b592'; return look; }, code: 'bad-hex', schemaRejects: true },
  { name: 'skin short hex', mutate: (look) => { look.body.skin = '#e8b'; return look; }, code: 'bad-hex', schemaRejects: true },
  { name: 'unknown body key', mutate: (look) => { look.body.weight = 80; return look; }, code: 'unknown-key', schemaRejects: true },
  { name: 'missing face', mutate: (look) => { delete look.face; return look; }, code: 'missing', schemaRejects: true },
  { name: 'unknown eye style', mutate: (look) => { look.face.eyes.style = 'laser'; return look; }, code: 'bad-enum', schemaRejects: true },
  { name: 'unknown face extra', mutate: (look) => { look.face.extras = ['horns']; return look; }, code: 'bad-enum', schemaRejects: true },
  { name: 'unknown wear slot', mutate: (look) => { look.wear.cape = { id: 'tee-crew' }; return look; }, code: 'unknown-key', schemaRejects: true },
  { name: 'item without id', mutate: (look) => { look.wear.hair = { colors: {} }; return look; }, code: 'missing', schemaRejects: true },
  { name: 'item with unknown key', mutate: (look) => { look.wear.hair.size = 2; return look; }, code: 'unknown-key', schemaRejects: true },
  { name: 'unknown part id', mutate: (look) => { look.wear.hair = { id: 'no-such-hair' }; return look; }, code: 'unknown-part', schemaRejects: false },
  { name: 'part id that is a path', mutate: (look) => { look.wear.hair = { id: '../../secret' }; return look; }, code: 'bad-id', schemaRejects: true },
  { name: 'part in the wrong slot', mutate: (look) => { look.wear.hair = { id: 'tee-crew' }; return look; }, code: 'wrong-slot', schemaRejects: false },
  { name: 'earring in a hat slot', mutate: (look) => { look.wear.hat = { id: 'stud' }; return look; }, code: 'wrong-slot', schemaRejects: false },
  { name: 'tattoo worn as clothing', mutate: (look) => { look.wear.shoes = { id: 'forearm-ink' }; return look; }, code: 'wrong-slot', schemaRejects: false },
  { name: 'unknown colour channel', mutate: (look) => { look.wear.hair.colors = { shine: '#ffffff' }; return look; }, code: 'unknown-channel', schemaRejects: false },
  { name: 'bad item colour', mutate: (look) => { look.wear.hair.colors = { main: 'brown' }; return look; }, code: 'bad-hex', schemaRejects: true },
  { name: 'unknown option', mutate: (look) => { look.wear.beard.options = { curl: 'tight' }; return look; }, code: 'unknown-option', schemaRejects: false },
  { name: 'option value not allowed', mutate: (look) => { look.wear.beard.options = { length: 'epic' }; return look; }, code: 'bad-option-value', schemaRejects: false },
  { name: 'pattern on a part with no patterns', mutate: (look) => { look.wear.hair.pattern = { id: 'dots' }; return look; }, code: 'pattern-not-allowed', schemaRejects: false },
  { name: 'pattern the part does not list', mutate: (look) => { look.wear.top.pattern = { id: 'plaid' }; return look; }, code: 'pattern-not-allowed', schemaRejects: false },
  { name: 'unknown pattern id', mutate: (look) => { look.wear.top.pattern = { id: 'camo' }; return look; }, code: 'bad-enum', schemaRejects: true },
  { name: 'pattern colour key c', mutate: (look) => { look.wear.top.pattern = { id: 'stripes-h', colors: { c: '#000000' } }; return look; }, code: 'unknown-key', schemaRejects: true },
  { name: 'dress and a top at once', mutate: (look) => { look.wear.bottom = { id: 'dress-short' }; return look; }, code: 'slot-collision', schemaRejects: false },
  { name: 'top hat with a bun', mutate: (look) => { look.wear.hair = { id: 'swept-back-bun' }; look.wear.hat = { id: 'top-hat' }; return look; }, code: 'conflict', schemaRejects: false },
  { name: 'no top', mutate: (look) => { delete look.wear.top; return look; }, code: 'missing-required-slot', schemaRejects: false },
  { name: 'no bottom', mutate: (look) => { delete look.wear.bottom; return look; }, code: 'missing-required-slot', schemaRejects: false },
  { name: 'unknown tattoo', mutate: (look) => { look.tattoos = [{ id: 'nope', color: '#000000' }]; return look; }, code: 'unknown-part', schemaRejects: false },
  { name: 'tattoo that is clothing', mutate: (look) => { look.tattoos = [{ id: 'tee-crew', color: '#000000' }]; return look; }, code: 'unknown-part', schemaRejects: false },
  { name: 'five tattoos', mutate: (look) => { look.tattoos = Array.from({ length: 5 }, () => ({ id: 'forearm-ink', color: '#000000' })); return look; }, code: 'too-many', schemaRejects: true },
  { name: 'tattoo side up', mutate: (look) => { look.tattoos = [{ id: 'forearm-ink', side: 'up', color: '#000000' }]; return look; }, code: 'bad-enum', schemaRejects: true },
  { name: 'mug colour missing', mutate: (look) => { look.mug = {}; return look; }, code: 'missing', schemaRejects: true },
  { name: 'unknown screen kind', mutate: (look) => { look.screen = 'tv'; return look; }, code: 'bad-enum', schemaRejects: true },
  { name: 'repo-only $schema when stored', mutate: (look) => look, code: 'repo-only', schemaRejects: false, options: { source: 'stored' } },
  {
    name: 'repo-only github when stored',
    mutate: (look) => { delete look.$schema; return look; },
    code: 'repo-only',
    schemaRejects: false,
    options: { source: 'stored' }
  },
  {
    name: 'repo-only consent when stored',
    mutate: (look) => { delete look.$schema; delete look.github; look.consent = true; return look; },
    code: 'repo-only',
    schemaRejects: false,
    options: { source: 'stored' }
  },
  { name: 'consent that is not a boolean', mutate: (look) => { look.consent = 'yes'; return look; }, code: 'wrong-type', schemaRejects: true },
  { name: 'consent missing where required', mutate: (look) => look, code: 'missing', schemaRejects: false, options: { requireConsent: true } },
  { name: 'consent false where required', mutate: (look) => { look.consent = false; return look; }, code: 'missing', schemaRejects: false, options: { requireConsent: true } },
  { name: 'github with spaces', mutate: (look) => { look.github = 'not a handle'; return look; }, code: 'bad-name', schemaRejects: true },
  {
    name: 'over the tri budget',
    mutate: (look) => look,
    code: 'too-many-tris',
    schemaRejects: false,
    options: { maxTris: 2500 }
  }
];
