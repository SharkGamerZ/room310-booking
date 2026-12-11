#!/usr/bin/env node
/**
 * Bundle budget check for the deferred 3D room.
 *
 * The app does not import `src/lib/room3d/index.ts` yet, so a plain
 * `npx vite build` has no chunk that contains three.js. In that case this
 * script builds the room entry on its own (into the gitignored design-shots
 * folder) and measures that, which is the chunk Task 7 will load on demand.
 * As soon as the app references the renderer, the checks run on dist/assets.
 *
 * Fails when any JavaScript chunk that contains three.js exceeds 180 KB gzip.
 */

import { readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIST_ASSETS = path.join(ROOT, 'dist/assets');
const AUX_OUT = path.join(ROOT, 'design-shots/room3d/task3/bundle-check');
const LIMIT = 180 * 1024;

async function jsFiles(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await jsFiles(full)));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(full);
    }
  }
  return files.sort();
}

/** Minified three.js keeps its "THREE.WebGLRenderer" style error strings. */
function containsThree(code) {
  return code.includes('THREE.WebGLRenderer') || code.includes('WebGLRenderer:');
}

async function measure(dir) {
  const rows = [];
  for (const file of await jsFiles(dir)) {
    const buffer = await readFile(file);
    const code = buffer.toString('utf8');
    rows.push({
      file: path.relative(ROOT, file),
      gzip: gzipSync(buffer, { level: 9 }).length,
      three: containsThree(code)
    });
  }
  return rows;
}

function printRows(rows) {
  for (const row of rows) {
    const marker = row.three ? '  [three.js]' : '';
    console.log(`  ${(row.gzip / 1024).toFixed(1).padStart(7)} KB gzip  ${row.file}${marker}`);
  }
}

await rm(AUX_OUT, { recursive: true, force: true });

let rows = await measure(DIST_ASSETS);
if (rows.length > 0) {
  console.log('dist/assets JavaScript chunks:');
  printRows(rows);
} else {
  console.log('dist/assets has no JavaScript chunks; run `npx vite build` first.');
}

let threeRows = rows.filter((row) => row.three);

if (threeRows.length === 0) {
  console.log(
    'No three.js chunk in dist/assets: the app does not import the room renderer yet.'
  );
  console.log('Building src/lib/room3d/index.ts as a separate entry to measure the deferred chunk...');
  await build({
    configFile: false,
    root: ROOT,
    logLevel: 'error',
    build: {
      outDir: AUX_OUT,
      emptyOutDir: true,
      minify: 'esbuild',
      target: 'es2022',
      lib: {
        entry: path.join(ROOT, 'src/lib/room3d/index.ts'),
        formats: ['es'],
        fileName: 'room3d-entry'
      },
      rollupOptions: {
        output: {
          entryFileNames: 'room3d-entry.js',
          chunkFileNames: 'room3d-chunk-[name]-[hash].js'
        }
      }
    }
  });
  rows = await measure(AUX_OUT);
  console.log('deferred room chunks:');
  printRows(rows);
  threeRows = rows.filter((row) => row.three);
}

if (threeRows.length === 0) {
  console.error('FAIL: no chunk containing three.js was produced, so the budget is unchecked.');
  process.exit(1);
}

const largest = threeRows.reduce((max, row) => (row.gzip > max.gzip ? row : max));
const limitKb = (LIMIT / 1024).toFixed(0);
const sizeKb = (largest.gzip / 1024).toFixed(1);

if (largest.gzip > LIMIT) {
  console.error(
    `FAIL: ${largest.file} is ${sizeKb} KB gzip, over the ${limitKb} KB three.js budget.`
  );
  process.exit(1);
}

console.log(`OK: largest three.js chunk ${sizeKb} KB gzip (limit ${limitKb} KB): ${largest.file}`);
