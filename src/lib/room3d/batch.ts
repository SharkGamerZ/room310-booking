/**
 * Static batching for the theme room glb.
 *
 * The exported room is one three.js Mesh per material per furniture piece:
 * the habbo room alone is ~380 meshes, and the pixel pass draws the scene
 * twice (colour and normal pass), so a frame costs ~1000 draw calls. Phones
 * are bound by that call count, not by the triangles.
 *
 * Every opaque, untextured MeshBasicMaterial is just a flat colour, so the
 * colour can move into a vertex attribute and all such meshes of one bucket
 * collapse into a single mesh with a single shared material. A flat colour
 * multiplied into the unlit shader gives the same pixel as the material
 * colour did (the attribute holds the same linear float), so the picture does
 * not change; only the draw calls do.
 *
 * Buckets: the view-dependent nodes (walls, ceiling, tree) and each chair
 * stay separate (the ghosted monitors, laptops and coat rack stay untouched) because the scene toggles, moves or picks them by name; all
 * other nodes (floor, desks, monitors, racks ...) are static and share one
 * mesh. Anything transparent, textured or otherwise special is left alone.
 *
 * Call it after `applyThemeMaterials` (the per-vertex pixel-pass flags are
 * already on the geometry) and after the palette has been read from the
 * material colours.
 */

import {
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type Material,
  type Object3D
} from 'three';

export interface BatchOptions {
  /**
   * Top-level nodes left exactly as exported. The avatar layer fades the
   * monitors, laptops and the coat rack that cover a head by cloning each
   * mesh material and blending the parts one by one (see `GHOST_EXTRA_NODES`
   * in avatar.ts); merging them would change how the overlapping parts blend.
   */
  untouched: RegExp;
  /** Top-level node names that must stay their own mesh (toggled by name). */
  separate: RegExp;
  /** Separate buckets whose meshes can be picked: only these keep raycast. */
  interactive: RegExp;
}

export interface BatchStats {
  /** Meshes before and after. */
  meshesBefore: number;
  meshesAfter: number;
}

/** The nodes `theme-scene.ts` and the seat layer address by name. */
export const ROOM_BATCH_OPTIONS: BatchOptions = {
  untouched: /^(coat-rack|monitor-\d+|laptop-\d+)$/,
  separate: /^(wall-[nesw](-low)?|chair-\d+|tree|ceiling)$/,
  interactive: /^chair-\d+$/
};

/**
 * A person is rigged from named part nodes (torso, head, arm-l, arm-r ...)
 * that the avatar layer rotates and scales, so each part is its own bucket
 * and only its own flat-colour meshes merge. Textured parts (the face decal)
 * stay as they are.
 */
export const PERSON_BATCH_OPTIONS: BatchOptions = {
  untouched: /^$/,
  separate: /./,
  interactive: /./
};

/** Attributes the pixel pass adds per vertex (`aHair`, `aSkin`, ...). */
function isFlagName(name: string): boolean {
  return /^a[A-Z]/.test(name);
}

function isBatchable(mesh: Mesh): boolean {
  const material = mesh.material as Material | Material[];
  if (Array.isArray(material)) {
    return false;
  }
  const basic = material as MeshBasicMaterial;
  const geometry = mesh.geometry as BufferGeometry;
  return (
    basic.isMeshBasicMaterial === true &&
    !basic.transparent &&
    basic.opacity === 1 &&
    basic.alphaTest === 0 &&
    !basic.map &&
    basic.depthWrite &&
    basic.depthTest &&
    !basic.wireframe &&
    mesh.renderOrder === 0 &&
    mesh.visible &&
    !(mesh as { isSkinnedMesh?: boolean }).isSkinnedMesh &&
    !(mesh as { isInstancedMesh?: boolean }).isInstancedMesh &&
    geometry.getAttribute('position') !== undefined &&
    geometry.morphAttributes.position === undefined
  );
}

/** Same attribute layout merges together; everything else gets its own mesh. */
function layoutKey(mesh: Mesh): string {
  const geometry = mesh.geometry as BufferGeometry;
  const material = mesh.material as MeshBasicMaterial;
  const flags = Object.keys(geometry.attributes).filter(isFlagName).sort();
  const normal = geometry.getAttribute('normal') ? 'n' : '-';
  return `${material.side}|${normal}|${flags.join(',')}`;
}

interface Part {
  mesh: Mesh;
  matrix: Matrix4;
}

interface Batch {
  key: string;
  side: Material['side'];
  hasNormal: boolean;
  flags: string[];
  parts: Part[];
}

function buildBatchGeometry(batch: Batch): BufferGeometry {
  let vertexTotal = 0;
  let indexTotal = 0;
  for (const part of batch.parts) {
    const geometry = part.mesh.geometry as BufferGeometry;
    const count = geometry.getAttribute('position').count;
    vertexTotal += count;
    indexTotal += geometry.index ? geometry.index.count : count;
  }

  const positions = new Float32Array(vertexTotal * 3);
  const normals = batch.hasNormal ? new Float32Array(vertexTotal * 3) : null;
  const colours = new Float32Array(vertexTotal * 3);
  const flagValues = new Map<string, Float32Array>(
    batch.flags.map((name) => [name, new Float32Array(vertexTotal)])
  );
  const IndexArray = vertexTotal > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(indexTotal);

  const point = new Vector3();
  const normalMatrix = new Matrix3();
  let vertexOffset = 0;
  let indexOffset = 0;

  for (const part of batch.parts) {
    const geometry = part.mesh.geometry as BufferGeometry;
    const material = part.mesh.material as MeshBasicMaterial;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const colour = geometry.getAttribute('color');
    const count = position.count;
    normalMatrix.getNormalMatrix(part.matrix);

    // Vertex colours multiply the material colour in three; mirror that.
    const tint = material.color;
    const useAttribute = material.vertexColors === true && colour !== undefined;

    for (let i = 0; i < count; i += 1) {
      const target = (vertexOffset + i) * 3;
      point.fromBufferAttribute(position, i).applyMatrix4(part.matrix);
      positions[target] = point.x;
      positions[target + 1] = point.y;
      positions[target + 2] = point.z;

      if (normals && normal) {
        point.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
        normals[target] = point.x;
        normals[target + 1] = point.y;
        normals[target + 2] = point.z;
      }

      if (useAttribute) {
        colours[target] = tint.r * colour.getX(i);
        colours[target + 1] = tint.g * colour.getY(i);
        colours[target + 2] = tint.b * colour.getZ(i);
      } else {
        colours[target] = tint.r;
        colours[target + 1] = tint.g;
        colours[target + 2] = tint.b;
      }
    }

    for (const name of batch.flags) {
      const source = geometry.getAttribute(name);
      const out = flagValues.get(name) as Float32Array;
      for (let i = 0; i < count; i += 1) {
        out[vertexOffset + i] = source.getX(i);
      }
    }

    // A mirrored matrix flips the triangle winding.
    const flip = part.matrix.determinant() < 0;
    const index = geometry.index;
    const indexCount = index ? index.count : count;
    for (let i = 0; i < indexCount; i += 3) {
      const a = (index ? index.getX(i) : i) + vertexOffset;
      const b = (index ? index.getX(i + 1) : i + 1) + vertexOffset;
      const c = (index ? index.getX(i + 2) : i + 2) + vertexOffset;
      indices[indexOffset + i] = a;
      indices[indexOffset + i + 1] = flip ? c : b;
      indices[indexOffset + i + 2] = flip ? b : c;
    }

    vertexOffset += count;
    indexOffset += indexCount;
  }

  const merged = new BufferGeometry();
  merged.setAttribute('position', new Float32BufferAttribute(positions, 3));
  if (normals) {
    merged.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  }
  merged.setAttribute('color', new Float32BufferAttribute(colours, 3));
  for (const [name, values] of flagValues) {
    merged.setAttribute(name, new Float32BufferAttribute(values, 1));
  }
  merged.setIndex(new BufferAttribute(indices, 1));
  return merged;
}

function collectMeshes(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((object) => {
    if ((object as Mesh).isMesh) {
      meshes.push(object as Mesh);
    }
  });
  return meshes;
}

/** Batch one bucket; returns how many source meshes were merged. */
function batchBucket(
  meshes: Mesh[],
  base: Object3D,
  attachTo: Object3D,
  name: string,
  pickable: boolean
): { merged: number; created: number } {
  const inverse = new Matrix4().copy(base.matrixWorld).invert();
  const batches = new Map<string, Batch>();

  for (const mesh of meshes) {
    if (!isBatchable(mesh)) {
      continue;
    }
    const key = layoutKey(mesh);
    let batch = batches.get(key);
    if (!batch) {
      const geometry = mesh.geometry as BufferGeometry;
      batch = {
        key,
        side: (mesh.material as Material).side,
        hasNormal: geometry.getAttribute('normal') !== undefined,
        flags: Object.keys(geometry.attributes).filter(isFlagName).sort(),
        parts: []
      };
      batches.set(key, batch);
    }
    batch.parts.push({
      mesh,
      matrix: new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)
    });
  }

  let merged = 0;
  let created = 0;
  for (const batch of batches.values()) {
    // One mesh would stay one mesh: nothing to gain, keep the original.
    if (batch.parts.length < 2) {
      continue;
    }
    const geometry = buildBatchGeometry(batch);
    const material = new MeshBasicMaterial({
      vertexColors: true,
      side: batch.side
    });
    material.name = 'batched';
    const result = new Mesh(geometry, material);
    result.name = name;
    if (!pickable) {
      // Only seats and avatars are ever picked; room geometry is just scenery
      // and the picker skips non-interactive hits anyway.
      result.raycast = () => undefined;
    }
    attachTo.add(result);
    for (const part of batch.parts) {
      part.mesh.geometry.dispose();
      part.mesh.removeFromParent();
    }
    merged += batch.parts.length;
    created += 1;
  }
  return { merged, created };
}

/**
 * Collapse the meshes of a theme glb into a handful of batches. Idempotent in
 * effect: batched meshes have no colour on their material, so a second call
 * finds them already merged.
 */
export function batchStaticMeshes(
  model: Object3D,
  options: BatchOptions = ROOM_BATCH_OPTIONS
): BatchStats {
  model.updateMatrixWorld(true);
  const before = collectMeshes(model).length;

  const staticMeshes: Mesh[] = [];
  const separate: Object3D[] = [];
  for (const child of model.children) {
    if (options.untouched.test(child.name)) {
      continue;
    }
    if (options.separate.test(child.name)) {
      separate.push(child);
    } else {
      staticMeshes.push(...collectMeshes(child));
    }
  }

  batchBucket(staticMeshes, model, model, 'room-static', false);
  for (const node of separate) {
    // A node that is itself a single mesh has nothing to merge.
    if ((node as Mesh).isMesh) {
      continue;
    }
    batchBucket(
      collectMeshes(node),
      node,
      node,
      `${node.name}-batched`,
      options.interactive.test(node.name)
    );
  }

  return { meshesBefore: before, meshesAfter: collectMeshes(model).length };
}
