import { assembleCharacter } from './assemble';
import { randomizeLook } from './randomize';
import { MAX_LOOK_TRIS, RIG_NODES, type Look, type Pose, type SlimIndex } from './types';
import { validateLook } from './validate';
import type { PartLibrary } from './loader';

/**
 * Variety acceptance fuzz (task T21).
 *
 * Generates a fixed number of seeded random looks with the editor's own randomizer, validates
 * each one with the real validator, assembles it in node in both poses and checks the triangle
 * cap, the five rig nodes and that no part is missing. The launch coverage table counts the
 * parts per group against the targets in docs/plans/2026-12-10-character-customization.md.
 *
 * The same seed and count always generate the same looks. Failures are collected, never thrown,
 * so one bad random look names itself instead of stopping the run.
 */

export type FuzzPose = Extract<Pose, 'seated' | 'stand'>;

export interface FuzzFailure {
  /** 1-based look number in this run. */
  number: number;
  seed: string;
  /** Look id, when one could be read. */
  id: string;
  stage: 'randomize' | 'validate' | 'assemble';
  message: string;
  /** The look as JSON so a real part bug can be reproduced. */
  json: unknown;
}

export interface FuzzResult {
  count: number;
  passed: number;
  failures: FuzzFailure[];
  /** Every look that reached the end, in seed order (the contact sheet uses these). */
  looks: Look[];
  /** Highest assembled triangle count seen in either pose. */
  maxTris: number;
}

export interface FuzzOptions {
  count: number;
  seed: string | number;
  index: SlimIndex;
  library: PartLibrary;
  /** Starting look for `randomizeLook`; its styles are ignored unless locks are given. */
  base: Look;
  poses?: readonly FuzzPose[];
  onLook?: (look: Look, number: number) => void;
}

const DEFAULT_POSES: readonly FuzzPose[] = ['seated', 'stand'];

/** A valid, plain starting look for the fuzzer (not a repo character). */
export const FUZZ_BASE: Look = {
  version: 1,
  id: 'fuzz',
  name: 'Fuzz',
  body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: '#e8b592' },
  face: {
    eyes: { style: 'round', color: '#2c201b' },
    brows: { style: 'straight', color: '#3a2a23' },
    mouth: { style: 'smile', color: '#9a4b3c' },
    nose: 'small'
  },
  wear: {
    top: { id: 'tee-crew', colors: { main: '#8e8f91' } },
    bottom: { id: 'jeans-straight', colors: { main: '#3a5578' } },
    shoes: { id: 'sneakers-low', colors: { main: '#e3e3db' } }
  }
};

/** Run `count` seeded random looks through the validator and the assembler. */
export async function runFuzz(options: FuzzOptions): Promise<FuzzResult> {
  const poses = options.poses ?? DEFAULT_POSES;
  const looks: Look[] = [];
  const failures: FuzzFailure[] = [];
  let maxTris = 0;

  for (let index = 0; index < options.count; index += 1) {
    const number = index + 1;
    const seed = `${options.seed}:${number}`;
    let look: Look;
    try {
      look = randomizeLook(options.base, options.index, { seed });
    } catch (error) {
      failures.push({
        number,
        seed,
        id: options.base.id,
        stage: 'randomize',
        message: error instanceof Error ? error.message : String(error),
        json: null
      });
      continue;
    }

    const validation = validateLook(look, options.index, { source: 'repo' });
    if (!validation.ok) {
      failures.push({
        number,
        seed,
        id: look.id,
        stage: 'validate',
        message: validation.errors.map((issue) => `${issue.path || 'look'}: ${issue.message}`).join('; '),
        json: look
      });
      continue;
    }

    let failed = false;
    for (const pose of poses) {
      try {
        const person = await assembleCharacter(look, pose, options.library);
        try {
          const missingNodes = RIG_NODES.filter((rig) => person.root.getObjectByName(rig) === undefined);
          if (missingNodes.length > 0) {
            failed = true;
            failures.push({
              number,
              seed,
              id: look.id,
              stage: 'assemble',
              message: `${pose}: missing rig node${missingNodes.length === 1 ? '' : 's'} ${missingNodes.join(', ')}`,
              json: look
            });
          }
          if (person.missing.length > 0) {
            failed = true;
            failures.push({
              number,
              seed,
              id: look.id,
              stage: 'assemble',
              message: `${pose}: part${person.missing.length === 1 ? '' : 's'} not loaded: ${person.missing.join(', ')}`,
              json: look
            });
          }
          if (person.tris > MAX_LOOK_TRIS) {
            failed = true;
            failures.push({
              number,
              seed,
              id: look.id,
              stage: 'assemble',
              message: `${pose}: ${person.tris} triangles, cap ${MAX_LOOK_TRIS}`,
              json: look
            });
          }
          maxTris = Math.max(maxTris, person.tris);
        } finally {
          person.dispose();
        }
      } catch (error) {
        failed = true;
        failures.push({
          number,
          seed,
          id: look.id,
          stage: 'assemble',
          message: `${pose}: ${error instanceof Error ? error.message : String(error)}`,
          json: look
        });
      }
    }

    if (!failed) {
      looks.push(look);
      options.onLook?.(look, number);
    }
  }

  return {
    count: options.count,
    passed: looks.length,
    failures,
    looks,
    maxTris
  };
}

// ---------------------------------------------------------------- coverage

export interface CoverageGroup {
  key: 'hair' | 'facial-hair' | 'clothing' | 'accessories';
  label: string;
  categories: readonly string[];
  target: number;
}

/** Launch targets from the plan, line "Launch coverage check (T21)". */
export const LAUNCH_TARGETS: readonly CoverageGroup[] = [
  { key: 'hair', label: 'Hair', categories: ['hair'], target: 25 },
  { key: 'facial-hair', label: 'Facial hair', categories: ['beard', 'moustache'], target: 12 },
  { key: 'clothing', label: 'Clothing', categories: ['top', 'outer', 'bottom', 'shoes'], target: 40 },
  {
    key: 'accessories',
    label: 'Accessories',
    categories: ['hat', 'headband', 'eyewear', 'earring', 'piercing', 'neck', 'wrist', 'bag', 'belt', 'pin'],
    target: 30
  }
];

export interface CoverageRow extends CoverageGroup {
  count: number;
  /** Parts of these categories whose META marks them deprecated. */
  deprecated: number;
  ok: boolean;
  byCategory: Record<string, number>;
}

/** Count the parts of every category in the slim index and compare with the launch targets. */
export function coverageReport(index: SlimIndex): CoverageRow[] {
  const byCategory: Record<string, number> = {};
  const deprecated: Record<string, number> = {};
  for (const part of Object.values(index.parts)) {
    byCategory[part.category] = (byCategory[part.category] ?? 0) + 1;
    if (part.deprecated) {
      deprecated[part.category] = (deprecated[part.category] ?? 0) + 1;
    }
  }
  return LAUNCH_TARGETS.map((group) => {
    const count = group.categories.reduce((sum, category) => sum + (byCategory[category] ?? 0), 0);
    const old = group.categories.reduce((sum, category) => sum + (deprecated[category] ?? 0), 0);
    return {
      ...group,
      count,
      deprecated: old,
      ok: count >= group.target,
      byCategory: Object.fromEntries(group.categories.map((category) => [category, byCategory[category] ?? 0]))
    };
  });
}
