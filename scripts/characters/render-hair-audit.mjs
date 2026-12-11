#!/usr/bin/env node
/**
 * Review renders of every hair, beard and moustache part (round 2026-12-11, stream W3).
 *
 *   node scripts/characters/render-hair-audit.mjs --out design-shots/round-1211/W3/before
 *   node scripts/characters/render-hair-audit.mjs --out <dir> --part undercut,buzz
 *   node scripts/characters/render-hair-audit.mjs --out <dir> --category beard
 *
 * Each part is drawn on a neutral seated figure (plain tee, trousers, sneakers; a short dark haircut under a
 * beard or moustache) through the app's real pixel pass, in the four room directions, at room size (the
 * app's art pixel) and as a head close-up, in a few colours and (hair) under a cap and a bandana. The
 * panels are written as PNGs under <out>/panels/<part>/ with a manifest.json; the contact sheets are made
 * from them by scripts/characters/hair-audit-sheets.py (python3 -I, needs Pillow).
 *
 * Needs Node 22 or newer and a Chrome-family browser, like render-sheet.mjs. Environment: CHROME_BIN,
 * SHEET_PORT (first vite port, default 5241), CHARACTERS_SCRATCH.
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

const CATEGORIES = ['hair', 'beard', 'moustache'];
const DIRECTIONS = [45, 135, 225, 315];
const SKIN = '#e8b592';
/** Hair and beard colours the review looks at: black-brown, blond, ginger, grey. */
const COLOURS = [
  ['dark', '#2c211b'],
  ['blond', '#d8b56a'],
  ['ginger', '#b4532a'],
  ['grey', '#aaa8a3']
];

function parseArgs(argv) {
  const args = { out: null, parts: [], categories: CATEGORIES, skin: SKIN };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new UserError(`${arg} needs a value.`);
      return next;
    };
    if (arg === '--out') args.out = path.resolve(value());
    else if (arg === '--part') args.parts = value().split(',').filter(Boolean);
    else if (arg === '--category') args.categories = value().split(',').filter(Boolean);
    else if (arg === '--skin') args.skin = value();
    else throw new UserError(`Unknown option ${arg}.`);
  }
  if (!args.out) throw new UserError('usage: render-hair-audit.mjs --out <dir> [--part a,b] [--category hair,beard,moustache]');
  return args;
}

function neutralLook(id, wear, skin) {
  return {
    version: 1,
    id,
    name: id,
    body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin },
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

/** Colours for one part in one hair colour: `main` takes it, the other hair-family channels a darker step. */
function coloursFor(part, hex) {
  const colors = { main: hex };
  for (const [name, channel] of Object.entries(part.channels ?? {})) {
    if (name === 'main') continue;
    if (channel.family === 'hair') colors[name] = shade(hex, name === 'white' ? 1.4 : 0.78);
  }
  return colors;
}

function optionCombos(part) {
  const entries = Object.entries(part.options ?? {}).filter(([name]) => name !== 'fit');
  let combos = [{}];
  for (const [name, values] of entries) {
    combos = combos.flatMap((combo) => values.map((value) => ({ ...combo, [name]: value })));
  }
  return combos;
}

const closeViews = (prefix) => DIRECTIONS.map((azimuth) => ({ name: `${prefix}-${azimuth}`, kind: 'close', azimuth }));
const roomViews = (prefix) => DIRECTIONS.map((azimuth) => ({ name: `${prefix}-${azimuth}`, kind: 'room', azimuth }));

function jobsFor(part, skin) {
  const jobs = [];
  const category = part.category;
  const backdrop = category === 'hair' ? {} : { hair: { id: 'short-dark', colors: { main: '#3a2a22' } } };
  const item = (options, colors) => ({ id: part.id, ...(options && Object.keys(options).length ? { options } : {}), ...(colors ? { colors } : {}) });
  const wearOf = (options, colors) => ({ ...backdrop, [category]: item(options, colors) });
  const combos = optionCombos(part);
  const first = combos[0] ?? {};
  const tag = (options) => Object.values(options).join('-');

  // 1. the default colours, close-up and room size in the four directions
  jobs.push({ id: 'main', look: neutralLook(`${part.id}-main`, wearOf(first, null), skin), views: [...closeViews('close'), ...roomViews('room')] });
  // 2. the other colours, room size and one close-up
  for (const [label, hex] of COLOURS) {
    const colors = coloursFor(part, hex);
    const wear = wearOf(first, colors);
    if (category !== 'hair') wear.hair = { id: 'short-dark', colors: { main: hex === '#aaa8a3' ? '#6f6c68' : '#3a2a22' } };
    jobs.push({
      id: `colour-${label}`,
      look: neutralLook(`${part.id}-${label}`, wear, skin),
      views: [
        { name: 'close-45', kind: 'close', azimuth: 45 },
        { name: 'close-225', kind: 'close', azimuth: 225 },
        { name: 'room-45', kind: 'room', azimuth: 45 },
        { name: 'room-225', kind: 'room', azimuth: 225 }
      ]
    });
  }
  // 3. every option value (length, style): one close-up from the front-left and the back, one room crop
  combos.slice(first && Object.keys(first).length ? 1 : combos.length).forEach((options) => {
    jobs.push({
      id: `option-${tag(options)}`,
      look: neutralLook(`${part.id}-${tag(options)}`, wearOf(options, null), skin),
      views: [
        { name: 'close-45', kind: 'close', azimuth: 45 },
        { name: 'close-225', kind: 'close', azimuth: 225 },
        { name: 'room-45', kind: 'room', azimuth: 45 },
        { name: 'room-225', kind: 'room', azimuth: 225 }
      ]
    });
  });
  // 4. under things worn on the head: hair only
  if (category === 'hair') {
    const hats = [
      ['cap', { hat: { id: 'cap-baseball', colors: {} } }],
      ['bandana', { headband: { id: 'bandana-tied', colors: {} } }],
      ['sweatband', { headband: { id: 'sweatband', colors: {} } }]
    ];
    for (const [label, extra] of hats) {
      jobs.push({
        id: `hat-${label}`,
        look: neutralLook(`${part.id}-${label}`, { ...wearOf(first, null), ...extra }, skin),
        views: [
          { name: 'close-45', kind: 'close', azimuth: 45 },
          { name: 'close-225', kind: 'close', azimuth: 225 },
          { name: 'room-45', kind: 'room', azimuth: 45 },
          { name: 'room-225', kind: 'room', azimuth: 225 }
        ]
      });
    }
  }
  return jobs;
}

function pngOf(dataUrl) {
  const decoded = decodePng(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
  return encodePng(decoded.width, decoded.height, decoded.data);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(INDEX)) throw new UserError('the part index is missing: build the parts first.');
  const index = JSON.parse(await readFile(INDEX, 'utf8'));
  let parts = Object.values(index.parts).filter((part) => args.categories.includes(part.category) && !part.deprecated);
  if (args.parts.length > 0) parts = parts.filter((part) => args.parts.includes(part.id));
  parts.sort((a, b) => (a.category + a.id < b.category + b.id ? -1 : 1));
  if (parts.length === 0) throw new UserError('no part matches.');

  const browserPath = findBrowser();
  if (!browserPath) throw new UserError('No Chrome-family browser found (set CHROME_BIN).');
  const vite = await startVite(Number(process.env.SHEET_PORT ?? 5241));
  const browser = await launchBrowser(browserPath, SCRATCH);
  const manifest = {};
  let exitCode = 0;
  try {
    const state = await browser.goto(`${vite.base}${PAGE}?x=1`);
    if (state === 'error') throw new UserError(`the audit page failed: ${await browser.evaluate('window.__sheetError')}`);
    for (const part of parts) {
      const jobs = jobsFor(part, args.skin);
      const result = JSON.parse(await browser.evaluate(`window.__audit(${JSON.stringify(jobs)}).then(JSON.stringify)`));
      const entry = { category: part.category, name: part.name, tris: part.tris, jobs: {}, options: part.options ?? {} };
      for (const job of jobs) {
        const done = result[job.id];
        if (done.missing.length > 0) {
          console.error(`${part.id}/${job.id}: could not load ${done.missing.join(', ')}`);
          exitCode = 1;
        }
        const names = [];
        for (const [name, dataUrl] of Object.entries(done.panels)) {
          const file = path.join(args.out, 'panels', part.id, `${job.id}.${name}.png`);
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file, pngOf(dataUrl));
          names.push(name);
        }
        entry.jobs[job.id] = { views: names };
      }
      manifest[part.id] = entry;
      console.log(`${part.category}/${part.id}: ${Object.keys(entry.jobs).length} jobs`);
    }
  } finally {
    await browser.close();
    await vite.close();
  }
  const file = path.join(args.out, 'manifest.json');
  let merged = {};
  if (existsSync(file)) merged = JSON.parse(await readFile(file, 'utf8'));
  await writeFile(file, `${JSON.stringify({ ...merged, ...manifest }, null, 1)}\n`);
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
