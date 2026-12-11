/**
 * Material conversion for the theme assets.
 *
 * The contract asks for unlit materials in both themes: habbo keeps the
 * material base colour plus one small nearest-filtered person texture (the
 * pixel pass supplies the shading and resolves the texture at art-pixel
 * resolution), diorama keeps the baked vertex colours or the small texture
 * atlas. The glb files may still be exported as PBR, so the app normalises
 * everything to MeshBasicMaterial.
 */

import {
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture
} from 'three';
import type { RoomTheme } from './theme';
import { toonMaterial } from './toon-registry';

/**
 * The exporter prefixes hair materials with `hair-` (see
 * scripts/room3d/habbo/export.py). The pixel pass uses that flag for the
 * gentler hair tones and for merging hair clumps at the silhouette, so the
 * name is the contract.
 */
export function isHairMaterial(name: string | null | undefined): boolean {
  return typeof name === 'string' && name.startsWith('hair');
}

/**
 * Person skin materials are exported as `habbo-skin` and its variants
 * (`habbo-skin-o`, `habbo-skin-t`, `habbo-skin-cheek`, `habbo-skin-shine`).
 * The pixel pass paints skin as one flat tone at room size and gives its
 * silhouette a muted brown outline instead of the orange sel-out that turned
 * hands, ears and chins into blobs.
 */
export function isSkinMaterial(name: string | null | undefined): boolean {
  return (
    typeof name === 'string' &&
    (name === 'habbo-skin' || name.startsWith('habbo-skin-'))
  );
}

/**
 * Person detail materials (`detail-<key>`) carry the small painted atlas: the
 * face decal and, for Matteo, the jacket print. The pixel pass gives those
 * pixels priority when a feature is smaller than one art pixel.
 */
export function isDetailMaterial(name: string | null | undefined): boolean {
  return typeof name === 'string' && name.startsWith('detail-');
}

/**
 * Modelled glasses frames export as `detail-glasses*`: detail, so a thin rim
 * still wins its art pixel, plus a frame flag the pixel pass reads to rank
 * and darken frames at room size.
 */
export function isFrameMaterial(name: string | null | undefined): boolean {
  return typeof name === 'string' && name.startsWith('detail-glasses');
}

/**
 * Add a per-vertex `aHair` flag used by the pixel pass's normal buffer. Every
 * habbo geometry gets the attribute so the override material never reads a
 * stale attribute from the previous draw.
 */
export function markHairGeometry(
  geometry: BufferGeometry,
  hair: boolean
): void {
  const count = geometry.getAttribute('position')?.count ?? 0;
  if (count === 0) {
    return;
  }
  const existing = geometry.getAttribute('aHair');
  if (existing && existing.count === count) {
    if (hair) {
      for (let i = 0; i < count; i += 1) existing.setX(i, 1);
      existing.needsUpdate = true;
    }
    return;
  }
  const values = new Float32Array(count);
  if (hair) {
    values.fill(1);
  }
  geometry.setAttribute('aHair', new Float32BufferAttribute(values, 1));
}

type SourceMaterial = Material & {
  color?: Color;
  map?: Texture | null;
  vertexColors?: boolean;
};

/** Nearest-filtered, mipmap-free base-colour texture for the pixel-art look. */
export function preparePixelTexture(map: Texture): Texture {
  map.magFilter = NearestFilter;
  map.minFilter = NearestFilter;
  map.generateMipmaps = false;
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 1;
  map.needsUpdate = true;
  return map;
}

/** Brightness multiplier of the diorama `glow` material (HDR with post). */
export const DIORAMA_GLOW_BOOST = 1.55;

function toBasic(source: Material, theme: RoomTheme): MeshBasicMaterial {
  const input = source as SourceMaterial;
  const colour = input.color ? input.color.clone() : new Color(0xffffff);
  // Diorama glbs bake the light into COLOR_0. glTF stores those values in
  // linear-sRGB and three treats vertex colours as working-space linear, so
  // they must not be converted again here. A white material colour keeps the
  // baked colour untouched.
  const vertexColour = theme === 'diorama' && input.vertexColors === true;
  const texture = theme === 'habbo' && input.map
    ? preparePixelTexture(input.map)
    : input.map;
  const material = new MeshBasicMaterial({
    color: vertexColour || texture ? new Color(0xffffff) : colour,
    side: source.side,
    transparent: source.transparent,
    opacity: source.opacity,
    alphaTest: source.alphaTest,
    depthWrite: source.depthWrite,
    vertexColors: vertexColour
  });
  material.name = source.name;
  if (vertexColour && source.name === 'glow') {
    // Screens, LEDs and the window: pushed above 1 so the bloom pass picks
    // them up. Without the post chain the value simply clips.
    material.color.setScalar(DIORAMA_GLOW_BOOST);
    material.userData.glow = true;
  }
  if (vertexColour && source.name === 'glass') {
    material.depthWrite = false;
  }
  material.userData.hair = isHairMaterial(source.name);
  material.userData.detail = isDetailMaterial(source.name);
  if (texture) {
    material.map = texture;
  }
  return material;
}

/**
 * Unique linear base colours of every material below `root`, in load order.
 * The habbo pixel pass turns these into its own palette (see buildHabboPalette)
 * so skin, hair, chairs and walls keep the colours authored in the glb.
 */
export function collectThemeColours(root: Object3D): [number, number, number][] {
  const colours: [number, number, number][] = [];
  const seen = new Set<string>();

  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || !mesh.material) {
      return;
    }
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of list) {
      const source = material as SourceMaterial;
      if (!source.color) {
        continue;
      }
      const key = `${source.color.r.toFixed(6)},${source.color.g.toFixed(6)},${source.color.b.toFixed(6)}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      colours.push([source.color.r, source.color.g, source.color.b]);
    }
  });

  return colours;
}

/**
 * Add or reset a per-vertex flag for the vertices used by the draw groups
 * whose material passes `test`. One mesh can mix materials (the head carries
 * skin, hair and the painted face decal), so flags must follow the draw
 * groups, not the whole geometry: marking the whole head as hair used to give
 * the face the hair shading and its dithering.
 */
export function markMaterialFlags(
  geometry: BufferGeometry,
  materials: Material[],
  test: (material: Material) => boolean,
  name: 'aHair' | 'aSkin' | 'aPerson' | 'aHead' | 'aFace' | 'aFeature' | 'aFrame'
): void {
  const count = geometry.getAttribute('position')?.count ?? 0;
  if (count === 0) {
    return;
  }
  let attribute = geometry.getAttribute(name) as Float32BufferAttribute | undefined;
  if (!attribute || attribute.count !== count) {
    attribute = new Float32BufferAttribute(new Float32Array(count), 1);
    geometry.setAttribute(name, attribute);
  }
  const values = attribute.array as Float32Array;
  values.fill(0);

  const index = geometry.getIndex();
  const limit = index ? index.count : count;
  if (geometry.groups.length === 0) {
    if (materials.some(test)) {
      values.fill(1);
    }
  } else {
    for (const group of geometry.groups) {
      const material = materials[group.materialIndex ?? 0];
      if (!material || !test(material)) {
        continue;
      }
      const start = Math.max(0, group.start);
      const end = Math.min(limit, start + Math.max(0, group.count));
      if (index) {
        for (let i = start; i < end; i += 1) {
          values[index.getX(i)] = 1;
        }
      } else {
        values.fill(1, start, end);
      }
    }
  }
  attribute.needsUpdate = true;
}

/**
 * Replace the materials of every mesh below `root` with theme-appropriate
 * unlit ones. One source material maps to one output material, so meshes that
 * shared a material keep sharing it (disposal still deduplicates).
 */
export function applyThemeMaterials(
  root: Object3D,
  theme: RoomTheme,
  options: { lit?: boolean } = {}
): void {
  const cache = new Map<Material, Material>();
  // Diorama people and props are lit at runtime (soft toon); the room itself
  // carries its light in vertex colours and stays unlit.
  const lit =
    theme === 'diorama' &&
    (options.lit ?? root.getObjectByName('head') !== undefined);
  // A person rig is the only asset with a `head` node. The pixel pass reads
  // aPerson to outline the figure as a whole and to leave the seams between
  // its own parts (shirt stripes, hair clumps, fingers) alone.
  const person = theme === 'habbo' && root.getObjectByName('head') !== undefined;

  function convert(source: Material): Material {
    const cached = cache.get(source);
    if (cached) {
      return cached;
    }
    const material = lit ? toonMaterial(source) : toBasic(source, theme);
    cache.set(source, material);
    return material;
  }

  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh || !mesh.material) {
      return;
    }
    const sources = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    let onHead = false;
    let current: Object3D | null = object;
    while (current) {
      if (current.name === 'head') {
        onHead = true;
        break;
      }
      current = current.parent;
    }
    if (theme === 'habbo') {
      if (person) {
        markMaterialFlags(mesh.geometry, sources, () => true, 'aPerson');
      }
      if (onHead) {
        markMaterialFlags(mesh.geometry, sources, () => true, 'aHead');
      }
      markMaterialFlags(mesh.geometry, sources, (item) => isHairMaterial(item.name), 'aHair');
      markMaterialFlags(
        mesh.geometry,
        sources,
        (item) => isSkinMaterial(item.name),
        'aSkin'
      );
      markMaterialFlags(
        mesh.geometry,
        sources,
        (item) => isDetailMaterial(item.name),
        'aFeature'
      );
      // The painted face atlas is the one detail on the head; the jacket and
      // sleeve prints sit lower. The pass protects the face from the pattern
      // cleanup that simplifies plaid and stripes at room size.
      markMaterialFlags(
        mesh.geometry,
        sources,
        (item) => onHead && isDetailMaterial(item.name) && !isFrameMaterial(item.name),
        'aFace'
      );
      markMaterialFlags(mesh.geometry, sources, (item) => isFrameMaterial(item.name), 'aFrame');
    }
    for (const material of sources) {
      material.userData.hair = isHairMaterial(material.name);
      material.userData.detail = isDetailMaterial(material.name);
    }
    let isLabel = false;
    current = object;
    while (current) {
      if (current.name.startsWith('label-')) {
        isLabel = true;
        break;
      }
      current = current.parent;
    }
    if (isLabel) {
      mesh.renderOrder = 10;
    }
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(convert);
    } else {
      mesh.material = convert(mesh.material);
    }
    if (isLabel) {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of list) {
        // Name plates are HUD-like, exactly like the mockup's floating tags:
        // they draw over people and desks instead of being hidden by them.
        material.transparent = true;
        material.depthTest = false;
        material.depthWrite = false;
      }
    }
  });
}
