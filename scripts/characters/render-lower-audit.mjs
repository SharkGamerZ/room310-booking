#!/usr/bin/env node
/**
 * Review renders of bottoms and shoes (round 2026-12-12, stream W15).
 *
 *   node scripts/characters/render-lower-audit.mjs --out design-shots/round-1212/W15 --part skirt-mini,dress-long
 *   node scripts/characters/render-lower-audit.mjs --out <dir> --category shoes
 *
 * Each part is drawn on a neutral figure (plain tee, trousers, sneakers; whatever the part replaces is
 * left out) through the app's real pixel pass: room size in the four directions seated and standing, a
 * whole-figure close-up (and, for shoes, a feet close-up), and combos with a jacket, a hat, a beard and
 * glasses. PNGs go under <out>/panels/<part>/ with a manifest.json; the sheet is made by
 * scripts/characters/lower-audit-sheet.py. Environment as render-hair-audit.mjs (CHROME_BIN, SHEET_PORT,
 * CHARACTERS_SCRATCH).
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, UserError, findBrowser, launchBrowser, startVite } from './render-lib.mjs';
import { decodePng, encodePng } from './png.mjs';

const INDEX = path.join(ROOT, 'public/room3d/habbo/parts/index.slim.json');
const PAGE = '/scripts/room3d/habbo/lower-audit.html';
const SCRATCH = process.env.CHARACTERS_SCRATCH
  ? path.resolve(process.env.CHARACTERS_SCRATCH)
  : path.join(ROOT, 'design-shots/.scratch');
const DIRECTIONS = [45, 135, 225, 315];
const SKIN = '#e8b592';

function parseArgs(argv) {
  const args = { out: null, parts: [], categories: ['bottom', 'shoes'], skin: SKIN };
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
  if (!args.out) throw new UserError('usage: render-lower-audit.mjs --out <dir> [--part a,b] [--category bottom,shoes]');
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
      hair: { id: 'short-messy', colors: { main: '#3a2a22' } },
      top: { id: 'tee-crew', colors: { main: '#b9bab4' } },
      bottom: { id: 'pants-plain', colors: { main: '#4d5566' } },
      shoes: { id: 'sneakers-low', colors: { main: '#e3e3db', sole: '#9a9b95' } },
      ...wear
    }
  };
}

const views = (kind, pose, prefix, azimuths = DIRECTIONS, chair = false) =>
  azimuths.map((azimuth) => ({ name: `${prefix}-${azimuth}`, kind, azimuth, pose, ...(chair ? { chair } : {}) }));

function jobsFor(part, skin) {
  const jobs = [];
  const item = { id: part.id };
  const wear = { [part.category]: item };
  const onepiece = (part.occupies ?? []).includes('top');
  const base = (extra) => {
    const w = { ...wear, ...extra };
    if (onepiece) delete w.top;
    const look = neutralLook(`${part.id}-look`, w, skin);
    if (onepiece) delete look.wear.top;
    return look;
  };
  const all = [
    ...views('room', 'seated', 'room-seated', DIRECTIONS, true),
    ...views('room', 'stand', 'room-stand'),
    ...views('body', 'seated', 'body-seated', [45, 225]),
    ...views('body', 'seated', 'chair-seated', [45, 135, 225, 315], true),
    ...views('body', 'stand', 'body-stand', [45, 225])
  ];
  if (part.category === 'shoes') {
    all.push(...views('feet', 'seated', 'feet-seated', [45, 135, 225], true), ...views('feet', 'stand', 'feet-stand', [45, 135, 225]));
  }
  jobs.push({ id: 'main', look: base({}), views: all });
  const combo = [
    ...views('body', 'seated', 'body-seated', [45, 225]),
    ...views('body', 'stand', 'body-stand', [45, 225]),
    ...views('room', 'seated', 'room-seated', [45, 225], true),
    ...views('room', 'stand', 'room-stand', [45, 225])
  ];
  jobs.push({
    id: 'combo-hat-beard',
    look: base({ hat: { id: 'cap-baseball', colors: {} }, beard: { id: 'beard-trim', colors: { main: '#3a2a22' } }, eyewear: { id: 'glasses-round', colors: {} } }),
    views: combo
  });
  jobs.push({
    id: 'combo-jacket',
    look: base({ outer: { id: 'jacket-open', colors: {} }, belt: { id: 'belt-plain', colors: {} } }),
    views: combo
  });
  jobs.push({
    id: 'combo-bag',
    look: base({ bag: { id: 'backpack', colors: {} }, top: onepiece ? undefined : { id: 'hoodie-pullover', colors: {} } }),
    views: combo
  });
  if (part.category === 'shoes') {
    // the shoe under other bottoms: narrow trousers, bare legs and a skirt (tall shafts must not poke through)
    const under = [
      ['slim', 'jeans-slim'],
      ['shorts', 'shorts-bermuda'],
      ['skirt', 'skirt-mini']
    ];
    for (const [label, bottom] of under) {
      jobs.push({
        id: `under-${label}`,
        look: base({ bottom: { id: bottom, colors: {} } }),
        views: [
          ...views('body', 'seated', 'body-seated', [45, 225]),
          ...views('body', 'stand', 'body-stand', [45, 225]),
          ...views('feet', 'stand', 'feet-stand', [45, 225])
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
  const vite = await startVite(Number(process.env.SHEET_PORT ?? 5251));
  const browser = await launchBrowser(browserPath, SCRATCH);
  const manifest = {};
  let exitCode = 0;
  try {
    const state = await browser.goto(`${vite.base}${PAGE}?x=1`);
    if (state === 'error') throw new UserError(`the audit page failed: ${await browser.evaluate('window.__sheetError')}`);
    for (const part of parts) {
      const jobs = jobsFor(part, args.skin);
      const result = JSON.parse(await browser.evaluate(`window.__audit(${JSON.stringify(jobs)}).then(JSON.stringify)`));
      const entry = { category: part.category, name: part.name, tris: part.tris, jobs: {} };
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
