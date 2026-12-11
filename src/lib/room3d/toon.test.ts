import {
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MeshToonMaterial
} from 'three';
import { describe, expect, it } from 'vitest';
import { applyThemeMaterials } from './materials';
import {
  KEY_DIRECTION,
  TOON_RAMP,
  createDioramaLights,
  isFaceMaterial,
  isUnlitToyMaterial,
  restoreMaterialHooks,
  toToonMaterial,
  toonRamp
} from './toon';

function standard(name: string, colour = 0x886644): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ color: colour, vertexColors: true });
  material.name = name;
  return material;
}

describe('toon ramp', () => {
  it('rises in small steps and never goes black', () => {
    for (let i = 1; i < TOON_RAMP.length; i += 1) {
      expect(TOON_RAMP[i]).toBeGreaterThan(TOON_RAMP[i - 1]);
      expect(TOON_RAMP[i] - TOON_RAMP[i - 1]).toBeLessThan(0.1);
    }
    expect(TOON_RAMP[0]).toBeGreaterThan(0.4);
    expect(TOON_RAMP[TOON_RAMP.length - 1]).toBe(1);
  });

  it('is one shared texture', () => {
    expect(toonRamp()).toBe(toonRamp());
    expect(toonRamp().image.width).toBe(TOON_RAMP.length);
  });
});

describe('unlit parts', () => {
  it('knows the face parts, screens and LEDs', () => {
    for (const name of ['toy-eye', 'toy-eye-iris', 'toy-eye-shine', 'toy-mouth', 'toy-blush', 'toy-brow']) {
      expect(isFaceMaterial(name)).toBe(true);
      expect(isUnlitToyMaterial(name)).toBe(true);
    }
    expect(isUnlitToyMaterial('detail-koi')).toBe(true);
    expect(isUnlitToyMaterial('habbo-r-screen')).toBe(true);
    expect(isUnlitToyMaterial('habbo-r-rgb-g')).toBe(true);
    expect(isUnlitToyMaterial('habbo-skin')).toBe(false);
    expect(isUnlitToyMaterial('hair-h-lor')).toBe(false);
    expect(isUnlitToyMaterial(undefined)).toBe(false);
  });
});

describe('toToonMaterial', () => {
  it('builds a toon material with the ramp, rim hook and vertex colours', () => {
    const toon = toToonMaterial(standard('habbo-skin')) as MeshToonMaterial;
    expect(toon).toBeInstanceOf(MeshToonMaterial);
    expect(toon.gradientMap).toBe(toonRamp());
    expect(toon.vertexColors).toBe(true);
    expect(typeof toon.onBeforeCompile).toBe('function');
    expect(toon.userData.toonRim).toBe(true);
    expect(toon.name).toBe('habbo-skin');
  });

  it('draws the face parts unlit in their own colour', () => {
    const eye = toToonMaterial(standard('toy-eye', 0x1c120f));
    expect(eye).toBeInstanceOf(MeshBasicMaterial);
    expect((eye as MeshBasicMaterial).color.getHex()).toBe(new Color(0x1c120f).getHex());
  });

  it('gets the rim back after a clone', () => {
    const toon = toToonMaterial(standard('habbo-skin')) as MeshToonMaterial;
    const copy = toon.clone();
    restoreMaterialHooks(copy);
    expect(copy.userData.toonRim).toBe(true);
    expect(typeof copy.onBeforeCompile).toBe('function');
  });

  it('patches the fragment shader once with the rim term', () => {
    const toon = toToonMaterial(standard('habbo-skin')) as MeshToonMaterial;
    const shader = { fragmentShader: 'void main() {\n#include <opaque_fragment>\n}' };
    toon.onBeforeCompile(shader as never, null as never);
    expect(shader.fragmentShader).toContain('rimBand');
    expect(shader.fragmentShader.match(/#include <opaque_fragment>/g)).toHaveLength(1);
  });
});

describe('applyThemeMaterials for the diorama', () => {
  function person(): Group {
    const root = new Group();
    const head = new Group();
    head.name = 'head';
    root.add(head);
    head.add(new Mesh(new BufferGeometry(), [standard('habbo-skin'), standard('toy-eye')]));
    return root;
  }

  it('lights a person (head node) with toon materials', () => {
    const root = person();
    applyThemeMaterials(root, 'diorama');
    const mesh = root.getObjectByName('head')!.children[0] as Mesh;
    const [skin, eye] = mesh.material as unknown as [MeshToonMaterial, MeshBasicMaterial];
    expect(skin).toBeInstanceOf(MeshToonMaterial);
    expect(eye).toBeInstanceOf(MeshBasicMaterial);
  });

  it('keeps the room unlit with white vertex-colour materials', () => {
    const root = new Group();
    root.add(new Mesh(new BufferGeometry(), standard('baked')));
    applyThemeMaterials(root, 'diorama');
    const material = (root.children[0] as Mesh).material as MeshBasicMaterial;
    expect(material).toBeInstanceOf(MeshBasicMaterial);
    expect(material.vertexColors).toBe(true);
    expect(material.color.getHex()).toBe(0xffffff);
  });

  it('boosts the glow material above one for the bloom pass', () => {
    const root = new Group();
    root.add(new Mesh(new BufferGeometry(), standard('glow')));
    applyThemeMaterials(root, 'diorama');
    const material = (root.children[0] as Mesh).material as MeshBasicMaterial;
    expect(material.color.r).toBeGreaterThan(1);
    expect(material.userData.glow).toBe(true);
  });

  it('lights a prop when asked', () => {
    const root = new Group();
    root.add(new Mesh(new BufferGeometry(), [standard('habbo-r-laptop-g'), standard('detail-koi')]));
    applyThemeMaterials(root, 'diorama', { lit: true });
    const [body, koi] = (root.children[0] as Mesh).material as unknown as [MeshToonMaterial, MeshBasicMaterial];
    expect(body).toBeInstanceOf(MeshToonMaterial);
    expect(koi).toBeInstanceOf(MeshBasicMaterial);
  });
});

describe('light rig', () => {
  it('adds a key, a fill and a hemisphere light', () => {
    const group = new Group();
    const lights = createDioramaLights(group);
    expect(group.children).toHaveLength(3);
    expect(lights.key.intensity).toBeGreaterThan(lights.fill.intensity);
    expect(KEY_DIRECTION.y).toBeGreaterThan(0.8);
    expect(lights.key.position.normalize().distanceTo(KEY_DIRECTION)).toBeLessThan(1e-6);
  });
});
