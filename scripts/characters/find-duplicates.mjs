#!/usr/bin/env node
/**
 * Find duplicate parts in the built library. Read-only, no Blender.
 *
 *   node scripts/characters/find-duplicates.mjs
 *   node scripts/characters/find-duplicates.mjs --out design-shots/round-1212/W19/duplicates.md
 *
 * Reads `parts/index.json` and every glb it points at under `public/room3d/habbo/parts/`
 * (meshopt-compressed; decoded with the `meshoptimizer` dev dependency), then reports:
 *
 *   - exact duplicates: built glbs byte-identical, or same geometry and paint. Geometry is
 *     compared as a triangle soup with positions quantized to 0.1 mm, so a rebuild with a
 *     different vertex order still matches; paint is the material colour factors.
 *   - near duplicates: same slot and node layout, META tags and shape close (the shape comes
 *     from the index node boxes and triangle counts) or the same geometry with different paint.
 *     These are listed for the owner, never applied.
 *
 * The report is markdown: groups, ids, byte sizes, triangle counts and the reason. Exit 0 always
 * (it is a report, not a gate); exit 2 on bad usage.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder } from 'meshoptimizer/decoder';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_OUT = path.join(ROOT, 'design-shots', 'round-1212', 'W19', 'duplicates.md');

const args = process.argv.slice(2);
let out = DEFAULT_OUT;
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--out') {
    out = path.resolve(args[(i += 1)] ?? '');
  } else if (arg === '--help' || arg === '-h') {
    console.log(readFileSyncUsage());
    process.exit(0);
  } else {
    console.error(`unknown option ${arg}`);
    process.exit(2);
  }
}

function readFileSyncUsage() {
  return [
    'usage: node scripts/characters/find-duplicates.mjs [--out <file.md>]',
    '',
    '  --out <file>  report path, default design-shots/round-1212/W19/duplicates.md',
  ].join('\n');
}

const sha = (data) => createHash('sha256').update(data).digest('hex');
const round = (n, digits = 4) => Number(n.toFixed(digits));

// ------------------------------------------------------------------ GLB reading

function parseGlb(buffer) {
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset < buffer.length) {
    const length = buffer.readUInt32LE(offset);
    const type = buffer.readUInt32LE(offset + 4);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(data.toString('utf8'));
    else if (type === 0x004e4942) bin = data;
    offset += 8 + length;
  }
  if (!json || !bin) throw new Error('not a GLB with a JSON and BIN chunk');
  return { json, bin };
}

/** Meshopt compresses the buffers; decode them the same way decompress-glb.mjs does. */
async function decompress(json, bin) {
  if (!(json.extensionsUsed ?? []).includes('EXT_meshopt_compression')) return { json, views: json.bufferViews, bin };
  await MeshoptDecoder.ready;
  const chunks = [];
  let cursor = 0;
  const views = json.bufferViews.map((view) => {
    const ext = view.extensions?.EXT_meshopt_compression;
    let bytes;
    if (ext) {
      bytes = new Uint8Array(ext.count * ext.byteStride);
      const encoded = new Uint8Array(bin.buffer, bin.byteOffset + (ext.byteOffset ?? 0), ext.byteLength);
      MeshoptDecoder.decodeGltfBuffer(bytes, ext.count, ext.byteStride, encoded, ext.mode, ext.filter ?? 'NONE');
    } else {
      bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    }
    const padded = Buffer.alloc(Math.ceil(bytes.length / 4) * 4);
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).copy(padded);
    const item = { buffer: 0, byteOffset: cursor, byteLength: bytes.length };
    chunks.push(padded);
    cursor += padded.length;
    return item;
  });
  return { json, views, bin: Buffer.concat(chunks) };
}

const COMPONENT = {
  5120: { read: 'readInt8', size: 1 },
  5121: { read: 'readUInt8', size: 1 },
  5122: { read: 'readInt16LE', size: 2 },
  5123: { read: 'readUInt16LE', size: 2 },
  5125: { read: 'readUInt32LE', size: 4 },
  5126: { read: 'readFloatLE', size: 4 },
};
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function accessor(json, views, bin, index) {
  const item = json.accessors[index];
  const view = views[item.bufferView];
  const spec = COMPONENT[item.componentType];
  const count = COMPONENTS[item.type];
  if (!spec) throw new Error(`unsupported component type ${item.componentType}`);
  const stride = view.byteStride ?? spec.size * count;
  const base = (view.byteOffset ?? 0) + (item.byteOffset ?? 0);
  const values = [];
  for (let i = 0; i < item.count; i += 1) {
    const at = base + i * stride;
    const one = [];
    for (let c = 0; c < count; c += 1) one.push(bin[spec.read](at + c * spec.size));
    values.push(one);
  }
  return values;
}

/**
 * One part pose as the report needs it:
 *   triangles: every triangle as three quantized positions, sorted; used for the geometry hash
 *   paintTris: material signature -> triangles, for the geometry-and-paint hash
 *   area: total surface in m^2
 */
function meshSignature(json, views, bin) {
  const materials = (json.materials ?? []).map((material) => ({
    name: material.name ?? '',
    colour: (material.pbrMetallicRoughness?.baseColorFactor ?? []).map((n) => round(n, 5)),
  }));
  const triangles = [];
  const paintTris = new Map();
  let area = 0;
  const key = (v) => v.map((n) => round(n, 4)).join(',');
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      const positions = accessor(json, views, bin, primitive.attributes.POSITION).map((p) =>
        p.map((n) => round(n, 4))
      );
      const indices = accessor(json, views, bin, primitive.indices).map((i) => i[0]);
      const material = materials[primitive.material ?? 0] ?? { name: '', colour: [] };
      const materialKey = `${material.name}|${material.colour.join(',')}`;
      if (!paintTris.has(materialKey)) paintTris.set(materialKey, []);
      for (let i = 0; i + 2 < indices.length; i += 3) {
        const tri = [positions[indices[i]], positions[indices[i + 1]], positions[indices[i + 2]]];
        const sorted = [...tri].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
        triangles.push(sorted.map(key).join('|'));
        paintTris.get(materialKey).push(sorted.map(key).join('|'));
        area += triangleArea(tri[0], tri[1], tri[2]);
      }
    }
  }
  const hash = (lines) => sha(lines.sort().join('\n'));
  return {
    geometryHash: hash(triangles),
    paintHash: sha(
      [...paintTris.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([material, tris]) => `${material}\n${hash(tris)}`)
        .join('\n')
    ),
    materialNames: materials.map((m) => m.name).sort(),
    area,
  };
}

function triangleArea(a, b, c) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return 0.5 * Math.hypot(...cross);
}

async function readPose(file) {
  const data = await readFile(file);
  const parsed = parseGlb(data);
  const { json, views, bin } = await decompress(parsed.json, parsed.bin);
  return { bytes: data.length, ...meshSignature(json, views, bin) };
}

// ------------------------------------------------------------------ index helpers

const rigName = (name) => name.replace(/#.*$/, '');

function nodeShape(entry) {
  const nodes = new Map();
  for (const [name, node] of Object.entries(entry.nodes ?? {})) {
    const key = rigName(name);
    const current = nodes.get(key) ?? { tris: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    current.tris += node.tris;
    for (let i = 0; i < 3; i += 1) {
      current.min[i] = Math.min(current.min[i], node.min[i]);
      current.max[i] = Math.max(current.max[i], node.max[i]);
    }
    nodes.set(key, current);
  }
  return nodes;
}

function totalTris(entry) {
  return Object.values(entry.nodes ?? {}).reduce((sum, node) => sum + node.tris, 0);
}

function jaccard(a, b) {
  const left = new Set(a);
  const right = new Set(b);
  let common = 0;
  for (const item of left) if (right.has(item)) common += 1;
  return common / Math.max(1, new Set([...left, ...right]).size);
}

const tokens = (id) => id.split('-');

function channelsOf(entry) {
  return Object.entries(entry.channels ?? {})
    .map(([name, channel]) => `${name}:${channel.family}`)
    .sort();
}

function sameMeta(a, b) {
  return (
    JSON.stringify([
      a.category,
      a.slots,
      a.occupies ?? [],
      a.options ?? {},
      a.patterns ?? [],
      a.tags ?? [],
      a.hides ?? [],
      a.conflicts ?? [],
      a.layer ?? 0,
      a.seated ?? 'show',
      channelsOf(a),
    ]) ===
    JSON.stringify([
      b.category,
      b.slots,
      b.occupies ?? [],
      b.options ?? {},
      b.patterns ?? [],
      b.tags ?? [],
      b.hides ?? [],
      b.conflicts ?? [],
      b.layer ?? 0,
      b.seated ?? 'show',
      channelsOf(b),
    ])
  );
}

/** Max difference in cm between the node boxes of two parts, over the rig nodes they share. */
function shapeDistance(a, b) {
  const left = nodeShape(a);
  const right = nodeShape(b);
  if (left.size !== right.size) return null;
  let distance = 0;
  for (const [name, node] of left) {
    const other = right.get(name);
    if (!other) return null;
    for (let i = 0; i < 3; i += 1) {
      distance = Math.max(distance, Math.abs(node.min[i] - other.min[i]), Math.abs(node.max[i] - other.max[i]));
    }
  }
  return distance * 100;
}

// ------------------------------------------------------------------ the scan

const indexPath = path.join(ROOT, 'parts', 'index.json');
const partsDir = path.join(ROOT, 'public', 'room3d', 'habbo', 'parts');
const index = JSON.parse(await readFile(indexPath, 'utf8'));
const entries = index.parts;

const parts = new Map();
for (const [id, entry] of Object.entries(entries)) {
  const poses = {};
  let bytes = 0;
  for (const [pose, rel] of Object.entries(entry.files ?? {})) {
    if (!rel) continue;
    const file = path.join(partsDir, rel);
    const signature = await readPose(file);
    poses[pose] = signature;
    bytes += signature.bytes;
  }
  const tris = totalTris(entry);
  parts.set(id, { id, entry, poses, bytes, tris, shape: nodeShape(entry) });
}

// 1. byte-identical built glbs: every pose file of one part matches the other part's file
const signatures = new Map();
for (const part of parts.values()) {
  const files = [];
  for (const [pose, rel] of Object.entries(part.entry.files ?? {})) {
    if (!rel) continue;
    const data = await readFile(path.join(partsDir, rel));
    files.push({ pose, rel, bytes: data.length, hash: sha(data) });
  }
  signatures.set(part.id, files);
}
const byteGroups = new Map();
{
  const seen = new Map();
  for (const part of parts.values()) {
    const files = signatures.get(part.id);
    if (files.length === 0) continue;
    const key = files
      .map((file) => `${file.pose}:${file.hash}`)
      .sort()
      .join('|');
    const bucket = seen.get(key) ?? [];
    bucket.push(part.id);
    seen.set(key, bucket);
  }
  for (const ids of seen.values()) {
    if (ids.length < 2) continue;
    const slots = new Set(ids.map((id) => entries[id].slots.join(',')));
    if (slots.size !== 1) continue;
    if (!ids.every((id) => sameMeta(entries[ids[0]], entries[id]))) continue;
    byteGroups.set(ids.slice().sort().join('+'), { ids: ids.slice().sort(), files: signatures.get(ids[0]) });
  }
}

// 2. geometry and paint identical, all poses, same category and slot
const visualPairs = [];
const visualList = [...parts.values()];
for (let i = 0; i < visualList.length; i += 1) {
  for (let j = i + 1; j < visualList.length; j += 1) {
    const left = visualList[i];
    const right = visualList[j];
    if (left.entry.category !== right.entry.category) continue;
    if (left.entry.slots.join(',') !== right.entry.slots.join(',')) continue;
    const poses = Object.keys(left.poses);
    if (poses.length === 0 || poses.length !== Object.keys(right.poses).length) continue;
    if (!poses.every((pose) => right.poses[pose])) continue;
    const sameGeometry = poses.every((pose) => left.poses[pose].geometryHash === right.poses[pose].geometryHash);
    const samePaint = poses.every((pose) => left.poses[pose].paintHash === right.poses[pose].paintHash);
    if (sameGeometry && samePaint && sameMeta(left.entry, right.entry)) visualPairs.push([left.id, right.id]);
  }
}
const visualGroups = new Map();
{
  const parent = new Map();
  const find = (id) => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root);
    while (parent.get(id) !== root) {
      const next = parent.get(id);
      parent.set(id, root);
      id = next;
    }
    return root;
  };
  for (const [id] of visualPairs) if (!parent.has(id)) parent.set(id, id);
  for (const [a, b] of visualPairs) {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const left = find(a);
    const right = find(b);
    if (left !== right) parent.set(left, right);
  }
  const groups = new Map();
  for (const [id] of visualPairs) {
    const root = find(id);
    if (!groups.has(root)) groups.set(root, new Set());
    groups.get(root).add(id);
  }
  for (const ids of groups.values()) {
    if (ids.size > 1) visualGroups.set([...ids].sort().join('+'), [...ids].sort());
  }
}

// 3. near duplicates: same category and slot; same shape or close tags and boxes
const pairs = [];
const partList = [...parts.values()];
for (let i = 0; i < partList.length; i += 1) {
  for (let j = i + 1; j < partList.length; j += 1) {
    const left = partList[i];
    const right = partList[j];
    const a = left.entry;
    const b = right.entry;
    if (a.category !== b.category) continue;
    if (a.slots.join(',') !== b.slots.join(',')) continue;
    const distance = shapeDistance(a, b);
    if (distance === null) continue;
    const triRatio = Math.abs(left.tris - right.tris) / Math.max(1, left.tris, right.tris);
    const tags = jaccard(a.tags ?? [], b.tags ?? []);
    const names = jaccard(tokens(left.id), tokens(right.id));
    const channels = JSON.stringify(channelsOf(a)) === JSON.stringify(channelsOf(b));
    const common = Object.keys(left.poses).filter((pose) => right.poses[pose]);
    const sameGeometry = common.length > 0 && common.every((pose) => left.poses[pose].geometryHash === right.poses[pose].geometryHash);
    const samePaint = common.length > 0 && common.every((pose) => left.poses[pose].paintHash === right.poses[pose].paintHash);
    const meta = sameMeta(a, b);
    if (sameGeometry && samePaint && meta) continue; // exact, handled above
    const reasons = [];
    if (sameGeometry && samePaint) reasons.push('same geometry and paint, different META tags or channels');
    else if (sameGeometry) reasons.push('same geometry in every pose, different paint');
    if (triRatio <= 0.12 && distance <= 1.5 && tags >= 0.75) reasons.push('META tags and shape near-identical (tris within 12%, boxes within 1.5 cm)');
    if (triRatio <= 0.15 && distance <= 1.2 && (tags >= 0.5 || names >= 0.5)) reasons.push('shape near-identical, overlapping tags or id words');
    if (triRatio === 0 && distance <= 1.5 && channels && names >= 0.5 && !sameGeometry) reasons.push('same triangle count and node boxes, same channels, id words overlap');
    if (reasons.length === 0) continue;
    pairs.push({ a: left.id, b: right.id, distance, triRatio, tags, names, channels, sameGeometry, samePaint, reasons });
  }
}

// connected components so a family of look-alikes is one group
const parent = new Map();
const find = (id) => {
  let root = id;
  while (parent.get(root) !== root) root = parent.get(root);
  while (parent.get(id) !== root) {
    const next = parent.get(id);
    parent.set(id, root);
    id = next;
  }
  return root;
};
for (const pair of pairs) {
  for (const id of [pair.a, pair.b]) if (!parent.has(id)) parent.set(id, id);
  const left = find(pair.a);
  const right = find(pair.b);
  if (left !== right) parent.set(left, right);
}
const nearGroups = new Map();
for (const pair of pairs) {
  const root = find(pair.a);
  if (!nearGroups.has(root)) nearGroups.set(root, { ids: new Set(), pairs: [] });
  nearGroups.get(root).ids.add(pair.a);
  nearGroups.get(root).ids.add(pair.b);
  nearGroups.get(root).pairs.push(pair);
}

// ------------------------------------------------------------------ report

const exactGroups = [];
for (const group of byteGroups.values()) {
  const compatible = group.ids.every((id) => sameMeta(entries[group.ids[0]], entries[id]));
  if (compatible) exactGroups.push({ ids: group.ids, reason: 'built glbs byte-identical', files: group.files });
}
for (const [key, ids] of visualGroups) {
  if (byteGroups.has(key)) continue;
  exactGroups.push({ ids, reason: 'geometry and paint identical' });
}

const fmt = (n) => n.toLocaleString('en-US');
const name = (id) => entries[id]?.name ?? id;
const bytesOf = (id) => parts.get(id)?.bytes ?? 0;
const block = (id) => `${id} (${name(id)})`;

const lines = [];
lines.push('# Part library duplicates');
lines.push('');
lines.push(`Generated by \`scripts/characters/find-duplicates.mjs\` on ${new Date().toISOString().slice(0, 10)}.`);
lines.push(`${parts.size} parts, ${Object.values(entries).reduce((sum, entry) => sum + (entry.bytes ?? 0), 0).toLocaleString('en-US')} bytes.`);
lines.push('');
lines.push('Method: byte hashes of the built glbs; then the meshopt-decoded triangle soup with');
lines.push('positions quantized to 0.1 mm and the material colour factors (geometry and paint),');
lines.push('per pose. Near duplicates compare the index node boxes, triangle counts, META tags');
lines.push('and channel families, and are listed for the owner only: they are never applied.');
lines.push('');
lines.push('## Exact duplicates');
lines.push('');
if (exactGroups.length === 0) {
  lines.push('None. No two parts of the same slot have byte-identical glbs or the same geometry and paint.');
  lines.push('');
} else {
  for (const group of exactGroups) {
    lines.push(`### ${group.reason}`);
    lines.push('');
    lines.push('| id | name | slot | tris | bytes |');
    lines.push('|---|---|---|---:|---:|');
    for (const id of [...group.ids].sort()) {
      lines.push(`| \`${id}\` | ${name(id)} | ${entries[id].slots.join(', ')} | ${fmt(parts.get(id).tris)} | ${fmt(bytesOf(id))} |`);
    }
    lines.push('');
    if (group.files) {
      lines.push('Identical files:');
      for (const file of group.files) lines.push(`- \`${file.rel}\` (${fmt(file.bytes)} bytes)`);
      lines.push('');
    }
    const kept = [...group.ids].sort()[0];
    lines.push(`Suggested keep: \`${kept}\`; map the others through \`parts/aliases.json\` after checking the looks.`);
    lines.push('');
  }
}

lines.push('## Near duplicates (needs owner eyes)');
lines.push('');
lines.push('These are close, not identical. Applying any of them would change how a saved look wears');
lines.push('the part, so they stay untouched until the owner picks a keeper.');
lines.push('');
if (nearGroups.size === 0) {
  lines.push('None.');
} else {
  let number = 0;
  for (const group of [...nearGroups.values()].sort((a, b) => a.ids.size - b.ids.size)) {
    number += 1;
    const ids = [...group.ids].sort();
    lines.push(`### Group ${number}: ${ids.map((id) => `\`${id}\``).join(', ')}`);
    lines.push('');
    lines.push('| id | name | slot | tris | bytes | tags |');
    lines.push('|---|---|---|---:|---:|---|');
    for (const id of ids) {
      const entry = entries[id];
      lines.push(
        `| \`${id}\` | ${name(id)} | ${entry.slots.join(', ')} | ${fmt(parts.get(id).tris)} | ${fmt(bytesOf(id))} | ${(entry.tags ?? []).join(', ')} |`
      );
    }
    lines.push('');
    const reasons = new Set();
    for (const pair of group.pairs) {
      const detail = `${pair.a} / ${pair.b}: ${pair.reasons.join('; ')} (boxes ${pair.distance.toFixed(2)} cm, tris ${(pair.triRatio * 100).toFixed(0)}%, tags ${(pair.tags * 100).toFixed(0)}%)`;
      reasons.add(detail);
    }
    for (const reason of [...reasons].sort()) lines.push(`- ${reason}`);
    lines.push('');
  }
}

lines.push('## Notes');
lines.push('');
lines.push('- Exact duplicates are the only ones a consolidation may merge, and only after the built-in');
lines.push('  looks in `characters/*.json` resolve through `parts/aliases.json` without a visible change.');
lines.push('- A merge keeps one id, removes the other source and glbs, maps the old id to the kept one in');
lines.push('  `parts/aliases.json`, then regenerates `parts/index.json`, both `index.slim.json` copies,');
lines.push('  `pack.json` and the thumbnails.');
lines.push('');

await mkdir(path.dirname(out), { recursive: true });
const { writeFile } = await import('node:fs/promises');
await writeFile(out, `${lines.join('\n')}`);
console.log(`${exactGroups.length} exact groups, ${nearGroups.size} near groups, ${parts.size} parts`);
console.log(`wrote ${out}`);
