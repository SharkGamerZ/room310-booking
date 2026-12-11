import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  SRGBColorSpace,
  Texture
} from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyThemeMaterials,
  isFrameMaterial,
  isHairMaterial,
  isSkinMaterial,
  markHairGeometry
} from './materials';

function mesh(name: string, x: number): Mesh {
  const material = new MeshBasicMaterial({ color: 0x884422 });
  material.name = name;
  const item = new Mesh(new BoxGeometry(1, 1, 1), material);
  item.position.x = x;
  return item;
}

describe('hair material flag', () => {
  it('reads the exporter prefix', () => {
    expect(isHairMaterial('hair-h-lor')).toBe(true);
    expect(isHairMaterial('hair-h-lor-d')).toBe(true);
    expect(isHairMaterial('habbo-h-lor')).toBe(false);
    expect(isHairMaterial('chair')).toBe(false);
    expect(isHairMaterial(undefined)).toBe(false);
  });

  it('marks only the hair geometry with aHair = 1', () => {
    const root = new Group();
    const hair = mesh('hair-h-mat', 0);
    const skin = mesh('habbo-skin', 2);
    root.add(hair, skin);

    applyThemeMaterials(root, 'habbo');

    const hairFlag = hair.geometry.getAttribute('aHair');
    const skinFlag = skin.geometry.getAttribute('aHair');
    expect(hairFlag).toBeDefined();
    expect(skinFlag).toBeDefined();
    expect(hairFlag.getX(0)).toBe(1);
    expect(skinFlag.getX(0)).toBe(0);
    const hairMaterial = hair.material as MeshBasicMaterial;
    expect(hairMaterial.name).toBe('hair-h-mat');
    expect(hairMaterial.userData.hair).toBe(true);
  });

  it('does not add the pixel flag for the diorama theme', () => {
    const root = new Group();
    const hair = mesh('hair-h-mat', 0);
    root.add(hair);
    applyThemeMaterials(root, 'diorama');
    expect(hair.geometry.getAttribute('aHair')).toBeUndefined();
  });

  it('keeps an existing flag when marking shared geometry', () => {
    const geometry = new BoxGeometry(1, 1, 1);
    markHairGeometry(geometry, true);
    markHairGeometry(geometry, true);
    expect(geometry.getAttribute('aHair').getX(0)).toBe(1);
  });
});

describe('skin material flag', () => {
  it('reads the exporter skin groups only', () => {
    expect(isSkinMaterial('habbo-skin')).toBe(true);
    expect(isSkinMaterial('habbo-skin-o')).toBe(true);
    expect(isSkinMaterial('habbo-skin-t-cheek')).toBe(true);
    expect(isSkinMaterial('habbo-skin-shine')).toBe(true);
    expect(isSkinMaterial('habbo-stubble')).toBe(false);
    expect(isSkinMaterial('skin')).toBe(false);
    expect(isSkinMaterial(undefined)).toBe(false);
  });

  it('marks skin, head and person while keeping the face detail apart', () => {
    const root = new Group();
    const head = new Group();
    head.name = 'head';
    const skin = mesh('habbo-skin', 0);
    const hair = mesh('hair-h-mat', 2);
    const face = mesh('detail-mat', 4);
    head.add(skin, hair, face);
    const torso = mesh('habbo-l-tee', 6);
    root.add(head, torso);

    applyThemeMaterials(root, 'habbo');

    expect(skin.geometry.getAttribute('aSkin').getX(0)).toBe(1);
    expect(hair.geometry.getAttribute('aSkin').getX(0)).toBe(0);
    expect(skin.geometry.getAttribute('aPerson').getX(0)).toBe(1);
    expect(torso.geometry.getAttribute('aPerson').getX(0)).toBe(1);
    expect(skin.geometry.getAttribute('aHead').getX(0)).toBe(1);
    expect(torso.geometry.getAttribute('aHead')).toBeUndefined();
    expect(face.geometry.getAttribute('aFace').getX(0)).toBe(1);
  });

  it('does not mark a furniture root as a person or a head', () => {
    const root = new Group();
    const chair = mesh('chair', 0);
    root.add(chair);
    applyThemeMaterials(root, 'habbo');
    expect(chair.geometry.getAttribute('aPerson')).toBeUndefined();
    expect(chair.geometry.getAttribute('aHead')).toBeUndefined();
    expect(chair.geometry.getAttribute('aSkin').getX(0)).toBe(0);
  });
});

describe('person texture material', () => {
  it('keeps the habbo base-colour texture nearest filtered and mipmap-free', () => {
    const texture = new Texture();
    texture.name = 'tex-matteo';
    const material = new MeshBasicMaterial({ map: texture });
    material.name = 'detail-matteo';
    const root = new Group();
    root.add(new Mesh(new BoxGeometry(1, 1, 1), material));

    applyThemeMaterials(root, 'habbo');

    const out = (root.children[0] as Mesh).material as MeshBasicMaterial;
    expect(out.map).toBe(texture);
    expect(texture.magFilter).toBe(NearestFilter);
    expect(texture.minFilter).toBe(NearestFilter);
    expect(texture.generateMipmaps).toBe(false);
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    expect(out.color.getHex()).toBe(0xffffff);
    expect(out.userData.detail).toBe(true);
  });

  it('leaves untextured habbo materials flat', () => {
    const root = new Group();
    root.add(mesh('habbo-skin', 0));
    applyThemeMaterials(root, 'habbo');
    const out = (root.children[0] as Mesh).material as MeshBasicMaterial;
    expect(out.map).toBeNull();
    expect(out.color.getHex()).toBe(0x884422);
  });
});

describe('glasses frame flag', () => {
  it('reads the exporter name of the modelled frames only', () => {
    expect(isFrameMaterial('detail-glasses')).toBe(true);
    expect(isFrameMaterial('detail-glasses-des')).toBe(true);
    expect(isFrameMaterial('detail-lorenzo')).toBe(false);
    expect(isFrameMaterial('habbo-glasses-pad')).toBe(false);
    expect(isFrameMaterial(undefined)).toBe(false);
  });

  it('marks frames with aFrame and aFeature, the face decal with aFeature only', () => {
    const root = new Group();
    const frame = mesh('detail-glasses-ciz', 0);
    const face = mesh('detail-ciz', 2);
    root.add(frame, face);
    applyThemeMaterials(root, 'habbo');
    expect(frame.geometry.getAttribute('aFrame').getX(0)).toBe(1);
    expect(frame.geometry.getAttribute('aFeature').getX(0)).toBe(1);
    expect(face.geometry.getAttribute('aFrame').getX(0)).toBe(0);
    expect(face.geometry.getAttribute('aFeature').getX(0)).toBe(1);
  });
});
