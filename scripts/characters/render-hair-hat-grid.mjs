#!/usr/bin/env node
/**
 * Every hair under every hat and headband, through the real pixel pass (round 2026-12-12, stream W20).
 *
 *   node scripts/characters/render-hair-hat-grid.mjs --out design-shots/round-1212/W20/before
 *   node scripts/characters/render-hair-hat-grid.mjs --out <dir> --head fun-crown,fun-beanie --hair short-round
 *   node scripts/characters/render-hair-hat-grid.mjs --out <dir> --head fun-crown --hair high-ponytail --close
 *   node scripts/characters/render-hair-hat-grid.mjs --out <dir> --head fun-crown --stand   (standing person)
 *
 * One panel per (head part, hair part, colour, view): a neutral seated figure (plain tee, trousers, sneakers)
 * wearing the hair in one of two colours and the hat or headband in its default colours, drawn at room size
 * (the app's art pixel and zoom) from the front-left (45) and the back (225). The panels land under
 * <out>/panels/<head>/<hair>.<colour>.<view>.png with a manifest.json; scripts/characters/hair-hat-sheets.py
 * makes one contact sheet per head part. A "plain" panel (the hair alone, no hat) is written per hair so the
 * sheet can show what the hat changed.
 *
 * Uses the page of render-hair-audit.mjs (scripts/room3d/habbo/hair-audit.html). Same environment:
 * CHROME_BIN, SHEET_PORT (first vite port, default 5241), CHARACTERS_SCRATCH. Needs Node 22 and Chrome.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, UserError, findBrowser, launchBrowser, startVite } from './render-lib.mjs';
import { decodePng, encodePng } from './png.mjs';

const INDEX = path.join(ROOT, 'public/room3d/habbo/parts/index.slim.json');
const PAGE = '/scripts/room3d/habbo/hair-audit.html';
const SCRATCH = process.env.CHARACTERS_SCRATCH
  ? path.resolve(process.env.CHARACTERS_SCRATCH)
  : path.join(ROOT, 'design-shots/.scratch');
const SKIN = '#e8b592';
/** Two hair colours: near-black and blond (a light hair on a light hat is the worst case for contrast). */
const COLOURS = [
  ['dark', '#2c211b'],
  ['blond', '#d8b56a']
];
const ROOM_VIEWS = [
  { name: 'fl', kind: 'room', azimuth: 45 },
  { name: 'back', kind: 'room', azimuth: 225 }
];
/** `--stand`: the same two room views with the person standing (panels named sfl and sback). */
const STAND_VIEWS = ROOM_VIEWS.map((view) => ({ ...view, name: `s${view.name}`, pose: 'stand' }));
/** `--close`: four head close-ups (every 90 degrees), for looking at one pair in detail. */
const CLOSE_VIEWS = [45, 135, 225, 315].map((azimuth) => ({ name: `c${azimuth}`, kind: 'close', azimuth }));
let VIEWS = ROOM_VIEWS;

function parseArgs(argv) {
  const args = { out: null, heads: [], hairs: [], colours: COLOURS.map(([label]) => label), close: false, stand: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new UserError(`${arg} needs a value.`);
      return next;
    };
    if (arg === '--out') args.out = path.resolve(value());
    else if (arg === '--head') args.heads = value().split(',').filter(Boolean);
    else if (arg === '--hair') args.hairs = value().split(',').filter(Boolean);
    else if (arg === '--colour') args.colours = value().split(',').filter(Boolean);
    else if (arg === '--close') args.close = true;
    else if (arg === '--stand') args.stand = true;
    else throw new UserError(`Unknown option ${arg}.`);
  }
  if (!args.out) throw new UserError('usage: render-hair-hat-grid.mjs --out <dir> [--head a,b] [--hair a,b] [--colour dark,blond] [--close] [--stand]');
  return args;
}

function neutralLook(id, wear) {
  return {
    version: 1,
    id,
    name: id,
    body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: SKIN },
    face: {
      eyes: { style: 'round', color: '#3b2a20' },
      brows: { style: 'straight', color: '#2e201a' },
      mouth: { style: 'smile', color: '#9a4b3c' },
      nose: 'small',
      extras: []
    },
    wear: {
      top: { id: 'tee-crew', colors: { main: '#b9bab4' } },
      bottom: { id: 'pants-plain', colors: { main: '#4d5566' } },
      shoes: { id: 'sneakers-low', colors: { main: '#e3e3db', sole: '#9a9b95' } },
      ...wear
    }
  };
}

function shade(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const part = (shift) => Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * factor)));
  return `#${[16, 8, 0].map((s) => part(s).toString(16).padStart(2, '0')).join('')}`;
}

/** Colours for one hair part in one hair colour: `main` takes it, the other hair-family channels a darker step. */
function coloursFor(part, hex) {
  const colors = { main: hex };
  for (const [name, channel] of Object.entries(part.channels ?? {})) {
    if (name === 'main') continue;
    if (channel.family === 'hair') colors[name] = shade(hex, name === 'white' ? 1.4 : 0.78);
  }
  return colors;
}

/** First value of every option except `fit`, like the hair audit. */
function firstOptions(part) {
  const options = {};
  for (const [name, values] of Object.entries(part.options ?? {})) {
    if (name !== 'fit' && values.length > 0) options[name] = values[0];
  }
  return options;
}

function item(part, colors) {
  const options = firstOptions(part);
  return { id: part.id, ...(Object.keys(options).length ? { options } : {}), ...(colors ? { colors } : {}) };
}

function pngOf(dataUrl) {
  const decoded = decodePng(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
  return encodePng(decoded.width, decoded.height, decoded.data);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(INDEX)) throw new UserError('the part index is missing: build the parts first.');
  const index = JSON.parse(await readFile(INDEX, 'utf8'));
  const all = Object.values(index.parts);
  const hairs = all.filter((part) => part.category === 'hair' && !part.deprecated && (args.hairs.length === 0 || args.hairs.includes(part.id)));
  const heads = all.filter(
    (part) => (part.category === 'hat' || part.category === 'headband') && !part.deprecated && (args.heads.length === 0 || args.heads.includes(part.id))
  );
  hairs.sort((a, b) => (a.id < b.id ? -1 : 1));
  heads.sort((a, b) => (a.category + a.id < b.category + b.id ? -1 : 1));
  if (hairs.length === 0 || heads.length === 0) throw new UserError('no hair or no hat matches.');
  const colours = COLOURS.filter(([label]) => args.colours.includes(label));
  if (args.close) VIEWS = CLOSE_VIEWS;
  else if (args.stand) VIEWS = STAND_VIEWS;

  const browserPath = findBrowser();
  if (!browserPath) throw new UserError('No Chrome-family browser found (set CHROME_BIN).');
  const vite = await startVite(Number(process.env.SHEET_PORT ?? 5241));
  const browser = await launchBrowser(browserPath, SCRATCH);
  const manifestFile = path.join(args.out, 'manifest.json');
  const manifest = existsSync(manifestFile) ? JSON.parse(await readFile(manifestFile, 'utf8')) : {};
  manifest.hairs = hairs.map((part) => part.id);
  manifest.colours = colours.map(([label]) => label);
  manifest.views = VIEWS.map((view) => view.name);
  manifest.heads = { ...(manifest.heads ?? {}) };
  let exitCode = 0;
  try {
    const state = await browser.goto(`${vite.base}${PAGE}?x=1`);
    if (state === 'error') throw new UserError(`the audit page failed: ${await browser.evaluate('window.__sheetError')}`);

    const write = async (folder, jobs) => {
      const result = JSON.parse(await browser.evaluate(`window.__audit(${JSON.stringify(jobs)}).then(JSON.stringify)`));
      for (const job of jobs) {
        const done = result[job.id];
        if (done.missing.length > 0) {
          console.error(`${folder}/${job.id}: could not load ${done.missing.join(', ')}`);
          exitCode = 1;
        }
        for (const [name, dataUrl] of Object.entries(done.panels)) {
          const file = path.join(args.out, 'panels', folder, `${job.id}.${name}.png`);
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file, pngOf(dataUrl));
        }
      }
    };

    // The hair alone (no hat), one panel set per hair and colour.
    const plainJobs = hairs.flatMap((hair) =>
      colours.map(([label, hex]) => ({
        id: `${hair.id}.${label}`,
        look: neutralLook(`plain-${hair.id}-${label}`, { hair: item(hair, coloursFor(hair, hex)) }),
        views: VIEWS
      }))
    );
    await write('_plain', plainJobs);
    console.log(`plain: ${plainJobs.length} jobs`);

    for (const head of heads) {
      const jobs = hairs.flatMap((hair) =>
        colours.map(([label, hex]) => ({
          id: `${hair.id}.${label}`,
          look: neutralLook(`${head.id}-${hair.id}-${label}`, {
            hair: item(hair, coloursFor(hair, hex)),
            [head.slots[0]]: item(head, null)
          }),
          views: VIEWS
        }))
      );
      await write(head.id, jobs);
      manifest.heads[head.id] = { category: head.category, slot: head.slots[0], name: head.name };
      console.log(`${head.category}/${head.id}: ${jobs.length} jobs`);
    }
  } finally {
    await browser.close();
    await vite.close();
  }
  await mkdir(args.out, { recursive: true });
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 1)}\n`);
  return exitCode;
}

try {
  process.exitCode = await main();
} catch (error) {
  if (error instanceof UserError) {
    console.error(error.message);
    process.exitCode = 2;
  } else {
    console.error(error);
    process.exitCode = 1;
  }
}
