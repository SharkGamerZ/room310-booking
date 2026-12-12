#!/usr/bin/env node
/**
 * Review renders of accessories, wild hair and statement clothes (round 2026-12-12, stream W16).
 *
 *   node scripts/characters/render-fun-audit.mjs --out design-shots/round-1212/W16 --part fun-crown,fun-beehive
 *   node scripts/characters/render-fun-audit.mjs --out <dir> --prefix fun-
 *
 * Each part is drawn on a neutral figure (plain tee, trousers, sneakers, short hair; whatever the part
 * replaces is left out) through the app's real pixel pass: room size in the four directions seated and
 * standing, whole-figure and head close-ups, three colour sets, the broad and curvy body presets and
 * category combos (with a cap, a beard and glasses, a jacket, a backpack, other hair). PNGs go under
 * <out>/panels/<part>/ with a manifest.json; scripts/characters/fun-audit-sheet.mjs makes the sheet.
 * Same page and environment as render-lower-audit.mjs (CHROME_BIN, SHEET_PORT, CHARACTERS_SCRATCH).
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
const HEADY = new Set(['hair', 'hat', 'headband', 'eyewear', 'earring', 'beard', 'moustache']);

/** Three colour sets per channel family; the default colours of the part are the first set. */
const PALETTE = {
  cloth: [['#2f6fb5', '#f2c230', '#d94f3d', '#3aa66a'], ['#e8d44d', '#c23d7a', '#2c2c34', '#f0eee6']],
  hair: [['#d8b56a', '#e6c65a', '#cfae5e', '#d8b56a'], ['#b4532a', '#c9602e', '#a84a26', '#b4532a']],
  frame: [['#c8ccd2', '#c8ccd2'], ['#b8742f', '#b8742f']],
  skin: [['#e8b592'], ['#e8b592']]
};

function parseArgs(argv) {
  const args = { out: null, parts: [], prefix: null, skin: SKIN, quick: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new UserError(`${arg} needs a value.`);
      return next;
    };
    if (arg === '--out') args.out = path.resolve(value());
    else if (arg === '--part') args.parts = value().split(',').filter(Boolean);
    else if (arg === '--prefix') args.prefix = value();
    else if (arg === '--skin') args.skin = value();
    else if (arg === '--quick') args.quick = true;
    else throw new UserError(`Unknown option ${arg}.`);
  }
  if (!args.out) throw new UserError('usage: render-fun-audit.mjs --out <dir> [--part a,b | --prefix fun-] [--quick]');
  return args;
}

function neutralLook(id, wear, skin, body) {
  return {
    version: 1,
    id,
    name: id,
    body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin, ...(body ?? {}) },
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

/** Colours for colour set `k` (1 or 2): every channel of the part from its family's palette. */
function coloursFor(part, k) {
  const colors = {};
  let n = 0;
  for (const [name, channel] of Object.entries(part.channels ?? {})) {
    const list = PALETTE[channel.family]?.[k - 1];
    if (!list) continue;
    colors[name] = list[n % list.length];
    n += channel.family === 'hair' ? 0 : 1;
  }
  return colors;
}

function jobsFor(part, skin) {
  const jobs = [];
  const cat = part.category;
  const heady = HEADY.has(cat);
  const onepiece = (part.occupies ?? []).includes('top');
  const item = (colors) => ({ id: part.id, ...(colors ? { colors } : {}) });
  const wearOf = (colors, extra) => {
    const w = { [part.slots?.[0] ?? cat]: item(colors), ...extra };
    if (onepiece) delete w.top;
    return w;
  };
  const look = (name, colors, extra, body) => neutralLook(`${part.id}-${name}`, wearOf(colors, extra), skin, body);
  const close = (pose, az) => ({ name: `close-${pose}-${az}`, kind: 'close', azimuth: az, pose });

  const main = [
    ...views('room', 'seated', 'room-seated', DIRECTIONS, true),
    ...views('room', 'stand', 'room-stand'),
    ...views('body', 'seated', 'body-seated', [45, 225]),
    ...views('body', 'stand', 'body-stand', [45, 225])
  ];
  if (heady) main.push(close('seated', 45), close('seated', 135), close('seated', 225), close('seated', 315));
  jobs.push({ id: 'main', look: look('main', null, {}), views: main });

  for (const k of [1, 2]) {
    const colors = coloursFor(part, k);
    const v = [...views('room', 'seated', 'room-seated', [45, 225], true), ...views('room', 'stand', 'room-stand', [45, 225]),
      ...views('body', 'stand', 'body-stand', [45])];
    if (heady) v.push(close('seated', 45), close('seated', 225));
    jobs.push({ id: `colour-${k}`, look: look(`c${k}`, colors, {}), views: v });
  }

  const bodyViews = [...views('body', 'stand', 'body-stand', [45, 225]), ...views('body', 'seated', 'body-seated', [45]),
    ...views('room', 'stand', 'room-stand', [45])];
  jobs.push({ id: 'body-broad', look: look('broad', null, {}, { height: 1.78, build: 'broad', legs: 'average', head: 'standard' }), views: bodyViews });
  jobs.push({ id: 'body-curvy', look: look('curvy', null, {}, { height: 1.5, build: 'curvy', legs: 'average', head: 'soft' }), views: bodyViews });

  const cap = { hat: { id: 'cap-baseball', colors: {} } };
  const beard = { beard: { id: 'beard-trim', colors: { main: '#3a2a22' } } };
  const glasses = { eyewear: { id: 'glasses-round', colors: {} } };
  const jacket = { outer: { id: 'jacket-open', colors: {} }, waist: { id: 'belt-plain', colors: {} } };
  const headCombo = (extra, label) => ({ id: label, look: look(label, null, extra), views: [close('seated', 45), close('seated', 225), ...views('room', 'seated', 'room-seated', [45, 225], true), ...views('body', 'stand', 'body-stand', [45, 225])] });
  const bodyCombo = (extra, label) => ({ id: label, look: look(label, null, extra), views: [...views('body', 'seated', 'body-seated', [45, 225]), ...views('body', 'stand', 'body-stand', [45, 225]), ...views('room', 'seated', 'room-seated', [45, 225], true), ...views('room', 'stand', 'room-stand', [45, 225])] });

  if (cat === 'hair') {
    jobs.push(headCombo({ ...cap, ...beard, ...glasses }, 'combo-cap-beard'));
    jobs.push(headCombo({ headband: { id: 'bandana-tied', colors: {} } }, 'combo-bandana'));
    jobs.push(headCombo({ headband: { id: 'sweatband', colors: {} } }, 'combo-sweatband'));
    jobs.push(bodyCombo({ outer: { id: 'jacket-open', colors: {} }, 'neck-a': { id: 'scarf-wrap', colors: {} } }, 'combo-jacket-scarf'));
  } else if (cat === 'hat' || cat === 'headband') {
    for (const [hid, hex] of [['long-straight-centre', '#2c211b'], ['curly-long', '#b4532a'], ['afro', '#2c211b'], ['pigtails', '#d8b56a'], ['bald', '#2c211b']]) {
      jobs.push(headCombo({ hair: { id: hid, colors: { main: hex } } }, `hair-${hid}`));
    }
    jobs.push(headCombo({ ...beard, ...glasses }, 'combo-beard-glasses'));
    jobs.push(bodyCombo({ outer: { id: 'jacket-open', colors: {} }, 'neck-a': { id: 'scarf-wrap', colors: {} } }, 'combo-jacket-scarf'));
  } else if (cat === 'eyewear') {
    jobs.push(headCombo({ ...cap, ...beard }, 'combo-cap-beard'));
    for (const [hid, hex] of [['pixie', '#2c211b'], ['curly-long', '#b4532a'], ['fringe-bob', '#d8b56a']]) {
      jobs.push(headCombo({ hair: { id: hid, colors: { main: hex } } }, `hair-${hid}`));
    }
    jobs.push(headCombo({ headband: { id: 'sweatband', colors: {} } }, 'combo-sweatband'));
  } else if (cat === 'earring' || cat === 'piercing') {
    for (const [hid, hex] of [['curly-long', '#b4532a'], ['bob', '#2c211b'], ['bald', '#2c211b']]) {
      jobs.push(headCombo({ hair: { id: hid, colors: { main: hex } } }, `hair-${hid}`));
    }
    jobs.push(headCombo({ ...cap, ...glasses }, 'combo-cap-glasses'));
  } else if (cat === 'neck' || cat === 'pin') {
    jobs.push(bodyCombo({ outer: { id: 'jacket-open', colors: {} } }, 'combo-jacket'));
    jobs.push(bodyCombo({ top: { id: 'hoodie-pullover', colors: {} }, back: { id: 'backpack', colors: {} } }, 'combo-hoodie-bag'));
    jobs.push(headCombo({ ...beard, ...cap }, 'combo-beard-cap'));
    jobs.push(bodyCombo({ hair: { id: 'long-straight-centre', colors: { main: '#2c211b' } }, ...glasses }, 'combo-long-hair'));
  } else if (cat === 'bag' || cat === 'wrist' || cat === 'belt') {
    jobs.push(bodyCombo({ outer: { id: 'jacket-open', colors: {} } }, 'combo-jacket'));
    jobs.push(bodyCombo({ top: { id: 'hoodie-pullover', colors: {} }, ...cap }, 'combo-hoodie-cap'));
    if (cat === 'wrist') jobs.push(bodyCombo({ top: { id: 'tee-long', colors: {} } }, 'combo-long-sleeve'));
  } else if (cat === 'top') {
    jobs.push(bodyCombo({ outer: { id: 'jacket-open', colors: {} }, waist: { id: 'belt-plain', colors: {} } }, 'combo-jacket'));
    jobs.push(bodyCombo({ back: { id: 'backpack', colors: {} }, ...cap, ...beard, ...glasses }, 'combo-bag-cap-beard'));
    jobs.push(bodyCombo({ bottom: { id: 'skirt-pleated', colors: {} }, 'neck-a': { id: 'tie-classic', colors: {} } }, 'combo-skirt-tie'));
  } else if (cat === 'outer') {
    jobs.push(bodyCombo({ top: { id: 'hoodie-pullover', colors: {} } }, 'combo-hoodie'));
    jobs.push(bodyCombo({ back: { id: 'backpack', colors: {} }, ...cap, ...beard, ...glasses }, 'combo-bag-cap-beard'));
    jobs.push(bodyCombo({ bottom: { id: 'skirt-pleated', colors: {} }, 'neck-a': { id: 'scarf-wrap', colors: {} }, waist: { id: 'belt-plain', colors: {} } }, 'combo-skirt-scarf'));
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
  let parts = Object.values(index.parts).filter((part) => !part.deprecated);
  if (args.parts.length > 0) parts = parts.filter((part) => args.parts.includes(part.id));
  else if (args.prefix) parts = parts.filter((part) => part.id.startsWith(args.prefix));
  else throw new UserError('give --part or --prefix.');
  parts.sort((a, b) => (a.category + a.id < b.category + b.id ? -1 : 1));
  if (parts.length === 0) throw new UserError('no part matches.');

  const browserPath = findBrowser();
  if (!browserPath) throw new UserError('No Chrome-family browser found (set CHROME_BIN).');
  const vite = await startVite(Number(process.env.SHEET_PORT ?? 5261));
  const browser = await launchBrowser(browserPath, SCRATCH);
  const manifest = {};
  let exitCode = 0;
  try {
    const state = await browser.goto(`${vite.base}${PAGE}?x=1`);
    if (state === 'error') throw new UserError(`the audit page failed: ${await browser.evaluate('window.__sheetError')}`);
    for (const part of parts) {
      let jobs = jobsFor(part, args.skin);
      if (args.quick) jobs = jobs.filter((job) => job.id === 'main');
      const result = JSON.parse(await browser.evaluate(`window.__audit(${JSON.stringify(jobs)}).then(JSON.stringify)`));
      const entry = { category: part.category, name: part.name, tris: part.tris, bytes: part.bytes, jobs: {} };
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
