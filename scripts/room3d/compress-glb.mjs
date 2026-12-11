#!/usr/bin/env node
/**
 * Compress the mesh data of the room glbs with EXT_meshopt_compression.
 *
 *   node scripts/room3d/compress-glb.mjs public/room3d            # every .glb below
 *   node scripts/room3d/compress-glb.mjs public/room3d/habbo/room.glb
 *   node scripts/room3d/compress-glb.mjs --check public/room3d    # report only
 *
 * Run it after every Blender export (the export.py scripts under scripts/room3d write
 * plain glbs). It is idempotent: a file that already uses EXT_meshopt_compression is
 * skipped, so re-running after a partial export only touches the new files.
 * The runtime (src/lib/room3d/index.ts) already installs three's
 * MeshoptDecoder, so the app loads these files unchanged.
 *
 * What changes: only the mesh vertex and index buffers. Nodes, materials,
 * names, embedded textures and every accessor's count/min/max stay as they
 * were. The accessors of one kind across all primitives are packed into one
 * stream, which compresses far better than ~900 tiny buffers:
 *   POSITION   float32 x3, exponential filter, 22 mantissa bits (< 0.01 mm)
 *   NORMAL     int16 normalized x3 (+pad), octahedral filter, 16 bits
 *   COLOR_0, TEXCOORD_0: float32, lossless (texel centres must not move);
 *     exception: COLOR_0 of files under a `diorama/` folder keeps 10 mantissa
 *     bits (DIORAMA_COLOUR_BITS), which packs the baked light far better
 *     (room.glb 2.21 -> 1.91 MB) with a largest on-screen colour step of 2/255
 *   indices    lossless triangle codec
 * Every stream is decoded again and compared with the source before the file
 * is written; the script aborts without touching the file when a stream is off.
 * Compressed files are written in place (git keeps the originals).
 */

import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptDecoder } from 'meshoptimizer/decoder';

// 22 bits: 24 overflows the exponent range of the diorama's baked room.
const POSITION_BITS = Number(process.env.POSITION_BITS ?? 22);
const NORMAL_BITS = Number(process.env.NORMAL_BITS ?? 16);
// Diorama only: float32 vertex colours keep this many mantissa bits (the
// others are zeroed before meshopt, which then packs the repeated high bytes
// far better). 23 = lossless. Habbo colours stay exact: its materials are
// matched against a palette. 10 bits is a step of 1/1024 of the value, well
// under one 8-bit display level.
const DIORAMA_COLOUR_BITS = Number(process.env.DIORAMA_COLOUR_BITS ?? 10);

/** Zero the low mantissa bits of float32 values (in place), keeping `bits`. */
function truncateMantissa(floats, bits) {
  if (bits >= 23) {
    return floats;
  }
  const words = new Uint32Array(floats.buffer, floats.byteOffset, floats.length);
  const mask = (0xffffffff << (23 - bits)) >>> 0;
  const half = 1 << (22 - bits);
  for (let i = 0; i < words.length; i += 1) {
    // Round to nearest (a carry into the exponent is the right answer).
    words[i] = ((words[i] + half) & mask) >>> 0;
  }
  return floats;
}

const COMPONENT = {
  5120: { size: 1, array: Int8Array },
  5121: { size: 1, array: Uint8Array },
  5122: { size: 2, array: Int16Array },
  5123: { size: 2, array: Uint16Array },
  5125: { size: 4, array: Uint32Array },
  5126: { size: 4, array: Float32Array }
};
const TYPE_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function align(value, to = 4) {
  return Math.ceil(value / to) * to;
}

function parseGlb(buffer) {
  if (buffer.readUInt32LE(0) !== 0x46546c67) {
    throw new Error('not a glb');
  }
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
  if (!json || !bin) {
    throw new Error('glb without JSON or BIN chunk');
  }
  return { json, bin };
}

function buildGlb(json, bin) {
  // glTF floats are float32: nine significant digits round-trip them exactly,
  // and the exporter's 17-digit doubles are most of the JSON chunk.
  const short = (_key, value) =>
    typeof value === 'number' && !Number.isInteger(value) ? Number(value.toPrecision(9)) : value;
  const jsonBytes = Buffer.from(JSON.stringify(json, short), 'utf8');
  const jsonPadded = Buffer.concat([jsonBytes, Buffer.alloc(align(jsonBytes.length) - jsonBytes.length, 0x20)]);
  const binPadded = Buffer.concat([bin, Buffer.alloc(align(bin.length) - bin.length)]);
  const total = 12 + 8 + jsonPadded.length + 8 + binPadded.length;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonPadded.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonPadded.copy(out, 20);
  const binAt = 20 + jsonPadded.length;
  out.writeUInt32LE(binPadded.length, binAt);
  out.writeUInt32LE(0x004e4942, binAt + 4);
  binPadded.copy(out, binAt + 8);
  return out;
}

/** The accessor's elements as a tightly packed typed array. */
function readAccessor(json, bin, index) {
  const accessor = json.accessors[index];
  if (accessor.sparse) {
    throw new Error(`accessor ${index} is sparse`);
  }
  const view = json.bufferViews[accessor.bufferView];
  const comp = COMPONENT[accessor.componentType];
  const width = TYPE_COUNT[accessor.type];
  const stride = view.byteStride ?? comp.size * width;
  const base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const out = new comp.array(accessor.count * width);
  const source = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  for (let i = 0; i < accessor.count; i += 1) {
    for (let c = 0; c < width; c += 1) {
      const at = base + i * stride + c * comp.size;
      let value;
      switch (accessor.componentType) {
        case 5126: value = source.getFloat32(at, true); break;
        case 5125: value = source.getUint32(at, true); break;
        case 5123: value = source.getUint16(at, true); break;
        case 5122: value = source.getInt16(at, true); break;
        case 5121: value = source.getUint8(at); break;
        default: value = source.getInt8(at);
      }
      out[i * width + c] = value;
    }
  }
  return out;
}

/** Group key and codec for one accessor, by the attribute it serves. */
function streamPlan(semantic, accessor) {
  if (semantic === 'POSITION' && accessor.componentType === 5126 && accessor.type === 'VEC3') {
    return { kind: 'position', componentType: 5126, type: 'VEC3', stride: 12 };
  }
  if (semantic === 'NORMAL' && accessor.componentType === 5126 && accessor.type === 'VEC3') {
    return { kind: 'normal', componentType: 5122, type: 'VEC3', stride: 8 };
  }
  // COLOR_0 stays float32 and lossless: uint16 normalized colours measured
  // slower to draw on a software rasteriser than the original float32 ones.
  const comp = COMPONENT[accessor.componentType];
  const width = TYPE_COUNT[accessor.type];
  const stride = align(comp.size * width);
  return { kind: `plain-${semantic}`, componentType: accessor.componentType, type: accessor.type, stride };
}

async function compress(file, { checkOnly }) {
  const source = await readFile(file);
  const { json, bin } = parseGlb(source);
  if ((json.extensionsUsed ?? []).includes('EXT_meshopt_compression')) {
    return { file, skipped: 'already compressed', before: source.length, after: source.length };
  }
  if (checkOnly) {
    return { file, skipped: 'would compress', before: source.length, after: source.length };
  }

  // Which accessors are mesh data, and for which attribute.
  const meshAccessors = new Map(); // accessor index -> { semantic } | { indices: true }
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      for (const [semantic, index] of Object.entries(primitive.attributes)) {
        meshAccessors.set(index, { semantic });
      }
      if (primitive.indices !== undefined) {
        meshAccessors.set(primitive.indices, { indices: true });
      }
      if (primitive.targets || primitive.extensions?.KHR_draco_mesh_compression) {
        throw new Error('morph targets and draco are not supported');
      }
    }
  }
  if (json.animations?.length || json.skins?.length) {
    throw new Error('animations and skins are not supported');
  }

  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;

  // Plan streams: accessors of one plan share one buffer view.
  const streams = new Map(); // key -> { plan, accessors: [{ index, data }], count }
  for (const [index, info] of meshAccessors) {
    const accessor = json.accessors[index];
    let key;
    let plan;
    if (info.indices) {
      if (accessor.componentType !== 5123 && accessor.componentType !== 5125) {
        throw new Error(`unsupported index type ${accessor.componentType}`);
      }
      plan = { kind: 'indices', componentType: accessor.componentType, type: 'SCALAR', stride: COMPONENT[accessor.componentType].size };
      key = `indices-${accessor.componentType}`;
    } else {
      plan = streamPlan(info.semantic, accessor);
      key = `${plan.kind}-${plan.componentType}-${plan.type}`;
    }
    if (!streams.has(key)) {
      streams.set(key, { key, plan, accessors: [], count: 0 });
    }
    const stream = streams.get(key);
    stream.accessors.push({ index, original: json.accessors[index] });
    stream.count += accessor.count;
  }

  // New binary: compressed streams first, then every untouched buffer view
  // (embedded images) copied through.
  const chunks = [];
  let cursor = 0;
  const pushChunk = (data) => {
    const padded = align(data.length);
    const buffer = Buffer.alloc(padded);
    Buffer.from(data.buffer, data.byteOffset, data.length).copy(buffer);
    const at = cursor;
    chunks.push(buffer);
    cursor += padded;
    return at;
  };

  const newViews = [];
  const fallbackBuffer = 1;
  let fallbackLength = 0;

  for (const stream of streams.values()) {
    const { plan } = stream;
    const bytes = stream.count * plan.stride;
    const decoded = new Uint8Array(bytes);
    let element = 0;
    let encoded;
    let filter = 'NONE';
    let mode = 'ATTRIBUTES';

    if (plan.kind === 'indices') {
      const Array_ = COMPONENT[plan.componentType].array;
      const all = new Array_(stream.count);
      for (const { index } of stream.accessors) {
        const data = readAccessor(json, bin, index);
        all.set(data, element);
        json.accessors[index].byteOffset = element * plan.stride;
        element += data.length;
      }
      new Uint8Array(decoded.buffer).set(new Uint8Array(all.buffer, all.byteOffset, all.byteLength));
      encoded = MeshoptEncoder.encodeGltfBuffer(new Uint8Array(all.buffer, all.byteOffset, all.byteLength), stream.count, plan.stride, 'TRIANGLES');
      mode = 'TRIANGLES';
    } else if (plan.kind === 'position') {
      const floats = new Float32Array(stream.count * 3);
      for (const { index } of stream.accessors) {
        const data = readAccessor(json, bin, index);
        floats.set(data, element * 3);
        json.accessors[index].byteOffset = element * plan.stride;
        element += data.length / 3;
      }
      const filtered = MeshoptEncoder.encodeFilterExp(floats, stream.count, plan.stride, POSITION_BITS, 'Separate');
      decoded.set(filtered);
      encoded = MeshoptEncoder.encodeGltfBuffer(filtered, stream.count, plan.stride, 'ATTRIBUTES');
      filter = 'EXPONENTIAL';
      stream.reference = floats;
    } else if (plan.kind === 'normal') {
      const floats = new Float32Array(stream.count * 4);
      for (const { index } of stream.accessors) {
        const data = readAccessor(json, bin, index);
        for (let i = 0; i < data.length / 3; i += 1) {
          floats[(element + i) * 4] = data[i * 3];
          floats[(element + i) * 4 + 1] = data[i * 3 + 1];
          floats[(element + i) * 4 + 2] = data[i * 3 + 2];
          floats[(element + i) * 4 + 3] = 0;
        }
        json.accessors[index].byteOffset = element * plan.stride;
        element += data.length / 3;
      }
      const filtered = MeshoptEncoder.encodeFilterOct(floats, stream.count, plan.stride, NORMAL_BITS);
      decoded.set(filtered);
      encoded = MeshoptEncoder.encodeGltfBuffer(filtered, stream.count, plan.stride, 'ATTRIBUTES');
      filter = 'OCTAHEDRAL';
      stream.reference = floats;
    } else {
      // Lossless: pad each element to a multiple of 4 bytes.
      const comp = COMPONENT[plan.componentType];
      const width = TYPE_COUNT[plan.type];
      const rowBytes = comp.size * width;
      for (const { index } of stream.accessors) {
        const data = readAccessor(json, bin, index);
        const count = json.accessors[index].count;
        if (plan.kind === 'plain-COLOR_0' && plan.componentType === 5126 && /[\\/]diorama[\\/]/.test(file)) {
          truncateMantissa(data, DIORAMA_COLOUR_BITS);
        }
        const raw = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        for (let i = 0; i < count; i += 1) {
          decoded.set(raw.subarray(i * rowBytes, (i + 1) * rowBytes), (element + i) * plan.stride);
        }
        json.accessors[index].byteOffset = element * plan.stride;
        element += count;
      }
      encoded = MeshoptEncoder.encodeGltfBuffer(decoded, stream.count, plan.stride, 'ATTRIBUTES');
    }

    // Round trip: the compressed stream must decode to what was filtered.
    const check = new Uint8Array(bytes);
    MeshoptDecoder.decodeGltfBuffer(check, stream.count, plan.stride, encoded, mode, filter);
    if (plan.kind === 'position') {
      const out = new Float32Array(check.buffer);
      let worst = 0;
      for (let i = 0; i < stream.reference.length; i += 1) {
        worst = Math.max(worst, Math.abs(out[i] - stream.reference[i]));
      }
      stream.error = worst;
      if (worst > 1e-3) throw new Error(`${file}: position error ${worst}`);
    } else if (plan.kind === 'normal') {
      const out = new Int16Array(check.buffer);
      let worst = 0;
      for (let i = 0; i < stream.count; i += 1) {
        for (let c = 0; c < 3; c += 1) {
          worst = Math.max(worst, Math.abs(out[i * 4 + c] / 32767 - stream.reference[i * 4 + c]));
        }
      }
      stream.error = worst;
      if (worst > 2e-3) throw new Error(`${file}: normal error ${worst}`);
    } else if (plan.kind === 'indices') {
      // The index codec keeps triangle order but may rotate the corners of a
      // triangle (a b c -> b c a): same triangle, same winding.
      const Array_ = COMPONENT[plan.componentType].array;
      const got = new Array_(check.buffer);
      const want = new Array_(decoded.buffer);
      const canon = (t, at) => {
        const tri = [t[at], t[at + 1], t[at + 2]];
        const low = tri.indexOf(Math.min(...tri));
        return `${tri[low]},${tri[(low + 1) % 3]},${tri[(low + 2) % 3]}`;
      };
      for (let at = 0; at < want.length; at += 3) {
        if (canon(got, at) !== canon(want, at)) throw new Error(`${file}: index stream differs at triangle ${at / 3}`);
      }
    } else {
      for (let i = 0; i < bytes; i += 1) {
        if (check[i] !== decoded[i]) throw new Error(`${file}: ${plan.kind} stream differs at byte ${i}`);
      }
    }

    const at = pushChunk(encoded);
    const viewIndex = newViews.length;
    newViews.push({
      buffer: fallbackBuffer,
      byteOffset: fallbackLength,
      byteLength: bytes,
      byteStride: plan.kind === 'indices' ? undefined : plan.stride,
      target: plan.kind === 'indices' ? 34963 : 34962,
      extensions: {
        EXT_meshopt_compression: {
          buffer: 0,
          byteOffset: at,
          byteLength: encoded.length,
          byteStride: plan.stride,
          mode,
          filter,
          count: stream.count
        }
      }
    });
    fallbackLength += align(bytes);

    for (const { index } of stream.accessors) {
      const accessor = json.accessors[index];
      accessor.bufferView = viewIndex;
      accessor.componentType = plan.componentType;
      if (plan.kind === 'normal') {
        accessor.normalized = true;
      }
      accessor.type = plan.type;
    }
  }

  // Copy through the buffer views that are not mesh data (embedded images).
  const used = new Set(json.accessors.filter((a, i) => !meshAccessors.has(i) && a.bufferView !== undefined).map((a) => a.bufferView));
  for (const image of json.images ?? []) {
    if (image.bufferView !== undefined) used.add(image.bufferView);
  }
  const remap = new Map();
  for (const viewIndex of used) {
    const view = json.bufferViews[viewIndex];
    const slice = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const at = pushChunk(slice);
    remap.set(viewIndex, newViews.length);
    const copy = { ...view, buffer: 0, byteOffset: at };
    newViews.push(copy);
  }
  for (const image of json.images ?? []) {
    if (image.bufferView !== undefined) image.bufferView = remap.get(image.bufferView);
  }
  for (const [i, accessor] of json.accessors.entries()) {
    if (!meshAccessors.has(i) && accessor.bufferView !== undefined) {
      accessor.bufferView = remap.get(accessor.bufferView);
    }
  }

  json.bufferViews = newViews.map((view) => {
    const out = { ...view };
    if (out.byteStride === undefined) delete out.byteStride;
    return out;
  });
  const packed = Buffer.concat(chunks);
  json.buffers = [
    { byteLength: packed.length },
    { byteLength: fallbackLength, extensions: { EXT_meshopt_compression: { fallback: true } } }
  ];
  const used_ = new Set(json.extensionsUsed ?? []);
  used_.add('EXT_meshopt_compression');
  used_.add('KHR_mesh_quantization');
  json.extensionsUsed = [...used_];
  json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), 'EXT_meshopt_compression', 'KHR_mesh_quantization'])];

  const out = buildGlb(json, packed);
  await writeFile(file, out);
  const stats = [...streams.values()].map((s) => `${s.plan.kind}${s.error !== undefined ? ` err ${s.error.toExponential(1)}` : ''}`);
  return { file, before: source.length, after: out.length, streams: stats };
}

async function collect(target) {
  const info = await stat(target);
  if (info.isFile()) {
    return target.endsWith('.glb') ? [target] : [];
  }
  // furniture.glb is the Blender-built fallback: scripts/room3d/check_assets.py
  // re-imports it into Blender, whose importer has no meshopt support.
  const files = [];
  for (const entry of await readdir(target, { withFileTypes: true })) {
    if (entry.name === 'furniture.glb') {
      continue;
    }
    files.push(...(await collect(path.join(target, entry.name))));
  }
  return files;
}

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const targets = args.filter((arg) => !arg.startsWith('--'));
if (targets.length === 0) {
  console.error('usage: compress-glb.mjs [--check] <file-or-dir>...');
  process.exit(2);
}
let totalBefore = 0;
let totalAfter = 0;
for (const target of targets) {
  for (const file of (await collect(target)).sort()) {
    const result = await compress(file, { checkOnly });
    totalBefore += result.before;
    totalAfter += result.after;
    const note = result.skipped ? `(${result.skipped})` : `${result.streams.join(', ')}`;
    console.log(`${path.relative(process.cwd(), file)}: ${result.before} -> ${result.after} bytes ${note}`);
  }
}
console.log(`total ${totalBefore} -> ${totalAfter} bytes`);
