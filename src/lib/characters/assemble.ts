import {
  Color,
  DataTexture,
  Group,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
  type BufferGeometry,
  type Object3D
} from 'three';
import { HEAD_SCALE, REFERENCE_BODY, bodyFrame } from './body';
import { type PartKind, type PartLibrary } from './loader';
import { renderHash } from './hash';
import { paintAtlas, type AtlasImage } from './paint';
import { deriveTone, materialName, shadowTone, veilTone, type Tone } from './palettes';
import {
  RIG_NODES,
  SLOTS,
  type Body,
  type ChannelFamily,
  type Look,
  type Pose,
  type RigNode,
  type Slot,
  type SlimIndex,
  type SlimPart,
  type WornItem
} from './types';
import { own } from './util';

/**
 * The character assembler (spec 5.2, contract docs/characters/FORMAT.md and PARTS-SDK.md).
 *
 * `assembleCharacter(look, pose, library)` turns a look into the node tree `avatar.ts` loads for
 * a hand-built person today: a scene holding `person-<slug>` with the five rig nodes `torso`,
 * `head`, `arm-l`, `arm-r`, `legs` at today's pivots, the part geometry inside them, flat
 * `MeshBasicMaterial`s named the way the pixel pass reads them (`hair-<hex>`, `habbo-skin-<hex>`,
 * `detail-glasses-<hex>`, `cloth-<slot>-<hex>`) and one shared atlas material (`detail-atlas-<slug>`)
 * painted at run time. The result is ready for `applyThemeMaterials`, `batchStaticMeshes` and
 * `cloneSkeleton`, exactly like a loaded glb.
 *
 * Geometry is copied per assembly (a few KB), so the pixel pass flags and batching never touch
 * the library cache. An assembly never throws for a bad look: unknown parts are skipped and
 * listed in `missing`.
 */

/** A rig node's place and size in glTF metres. */
export interface NodePlacement {
  position: [number, number, number];
  scale: [number, number, number];
}

export type RigPlacements = Record<RigNode, NodePlacement>;

const CM = 0.01;

/**
 * Pivots and scales of the five rig nodes for a body, against the reference body the parts are
 * authored on. Seated, the origin is the cushion under the hips (the floor is at -t0); standing,
 * it is the floor, and the hip-relative torso is lifted by the leg length. Scales are runtime
 * approximations of `person()` (spec 5.2 step 4): the head scales uniformly with the figure,
 * the torso by width, length and depth, arms by their width (and standing by the torso length),
 * legs by leg width (seated also by the thigh length, standing by the leg length). The
 * migration gate measures the error per person.
 */
export function rigPlacements(body: Pick<Body, 'height' | 'build' | 'legs' | 'head'>, seated: boolean): RigPlacements {
  const frame = bodyFrame(body, seated);
  const ref = bodyFrame(REFERENCE_BODY, seated);
  const root = seated ? frame.t0 : 0;
  const thickness = frame.aw / ref.aw;
  const length = frame.th / ref.th;
  const legWidth = frame.legW / ref.legW;
  const armY = (frame.shoulderZ - root) * CM;
  const headScale = frame.shh / HEAD_SCALE;
  return {
    torso: {
      position: [0, seated ? 0 : frame.t0 * CM, 0],
      scale: [frame.tw / ref.tw, length, frame.td / ref.td]
    },
    head: { position: [0, (frame.h0 - root) * CM, 0], scale: [headScale, headScale, headScale] },
    'arm-l': {
      position: [frame.armX * CM, armY, 0],
      scale: seated ? [thickness, thickness, thickness] : [thickness, length, thickness]
    },
    'arm-r': {
      position: [-frame.armX * CM, armY, 0],
      scale: seated ? [thickness, thickness, thickness] : [thickness, length, thickness]
    },
    legs: {
      position: [0, 0, 0],
      scale: seated ? [legWidth, 1, length] : [legWidth, frame.legl / ref.legl, legWidth]
    }
  };
}

// ---------------------------------------------------------------- containers

export interface ContainerName {
  rig: RigNode;
  /** `desk`, `seated`, `hang`, `stand`, `mug`, `point`, or null for a node used in every pose. */
  pose: string | null;
  options: Record<string, string>;
  /** Set when the container itself is a tag sub-mesh (`head:hair-crown`). */
  tag: string | null;
}

const RIG_SET: ReadonlySet<string> = new Set(RIG_NODES);

/**
 * The node name as written in the glb. three's GLTFLoader strips `:` `.` `/` `[` `]` from
 * `Object3D.name` (`tag:hair-crown` becomes `taghair-crown`) and keeps the original in
 * `userData.name`.
 */
export function rawName(node: Object3D): string {
  const original = (node.userData as { name?: unknown } | undefined)?.name;
  return typeof original === 'string' ? original : node.name;
}

/** `arm-l@desk`, `head#length=short`, `head:hair-crown`: null for anything that is not a rig container. */
export function parseContainerName(name: string): ContainerName | null {
  let rest = name;
  let tag: string | null = null;
  const colon = rest.indexOf(':');
  if (colon >= 0) {
    tag = rest.slice(colon + 1);
    rest = rest.slice(0, colon);
  }
  const options: Record<string, string> = {};
  const hash = rest.indexOf('#');
  if (hash >= 0) {
    for (const pair of rest.slice(hash + 1).split(',')) {
      const [key, value] = pair.split('=');
      if (key && value !== undefined) {
        options[key] = value;
      }
    }
    rest = rest.slice(0, hash);
  }
  const at = rest.indexOf('@');
  const pose = at >= 0 ? rest.slice(at + 1) : null;
  const rig = at >= 0 ? rest.slice(0, at) : rest;
  if (!RIG_SET.has(rig)) {
    return null;
  }
  return { rig: rig as RigNode, pose, options, tag };
}

/** Pose suffixes a rig node accepts for a pose, best first. */
export function poseSuffixes(pose: Pose, rig: RigNode): string[] {
  if (pose === 'seated') {
    return rig === 'legs' ? ['seated'] : ['desk'];
  }
  if (rig === 'legs') {
    return ['stand'];
  }
  if (rig === 'arm-r' && (pose === 'mug' || pose === 'point')) {
    return [pose, 'hang'];
  }
  // the legacy short-sleeve mug pose rebuilds the left arm as the swept tube too (`arm-l@mug`); a part
  // without one keeps its hanging arm
  if (rig === 'arm-l' && pose === 'mug') {
    return ['mug', 'hang'];
  }
  return ['hang'];
}

function resolveOptions(part: SlimPart, item: WornItem | undefined, pose: Pose): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, values] of Object.entries(part.options ?? {})) {
    const chosen = item?.options?.[name];
    out[name] = chosen !== undefined && values.includes(chosen) ? chosen : values[0];
  }
  // `stance` is never chosen by a look: a part that bakes its torso per stance (a fitted torso that is longer
  // seated than standing) ships one variant of it for each, and the pose picks it
  if (part.options?.stance?.includes('seated') && part.options.stance.includes('stand')) {
    out.stance = pose === 'seated' ? 'seated' : 'stand';
  }
  return out;
}

interface Container {
  node: Object3D;
  name: ContainerName;
}

/** The containers of one part scene that apply to a rig node in a pose with an option choice. */
export function selectContainers(
  scenes: Object3D[],
  rig: RigNode,
  pose: Pose,
  options: Record<string, string>
): Container[] {
  const all: Container[] = [];
  for (const scene of scenes) {
    for (const node of scene.children) {
      const name = parseContainerName(rawName(node));
      if (name && name.rig === rig && Object.entries(name.options).every(([key, value]) => options[key] === value)) {
        all.push({ node, name });
      }
    }
  }
  for (const suffix of poseSuffixes(pose, rig)) {
    const exact = all.filter((container) => container.name.pose === suffix);
    if (exact.length > 0) {
      return exact;
    }
  }
  return all.filter((container) => container.name.pose === null);
}

// ---------------------------------------------------------------- materials

const IDENTITY = new Matrix4();

interface PartContext {
  part: SlimPart;
  item: WornItem | undefined;
  slot: string;
}

interface MaterialBox {
  slug: string;
  skin: string;
  atlas: MeshBasicMaterial;
  cache: Map<string, MeshBasicMaterial>;
  fx: Map<string, MeshBasicMaterial>;
  usedAtlas: boolean;
}

function channelHex(context: PartContext, channel: string, family: ChannelFamily, skin: string): string | null {
  if (family === 'skin') {
    return skin;
  }
  const declared = own(context.part.channels, channel);
  return context.item?.colors?.[channel] ?? declared?.default ?? null;
}

function coloured(box: MaterialBox, name: string, hex: string): MeshBasicMaterial {
  let material = box.cache.get(name);
  if (!material) {
    material = new MeshBasicMaterial({ color: new Color(hex) });
    material.name = name;
    box.cache.set(name, material);
  }
  return material;
}

/** The runtime material for a glb material name. */
function mapMaterial(source: Material, context: PartContext, box: MaterialBox): MeshBasicMaterial {
  const name = source.name;
  if (name === 'atlas') {
    box.usedAtlas = true;
    return box.atlas;
  }
  if (name.startsWith('ch:')) {
    const [, channel, tone] = name.split(':');
    const declared = own(context.part.channels, channel);
    const hex = declared ? channelHex(context, channel, declared.family, box.skin) : null;
    if (declared && hex) {
      // `v1` / `v2`: the item's `main` colour over the wearer's skin (stubble, shaved sides follow the hair colour)
      const veilBase = tone === 'v1' || tone === 'v2' ? (channelHex(context, 'main', 'hair', box.skin) ?? hex) : hex;
      const shade =
        tone === 'd1' || tone === 'l1'
          ? deriveTone(hex, tone as Tone)
          : tone === 's1'
            ? shadowTone(hex)
            : tone === 'v1' || tone === 'v2'
              ? veilTone(veilBase, box.skin, tone)
              : hex;
      return coloured(box, materialName(declared.family, context.slot, shade), shade);
    }
  }
  // `fx:<name>` keeps the colour stored in the glb; so does a channel the index does not declare.
  const key = name.startsWith('fx:') ? `fx-${name.slice(3)}` : name;
  const color = (source as Material & { color?: Color }).color;
  const identity = `${key}:${color ? color.getHexString() : 'ffffff'}`;
  let kept = box.fx.get(identity);
  if (!kept) {
    kept = new MeshBasicMaterial({ color: color ? color.clone() : new Color(0xffffff) });
    kept.name = key;
    box.fx.set(identity, kept);
  }
  return kept;
}

function makeAtlasTexture(image: AtlasImage): DataTexture {
  const texture = new DataTexture(image.data, image.width, image.height, RGBAFormat, UnsignedByteType);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

// ---------------------------------------------------------------- assembly

export interface AssembledCharacter {
  /** What `gltf.scene` is for a loaded glb: holds `person-<slug>`. */
  scene: Group;
  root: Group;
  /** The painted atlas texture (also the map of the `detail-<slug>` material). */
  texture: DataTexture;
  atlas: AtlasImage;
  /** Triangles of the assembled meshes. */
  tris: number;
  /** Item ids that could not be resolved or loaded. */
  missing: string[];
  /** Free the geometry, materials and the atlas of this assembly (and every clone of it). */
  dispose(): void;
}

/**
 * Cache key of an assembled person: the same look in the same pose always assembles the same
 * tree, so a template can be cached under it and rebuilt only when the look really changes
 * (`renderHash` ignores the name, aliases, github handle and screen kind).
 */
export function assemblyKey(look: Look, pose: Pose): string {
  return `${look.id}:${renderHash(look)}:${pose}`;
}

export interface WornPart {
  slot: Slot | 'head' | 'tattoo';
  item: WornItem;
  part: SlimPart;
}

/** Resolve a look against the index: the head part first, then the worn items in slot order. */
export function resolveWear(look: Look, index: SlimIndex): { worn: WornPart[]; missing: string[] } {
  const worn: WornPart[] = [];
  const missing: string[] = [];
  const headId = own(index.parts, look.body.head) ? look.body.head : 'standard';
  const head = own(index.parts, headId);
  if (head) {
    // a head part may ship a baked variant for one real body: its `fit` option is named after the character
    // (`desensi`), picked here when the part declares it, so no look file has to carry head options
    worn.push({ slot: 'head', item: { id: headId, options: { fit: look.id } }, part: head });
  } else {
    missing.push(look.body.head);
  }
  for (const slot of SLOTS) {
    const item = look.wear[slot];
    if (!item) {
      continue;
    }
    const id = own(index.aliases, item.id) ?? item.id;
    const part = own(index.parts, id);
    if (part) {
      worn.push({ slot, item, part });
    } else {
      missing.push(item.id);
    }
  }
  // A tattoo is not worn in a slot: its part is the skin sleeve that carries the painted picture,
  // one baked variant per arm (`side`), painted by `paintTattoo` in paint.ts.
  for (const tattoo of look.tattoos ?? []) {
    const part = own(index.parts, own(index.aliases, tattoo.id) ?? tattoo.id);
    if (part && part.category === 'tattoo') {
      worn.push({ slot: 'tattoo', item: { id: part.id, options: { side: tattoo.side ?? 'left' } }, part });
    } else {
      missing.push(tattoo.id);
    }
  }
  return { worn, missing };
}

/** Tags hidden on a part by the other worn parts. */
function hiddenTags(worn: WornPart[], self: WornPart): Set<string> {
  const hidden = new Set<string>();
  for (const other of worn) {
    if (other !== self) {
      for (const tag of other.part.hides ?? []) {
        hidden.add(tag);
      }
    }
  }
  return hidden;
}

function tagOf(mesh: Object3D, container: Object3D): string | null {
  let current: Object3D | null = mesh;
  while (current) {
    const name = rawName(current);
    if (name.startsWith('tag:')) {
      return name.slice(4);
    }
    if (current === container) {
      break;
    }
    current = current.parent;
  }
  return null;
}

function meshesOf(container: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  container.traverse((object) => {
    if ((object as Mesh).isMesh) {
      meshes.push(object as Mesh);
    }
  });
  return meshes;
}

function triangles(geometry: BufferGeometry): number {
  const index = geometry.getIndex();
  return Math.floor((index ? index.count : (geometry.getAttribute('position')?.count ?? 0)) / 3);
}

/** Every part id a look can ask the library for: head, worn slots and tattoos. */
export function lookPartIds(look: Look): string[] {
  const ids: string[] = [look.body.head];
  for (const slot of SLOTS) {
    const item = look.wear[slot];
    if (item) {
      ids.push(item.id);
    }
  }
  for (const tattoo of look.tattoos ?? []) {
    ids.push(tattoo.id);
  }
  return ids;
}

/**
 * Assemble a look into a person. `library` must be ready (`await library.ready()`); parts are
 * fetched through it (roster pack first) and cached by id. Seated needs one glb per part, the
 * standing poses add the `.stand.glb` of parts that have one.
 */
export async function assembleCharacter(look: Look, pose: Pose, library: PartLibrary): Promise<AssembledCharacter> {
  await library.ready();
  // A saved look may wear a part outside the room index; make the library load the full index
  // before resolving the wear, so that part is not dropped as missing.
  await library.ensureParts(lookPartIds(look));
  const index = library.index;
  const seated = pose === 'seated';
  const { worn, missing } = resolveWear(look, index);

  const scenes = await Promise.all(
    worn.map(async (entry) => {
      const kinds: PartKind[] = seated || !library.hasStand(entry.part.id) ? ['seated'] : ['seated', 'stand'];
      const loaded = await Promise.all(kinds.map((kind) => library.loadPart(entry.part.id, kind)));
      return loaded.filter((scene): scene is Object3D => scene !== null);
    })
  );

  const image = paintAtlas(look, index);
  const texture = makeAtlasTexture(image);
  const atlasMaterial = new MeshBasicMaterial({ map: texture });
  // `detail-` makes the pixel pass treat it as a painted feature; never `detail-glasses*`, that is a frame.
  atlasMaterial.name = `detail-atlas-${look.id}`;
  const box: MaterialBox = {
    slug: look.id,
    skin: look.body.skin,
    atlas: atlasMaterial,
    cache: new Map(),
    fx: new Map(),
    usedAtlas: false
  };

  const root = new Group();
  root.name = `person-${look.id}`;
  const placements = rigPlacements(look.body, seated);
  const rigs = {} as Record<RigNode, Group>;
  for (const rig of RIG_NODES) {
    const group = new Group();
    group.name = rig;
    group.position.set(...placements[rig].position);
    group.scale.set(...placements[rig].scale);
    root.add(group);
    rigs[rig] = group;
  }

  let tris = 0;
  worn.forEach((entry, position) => {
    const sources = scenes[position];
    if (sources.length === 0) {
      missing.push(entry.item.id);
      return;
    }
    for (const scene of sources) {
      scene.updateMatrixWorld(true);
    }
    const options = resolveOptions(entry.part, entry.item, pose);
    const hidden = hiddenTags(worn, entry);
    const context: PartContext = { part: entry.part, item: entry.item, slot: entry.slot };
    for (const rig of RIG_NODES) {
      for (const container of selectContainers(sources, rig, pose, options)) {
        for (const mesh of meshesOf(container.node)) {
          const tag = container.name.tag ?? tagOf(mesh, container.node);
          if (tag !== null && hidden.has(tag)) {
            continue;
          }
          const geometry = mesh.geometry.clone();
          if (!mesh.matrixWorld.equals(IDENTITY)) {
            geometry.applyMatrix4(mesh.matrixWorld);
          }
          if (container.name.options.fit !== undefined && container.name.options.fit !== 'scaled') {
            // a baked fit (option `fit`): the part was built on the real body, so the node scale must not apply
            const [sx, sy, sz] = placements[rig].scale;
            geometry.scale(1 / sx, 1 / sy, 1 / sz);
          }
          const source = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
          const built = new Mesh(geometry, mapMaterial(source, context, box));
          built.name = tag ? `${entry.part.id}:${tag}` : entry.part.id;
          rigs[rig].add(built);
          tris += triangles(geometry);
        }
      }
    }
  });

  const scene = new Group();
  scene.name = `character-${look.id}`;
  scene.add(root);

  return {
    scene,
    root,
    texture,
    atlas: image,
    tris,
    missing,
    dispose() {
      const geometries = new Set<BufferGeometry>();
      scene.traverse((object) => {
        const mesh = object as Mesh;
        if (mesh.isMesh) {
          geometries.add(mesh.geometry);
        }
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of [...box.cache.values(), ...box.fx.values(), atlasMaterial]) material.dispose();
      texture.dispose();
      scene.clear();
    }
  };
}
