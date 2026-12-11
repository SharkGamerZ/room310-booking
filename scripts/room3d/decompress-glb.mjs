#!/usr/bin/env node
/**
 * Inverse of compress-glb.mjs: write plain copies of meshopt-compressed glbs.
 *
 *   node scripts/room3d/decompress-glb.mjs <source-dir> <out-dir>
 *
 * The Blender importer has no meshopt support, so the diorama exporters
 * (scripts/room3d/diorama/toy_*.py) read the habbo glbs from a plain copy.
 * They find it through TOY_SRC=<out-dir>. manifest.json files are copied as they are. Source files are never touched;
 * the out dir keeps the same relative layout.
 */

import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MeshoptDecoder } from 'meshoptimizer/decoder';

const align = (value, to = 4) => Math.ceil(value / to) * to;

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
  return { json, bin };
}

function buildGlb(json, bin) {
  const jsonBytes = Buffer.from(JSON.stringify(json), 'utf8');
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

async function decompress(source) {
  const { json, bin } = parseGlb(source);
  if (!(json.extensionsUsed ?? []).includes('EXT_meshopt_compression')) {
    return source;
  }
  await MeshoptDecoder.ready;
  const chunks = [];
  let cursor = 0;
  const views = json.bufferViews.map((view) => {
    const ext = view.extensions?.EXT_meshopt_compression;
    let bytes;
    if (ext) {
      const stride = ext.byteStride;
      bytes = new Uint8Array(ext.count * stride);
      const encoded = new Uint8Array(bin.buffer, bin.byteOffset + (ext.byteOffset ?? 0), ext.byteLength);
      MeshoptDecoder.decodeGltfBuffer(bytes, ext.count, stride, encoded, ext.mode, ext.filter ?? 'NONE');
    } else {
      bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    }
    const padded = Buffer.alloc(align(bytes.length));
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).copy(padded);
    const out = { ...view, buffer: 0, byteOffset: cursor, byteLength: bytes.length };
    delete out.extensions;
    chunks.push(padded);
    cursor += padded.length;
    return out;
  });
  json.bufferViews = views;
  const packed = Buffer.concat(chunks);
  json.buffers = [{ byteLength: packed.length }];
  const drop = new Set(['EXT_meshopt_compression']);
  json.extensionsUsed = (json.extensionsUsed ?? []).filter((e) => !drop.has(e));
  json.extensionsRequired = (json.extensionsRequired ?? []).filter((e) => !drop.has(e));
  if (json.extensionsRequired.length === 0) delete json.extensionsRequired;
  return buildGlb(json, packed);
}

async function walk(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else if (entry.name.endsWith('.glb') || entry.name.endsWith('.json')) files.push(full);
  }
  return files;
}

const [from, to] = process.argv.slice(2);
if (!from || !to) {
  console.error('usage: decompress-glb.mjs <source-dir> <out-dir>');
  process.exit(2);
}
if (!(await stat(from)).isDirectory()) {
  console.error('source must be a directory');
  process.exit(2);
}
let count = 0;
for (const file of (await walk(from)).sort()) {
  const out = path.join(to, path.relative(from, file));
  await mkdir(path.dirname(out), { recursive: true });
  const data = await readFile(file);
  await writeFile(out, file.endsWith('.glb') ? await decompress(data) : data);
  count += 1;
}
console.log(`decompressed ${count} glbs into ${to}`);
