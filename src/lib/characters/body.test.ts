import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BODY_PRESETS,
  REFERENCE_BODY,
  applyBodyPreset,
  armZ,
  bodyFrame,
  bodyPreset,
  bodyScales,
  matchBodyPreset,
  type BodyFrame
} from './body';
import { BUILDS, HEAD_SHAPES, LEG_LENGTHS, MAX_HEIGHT, MIN_HEIGHT, type Body } from './types';

const near = (actual: number, expected: number) => expect(actual).toBeCloseTo(expected, 4);

type Frame = Partial<Record<keyof BodyFrame, number>>;

function compare(frame: BodyFrame, expected: Frame): void {
  for (const [key, value] of Object.entries(expected)) {
    near(frame[key as keyof BodyFrame] as number, value as number);
  }
}

const average = (height: number): Pick<Body, 'height' | 'build' | 'legs' | 'head'> => ({
  height,
  build: 'average',
  legs: 'average',
  head: 'standard'
});

// Computed by hand from the Python `person()` maths (export.py): the numbers
// the legacy builder produces for these heights.
describe('bodyFrame against the Python maths', () => {
  it('1.75 m seated and standing', () => {
    compare(bodyFrame(average(1.75), true), {
      s: 1, shh: 1.24, hh: 49.6, hw: 42.16, hd: 38.44, T: 130, R: 79.4, legl: 44.464, th: 34.936,
      tw: 31, td: 18, t0: 48, t1: 82.936, h0: 85.436, h1: 135.036, aw: 7.5, armX: 19.45, shoulderZ: 82.436
    });
    compare(bodyFrame(average(1.75), false), {
      t0: 44.464, t1: 79.4, h0: 81.9, h1: 131.5, shoulderZ: 78.9, th: 34.936
    });
  });

  it('1.50 m (seat minimum wins over the short thigh)', () => {
    compare(bodyFrame(average(1.5), true), {
      s: 0.857143, shh: 1.174871, hh: 46.994854, hw: 39.945625, T: 111.428571, R: 63.433718,
      legl: 35.522882, th: 31, sw: 0.92582, tw: 28.700423, td: 16.664762, t0: 48, t1: 79,
      h0: 81.142857, h1: 128.137711, aw: 6.943651, armX: 18.022037, shoulderZ: 78.5
    });
    compare(bodyFrame(average(1.5), false), { th: 27.910836, t0: 35.522882, t1: 63.433718, h0: 65.576575, h1: 112.571429 });
  });

  it('1.98 m', () => {
    compare(bodyFrame(average(1.98), true), {
      s: 1.131429, shh: 1.294766, hh: 51.790628, T: 147.085714, R: 94.295086, legl: 52.805248,
      th: 41.489838, sw: 1.063686, tw: 32.974276, td: 19.146354, t0: 48, t1: 89.489838,
      h0: 92.318409, h1: 144.109037, aw: 7.977647, armX: 20.675962, shoulderZ: 88.989838
    });
    compare(bodyFrame(average(1.98), false), { t0: 52.805248, t1: 94.295086, h0: 97.123658, h1: 148.914286, shoulderZ: 93.795086 });
  });

  it('Chiara: curvy build, soft head, 1.50 m', () => {
    const frame = bodyFrame({ height: 1.5, build: 'curvy', legs: 'average', head: 'soft' }, true);
    compare(frame, {
      th: 35, tw: 28.126415, td: 18.331238, t1: 83, h0: 85.142857, h1: 132.137711,
      aw: 6.596468, armX: 19.111441, shoulderZ: 82.5, jaw: 11.5, armZ: 75.8, handLen: 6.3
    });
    near(frame.legW, 28.126415 / 2 - 1.5 - 0.5);
  });
});

describe('body options', () => {
  it('forearm height follows the legacy values', () => {
    near(armZ(1.75), 76.5);
    near(armZ(1.98), 76.5);
    near(armZ(1.5), 75.8);
    near(armZ(1.4), 75.8);
    near(armZ(1.625), 76.15);
  });

  it('leg length changes the hip height only', () => {
    const short = bodyFrame({ ...average(1.75), legs: 'short' }, false);
    const long = bodyFrame({ ...average(1.75), legs: 'long' }, false);
    expect(short.legl).toBeLessThan(bodyFrame(average(1.75), false).legl);
    expect(long.legl).toBeGreaterThan(bodyFrame(average(1.75), false).legl);
    near(short.h1 - short.h0, long.h1 - long.h0);
    near(short.legl + short.th, long.legl + long.th);
  });

  it('every combination gives finite, ordered measurements', () => {
    for (const height of [1.4, 1.6, 1.75, 1.98, 2.1]) {
      for (const build of ['slim', 'average', 'broad', 'curvy'] as const) {
        for (const legs of ['short', 'average', 'long'] as const) {
          for (const seated of [true, false]) {
            const frame = bodyFrame({ height, build, legs, head: 'standard' }, seated);
            for (const value of [frame.t0, frame.t1, frame.h0, frame.h1, frame.armX, frame.legW]) {
              expect(Number.isFinite(value)).toBe(true);
            }
            expect(frame.t1).toBeGreaterThan(frame.t0);
            expect(frame.h0).toBeGreaterThan(frame.t1);
            expect(frame.h1).toBeGreaterThan(frame.h0);
            expect(frame.legW).toBeGreaterThan(0);
          }
        }
      }
    }
  });

  it('scales are 1 on the reference body', () => {
    const scales = bodyScales(REFERENCE_BODY, true);
    near(scales.torso.x, 1);
    near(scales.torso.y, 1);
    near(scales.torso.z, 1);
    near(scales.arm.w, 1);
    near(scales.legs.x, 1);
    near(scales.head, 1.24 ** 0 * (1.24 / 1.24));
  });

  it('a taller body scales every part up', () => {
    const scales = bodyScales(average(1.98), true);
    expect(scales.torso.x).toBeGreaterThan(1);
    expect(scales.torso.y).toBeGreaterThan(1);
    expect(scales.head).toBeGreaterThan(1);
  });
});

// T2 writes scripts/characters/lib/reference-body.json from the Python side
// (docs/characters/FORMAT.md section 6). Until it exists this check is skipped.
const referencePath = new URL('../../../scripts/characters/lib/reference-body.json', import.meta.url);
describe.skipIf(!existsSync(referencePath))('bodyFrame against reference-body.json (from Python)', () => {
  const file = existsSync(referencePath)
    ? (JSON.parse(readFileSync(referencePath, 'utf8')) as {
        cases: { label: string; body: Body; frames: { seated: Frame; standing: Frame } }[];
      })
    : { cases: [] };
  for (const entry of file.cases) {
    it(entry.label, () => {
      compare(bodyFrame(entry.body, true), entry.frames.seated);
      compare(bodyFrame(entry.body, false), entry.frames.standing);
    });
  }
});

// ---------------------------------------------------------------- T5: presets and the 12 legacy bodies

const LEGACY_BODIES: Record<string, Pick<Body, 'height' | 'build' | 'legs' | 'head'>> = {
  lorenzo: { height: 1.75, build: 'average', legs: 'average', head: 'standard' },
  matteo: { height: 1.75, build: 'average', legs: 'average', head: 'standard' },
  chiara: { height: 1.5, build: 'curvy', legs: 'average', head: 'soft' },
  francesco: { height: 1.88, build: 'average', legs: 'average', head: 'standard' },
  vladimiro: { height: 1.75, build: 'average', legs: 'average', head: 'standard' },
  elia: { height: 1.75, build: 'average', legs: 'average', head: 'standard' },
  marco: { height: 1.75, build: 'average', legs: 'average', head: 'standard' },
  andrea: { height: 1.75, build: 'average', legs: 'average', head: 'standard' },
  taha: { height: 1.78, build: 'broad', legs: 'average', head: 'standard' },
  desensi: { height: 1.98, build: 'average', legs: 'average', head: 'standard' },
  pontarelli: { height: 1.8, build: 'slim', legs: 'average', head: 'standard' },
  saverio: { height: 1.75, build: 'average', legs: 'average', head: 'standard' }
};

// the pivots of the legacy glbs are checked in assemble.test.ts (rigPlacements against golden.json)
describe('the 12 legacy people against the Python reference', () => {
  const reference = existsSync(referencePath)
    ? (JSON.parse(readFileSync(referencePath, 'utf8')) as {
        cases: { label: string; body: Body; frames: { seated: Frame; standing: Frame } }[];
      })
    : { cases: [] };
  for (const [slug, body] of Object.entries(LEGACY_BODIES)) {
    it(`${slug}: height, build, legs and head match scripts/characters/lib/reference-body.json`, () => {
      const entry = reference.cases.find((candidate) => candidate.label === `legacy ${slug}`);
      expect(entry, `legacy ${slug} is in reference-body.json`).toBeDefined();
      expect(entry!.body).toMatchObject(body);
      // every key the Python side dumps for this person, seated and standing, to 4 decimals
      compare(bodyFrame(body, true), entry!.frames.seated);
      compare(bodyFrame(body, false), entry!.frames.standing);
      expect(Object.keys(entry!.frames.seated).length).toBeGreaterThan(15);
    });
  }

  it('the lookup table covers exactly the 12 legacy slugs of the Python table', () => {
    const labels = reference.cases.filter((candidate) => candidate.label.startsWith('legacy ')).map((candidate) => candidate.label.slice(7));
    expect(labels.sort()).toEqual(Object.keys(LEGACY_BODIES).sort());
  });
});

describe('body presets', () => {
  it('has unique ids and stays inside the height range', () => {
    expect(new Set(BODY_PRESETS.map((preset) => preset.id)).size).toBe(BODY_PRESETS.length);
    for (const preset of BODY_PRESETS) {
      expect(preset.body.height).toBeGreaterThanOrEqual(MIN_HEIGHT);
      expect(preset.body.height).toBeLessThanOrEqual(MAX_HEIGHT);
      expect(BUILDS).toContain(preset.body.build);
      expect(LEG_LENGTHS).toContain(preset.body.legs);
      expect(HEAD_SHAPES).toContain(preset.body.head);
    }
  });

  it('keeps the first five equal to bodies of the legacy people', () => {
    const legacy = Object.values(LEGACY_BODIES);
    for (const id of ['average', 'slim', 'broad', 'curvy', 'tall']) {
      const preset = bodyPreset(id)!;
      expect(legacy.some((body) => JSON.stringify(body) === JSON.stringify(preset.body)), id).toBe(true);
    }
  });

  it('gives a finite, ordered frame in both poses for every preset', () => {
    for (const preset of BODY_PRESETS) {
      for (const seated of [true, false]) {
        const frame = bodyFrame(preset.body, seated);
        expect(frame.h1).toBeGreaterThan(frame.h0);
        expect(frame.h0).toBeGreaterThan(frame.t1);
        expect(frame.t1).toBeGreaterThan(frame.t0);
        expect(frame.legW).toBeGreaterThan(0);
      }
    }
  });

  it('applies a preset without touching skin, and matches it back', () => {
    const body = { height: 1.62, build: 'average' as const, legs: 'short' as const, head: 'square' as const, skin: '#c08a63' };
    const curvy = applyBodyPreset(body, 'curvy');
    expect(curvy).toEqual({ height: 1.5, build: 'curvy', legs: 'average', head: 'soft', skin: '#c08a63' });
    expect(matchBodyPreset(curvy)?.id).toBe('curvy');
    expect(matchBodyPreset(body)).toBeUndefined();
    expect(applyBodyPreset(body, 'nope')).toBe(body);
  });
});
