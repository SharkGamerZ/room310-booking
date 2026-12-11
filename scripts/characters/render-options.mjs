#!/usr/bin/env node
/**
 * One PNG of every face, head and body option (task T5): eyes, brows, mouths, noses, extras, eye and skin
 * colours, the three head shapes, six heights, the four builds, the three leg lengths and the body presets.
 * Each tile is a real render through the app's pixel pass (the same path as render-sheet.mjs), so what you
 * see is what the room draws.
 *
 *   node scripts/characters/render-options.mjs [--out <dir>]      default out/characters/options
 *
 * Writes <out>/faces.png, <out>/heads.png, <out>/bodies.png and, with --panels, one PNG per tile in <out>/tiles.
 * Needs a Chrome-family browser and Node 22 (see docs/characters/RENDER-SHEET.md).
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { decodePng, encodePng } from './png.mjs';
import { ROOT, UserError, findBrowser, launchBrowser, startVite } from './render-lib.mjs';

const PAGE = '/scripts/room3d/habbo/sheet.html';
const SCRATCH = path.join(ROOT, 'design-shots/.scratch');

function parseArgs(argv) {
  const args = { out: path.join(ROOT, 'out/characters/options'), panels: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') args.out = path.resolve(argv[++i] ?? '');
    else if (argv[i] === '--panels') args.panels = true;
    else throw new UserError(`Unknown argument ${argv[i]}`);
  }
  return args;
}

const SKIN = '#e8b592';
const BASE_FACE = {
  eyes: { style: 'round', color: '#2c201b' },
  brows: { style: 'straight', color: '#3a2a23' },
  mouth: { style: 'smile', color: '#9a4b3c' },
  nose: 'small',
  extras: []
};

/** A look on the reference body. `bald` leaves the face open for the face tiles. */
function look(id, { body = {}, face = {}, bald = true } = {}) {
  const wear = {
    top: { id: 'tee-crew', colors: { main: '#8e8f91' } },
    bottom: { id: 'jeans-straight', colors: { main: '#44688f' } },
    shoes: { id: 'sneakers-low' }
  };
  if (!bald) wear.hair = { id: 'short-messy', colors: { main: '#4d3427' } };
  return {
    version: 1,
    id: id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+$/, ''),
    name: id.replace(/[^A-Za-z0-9.' -]+/g, ' ').trim(),
    body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: SKIN, ...body },
    face: { ...BASE_FACE, ...face },
    wear
  };
}

const faceWith = (patch) => ({ ...BASE_FACE, ...patch });
const eyes = (style, color = '#2c201b') => ({ eyes: { style, color } });
const brows = (style, color = '#3a2a23') => ({ brows: { style, color } });
const mouth = (style, color = '#9a4b3c') => ({ mouth: { style, color } });

/** group -> tiles; every tile is { caption, look, panel, variant } */
function groups() {
  const face = (caption, patch, extra = {}) => ({ caption, look: look(`f-${caption}`, { face: faceWith(patch), ...extra }), panel: 'face-front', variant: 'standing' });
  const groupList = [];
  groupList.push({
    title: 'Eyes (round is the legacy style)',
    tiles: ['round', 'narrow', 'wide'].map((style) => face(style, eyes(style)))
  });
  groupList.push({
    title: 'Brows (straight and thin are legacy; the brows rise with the eye)',
    tiles: [
      face('straight', brows('straight')),
      face('thin', brows('thin')),
      face('thick', brows('thick')),
      face('none', brows('none')),
      face('thick, wide eye', { ...brows('thick'), ...eyes('wide') })
    ]
  });
  groupList.push({
    title: 'Mouths',
    tiles: ['smile', 'full', 'flat', 'grin', 'none'].map((style) =>
      face(style, mouth(style, style === 'full' ? '#c06e6c' : style === 'grin' ? '#6e2a22' : '#9a4b3c'))
    )
  });
  groupList.push({
    title: 'Noses',
    tiles: ['none', 'small', 'wide'].map((nose) => face(nose, { nose }))
  });
  groupList.push({
    title: 'Extras',
    tiles: [
      face('none', {}),
      face('blush', { extras: ['blush'] }),
      face('freckles', { extras: ['freckles'] }),
      face('lashes', { extras: ['lashes'] }),
      face('lashes-long', { extras: ['lashes-long'] }),
      face('beauty-mark', { extras: ['beauty-mark'] }),
      face('all', { extras: ['blush', 'freckles', 'lashes-long', 'beauty-mark'], ...mouth('full', '#c06e6c'), ...brows('thin') })
    ]
  });
  groupList.push({
    title: 'Eye colours',
    tiles: [
      ['brown', '#5a3a22'],
      ['hazel', '#8a6a2a'],
      ['green', '#4e6b3a'],
      ['blue', '#3f6fa8'],
      ['grey', '#6d7c88'],
      ['violet', '#7a4aa8']
    ].map(([name, color]) => face(name, eyes('round', color)))
  });
  groupList.push({
    title: 'Skin tones (the nose shade follows the skin)',
    tiles: [
      ['#f6d2b4', 'pale'],
      ['#e8b592', 'light'],
      ['#d09e73', 'olive'],
      ['#c08a63', 'tan'],
      ['#9a5f45', 'brown'],
      ['#5c3a2a', 'deep']
    ].map(([skin, name]) => face(name, { extras: ['freckles'] }, { body: { skin } }))
  });
  return groupList;
}

function headGroups() {
  const tiles = [];
  for (const head of ['standard', 'soft', 'square']) {
    for (const [panel, name] of [['face-front', 'front'], ['face-front-left', '3/4'], ['face-side-left', 'side']]) {
      tiles.push({ caption: `${head}, ${name}`, look: look(`h-${head}`, { body: { head }, bald: false }), panel, variant: 'standing' });
    }
  }
  return [
    { title: 'Head shapes: standard (legacy jaw 8), soft (Chiara, 11.5), square (4)', tiles, columns: 3 }
  ];
}

function bodyGroups() {
  const room = (caption, body) => ({
    caption,
    look: look(`b-${caption}`, { body, bald: false }),
    panel: 'room-45',
    variant: 'standing',
    scale: 3
  });
  const front = (caption, body) => ({
    caption,
    look: look(`bf-${caption}`, { body, bald: false }),
    panel: 'body-front',
    variant: 'standing',
    scale: 1
  });
  const seated = (caption, body) => ({
    caption,
    look: look(`bs-${caption}`, { body, bald: false }),
    panel: 'room-45',
    variant: 'seated',
    scale: 3
  });
  const heights = [1.45, 1.55, 1.65, 1.75, 1.9, 2.05];
  const builds = ['slim', 'average', 'broad', 'curvy'];
  const legs = ['short', 'average', 'long'];
  const presets = [
    ['average', { height: 1.75, build: 'average', legs: 'average', head: 'standard' }],
    ['slim', { height: 1.8, build: 'slim', legs: 'average', head: 'standard' }],
    ['broad', { height: 1.78, build: 'broad', legs: 'average', head: 'standard' }],
    ['curvy', { height: 1.5, build: 'curvy', legs: 'average', head: 'soft' }],
    ['tall', { height: 1.98, build: 'average', legs: 'average', head: 'standard' }],
    ['petite', { height: 1.55, build: 'slim', legs: 'average', head: 'soft' }],
    ['athletic', { height: 1.85, build: 'broad', legs: 'long', head: 'square' }],
    ['compact', { height: 1.45, build: 'average', legs: 'short', head: 'soft' }]
  ];
  const withCrop = (list) => list.map((group) => ({ ...group, autocrop: true }));
  return withCrop([
    { title: 'Heights, standing (same scale)', tiles: heights.map((h) => room(`${h.toFixed(2)} m`, { height: h })) },
    { title: 'Heights, seated (same scale)', tiles: heights.map((h) => seated(`${h.toFixed(2)} m`, { height: h })) },
    { title: 'Builds, standing', tiles: builds.map((build) => room(build, { build, ...(build === 'curvy' ? { head: 'soft', height: 1.6 } : {}) })) },
    { title: 'Builds, front view', tiles: builds.map((build) => front(build, { build, ...(build === 'curvy' ? { head: 'soft', height: 1.6 } : {}) })) },
    { title: 'Leg length, standing', tiles: legs.map((l) => room(l, { legs: l })) },
    { title: 'Leg length, seated', tiles: legs.map((l) => seated(l, { legs: l })) },
    { title: 'Body presets, standing', tiles: presets.map(([name, body]) => room(name, body)) },
    { title: 'Body presets, seated', tiles: presets.map(([name, body]) => seated(name, body)) }
  ]);
}

/** Draw the tiles of every group into one sheet inside the page (canvas text and nearest-neighbour scaling). */
function composeExpression(title, groupData) {
  return `(async () => {
    const data = ${JSON.stringify(groupData)};
    const load = (src) => new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src; });
    const MARGIN = 40, GAP = 18, CAPTION = 26, SECTION = 40, MAXW = 2300;
    const FONT = 'ui-monospace, "DejaVu Sans Mono", monospace';
    const laid = [];
    for (const group of data) {
      const images = [];
      let union = null;
      for (const tile of group.tiles) {
        const image = await load(tile.png);
        if (group.autocrop) {
          // the box round everything that is not the background, shared by the whole group so heights stay comparable
          const probe = document.createElement('canvas');
          probe.width = image.width; probe.height = image.height;
          const pc = probe.getContext('2d');
          pc.drawImage(image, 0, 0);
          const px = pc.getImageData(0, 0, image.width, image.height).data;
          const bg = [px[0], px[1], px[2]];
          for (let y = 0; y < image.height; y += 1) for (let x = 0; x < image.width; x += 1) {
            const i = (y * image.width + x) * 4;
            if (Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) > 12) {
              union = union ? [Math.min(union[0], x), Math.min(union[1], y), Math.max(union[2], x), Math.max(union[3], y)] : [x, y, x, y];
            }
          }
        }
        images.push({ image, tile });
      }
      const pad = 6;
      const shared = union ? [Math.max(0, union[0] - pad), Math.max(0, union[1] - pad), union[2] - union[0] + 1 + pad * 2, union[3] - union[1] + 1 + pad * 2] : null;
      images.forEach((entry) => {
        entry.crop = shared || entry.tile.crop || [0, 0, entry.image.width, entry.image.height];
        entry.scale = entry.tile.scale || 1;
        entry.caption = entry.tile.caption;
      });
      // wrap into rows of at most MAXW
      const rows = [];
      let row = [], width = 0;
      for (const item of images) {
        const w = item.crop[2] * item.scale;
        if (row.length && (width + GAP + w > MAXW - MARGIN * 2 || (group.columns && row.length === group.columns))) { rows.push(row); row = []; width = 0; }
        row.push(item); width += (row.length > 1 ? GAP : 0) + w;
      }
      if (row.length) rows.push(row);
      laid.push({ title: group.title, rows });
    }
    let width = 0, height = MARGIN + 50;
    for (const group of laid) {
      height += SECTION;
      for (const row of group.rows) {
        const w = row.reduce((s, i) => s + i.crop[2] * i.scale, 0) + GAP * (row.length - 1);
        width = Math.max(width, w);
        height += Math.max(...row.map((i) => i.crop[3] * i.scale)) + CAPTION + GAP;
      }
      height += 14;
    }
    width += MARGIN * 2; height += MARGIN;
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f7f4ec'; ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false; ctx.textBaseline = 'top';
    ctx.fillStyle = '#232320'; ctx.font = 'bold 30px ' + FONT;
    ctx.fillText(${JSON.stringify(title)}, MARGIN, MARGIN - 8);
    let y = MARGIN + 50;
    for (const group of laid) {
      ctx.fillStyle = '#232320'; ctx.font = 'bold 18px ' + FONT;
      ctx.fillText(group.title, MARGIN, y); y += SECTION;
      for (const row of group.rows) {
        const tallest = Math.max(...row.map((i) => i.crop[3] * i.scale));
        let x = MARGIN;
        for (const item of row) {
          const w = item.crop[2] * item.scale, h = item.crop[3] * item.scale;
          ctx.fillStyle = '#f2efe6'; ctx.fillRect(x, y, w, h);
          ctx.drawImage(item.image, item.crop[0], item.crop[1], item.crop[2], item.crop[3], x, y, w, h);
          ctx.strokeStyle = '#d6d0c2'; ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
          ctx.fillStyle = '#69675f'; ctx.font = '15px ' + FONT;
          ctx.textAlign = 'center'; ctx.fillText(item.caption, x + w / 2, y + tallest + 6); ctx.textAlign = 'left';
          x += w + GAP;
        }
        y += tallest + CAPTION + GAP;
      }
      y += 14;
    }
    return canvas.toDataURL('image/png');
  })()`;
}

const FACE_CROP = [60, 45, 286, 380];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const browserPath = findBrowser();
  if (!browserPath) throw new UserError('No Chrome-family browser found; set CHROME_BIN.');
  const vite = await startVite(Number(process.env.SHEET_PORT ?? 5251));
  const browser = await launchBrowser(browserPath, SCRATCH);
  const cache = new Map();
  try {
    const { validateLook } = await vite.server.ssrLoadModule('/src/lib/characters/validate.ts');
    const slim = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(ROOT, 'public/room3d/habbo/parts/index.slim.json'), 'utf8'));

    /** Render one look once (standing and seated panels), reuse for every tile that needs it. */
    async function panelsOf(lookData) {
      const key = JSON.stringify(lookData);
      if (!cache.has(key)) {
        const check = validateLook(lookData, slim, { source: 'repo', maxTris: 3600 });
        if (!check.ok) throw new Error(`${lookData.id}: ${check.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
        const url = `${vite.base}${PAGE}?character=${encodeURIComponent(JSON.stringify(lookData))}&layout=baseline&variants=seated,standing`;
        const state = await browser.goto(url);
        if (state === 'error') throw new Error(`${lookData.id}: ${await browser.evaluate('window.__sheetError')}`);
        cache.set(key, JSON.parse(await browser.evaluate('JSON.stringify(window.__sheetResult.panels)')));
        process.stdout.write('.');
      }
      return cache.get(key);
    }

    async function sheet(file, title, groupList) {
      const data = [];
      for (const group of groupList) {
        const tiles = [];
        for (const tile of group.tiles) {
          const panels = await panelsOf(tile.look);
          const png = panels[`${tile.variant}/${tile.panel}`];
          if (!png) throw new Error(`no panel ${tile.variant}/${tile.panel}`);
          const isFace = tile.panel.startsWith('face-');
          tiles.push({ caption: tile.caption, png, scale: tile.scale ?? 1, crop: isFace ? FACE_CROP : undefined });
        }
        data.push({ title: group.title, tiles, columns: group.columns, autocrop: group.autocrop });
      }
      const dataUrl = await browser.evaluate(composeExpression(title, data));
      const decoded = decodePng(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, encodePng(decoded.width, decoded.height, decoded.data));
      console.log(`\nwrote ${file} (${decoded.width}x${decoded.height})`);
    }

    await sheet(path.join(args.out, 'faces.png'), 'Face options', groups());
    await sheet(path.join(args.out, 'heads.png'), 'Head shapes', headGroups());
    await sheet(path.join(args.out, 'bodies.png'), 'Body options', bodyGroups());
  } finally {
    await browser.close();
    await vite.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof UserError ? error.message : error);
  process.exitCode = 1;
}
