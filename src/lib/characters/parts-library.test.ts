import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Box3, Mesh, type Object3D } from 'three';
import { PERSON_BATCH_OPTIONS, batchStaticMeshes } from '../room3d/batch';
import { assembleCharacter } from './assemble';
import { HABBO_DIR, nodeLibrary } from './assemble.fixture';
import { ATLAS_LAYOUT } from './atlas';
import { parseHex, readCell } from './paint';
import { CATEGORIES, SLOTS, type Look, type Pose, type SlimIndex } from './types';
import { validateLook } from './validate';

/**
 * The first part of every category (task T4a) and the demo characters that wear them
 * (`characters/_wip/*.json`): they validate, assemble in every pose without a missing part, keep
 * the layering rules (hiding by tag, bag on the floor when seated, tattoo on the right arm) and stay
 * inside the mesh and triangle budgets.
 */

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const WIP = path.join(ROOT, 'characters', '_wip');
const index = JSON.parse(readFileSync(path.join(HABBO_DIR, 'parts', 'index.slim.json'), 'utf8')) as SlimIndex;
const library = nodeLibrary();

function wipLook(file: string): Look {
  return JSON.parse(readFileSync(path.join(WIP, file), 'utf8')) as Look;
}

function meshNames(root: Object3D, rig?: string): string[] {
  const out: string[] = [];
  const start = rig ? (root.getObjectByName(rig) ?? root) : root;
  start.traverse((object) => {
    if ((object as Mesh).isMesh) out.push(object.name);
  });
  return out;
}

function boundsOf(root: Object3D, meshName: string): Box3 {
  const box = new Box3();
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if ((object as Mesh).isMesh && object.name === meshName) box.expandByObject(object);
  });
  return box;
}

const WORN = ['hair', 'beard', 'moustache', 'hat', 'headband', 'eyewear', 'ear-l', 'nose', 'brow-piercing', 'lip-piercing', 'neck-a', 'neck-b', 'top', 'outer', 'bottom', 'shoes', 'wrist-l', 'wrist-r', 'back', 'waist', 'chest'];

describe('the part library', () => {
  it('has at least one part for every category', () => {
    const present = new Set(Object.values(index.parts).map((part) => part.category));
    for (const category of CATEGORIES) {
      expect(present.has(category), `category ${category}`).toBe(true);
    }
  });

  it('has a part for every slot', () => {
    const slots = new Set(Object.values(index.parts).flatMap((part) => [...part.slots, ...(part.occupies ?? [])]));
    for (const slot of SLOTS) {
      expect(slots.has(slot), `slot ${slot}`).toBe(true);
    }
  });
});

describe('characters/_wip', () => {
  const files = readdirSync(WIP).filter((name) => name.endsWith('.json'));

  it('keeps the demo files', () => {
    expect(files).toContain('demo.json');
  });

  it('demo.json wears something in every slot but ear-r (the stud pair takes it) and a tattoo', () => {
    const look = wipLook('demo.json');
    expect(Object.keys(look.wear).sort()).toEqual([...WORN].sort());
    expect(look.tattoos?.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${file} validates as a repo file`, () => {
      const result = validateLook(wipLook(file), index, { source: 'repo' });
      expect(result.ok, JSON.stringify(result.ok ? [] : result.errors)).toBe(true);
    });

    for (const pose of ['seated', 'stand'] as Pose[]) {
      it(`${file} assembles ${pose} with nothing missing, at most 12 meshes after batching`, async () => {
        const person = await assembleCharacter(wipLook(file), pose, library);
        expect(person.missing).toEqual([]);
        expect(person.tris).toBeLessThanOrEqual(3600);
        batchStaticMeshes(person.root, PERSON_BATCH_OPTIONS);
        expect(meshNames(person.root).length).toBeLessThanOrEqual(12);
        person.dispose();
      });
    }
  }
});

describe('layering', () => {
  const base = (wear: Look['wear']): Look => {
    const look = wipLook('demo.json');
    return { ...look, wear: { top: look.wear.top, bottom: look.wear.bottom, shoes: look.wear.shoes, ...wear } };
  };

  it('a cap sits over the hair: the crown, the shell and the fringe all stay (round 1212)', async () => {
    const hair = wipLook('demo.json').wear.hair;
    const capped = await assembleCharacter(base({ hair, hat: wipLook('demo.json').wear.hat }), 'seated', library);
    const hatNames = meshNames(capped.root, 'head');
    expect(hatNames).toContain('short-messy:hair-crown');
    expect(hatNames).toContain('short-messy:hair-fringe');
    expect(hatNames).toContain('short-messy');
    expect(hatNames).toContain('cap-baseball');
    capped.dispose();
  });

  it('a bandana hides the crown and the fringe of the hair but not the shell', async () => {
    const hair = wipLook('demo.json').wear.hair;
    const tied = await assembleCharacter(base({ hair, headband: { id: 'bandana-tied' } }), 'seated', library);
    const names = meshNames(tied.root, 'head');
    expect(names).not.toContain('short-messy:hair-crown');
    expect(names).not.toContain('short-messy:hair-fringe');
    expect(names).toContain('short-messy');
    expect(names).toContain('bandana-tied');
    tied.dispose();
  });

  it('a scarf hides the chin pad of the beard, a beard alone keeps it', async () => {
    const demo = wipLook('demo.json');
    const wear = { hair: demo.wear.hair, beard: { ...demo.wear.beard!, options: { length: 'long' } } };
    const alone = await assembleCharacter(base(wear), 'stand', library);
    const wrapped = await assembleCharacter(base({ ...wear, 'neck-a': demo.wear['neck-a'] }), 'stand', library);
    expect(meshNames(alone.root, 'head')).toContain('beard-trim:beard-chin');
    expect(meshNames(wrapped.root, 'head')).not.toContain('beard-trim:beard-chin');
    expect(meshNames(wrapped.root, 'torso')).toContain('scarf-wrap');
    alone.dispose();
    wrapped.dispose();
  });

  it('the beard length option picks a baked variant: a long beard hangs lower than a short one', async () => {
    const demo = wipLook('demo.json');
    const chin = async (length: string): Promise<number> => {
      const person = await assembleCharacter(
        base({ beard: { ...demo.wear.beard!, options: { length } } }),
        'seated',
        library
      );
      const y = boundsOf(person.root, 'beard-trim:beard-chin').min.y;
      person.dispose();
      return y;
    };
    expect(await chin('long')).toBeLessThan(await chin('short'));
  });

  it('a jacket sleeve is outside the sleeve of the tee, and its shell outside the tee block', async () => {
    const demo = wipLook('demo.json');
    const person = await assembleCharacter(base({ outer: demo.wear.outer }), 'seated', library);
    const jacket = boundsOf(person.root, 'jacket-open');
    const tee = boundsOf(person.root, 'tee-crew');
    expect(jacket.min.x).toBeLessThan(tee.min.x);
    expect(jacket.max.x).toBeGreaterThan(tee.max.x);
    person.dispose();
  });

  it('a backpack lies on the floor beside the chair when seated and rides on the back when standing', async () => {
    const demo = wipLook('demo.json');
    const seated = await assembleCharacter(base({ back: demo.wear.back }), 'seated', library);
    const standing = await assembleCharacter(base({ back: demo.wear.back }), 'stand', library);
    const onFloor = boundsOf(seated.root, 'backpack');
    const onBack = boundsOf(standing.root, 'backpack');
    // seated: the bottom of the bag is at the floor, 0.48 m under the cushion, beside the legs
    expect(onFloor.min.y).toBeCloseTo(-0.48, 2);
    expect(Math.abs(onFloor.max.x)).toBeGreaterThan(0.2);
    // standing: the bag reaches well behind the person (the person faces +z), the straps cross the chest
    expect(onBack.min.z).toBeLessThan(-0.2);
    expect(onBack.max.z).toBeGreaterThan(0.1);
    expect(onBack.min.y).toBeGreaterThan(0.4);
    seated.dispose();
    standing.dispose();
  });

  it('a tattoo is painted into its side cell and shows on that arm only, seated and standing', async () => {
    const demo = wipLook('demo.json');
    for (const pose of ['seated', 'stand'] as Pose[]) {
      const left = await assembleCharacter({ ...base({ top: demo.wear.top }), tattoos: [{ id: 'forearm-bands', side: 'left', color: '#2d4a6b' }] }, pose, library);
      expect(meshNames(left.root, 'arm-l')).toContain('forearm-bands');
      expect(meshNames(left.root, 'arm-r')).not.toContain('forearm-bands');
      const skin = parseHex(demo.body.skin);
      const cell = readCell(left.atlas, ATLAS_LAYOUT.extras['tattoo-l']);
      const ink = parseHex('#2d4a6b');
      const flat = cell.flat();
      expect(flat.some((texel) => texel[0] === ink[0] && texel[1] === ink[1] && texel[2] === ink[2])).toBe(true);
      expect(flat.some((texel) => texel[0] === skin[0] && texel[1] === skin[1] && texel[2] === skin[2])).toBe(true);
      left.dispose();
    }
  });
});
