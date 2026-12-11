import { describe, expect, it } from 'vitest';
import {
  BoxGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type BufferGeometry
} from 'three';
import { batchStaticMeshes } from './batch';

function box(colour: number, at: [number, number, number], flag = 0): Mesh {
  const geometry = new BoxGeometry(1, 1, 1);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute(
    'aHair',
    new Float32BufferAttribute(new Float32Array(count).fill(flag), 1)
  );
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: new Color(colour) }));
  mesh.position.set(...at);
  return mesh;
}

function drawn(root: Group): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((object) => {
    if ((object as Mesh).isMesh && object.visible) {
      meshes.push(object as Mesh);
    }
  });
  return meshes;
}

function node(name: string, ...children: Mesh[]): Group {
  const group = new Group();
  group.name = name;
  group.add(...children);
  return group;
}

describe('batchStaticMeshes', () => {
  it('merges static meshes of different materials into one draw', () => {
    const model = new Group();
    model.add(node('desk-A', box(0xff0000, [0, 0, 0]), box(0x00ff00, [2, 0, 0])));
    model.add(node('desk-B', box(0xff0000, [4, 0, 0])));
    const stats = batchStaticMeshes(model);
    expect(stats.meshesBefore).toBe(3);
    expect(stats.meshesAfter).toBe(1);

    const [merged] = drawn(model);
    const geometry = merged.geometry as BufferGeometry;
    expect(geometry.getAttribute('position').count).toBe(72);
    expect(geometry.index?.count).toBe(108);
    expect(geometry.getAttribute('color')).toBeDefined();
    expect(geometry.getAttribute('aHair')).toBeDefined();
    expect((merged.material as MeshBasicMaterial).vertexColors).toBe(true);
  });

  it('keeps the colour of each source material as a vertex colour', () => {
    const model = new Group();
    model.add(node('a', box(0xff0000, [0, 0, 0]), box(0x0000ff, [2, 0, 0])));
    batchStaticMeshes(model);
    const [merged] = drawn(model);
    const colour = (merged.geometry as BufferGeometry).getAttribute('color');
    const first = new Color(0xff0000);
    const second = new Color(0x0000ff);
    expect(colour.getX(0)).toBeCloseTo(first.r);
    expect(colour.getZ(0)).toBeCloseTo(first.b);
    expect(colour.getX(24)).toBeCloseTo(second.r);
    expect(colour.getZ(24)).toBeCloseTo(second.b);
  });

  it('bakes node transforms into the merged positions', () => {
    const model = new Group();
    const moved = node('a', box(0xff0000, [0, 0, 0]));
    moved.position.set(10, 0, 0);
    model.add(moved, node('b', box(0xff0000, [0, 5, 0])));
    batchStaticMeshes(model);
    const [merged] = drawn(model);
    merged.geometry.computeBoundingBox();
    const bounds = merged.geometry.boundingBox;
    expect(bounds?.min.x).toBeCloseTo(-0.5);
    expect(bounds?.max.x).toBeCloseTo(10.5);
    expect(bounds?.max.y).toBeCloseTo(5.5);
  });

  it('keeps walls, tree and ceiling as their own nodes', () => {
    const model = new Group();
    model.add(node('wall-n', box(0xff0000, [0, 0, 0]), box(0x00ff00, [1, 0, 0])));
    model.add(node('tree', box(0xff0000, [0, 0, 0]), box(0x00ff00, [1, 0, 0])));
    model.add(node('floor', box(0xff0000, [0, 0, 0]), box(0x00ff00, [1, 0, 0])));
    batchStaticMeshes(model);
    expect(model.getObjectByName('wall-n')?.children).toHaveLength(1);
    expect(model.getObjectByName('tree')?.children).toHaveLength(1);
    // floor merged into the static mesh, which hangs below the model.
    expect(model.getObjectByName('room-static')).toBeDefined();
    expect(model.getObjectByName('floor')?.children).toHaveLength(0);
  });

  it('leaves the ghosted nodes exactly as exported', () => {
    const model = new Group();
    model.add(node('monitor-3', box(0xff0000, [0, 0, 0]), box(0x00ff00, [1, 0, 0])));
    model.add(node('coat-rack', box(0xff0000, [0, 0, 0]), box(0x00ff00, [1, 0, 0])));
    model.add(node('floor', box(0xff0000, [0, 0, 0]), box(0x00ff00, [1, 0, 0])));
    batchStaticMeshes(model);
    expect(model.getObjectByName('monitor-3')?.children).toHaveLength(2);
    expect(model.getObjectByName('coat-rack')?.children).toHaveLength(2);
    expect(model.getObjectByName('room-static')).toBeDefined();
  });

  it('leaves chairs pickable and scenery non-pickable', () => {
    const model = new Group();
    model.add(node('chair-3', box(0xff0000, [0, 0, 0]), box(0x00ff00, [1, 0, 0])));
    model.add(node('floor', box(0xff0000, [0, 0, 0]), box(0x00ff00, [1, 0, 0])));
    batchStaticMeshes(model);
    const chair = model.getObjectByName('chair-3-batched') as Mesh;
    const scenery = model.getObjectByName('room-static') as Mesh;
    expect(chair.raycast).toBe(Mesh.prototype.raycast);
    expect(scenery.raycast).not.toBe(Mesh.prototype.raycast);
  });

  it('does not touch transparent or textured meshes', () => {
    const model = new Group();
    const glass = box(0x88aaff, [3, 0, 0]);
    (glass.material as MeshBasicMaterial).transparent = true;
    (glass.material as MeshBasicMaterial).opacity = 0.4;
    model.add(node('a', box(0xff0000, [0, 0, 0]), box(0x00ff00, [1, 0, 0]), glass));
    batchStaticMeshes(model);
    const meshes = drawn(model);
    expect(meshes).toHaveLength(2);
    expect(meshes.some((mesh) => mesh === glass)).toBe(true);
  });

  it('keeps pixel-pass flags per vertex', () => {
    const model = new Group();
    model.add(node('a', box(0xff0000, [0, 0, 0], 1), box(0x00ff00, [1, 0, 0], 0)));
    batchStaticMeshes(model);
    const [merged] = drawn(model);
    const flag = (merged.geometry as BufferGeometry).getAttribute('aHair');
    expect(flag.getX(0)).toBe(1);
    expect(flag.getX(30)).toBe(0);
  });

  it('keeps flipped winding for mirrored nodes', () => {
    const model = new Group();
    const mirrored = node('a', box(0xff0000, [0, 0, 0]));
    mirrored.scale.set(-1, 1, 1);
    model.add(mirrored, node('b', box(0xff0000, [5, 0, 0])));
    batchStaticMeshes(model);
    const [merged] = drawn(model);
    const geometry = merged.geometry as BufferGeometry;
    const position = geometry.getAttribute('position');
    const index = geometry.index!;
    // First box face (+x in source, so -x after the mirror) must face outward.
    const a = new Vector3().fromBufferAttribute(position, index.getX(0));
    const b = new Vector3().fromBufferAttribute(position, index.getX(1));
    const c = new Vector3().fromBufferAttribute(position, index.getX(2));
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    expect(normal.x).toBeCloseTo(-1);
  });
});
