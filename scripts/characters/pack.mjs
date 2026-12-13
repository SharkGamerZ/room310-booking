#!/usr/bin/env node
/**
 * Pack the part library for the app.
 *
 *   node scripts/characters/pack.mjs            compress the part glbs, then write the packs
 *   node scripts/characters/pack.mjs --check    verify the packs on disk are what a pack run would write
 *   node scripts/characters/pack.mjs --all      pack every part, not only the ones the active set wears
 *
 * Run it after `build_parts.py`. Steps:
 *   1. meshopt compression of public/room3d/habbo/parts (scripts/room3d/compress-glb.mjs, idempotent, so a file
 *      build_parts.py already compressed is skipped).
 *   2. Roster pack: the glbs of every part a default character wears (`characters/<set>/*.json`, the set named
 *      in `characters/active-set.json`, default `room310`) in one file, so the room view loads all defaults with
 *      one request. With no looks yet it packs every part. A pack is the part glbs byte for byte, one after
 *      another (each is already meshopt compressed and keeps its own content hash), then gzipped as one stream
 *      (the glbs are mostly meshopt positions, which gzip still shrinks by 43%), plus a manifest:
 *        parts/pack.json        {version, hash, seated: {file, encoding, bytes, gzip}, stand: {...}, parts: {id: {...}}}
 *        parts/pack.seated.bin  gzip of the <id>.glb files, sorted by category then id
 *        parts/pack.stand.bin   gzip of the <id>.stand.glb files, same order (the room view never loads it)
 *      Why gzip here: Cloudflare Workers static assets serve a .bin as application/octet-stream and do not compress
 *      that type, so the raw pack went over the wire at 1.0 MB. The loader gunzips with the browser's own
 *      DecompressionStream (no code to ship). `bytes` and every part's `offset`/`bytes` describe the uncompressed
 *      stream; `gzip` is the size of the file. The loader slices a part out and hands it to GLTFLoader.parse.
 *   3. `parts/index.room.json`: the room page's small index, the same format as `index.slim.json` but only the
 *      entries of the packed parts and the tattoos the looks wear (tattoos are not packed). The loader falls back to the full index when a saved look wears another part.
 *   4. `public/room3d/habbo/characters.json` from the looks of the active set (no `$schema`, key order kept), when
 *      the set folder exists, plus `default-new` from `characters/default-new.json` (the look of a new person).
 *   5. Content hashes: sha256 (first 16 hex) of every glb, the packs and the manifest; the loader adds them to its
 *      URLs. Output carries no timestamps, so a rerun on unchanged input writes identical bytes.
 * Budgets (FORMAT.md section 9): roster pack at most 600 KB gzipped, whole library at most 2.5 MB.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const partsOut = path.join(root, 'public', 'room3d', 'habbo', 'parts');
const indexPath = path.join(root, 'parts', 'index.json');

const PACK_GZIP_LIMIT = 600 * 1024;
const LIBRARY_LIMIT = 4_000_000; // raised to 4 MB on 2026-12-12 (owner OK), keep equal to LIBRARY_BYTES in lib/formats.py

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const packAll = args.includes('--all');

const sha = (buffer) => createHash('sha256').update(buffer).digest('hex').slice(0, 16);
const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

function compress() {
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'scripts', 'room3d', 'compress-glb.mjs'), ...(checkOnly ? ['--check'] : []), partsOut],
    { cwd: root, encoding: 'utf8' }
  );
  if (result.status !== 0) {
    throw new Error(`compress-glb failed:\n${result.stdout}${result.stderr}`);
  }
}

async function activeLooks() {
  const setFile = path.join(root, 'characters', 'active-set.json');
  const set = existsSync(setFile) ? (await readJson(setFile)).set : 'room310';
  const folder = path.join(root, 'characters', set);
  if (!existsSync(folder)) {
    return { set, folder, looks: null };
  }
  const looks = [];
  for (const name of (await readdir(folder)).filter((n) => n.endsWith('.json')).sort()) {
    looks.push(await readJson(path.join(folder, name)));
  }
  return { set, folder, looks };
}

function wornIds(look) {
  // the head part named by body.head is worn too (the assembler loads it by that id)
  const ids = typeof look.body?.head === 'string' ? [look.body.head] : [];
  for (const item of Object.values(look.wear ?? {})) {
    if (item && typeof item === 'object' && typeof item.id === 'string') {
      ids.push(item.id);
    }
  }
  return ids;
}

/**
 * Tattoo ids of a look. They are not packed (the pack stays what it was), but the room index lists them, so the
 * room never fetches the full index for a look with a tattoo (`lookPartIds` in assemble.ts asks for them too).
 */
function tattooIds(look) {
  return (Array.isArray(look.tattoos) ? look.tattoos : [])
    .map((tattoo) => tattoo?.id)
    .filter((id) => typeof id === 'string');
}

async function main() {
  compress();
  const index = await readJson(indexPath);
  const parts = index.parts;
  const { set, looks } = await activeLooks();

  let ids;
  let scope;
  if (packAll || looks === null || looks.length === 0) {
    ids = Object.keys(parts);
    scope = 'every part (the active set has no looks yet)';
  } else {
    const used = new Set(['standard']);
    for (const look of looks) {
      wornIds(look).forEach((id) => used.add(id));
    }
    const missing = [...used].filter((id) => !parts[id]);
    ids = [...used].filter((id) => parts[id]);
    scope = `${ids.length} parts worn by ${looks.length} looks of set ${set}`;
    if (missing.length > 0) {
      console.log(`note: not built yet, left out of the pack: ${missing.join(', ')}`);
    }
  }
  // Same-category parts sit together: parts of one category share structure, and gzip finds it (about 3% smaller).
  ids.sort((a, b) => parts[a].category.localeCompare(parts[b].category) || a.localeCompare(b));

  const manifest = { version: 1, set, scope, parts: {} };
  const buffers = { seated: [], stand: [] };
  const offsets = { seated: 0, stand: 0 };
  const hashes = [];
  let libraryBytes = 0;
  for (const id of ids) {
    const entry = parts[id];
    const record = { category: entry.category, files: {} };
    for (const kind of ['seated', 'stand']) {
      const rel = entry.files[kind];
      if (!rel) {
        continue;
      }
      const data = await readFile(path.join(partsOut, rel));
      record.files[kind] = { file: rel, offset: offsets[kind], bytes: data.length, hash: sha(data) };
      hashes.push(`${id}:${kind}:${record.files[kind].hash}`);
      buffers[kind].push(data);
      offsets[kind] += data.length;
    }
    record.nodes = Object.keys(entry.nodes);
    manifest.parts[id] = record;
  }
  for (const entry of Object.values(parts)) {
    for (const rel of Object.values(entry.files)) {
      if (rel) {
        libraryBytes += (await readFile(path.join(partsOut, rel))).length;
      }
    }
  }

  const outputs = {};
  const rawPacks = {}; // file name -> the uncompressed pack, for --check (zlib output may differ between versions)
  for (const kind of ['seated', 'stand']) {
    const data = Buffer.concat(buffers[kind]);
    const packed = gzipSync(data, { level: 9 });
    outputs[`pack.${kind}.bin`] = packed;
    rawPacks[`pack.${kind}.bin`] = data;
    // `bytes` and `offset`s describe the uncompressed pack; `gzip` is the size of the file on disk and on the wire.
    manifest[kind] = { file: `pack.${kind}.bin`, encoding: 'gzip', bytes: data.length, gzip: packed.length, hash: sha(data) };
  }
  manifest.hash = sha(Buffer.from(hashes.join('\n')));
  manifest.libraryBytes = libraryBytes;
  outputs['pack.json'] = Buffer.from(`${JSON.stringify(manifest, null, 1)}\n`);

  // index.room.json: the full slim index without the parts the room never wears, same format and key order.
  const slim = await readJson(path.join(partsOut, 'index.slim.json'));
  const packed = new Set(ids);
  // Tattoos worn by a built-in look are listed (not packed): they load as single files, no full index needed.
  for (const look of looks ?? []) {
    tattooIds(look).filter((id) => slim.parts[id]).forEach((id) => packed.add(id));
  }
  const roomIndex = { ...slim, parts: {} };
  for (const [id, entry] of Object.entries(slim.parts)) {
    if (packed.has(id)) {
      roomIndex.parts[id] = entry;
    }
  }
  outputs['index.room.json'] = Buffer.from(`${JSON.stringify(roomIndex, null, 2)}\n`);

  if (manifest.seated.gzip > PACK_GZIP_LIMIT) {
    throw new Error(`roster pack is ${manifest.seated.gzip} bytes gzipped, limit ${PACK_GZIP_LIMIT}`);
  }
  if (libraryBytes > LIBRARY_LIMIT) {
    throw new Error(`library is ${libraryBytes} bytes, limit ${LIBRARY_LIMIT}`);
  }

  // characters.json: the defaults of the active set, `$schema` dropped, then `default-new` (T20: the look every new
  // person starts from, characters/default-new.json; not a roster member, its parts load as single files)
  if (looks !== null) {
    const characters = {};
    for (const look of looks) {
      // `consent` is a repo-file field (checked by characters:check); the browser never needs it
      const { $schema: _schema, consent: _consent, ...rest } = look;
      characters[rest.id] = rest;
    }
    const newLookFile = path.join(root, 'characters', 'default-new.json');
    if (existsSync(newLookFile)) {
      const { $schema: _schema, ...rest } = await readJson(newLookFile);
      if (rest.id !== 'default-new') {
        throw new Error(`characters/default-new.json must have the id "default-new", it has "${rest.id}"`);
      }
      characters[rest.id] = rest;
    }
    outputs['../characters.json'] = Buffer.from(`${JSON.stringify({ version: 1, set, characters }, null, 1)}\n`);
  }

  let stale = 0;
  for (const [name, data] of Object.entries(outputs)) {
    const file = path.join(partsOut, name);
    if (checkOnly) {
      let current = existsSync(file) ? await readFile(file) : null;
      let expected = data;
      if (name === 'pack.json') {
        // `gzip` is the size of the committed .bin file, which depends on the zlib version that wrote it (Node 22 and
        // Node 26 differ): check it against the file on disk instead of a fresh gzip.
        const wanted = JSON.parse(data.toString('utf8'));
        for (const kind of ['seated', 'stand']) {
          const bin = path.join(partsOut, `pack.${kind}.bin`);
          if (existsSync(bin)) wanted[kind].gzip = (await stat(bin)).size;
        }
        expected = Buffer.from(`${JSON.stringify(wanted, null, 1)}\n`);
      }
      if (current !== null && rawPacks[name]) {
        try {
          // the sliced pack must match; the gzip bytes themselves depend on the zlib version
          current = gunzipSync(current).equals(rawPacks[name]) ? data : current;
        } catch {
          // not gzip: stale, reported below
        }
      }
      if (current === null || !current.equals(expected)) {
        console.log(`out of date: ${path.relative(root, file)} (run pack.mjs)`);
        stale += 1;
      }
    } else {
      await writeFile(file, data);
    }
  }
  const mib = (n) => `${(n / 1024).toFixed(1)} KB`;
  console.log(
    `${scope}: seated pack ${mib(manifest.seated.bytes)} (${mib(manifest.seated.gzip)} gzip), ` +
      `stand pack ${mib(manifest.stand.bytes)}, library ${mib(libraryBytes)}, hash ${manifest.hash}`
  );
  if (checkOnly) {
    if (stale > 0) {
      process.exit(1);
    }
    console.log('packs are up to date');
  }
}

await main();
