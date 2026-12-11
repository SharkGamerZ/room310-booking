/**
 * ARCHIVED by T20 (2026-12-10): replaced by the look characters/default-new.json, assembled from
 * parts like everybody else. Kept for reference only; nothing imports it.
 *
 * Fallback figure of a character added in the app (the default look until the editor can
 * give them a real one): a cartoon Silvio Berlusconi, drawn from boxes in the habbo style.
 * Dark suit, white shirt, blue tie, swept-back dark hair with a receding hairline, tanned
 * face, big white smile.
 *
 * Why boxes and not parts: the part library of the character system does not exist yet
 * (parts/index.slim.json is empty), so the look cannot be written as a look file. The list
 * of parts the character thread must add is in docs/characters/fighter-default-look.md.
 * Once those parts exist, replace this file with the look and delete it.
 *
 * Same rig names as the people glbs (`torso`, `head`, `arm-l`, `arm-r`, `legs`) and the same
 * material name conventions (`habbo-skin`, `hair-*`, `detail-*`), so the room's toon
 * materials and the pixel pass treat it like every other person. 1.75 m tall, standing, the
 * origin on the floor between the feet, front towards +z.
 */

import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from 'three';

const COLORS = {
  skin: 0xd99a6c,
  cheek: 0xe08a6a,
  hair: 0x1d1612,
  brow: 0x1d1612,
  eye: 0x1a1512,
  white: 0xf4f1ea,
  mouth: 0x6e2a22,
  suit: 0x27324a,
  suitLight: 0x3a4866,
  shirt: 0xf1eee6,
  tie: 0x2d5fa8,
  tieKnot: 0x254f8d,
  shoe: 0x14110f,
  belt: 0x0f0d0c
};

const materials = new Map<string, MeshStandardMaterial>();

function material(name: string, color: number): MeshStandardMaterial {
  const key = `${name}:${color}`;
  let cached = materials.get(key);
  if (!cached) {
    cached = new MeshStandardMaterial({ color });
    cached.name = name;
    materials.set(key, cached);
  }
  return cached;
}

function box(
  parent: Object3D,
  size: [number, number, number],
  position: [number, number, number],
  name: string,
  color: number
): Mesh {
  const geometry = new BoxGeometry(size[0], size[1], size[2]);
  // One material for the whole box: the face groups of BoxGeometry would make the material
  // flags (aPerson, aSkin, ...) of the pixel pass cover only the first face.
  geometry.clearGroups();
  const mesh = new Mesh(geometry, material(name, color));
  mesh.position.set(position[0], position[1], position[2]);
  parent.add(mesh);
  return mesh;
}

/** Legs 4 cm shorter. HEAD multiplies the room's head scale (1.3), about 1.5 m overall like the other people. */
const DROP = 0.04;
const HEAD = 1.5;
/** Habbo people are chibi: a short body under a head that is about 40 % of the height. */
const BODY = 0.72;

const SKIN = 'habbo-skin';
const HAIR = 'hair-silvio';
const DETAIL = 'detail-silvio';

/** Builds a fresh figure. The caller owns it and disposes the geometries. */
export function buildSilvio(): Group {
  const root = new Group();
  root.name = 'person-silvio';

  const body = new Group();
  body.name = 'body';
  body.scale.setScalar(BODY);
  root.add(body);

  // Legs: dark trousers, black shoes pointing forward.
  const legs = new Group();
  legs.name = 'legs';
  for (const side of [-1, 1]) {
    box(legs, [0.15, 0.74, 0.19], [side * 0.095, 0.44, 0], 'cloth-suit', COLORS.suit);
    box(legs, [0.155, 0.075, 0.27], [side * 0.095, 0.0375, 0.045], 'cloth-shoe', COLORS.shoe);
  }
  body.add(legs);

  // Torso: jacket, shirt V, tie with a knot, belt, white pocket square.
  const torso = new Group();
  torso.name = 'torso';
  torso.position.y = -DROP;
  box(torso, [0.42, 0.58, 0.23], [0, 1.11, 0], 'cloth-suit', COLORS.suit);
  box(torso, [0.43, 0.07, 0.235], [0, 0.865, 0], 'cloth-belt', COLORS.belt);
  box(torso, [0.12, 0.42, 0.012], [0, 1.15, 0.118], 'cloth-shirt', COLORS.shirt);
  // Lapels: two darker slats that frame the shirt.
  for (const side of [-1, 1]) {
    box(torso, [0.1, 0.42, 0.014], [side * 0.11, 1.12, 0.12], 'cloth-suit-light', COLORS.suitLight);
  }
  box(torso, [0.05, 0.05, 0.018], [0, 1.31, 0.126], 'cloth-tie-knot', COLORS.tieKnot);
  box(torso, [0.04, 0.34, 0.016], [0, 1.12, 0.127], 'cloth-tie', COLORS.tie);
  box(torso, [0.065, 0.025, 0.016], [0.14, 1.2, 0.126], 'cloth-shirt', COLORS.white);
  box(torso, [0.47, 0.045, 0.25], [0, 1.4, 0], 'cloth-suit', COLORS.suit);
  body.add(torso);

  // Arms: pivot at the shoulder, jacket sleeves and bare hands.
  for (const side of [-1, 1]) {
    const arm = new Group();
    arm.name = side === -1 ? 'arm-l' : 'arm-r';
    arm.position.set(side * 0.265, 1.37 - DROP, 0);
    box(arm, [0.105, 0.56, 0.13], [0, -0.28, 0], 'cloth-suit', COLORS.suit);
    box(arm, [0.108, 0.025, 0.134], [0, -0.545, 0], 'cloth-shirt', COLORS.shirt);
    box(arm, [0.09, 0.1, 0.1], [0, -0.62, 0], SKIN, COLORS.skin);
    body.add(arm);
  }

  // Head: pivot at the neck.
  const head = new Group();
  head.name = 'head';
  head.position.set(0, (1.4 - DROP) * BODY, 0);
  head.scale.setScalar(HEAD);
  box(head, [0.085, 0.07, 0.085], [0, 0.035, 0], SKIN, COLORS.skin);
  box(head, [0.235, 0.255, 0.225], [0, 0.18, 0.005], SKIN, COLORS.skin);
  for (const side of [-1, 1]) {
    box(head, [0.025, 0.06, 0.04], [side * 0.13, 0.17, 0], SKIN, COLORS.skin);
    // Cheeks flush with a big smile.
    box(head, [0.04, 0.03, 0.01], [side * 0.078, 0.13, 0.118], SKIN, COLORS.cheek);
    // Eyes and brows.
    box(head, [0.032, 0.026, 0.01], [side * 0.05, 0.205, 0.118], DETAIL, COLORS.eye);
    box(head, [0.056, 0.014, 0.012], [side * 0.052, 0.238, 0.118], DETAIL, COLORS.brow);
  }
  // Big smile: dark mouth line, white teeth, lower lip.
  box(head, [0.125, 0.04, 0.01], [0, 0.112, 0.118], DETAIL, COLORS.mouth);
  box(head, [0.105, 0.026, 0.012], [0, 0.118, 0.12], DETAIL, COLORS.white);
  box(head, [0.02, 0.016, 0.01], [-0.066, 0.127, 0.118], DETAIL, COLORS.mouth);
  box(head, [0.02, 0.016, 0.01], [0.066, 0.127, 0.118], DETAIL, COLORS.mouth);
  // Nose.
  box(head, [0.03, 0.045, 0.025], [0, 0.16, 0.125], SKIN, COLORS.skin);

  // Hair, swept back with a receding hairline: a cap on top and at the back, two temple
  // tufts that come forward, and a bare forehead between them.
  box(head, [0.245, 0.07, 0.2], [0, 0.31, -0.02], HAIR, COLORS.hair);
  box(head, [0.245, 0.2, 0.07], [0, 0.22, -0.1], HAIR, COLORS.hair);
  for (const side of [-1, 1]) {
    box(head, [0.03, 0.19, 0.185], [side * 0.1225, 0.225, -0.01], HAIR, COLORS.hair);
    box(head, [0.055, 0.05, 0.075], [side * 0.085, 0.285, 0.08], HAIR, COLORS.hair);
  }
  box(head, [0.07, 0.04, 0.05], [0, 0.295, 0.035], HAIR, COLORS.hair);
  root.add(head);

  return root;
}
