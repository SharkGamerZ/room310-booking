import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Box3, Mesh, type Material, type Object3D } from 'three';
import { applyThemeMaterials } from '../room3d/materials';
import { PERSON_BATCH_OPTIONS, batchStaticMeshes } from '../room3d/batch';
import { assembleCharacter, assemblyKey, parseContainerName, poseSuffixes, rigPlacements, selectContainers } from './assemble';
import { demoLook, nodeLibrary } from './assemble.fixture';
import { ATLAS_HEIGHT, ATLAS_WIDTH } from './atlas';
import { bodyFrame } from './body';
import { MAX_ROSTER_TRIS, REFERENCE_HEIGHT, type Body, type Look } from './types';

function names(root: Object3D): string[] {
  return root.children.map((child) => child.name);
}

function meshMaterials(root: Object3D): string[] {
  const out = new Set<string>();
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh) {
      out.add((mesh.material as Material).name);
    }
  });
  return [...out].sort();
}

function meshCount(root: Object3D): number {
  let count = 0;
  root.traverse((object) => {
    if ((object as Mesh).isMesh) count += 1;
  });
  return count;
}

describe('assemblyKey', () => {
  it('changes with the look and the pose, not with the display name', () => {
    const look = demoLook();
    expect(assemblyKey(look, 'seated')).toBe(assemblyKey({ ...look, name: 'Someone else' }, 'seated'));
    expect(assemblyKey(look, 'seated')).not.toBe(assemblyKey(look, 'stand'));
    expect(assemblyKey(look, 'seated')).not.toBe(
      assemblyKey({ ...look, body: { ...look.body, skin: '#9a5f45' } }, 'seated')
    );
  });
});

describe('parseContainerName', () => {
  it('reads rig, pose, options and tags', () => {
    expect(parseContainerName('torso')).toEqual({ rig: 'torso', pose: null, options: {}, tag: null });
    expect(parseContainerName('arm-l@desk')).toMatchObject({ rig: 'arm-l', pose: 'desk' });
    expect(parseContainerName('head#length=short,side=left')).toMatchObject({
      rig: 'head',
      options: { length: 'short', side: 'left' }
    });
    expect(parseContainerName('head:hair-crown')).toMatchObject({ rig: 'head', tag: 'hair-crown' });
  });

  it('rejects anything that is not a rig node', () => {
    expect(parseContainerName('tag:hair-crown')).toBeNull();
    expect(parseContainerName('tail')).toBeNull();
    expect(parseContainerName('arm-x@desk')).toBeNull();
  });
});

describe('poseSuffixes', () => {
  it('maps a pose to the node suffix', () => {
    expect(poseSuffixes('seated', 'arm-l')).toEqual(['desk']);
    expect(poseSuffixes('seated', 'legs')).toEqual(['seated']);
    expect(poseSuffixes('stand', 'arm-r')).toEqual(['hang']);
    expect(poseSuffixes('mug', 'arm-r')).toEqual(['mug', 'hang']);
    expect(poseSuffixes('mug', 'arm-l')).toEqual(['mug', 'hang']);
    expect(poseSuffixes('point', 'arm-l')).toEqual(['hang']);
    expect(poseSuffixes('point', 'legs')).toEqual(['stand']);
  });
});

describe('rigPlacements', () => {
  it('puts the pivots where the legacy people have them (reference body)', () => {
    const seated = rigPlacements({ height: REFERENCE_HEIGHT, build: 'average', legs: 'average', head: 'standard' }, true);
    const frame = bodyFrame({ height: REFERENCE_HEIGHT, build: 'average', legs: 'average', head: 'standard' }, true);
    expect(seated.head.position[1]).toBeCloseTo((frame.h0 - frame.t0) / 100, 6);
    expect(seated['arm-l'].position[0]).toBeCloseTo(frame.armX / 100, 6);
    expect(seated['arm-r'].position[0]).toBeCloseTo(-frame.armX / 100, 6);
    expect(seated['arm-l'].position[1]).toBeCloseTo((frame.shoulderZ - frame.t0) / 100, 6);
    expect(seated.torso.position).toEqual([0, 0, 0]);
    expect(seated.torso.scale).toEqual([1, 1, 1]);
    expect(seated.head.scale).toEqual([1, 1, 1]);
  });

  it('lifts the torso by the leg length when standing', () => {
    const body = { height: REFERENCE_HEIGHT, build: 'average', legs: 'average', head: 'standard' } as const;
    const stand = rigPlacements(body, false);
    const frame = bodyFrame(body, false);
    expect(stand.torso.position[1]).toBeCloseTo(frame.legl / 100, 6);
    expect(stand.head.position[1]).toBeCloseTo(frame.h0 / 100, 6);
    expect(stand['arm-l'].position[1]).toBeCloseTo(frame.shoulderZ / 100, 6);
  });

  it('scales a tall person up and a short one down', () => {
    const tall = rigPlacements({ height: 1.98, build: 'average', legs: 'average', head: 'standard' }, false);
    const short = rigPlacements({ height: 1.5, build: 'curvy', legs: 'average', head: 'soft' }, false);
    expect(tall.head.scale[0]).toBeGreaterThan(1);
    expect(tall.torso.scale[1]).toBeGreaterThan(1);
    expect(short.head.scale[0]).toBeLessThan(1);
    expect(short.torso.scale[2]).toBeGreaterThan(short.torso.scale[0] - 0.2);
  });
});

/** The 12 legacy people's bodies (scripts/characters/lib/body.py LEGACY_BODIES). */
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

describe('rigPlacements against the legacy glbs', () => {
  const golden = JSON.parse(readFileSync(new URL('../../../docs/characters/baseline/golden.json', import.meta.url), 'utf8')) as {
    files: Record<string, { nodes: { path: string; translation?: number[] }[] }>;
  };

  for (const [key, body] of Object.entries(LEGACY_BODIES)) {
    it(`puts ${key}'s head and arm pivots where the seated glb has them`, () => {
      const nodes = golden.files[`people/${key}.glb`].nodes;
      const at = (name: string) => nodes.find((node) => node.path === `person-${key}/${name}`)?.translation;
      const placed = rigPlacements(body, true);
      for (const name of ['head', 'arm-l', 'arm-r'] as const) {
        const legacy = at(name);
        expect(legacy, `${key} ${name}`).toBeDefined();
        legacy!.forEach((value, axis) => expect(placed[name].position[axis]).toBeCloseTo(value, 3));
      }
    });
  }
});

describe('assembleCharacter with the demo parts', () => {
  it('builds the rig nodes of a seated person', async () => {
    const library = nodeLibrary();
    const person = await assembleCharacter(demoLook(), 'seated', library);
    expect(person.scene.children).toHaveLength(1);
    expect(person.root.name).toBe('person-demo');
    expect(names(person.root)).toEqual(['torso', 'head', 'arm-l', 'arm-r', 'legs']);
    expect(person.missing).toEqual([]);
    const head = person.root.getObjectByName('head');
    const legs = person.root.getObjectByName('legs');
    expect(head && meshCount(head)).toBeGreaterThanOrEqual(3);
    expect(legs && meshCount(legs)).toBeGreaterThanOrEqual(1);
    person.dispose();
  });

  it('names materials by family so the pixel pass reads them', async () => {
    const person = await assembleCharacter(demoLook(), 'seated', nodeLibrary());
    const materials = meshMaterials(person.root);
    expect(materials).toContain('hair-3a2a23');
    expect(materials).toContain('habbo-skin-e8b592');
    expect(materials).toContain('cloth-top-8e8f91');
    expect(materials).toContain('cloth-shoes-e3e3db');
    expect(materials).toContain('detail-atlas-demo');
    // the derived dark tone of the tee is a real colour, not the channel colour
    expect(materials.filter((name) => name.startsWith('cloth-top-'))).toHaveLength(2);
    expect(materials.some((name) => name.startsWith('ch:'))).toBe(false);
    person.dispose();
  });

  it('keeps the skin channel equal to body.skin on every part', async () => {
    const look = demoLook({
      body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: '#9a5f45' }
    });
    const person = await assembleCharacter(look, 'seated', nodeLibrary());
    const materials = meshMaterials(person.root);
    expect(materials).toContain('habbo-skin-9a5f45');
    expect(materials.filter((name) => name.startsWith('habbo-skin-'))).toHaveLength(1);
    person.dispose();
  });

  it('paints a 128 x 384 atlas and shares one atlas material', async () => {
    const person = await assembleCharacter(demoLook(), 'seated', nodeLibrary());
    expect(person.atlas.width).toBe(ATLAS_WIDTH);
    expect(person.atlas.height).toBe(ATLAS_HEIGHT);
    expect(person.atlas.data.length).toBe(ATLAS_WIDTH * ATLAS_HEIGHT * 4);
    const atlasMaterials = new Set<Material>();
    person.root.traverse((object) => {
      const mesh = object as Mesh;
      if (mesh.isMesh && (mesh.material as Material).name === 'detail-atlas-demo') {
        atlasMaterials.add(mesh.material as Material);
      }
    });
    expect(atlasMaterials.size).toBe(1);
    expect((person.texture.image as { width: number }).width).toBe(ATLAS_WIDTH);
    person.dispose();
  });

  it('stays inside the tri budget and counts what it built', async () => {
    const person = await assembleCharacter(demoLook(), 'seated', nodeLibrary());
    expect(person.tris).toBeGreaterThan(1000);
    expect(person.tris).toBeLessThan(MAX_ROSTER_TRIS);
    person.dispose();
  });

  it('uses the standing nodes standing and lifts the torso', async () => {
    const library = nodeLibrary();
    const seated = await assembleCharacter(demoLook(), 'seated', library);
    const stand = await assembleCharacter(demoLook(), 'stand', library);
    expect(stand.root.getObjectByName('torso')?.position.y).toBeGreaterThan(0.3);
    expect(seated.root.getObjectByName('torso')?.position.y).toBe(0);
    expect(stand.root.getObjectByName('head')?.position.y).toBeGreaterThan(
      seated.root.getObjectByName('head')!.position.y
    );
    // the standing arm is a different mesh from the desk arm
    const seatedArm = seated.root.getObjectByName('arm-l');
    const standArm = stand.root.getObjectByName('arm-l');
    expect(seatedArm && meshCount(seatedArm)).toBeGreaterThan(0);
    expect(standArm && meshCount(standArm)).toBeGreaterThan(0);
    expect(stand.tris).not.toBe(seated.tris);
    seated.dispose();
    stand.dispose();
  });

  it('mug and point fall back to the hanging arm when the part has no variant', async () => {
    const library = nodeLibrary();
    const stand = await assembleCharacter(demoLook(), 'stand', library);
    const mug = await assembleCharacter(demoLook(), 'mug', library);
    expect(mug.tris).toBe(stand.tris);
    stand.dispose();
    mug.dispose();
  });

  it('skips unknown parts, lists them and still renders', async () => {
    const look = demoLook({
      wear: {
        hair: { id: 'no-such-hair' },
        top: { id: 'tee-crew' },
        shoes: { id: 'sneakers-low' }
      }
    });
    const person = await assembleCharacter(look, 'seated', nodeLibrary());
    expect(person.missing).toEqual(['no-such-hair']);
    expect(meshCount(person.root)).toBeGreaterThan(3);
    person.dispose();
  });

  it('falls back to the standard head for an unknown head shape', async () => {
    const look = demoLook({
      body: { height: 1.75, build: 'average', legs: 'average', head: 'square', skin: '#e8b592' }
    });
    const person = await assembleCharacter(look, 'seated', nodeLibrary());
    expect(person.missing).toEqual([]);
    expect(meshCount(person.root.getObjectByName('head')!)).toBeGreaterThanOrEqual(2);
    person.dispose();
  });

  it('scales the head with the height', async () => {
    const tall = demoLook({
      body: { height: 1.98, build: 'average', legs: 'average', head: 'standard', skin: '#e8b592' }
    });
    const person = await assembleCharacter(tall, 'seated', nodeLibrary());
    expect(person.root.getObjectByName('head')!.scale.x).toBeGreaterThan(1.03);
    person.dispose();
  });

  it('hides the hair crown while a hat that hides it is worn', async () => {
    const library = nodeLibrary();
    const index = await library.ready();
    const hat = {
      id: 'test-cap',
      name: 'Test cap',
      category: 'hat' as const,
      slots: ['hat' as const],
      hides: ['hair-crown'],
      channels: {},
      tris: { seated: 0, stand: 0 }
    };
    const withHat = nodeLibrary({
      index: { ...index, parts: { ...index.parts, 'test-cap': hat } }
    });
    const bare = await assembleCharacter(demoLook(), 'seated', library);
    const capped = await assembleCharacter(
      demoLook({ wear: { ...demoLook().wear, hat: { id: 'test-cap' } } as Look['wear'] }),
      'seated',
      withHat
    );
    // the cap part has no glb (a warning only); the crown of the hair is gone
    expect(capped.tris).toBeLessThan(bare.tris);
    expect(capped.missing).toContain('test-cap');
    bare.dispose();
    capped.dispose();
  });

  it('selects pose variants over plain nodes', async () => {
    const library = nodeLibrary();
    await library.ready();
    const seatedTee = (await library.loadPart('tee-crew', 'seated'))!;
    const standTee = (await library.loadPart('tee-crew', 'stand'))!;
    const seatedArms = selectContainers([seatedTee, standTee], 'arm-l', 'seated', {});
    const standArms = selectContainers([seatedTee, standTee], 'arm-l', 'stand', {});
    expect(seatedArms.map((c) => c.node.name)).toEqual(['arm-l@desk']);
    expect(standArms.map((c) => c.node.name)).toEqual(['arm-l@hang']);
    expect(selectContainers([seatedTee], 'torso', 'stand', {}).map((c) => c.node.name)).toEqual(['torso']);
  });
});

describe('batching an assembled person', () => {
  it('leaves at most 12 meshes after the habbo materials and batching', async () => {
    const person = await assembleCharacter(demoLook(), 'seated', nodeLibrary());
    applyThemeMaterials(person.scene, 'habbo');
    batchStaticMeshes(person.root, PERSON_BATCH_OPTIONS);
    expect(meshCount(person.root)).toBeLessThanOrEqual(12);
    // the atlas meshes stay untouched, flat ones merge
    expect(meshCount(person.root)).toBeLessThan(10);
    person.dispose();
  });

  it('gives every mesh the pixel-pass flags after applyThemeMaterials', async () => {
    const person = await assembleCharacter(demoLook(), 'seated', nodeLibrary());
    applyThemeMaterials(person.scene, 'habbo');
    let hair = 0;
    let face = 0;
    person.root.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const attributes = mesh.geometry.attributes;
      expect(attributes.aPerson).toBeDefined();
      if (attributes.aHair?.getX(0) === 1) hair += 1;
      if (attributes.aFace?.getX(0) === 1) face += 1;
    });
    expect(hair).toBeGreaterThan(0);
    expect(face).toBeGreaterThan(0);
    person.dispose();
  });

  describe('baked fit (option fit=chiara)', () => {
    const chiara = (): Look =>
      JSON.parse(readFileSync(new URL('../../../characters/room310/chiara.json', import.meta.url), 'utf8')) as Look;

    /** Bounds of the tee meshes that sit on her torso node, in metres. */
    function teeBounds(root: Object3D): Box3 {
      root.updateMatrixWorld(true);
      const box = new Box3();
      root.traverse((object) => {
        const mesh = object as Mesh;
        if (mesh.isMesh && (mesh.material as Material).name.startsWith('cloth-top-') && /torso/.test(object.parent?.name ?? '')) {
          box.expandByObject(mesh);
        }
      });
      return box;
    }

    it('assembles her without missing parts and with the torso at its baked size in both poses', async () => {
      const library = nodeLibrary();
      const seated = await assembleCharacter(chiara(), 'seated', library);
      const stand = await assembleCharacter(chiara(), 'stand', library);
      expect(seated.missing).toEqual([]);
      expect(stand.missing).toEqual([]);
      // the stance only changes the torso height: the width is the same in both poses
      const [a, b] = [teeBounds(seated.root), teeBounds(stand.root)];
      expect(a.max.x - a.min.x).toBeCloseTo(b.max.x - b.min.x, 3);
      seated.dispose();
      stand.dispose();
    });

    it('picks the torso variant of the stance from the pose', async () => {
      const library = nodeLibrary();
      const seated = await assembleCharacter(chiara(), 'seated', library);
      const stand = await assembleCharacter(chiara(), 'stand', library);
      const [a, b] = [teeBounds(seated.root), teeBounds(stand.root)];
      // her torso is 35 cm tall seated and 27.9 cm standing, and the tee follows
      expect(a.max.y - a.min.y).toBeGreaterThan(b.max.y - b.min.y + 0.03);
      seated.dispose();
      stand.dispose();
    });
  });

  describe('baked head and mug arm of the migrated people (M12)', () => {
    const look = (slug: string): Look =>
      JSON.parse(readFileSync(new URL(`../../../characters/room310/${slug}.json`, import.meta.url), 'utf8')) as Look;

    /** Widest x (cm) of the skin meshes of the head node: the ears. */
    function earReach(root: Object3D): number {
      root.updateMatrixWorld(true);
      let reach = 0;
      root.traverse((object) => {
        const mesh = object as Mesh;
        if (mesh.isMesh && object.parent?.name === 'head' && object.name === 'standard') {
          reach = Math.max(reach, new Box3().setFromObject(mesh).max.x * 100);
        }
      });
      return reach;
    }

    it('wears the head baked for De Sensi (named after the character), the scaled one for everybody else', async () => {
      const library = nodeLibrary();
      const desensi = await assembleCharacter(look('desensi'), 'stand', library);
      const guest = await assembleCharacter({ ...look('desensi'), id: 'somebody-else' }, 'stand', library);
      // the legacy glb has its ears at 24.411 cm, a scaled copy of the reference head at 24.517
      expect(earReach(desensi.root)).toBeCloseTo(24.411, 2);
      expect(earReach(guest.root)).toBeGreaterThan(24.5);
      desensi.dispose();
      guest.dispose();
    });

    it('builds the left arm of the mug pose as the swept tube, not as the hanging arm', async () => {
      const library = nodeLibrary();
      const trianglesOfLeftArm = async (pose: 'stand' | 'mug'): Promise<number> => {
        const person = await assembleCharacter(look('lorenzo'), pose, library);
        let tris = 0;
        person.root.traverse((object) => {
          const mesh = object as Mesh;
          if (mesh.isMesh && object.parent?.name === 'arm-l') {
            tris += mesh.geometry.getAttribute('position').count / 3;
          }
        });
        person.dispose();
        return tris;
      };
      expect(await trianglesOfLeftArm('mug')).not.toBe(await trianglesOfLeftArm('stand'));
    });
  });
});

describe('veil tones: shaved and stubble shading follows the hair colour', () => {
  const withBeard = (main: string, skin = '#e8b592'): Look => {
    const base = demoLook();
    const wear = { ...base.wear, beard: { id: 'stubble', colors: { main } } };
    delete wear.moustache;
    return demoLook({ body: { ...base.body, skin }, wear });
  };

  it('tints the stubble shadow with the beard colour over the skin, in the skin family', async () => {
    const dark = await assembleCharacter(withBeard('#3a2a23'), 'seated', nodeLibrary());
    const blond = await assembleCharacter(withBeard('#d8b56a'), 'seated', nodeLibrary());
    const skinOf = (names: string[]) => names.filter((name) => name.startsWith('habbo-skin-') && name !== 'habbo-skin-e8b592');
    // veilTone('#3a2a23', '#e8b592', 'v1') and the blond one are different shades of that skin
    expect(skinOf(meshMaterials(dark.root))).toEqual(['habbo-skin-a27d66']);
    const blondShade = skinOf(meshMaterials(blond.root));
    expect(blondShade).toHaveLength(1);
    expect(blondShade[0]).not.toBe('habbo-skin-a27d66');
    dark.dispose();
    blond.dispose();
  });

  it('follows the wearer\'s skin too', async () => {
    const light = await assembleCharacter(withBeard('#3a2a23'), 'seated', nodeLibrary());
    const brown = await assembleCharacter(withBeard('#3a2a23', '#9a5f45'), 'seated', nodeLibrary());
    expect(meshMaterials(light.root)).not.toEqual(meshMaterials(brown.root));
    expect(meshMaterials(brown.root).some((name) => name.startsWith('habbo-skin-') && name !== 'habbo-skin-9a5f45')).toBe(true);
    light.dispose();
    brown.dispose();
  });
});
