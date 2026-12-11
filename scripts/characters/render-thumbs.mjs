#!/usr/bin/env node
/**
 * One thumbnail per part for the editor's part grid (task E3).
 *
 *   node scripts/characters/render-thumbs.mjs                  every non-deprecated part
 *   node scripts/characters/render-thumbs.mjs --category hair  only the parts of one category
 *   node scripts/characters/render-thumbs.mjs --part short-dark,watch
 *
 * Each part is drawn on a neutral figure (plain tee, plain trousers, sneakers, a short dark
 * haircut under things worn on the head) through the app's real pixel pass, framed so the part
 * is the subject: a head close-up for hair, hats, headbands, eyewear, ear and face jewellery
 * and facial hair; the torso for tops, outerwear, neck items, belts and pins; legs for
 * bottoms; feet for shoes; the back for bags; the arm for wrist items and tattoos. The page is
 * scripts/room3d/habbo/thumbs.html (it publishes PNG data URLs in window.__thumbResult: no
 * screenshots).
 *
 * Output (both committed, both read by the editor):
 *   public/room3d/habbo/parts/thumbs.png   the atlas, a fixed grid of square cells, row-major,
 *                                           cells ordered by part id, transparent background
 *   public/room3d/habbo/parts/thumbs.json  { version, size, columns, width, height,
 *                                           thumbs: { <part id>: [x, y] } }  cell offsets in px
 *
 * Re-running is cheap and safe:
 *   - No filter: every part is drawn again. The output is deterministic, so a rerun with no
 *     change in the parts gives the same bytes.
 *   - --category <names> / --part <ids>: only those parts are drawn again. Every other cell is
 *     cut out of the existing atlas, and any part that has no cell yet is drawn too, so adding a
 *     new part and running `--category <its category>` is enough. Parts that are no longer in
 *     the index (or are deprecated) drop out of the atlas.
 *   - The atlas must stay under 400 KB (exit code 1 when it does not).
 *
 * Options
 *   --category <a,b>   part categories (hair, beard, top, ...), not the editor's tab names
 *   --part <a,b>       part ids
 *   --size <px>        cell size, default 128 (the editor shows it at 64 CSS px: sharp at 2x)
 *   --art <px>         art pixel, default 2
 *   --out <dir>        folder of thumbs.png / thumbs.json, default public/room3d/habbo/parts
 *   --check            draw nothing: exit 1 when a live part has no cell, or a cell belongs to no live
 *                      part, or the atlas is over its 400 KB budget (no browser, runs anywhere)
 *   --help
 *
 * Environment: CHROME_BIN, SHEET_PORT (first vite port, default 5241), CHARACTERS_SCRATCH.
 * Needs Node 22 or newer and a Chrome-family browser, like render-sheet.mjs.
 * Exit code: 0 done, 1 a render problem or the atlas over budget, 2 bad usage, 3 no browser.
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { decodePng, encodePng } from './png.mjs';
import { ROOT, PLAYWRIGHT_HINT, UserError, findBrowser, launchBrowser, startVite } from './render-lib.mjs';

const PARTS_DIR = path.join(ROOT, 'public/room3d/habbo/parts');
const SLIM_INDEX = path.join(PARTS_DIR, 'index.slim.json');
const PAGE = '/scripts/room3d/habbo/thumbs.html';
const SCRATCH = process.env.CHARACTERS_SCRATCH
  ? path.resolve(process.env.CHARACTERS_SCRATCH)
  : path.join(ROOT, 'design-shots/.scratch');
const COLUMNS = 16;
const MAX_ATLAS_BYTES = 400 * 1024;
const CATEGORIES = [
  'hair', 'beard', 'moustache', 'hat', 'headband', 'eyewear', 'earring', 'piercing', 'neck', 'top', 'outer',
  'bottom', 'shoes', 'wrist', 'bag', 'belt', 'pin', 'head', 'tattoo'
];

const USAGE = `usage: node scripts/characters/render-thumbs.mjs [--category <a,b>] [--part <a,b>] [--size <px>] [--art <px>] [--out <dir>]
Run with --help for the full list.`;

function parseArgs(argv) {
  const args = { categories: [], parts: [], size: 128, art: 2, out: PARTS_DIR, check: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new UserError(`${arg} needs a value.\n${USAGE}`, 2);
      return next;
    };
    const list = () => value().split(',').map((item) => item.trim()).filter(Boolean);
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--category') args.categories.push(...list());
    else if (arg === '--part') args.parts.push(...list());
    else if (arg === '--size') args.size = Number(value());
    else if (arg === '--art') args.art = Number(value());
    else if (arg === '--out') args.out = path.resolve(value());
    else if (arg === '--check') args.check = true;
    else throw new UserError(`Unknown argument ${arg}.\n${USAGE}`, 2);
  }
  for (const category of args.categories) {
    if (!CATEGORIES.includes(category)) {
      throw new UserError(`Unknown category "${category}". Part categories: ${CATEGORIES.join(', ')}.`, 2);
    }
  }
  if (!Number.isInteger(args.size) || args.size < 32 || args.size > 512) {
    throw new UserError('--size must be a whole number between 32 and 512.', 2);
  }
  if (!Number.isInteger(args.art) || args.art < 1 || args.art > 8) {
    throw new UserError('--art must be a whole number between 1 and 8.', 2);
  }
  return args;
}

/** RGBA cell of the given size cut out of a decoded atlas. */
function cutCell(atlas, x, y, size) {
  const cell = new Uint8Array(size * size * 4);
  for (let row = 0; row < size; row += 1) {
    const from = ((y + row) * atlas.width + x) * 4;
    cell.set(atlas.data.subarray(from, from + size * 4), row * size * 4);
  }
  return cell;
}

/**
 * The page draws on a flat background and reports the colour the pixel pass gives an empty frame.
 * That exact colour becomes transparent and every other pixel becomes opaque, so the toon outline
 * and shading stay as drawn. A picture with no background pixel at all is an error: the figure
 * fills the frame and the crop is wrong.
 */
function keyBackground(id, rgba, [r, g, b]) {
  let keyed = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i] === r && rgba[i + 1] === g && rgba[i + 2] === b) {
      rgba[i] = 0;
      rgba[i + 1] = 0;
      rgba[i + 2] = 0;
      rgba[i + 3] = 0;
      keyed += 1;
    } else {
      rgba[i + 3] = 255;
    }
  }
  if (keyed === 0) throw new Error(`${id}: no background pixel, the part fills its frame`);
}

async function readExisting(out, size) {
  const png = path.join(out, 'thumbs.png');
  const json = path.join(out, 'thumbs.json');
  if (!existsSync(png) || !existsSync(json)) return new Map();
  const manifest = JSON.parse(await readFile(json, 'utf8'));
  if (manifest.size !== size) return new Map();
  const atlas = decodePng(await readFile(png));
  const cells = new Map();
  for (const [id, [x, y]] of Object.entries(manifest.thumbs)) cells.set(id, cutCell(atlas, x, y, size));
  return cells;
}

function pack(ids, cells, size) {
  const columns = Math.min(COLUMNS, Math.max(1, ids.length));
  const rows = Math.ceil(ids.length / columns);
  const width = columns * size;
  const height = rows * size;
  const data = new Uint8Array(width * height * 4);
  const thumbs = {};
  ids.forEach((id, position) => {
    const x = (position % columns) * size;
    const y = Math.floor(position / columns) * size;
    thumbs[id] = [x, y];
    const cell = cells.get(id);
    for (let row = 0; row < size; row += 1) {
      data.set(cell.subarray(row * size * 4, (row + 1) * size * 4), ((y + row) * width + x) * 4);
    }
  });
  const png = encodePng(width, height, data);
  // The hash is the cache buster in the atlas URL, so a redeployed atlas is never served stale.
  const hash = createHash('sha256').update(png).digest('hex').slice(0, 10);
  return { png, manifest: { version: 1, size, columns, width, height, hash, thumbs } };
}

/** The gate: one cell per live part, none for anything else, atlas inside its budget. */
async function checkAtlas(args, ids) {
  const png = path.join(args.out, 'thumbs.png');
  const json = path.join(args.out, 'thumbs.json');
  if (!existsSync(png) || !existsSync(json)) {
    console.error('thumbs.png / thumbs.json do not exist yet. Run: node scripts/characters/render-thumbs.mjs');
    return 1;
  }
  const manifest = JSON.parse(await readFile(json, 'utf8'));
  const have = Object.keys(manifest.thumbs);
  const missing = ids.filter((id) => !have.includes(id));
  const extra = have.filter((id) => !ids.includes(id));
  const bytes = (await readFile(png)).length;
  let code = 0;
  if (missing.length > 0) {
    console.error(`no thumbnail for: ${missing.join(', ')}\nRun: node scripts/characters/render-thumbs.mjs --category <their categories>`);
    code = 1;
  }
  if (extra.length > 0) {
    console.error(`thumbnails of parts that are gone or deprecated: ${extra.join(', ')}`);
    code = 1;
  }
  if (bytes > MAX_ATLAS_BYTES) {
    console.error(`the atlas is ${(bytes / 1024).toFixed(1)} KB, over the ${MAX_ATLAS_BYTES / 1024} KB budget`);
    code = 1;
  }
  if (code === 0) console.log(`OK: ${ids.length} parts, ${ids.length} thumbnails, atlas ${(bytes / 1024).toFixed(1)} KB`);
  return code;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    const header = (await readFile(new URL(import.meta.url), 'utf8')).split('*/')[0];
    console.log(header.replace(/^#!.*\n/, '').replace(/^\/\*\*\n/, '').replace(/^ \* ?/gm, ''));
    return 0;
  }
  if (Number(process.versions.node.split('.')[0]) < 22) {
    console.error(`render-thumbs needs Node 22 or newer (found ${process.version}).`);
    return 2;
  }
  if (!existsSync(SLIM_INDEX)) {
    throw new UserError(`The part index ${path.relative(ROOT, SLIM_INDEX)} is missing. Build the parts first (docs/characters/PARTS-SDK.md).`);
  }
  const index = JSON.parse(await readFile(SLIM_INDEX, 'utf8'));
  const live = Object.values(index.parts).filter((part) => !part.deprecated);
  const ids = live.map((part) => part.id).sort();
  for (const id of args.parts) {
    if (!ids.includes(id)) throw new UserError(`Part "${id}" is not a live part of the index.`, 2);
  }
  const filtered = args.categories.length > 0 || args.parts.length > 0;
  if (args.check) return checkAtlas(args, ids);

  const existing = await readExisting(args.out, args.size);
  const cells = new Map();
  for (const id of ids) {
    if (existing.has(id)) cells.set(id, existing.get(id));
  }
  const todo = ids.filter((id) => {
    if (!filtered) return true;
    if (!cells.has(id)) return true;
    const part = index.parts[id];
    return args.parts.includes(id) || args.categories.includes(part.category);
  });
  if (todo.length === 0) {
    console.log('Nothing to draw.');
    return 0;
  }

  const browserPath = findBrowser();
  if (!browserPath) {
    console.error(`\nNo Chrome, Chromium or Thorium found, so nothing was rendered.\n${PLAYWRIGHT_HINT}\nor set CHROME_BIN to a browser executable.`);
    return 3;
  }

  console.log(`browser: ${browserPath}`);
  console.log(`drawing ${todo.length} of ${ids.length} parts at ${args.size} px`);
  const vite = await startVite(Number(process.env.SHEET_PORT ?? 5241));
  let browser = null;
  let exitCode = 0;
  try {
    browser = await launchBrowser(browserPath, SCRATCH);
    const url = `${vite.base}${PAGE}?size=${args.size}&art=${args.art}&ids=${encodeURIComponent(todo.join(','))}`;
    // A busy machine (or hundreds of parts) can take minutes: ten, not the sheet's three.
    const state = await browser.goto(url, 600000);
    if (state === 'error') {
      console.error(`the thumbnail page failed:\n${await browser.evaluate('window.__sheetError')}`);
      if (browser.pageErrors.length > 0) console.error(browser.pageErrors.join('\n'));
      return 1;
    }
    const result = JSON.parse(await browser.evaluate('JSON.stringify(window.__thumbResult)'));
    if (result.missing.length > 0) {
      console.error(`parts that could not be loaded: ${result.missing.join(', ')}`);
      exitCode = 1;
    }
    for (const id of todo) {
      const dataUrl = result.thumbs[id];
      if (!dataUrl) {
        console.error(`${id}: the page drew no picture`);
        exitCode = 1;
        continue;
      }
      const decoded = decodePng(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
      if (decoded.width !== args.size || decoded.height !== args.size) {
        throw new Error(`${id}: the picture is ${decoded.width}x${decoded.height}, not ${args.size}x${args.size}`);
      }
      const rgba = new Uint8Array(decoded.data);
      try {
        keyBackground(id, rgba, result.background);
      } catch (error) {
        console.error(error.message);
        exitCode = 1;
        continue;
      }
      cells.set(id, rgba);
    }
  } finally {
    if (browser) await browser.close();
    await vite.close();
  }

  const drawn = ids.filter((id) => cells.has(id));
  if (drawn.length < ids.length) {
    console.error(`no thumbnail for: ${ids.filter((id) => !cells.has(id)).join(', ')}`);
    return 1;
  }
  const { png, manifest } = pack(drawn, cells, args.size);
  await mkdir(args.out, { recursive: true });
  await writeFile(path.join(args.out, 'thumbs.png'), png);
  await writeFile(path.join(args.out, 'thumbs.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  const kb = (png.length / 1024).toFixed(1);
  console.log(
    `wrote ${path.relative(process.cwd(), path.join(args.out, 'thumbs.png')) || 'thumbs.png'} ` +
      `(${manifest.width}x${manifest.height}, ${kb} KB, ${drawn.length} thumbnails) and thumbs.json`
  );
  if (png.length > MAX_ATLAS_BYTES) {
    console.error(`the atlas is ${kb} KB, over the ${MAX_ATLAS_BYTES / 1024} KB budget`);
    exitCode = 1;
  }
  return exitCode;
}

try {
  process.exitCode = await main();
} catch (error) {
  if (error instanceof UserError) {
    console.error(error.message);
    process.exitCode = error.code;
  } else {
    console.error(error);
    process.exitCode = 1;
  }
}
