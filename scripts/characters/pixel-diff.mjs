#!/usr/bin/env node
/**
 * Pixel-diff gate for the character migration (spec 7.3).
 *
 *   node scripts/characters/pixel-diff.mjs <baselineDir> <newDir> [options]
 *   node scripts/characters/pixel-diff.mjs --all [--new <dir>] [options]
 *
 * Compares two folders of panel PNGs with the same layout
 * (<seated|standing>/<key>/<panel>.png, as written by baseline.mjs). --all
 * means: baseline = docs/characters/baseline, new = --new (default
 * out/characters/pixel-diff/new, where the render step of the assembled
 * characters writes), every panel of the baseline manifest must be present.
 *
 * Per panel, inside the union bounding box of both silhouettes:
 *   - diff ratio: pixels whose largest channel difference is above 16 of 255;
 *   - largest cluster: biggest 8-connected group of differing pixels;
 *   - silhouette IoU: pixels that differ from the background colour.
 * Thresholds: room panels (2 px art pixel) ratio <= 0.8 % and cluster <= 12 px;
 * sheet panels (3 px close-ups and body) ratio <= 2.5 % and IoU >= 0.985.
 * A failing panel passes only when docs/characters/migration-waivers.md lists
 * it (exact id or a prefix with a trailing *) with the owner's tick "[x]".
 *
 * Options: --out <dir> (strips and contact sheet; default
 * design-shots/custom/migration), --waivers <file>, --only a,b (person keys),
 * --json (print the report as JSON). Exit 0 = gate green, 1 = failing panels,
 * 2 = usage or input error.
 *
 * Output: <out>/<key>/<variant>-<panel>.png strips (legacy | new | diff),
 * <out>/index.html contact sheet, <out>/report.json.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from './png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const CHANNEL_THRESHOLD = 16;
const SILHOUETTE_THRESHOLD = 8;
export const THRESHOLDS = {
  room: { maxRatio: 0.008, maxCluster: 12 },
  sheet: { maxRatio: 0.025, minIou: 0.985 }
};

function hexToRgb(hex) {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function silhouetteMask(image, background) {
  const mask = new Uint8Array(image.width * image.height);
  for (let i = 0; i < mask.length; i += 1) {
    const o = i * 4;
    const d = Math.max(
      Math.abs(image.data[o] - background[0]),
      Math.abs(image.data[o + 1] - background[1]),
      Math.abs(image.data[o + 2] - background[2])
    );
    if (d > SILHOUETTE_THRESHOLD) mask[i] = 1;
  }
  return mask;
}

function largestCluster(mask, width, height) {
  const seen = new Uint8Array(mask.length);
  const stack = [];
  let best = 0;
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || seen[start]) continue;
    let size = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const at = stack.pop();
      size += 1;
      const x = at % width;
      const y = (at - x) / width;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (mask[next] && !seen[next]) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }
    if (size > best) best = size;
  }
  return best;
}

/**
 * Compare two decoded RGBA images. Returns the metrics and the diff mask.
 * Different sizes count as a full miss (ratio 1, IoU 0) and no diff mask.
 */
export function comparePanel(a, b, background) {
  if (a.width !== b.width || a.height !== b.height) {
    return {
      sizeMismatch: true,
      ratio: 1,
      cluster: Math.max(a.width * a.height, b.width * b.height),
      iou: 0,
      diffPixels: 0,
      bboxArea: 0,
      mask: null,
      silA: null,
      silB: null
    };
  }
  const { width, height } = a;
  const silA = silhouetteMask(a, background);
  const silB = silhouetteMask(b, background);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let inter = 0;
  let union = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (silA[i] || silB[i]) {
        union += 1;
        if (silA[i] && silB[i]) inter += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const mask = new Uint8Array(width * height);
  let diffPixels = 0;
  for (let i = 0; i < mask.length; i += 1) {
    const o = i * 4;
    const d = Math.max(
      Math.abs(a.data[o] - b.data[o]),
      Math.abs(a.data[o + 1] - b.data[o + 1]),
      Math.abs(a.data[o + 2] - b.data[o + 2])
    );
    if (d > CHANNEL_THRESHOLD) {
      mask[i] = 1;
      diffPixels += 1;
    }
  }
  // Ratio is taken inside the union bounding box; a panel with no figure at
  // all in either image has nothing to compare and counts as identical.
  const bboxArea = maxX < 0 ? 0 : (maxX - minX + 1) * (maxY - minY + 1);
  let inBox = 0;
  const boxMask = new Uint8Array(mask.length);
  if (bboxArea > 0) {
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const i = y * width + x;
        if (mask[i]) {
          boxMask[i] = 1;
          inBox += 1;
        }
      }
    }
  }
  return {
    sizeMismatch: false,
    ratio: bboxArea === 0 ? 0 : inBox / bboxArea,
    cluster: largestCluster(boxMask, width, height),
    iou: union === 0 ? 1 : inter / union,
    diffPixels: inBox,
    bboxArea,
    mask,
    silA,
    silB
  };
}

/** Pass/fail against the class thresholds. Returns the list of broken limits. */
export function judge(cls, metrics) {
  const limits = THRESHOLDS[cls];
  const broken = [];
  if (metrics.sizeMismatch) return ['image sizes differ'];
  if (metrics.ratio > limits.maxRatio) {
    broken.push(`diff ratio ${(metrics.ratio * 100).toFixed(2)} % > ${(limits.maxRatio * 100).toFixed(1)} %`);
  }
  if (cls === 'room' && metrics.cluster > limits.maxCluster) {
    broken.push(`largest cluster ${metrics.cluster} px > ${limits.maxCluster} px`);
  }
  if (cls === 'sheet' && metrics.iou < limits.minIou) {
    broken.push(`silhouette IoU ${metrics.iou.toFixed(3)} < ${limits.minIou}`);
  }
  return broken;
}

/**
 * Parse the waivers markdown: "- <id or prefix*>: reason [x]". Only lines under
 * the "## Waivers" heading count (the explanation above it holds examples), and
 * only ticked lines pass a panel.
 */
export function parseWaivers(text) {
  const waivers = [];
  const at = text.search(/^## Waivers\s*$/m);
  if (at < 0) return waivers;
  for (const line of text.slice(at).split('\n')) {
    const match = /^\s*[-*]\s+`?([a-z0-9][a-z0-9/._*-]*)`?\s*:\s*(.*)$/i.exec(line);
    if (!match) continue;
    waivers.push({
      pattern: match[1],
      reason: match[2].replace(/\[[ xX]\]/g, '').trim(),
      ticked: /\[[xX]\]/.test(match[2])
    });
  }
  return waivers;
}

export function waiverFor(id, waivers) {
  return (
    waivers.find((w) => {
      if (w.pattern.endsWith('*')) return id.startsWith(w.pattern.slice(0, -1));
      return w.pattern === id;
    }) ?? null
  );
}

async function walkPngs(dir, prefix = '') {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...(await walkPngs(path.join(dir, entry.name), rel)));
    else if (entry.name.endsWith('.png')) found.push(rel.slice(0, -4));
  }
  return found.sort();
}

function strip(a, b, mask, silA, silB) {
  const { width, height } = a;
  const gap = 6;
  const outW = width * 3 + gap * 2;
  const out = new Uint8Array(outW * height * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = 0x88;
    out[i + 1] = 0x88;
    out[i + 2] = 0x88;
    out[i + 3] = 255;
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const src = (y * width + x) * 4;
      const i = y * width + x;
      const put = (offsetX, r, g, bl) => {
        const dst = (y * outW + offsetX + x) * 4;
        out[dst] = r;
        out[dst + 1] = g;
        out[dst + 2] = bl;
        out[dst + 3] = 255;
      };
      put(0, a.data[src], a.data[src + 1], a.data[src + 2]);
      put(width + gap, b.data[src], b.data[src + 1], b.data[src + 2]);
      if (mask[i]) put((width + gap) * 2, 255, 0, 64);
      else if (silA[i] || silB[i]) {
        // Faded legacy pixel so the diff panel shows where the figure is.
        put(
          (width + gap) * 2,
          (a.data[src] + 765) >> 2,
          (a.data[src + 1] + 765) >> 2,
          (a.data[src + 2] + 765) >> 2
        );
      } else put((width + gap) * 2, 0xf2, 0xef, 0xe6);
    }
  }
  return encodePng(outW, height, out);
}

const escapeHtml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function contactSheet(rows) {
  const byKey = new Map();
  for (const row of rows) {
    if (!byKey.has(row.key)) byKey.set(row.key, []);
    byKey.get(row.key).push(row);
  }
  const fails = rows.filter((r) => r.status === 'fail' || r.status === 'missing').length;
  const waived = rows.filter((r) => r.status === 'waived').length;
  const sections = [...byKey.entries()]
    .map(([key, list]) => {
      const bad = list.filter((r) => r.status !== 'pass').length;
      const cards = list
        .map((r) => {
          const img = r.strip
            ? `<img src="${escapeHtml(r.strip)}" alt="${escapeHtml(r.id)}" loading="lazy">`
            : '<div class="none">no image</div>';
          return `<figure class="${r.status}"><figcaption><b>${escapeHtml(r.variant)} / ${escapeHtml(
            r.panel
          )}</b> <span>${r.status}</span><br>ratio ${(r.ratio * 100).toFixed(2)} %, cluster ${
            r.cluster
          } px, IoU ${r.iou.toFixed(3)}${
            r.reasons.length ? `<br><em>${escapeHtml(r.reasons.join('; '))}</em>` : ''
          }${r.waiver ? `<br>waiver: ${escapeHtml(r.waiver)}` : ''}</figcaption>${img}</figure>`;
        })
        .join('\n');
      return `<details ${bad > 0 ? 'open' : ''}><summary>${escapeHtml(key)} (${list.length} panels, ${bad} not passing)</summary><div class="grid">${cards}</div></details>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Character migration pixel diff</title>
<style>
body{font:14px/1.4 system-ui,sans-serif;margin:24px;background:#faf8f3;color:#222}
h1{font-size:20px}
summary{cursor:pointer;font-weight:600;padding:6px 0}
.grid{display:flex;flex-wrap:wrap;gap:12px;padding:8px 0 20px}
figure{margin:0;padding:8px;background:#fff;border:2px solid #cfcabd;max-width:100%}
figure.fail,figure.missing{border-color:#c0392b}
figure.waived{border-color:#d9a21b}
figure.pass{border-color:#6a9a52}
figcaption{font-size:12px;margin-bottom:6px}
figcaption span{float:right;text-transform:uppercase;font-weight:700}
img{image-rendering:pixelated;max-width:100%;height:auto;display:block}
.none{padding:30px;color:#a33}
</style></head><body>
<h1>Character migration pixel diff</h1>
<p>${rows.length} panels: ${rows.length - fails - waived} pass, ${waived} waived, ${fails} failing. Each strip is legacy | new | diff (red = differs by more than ${CHANNEL_THRESHOLD}/255).</p>
${sections}
</body></html>
`;
}

function parseArgs(argv) {
  const args = {
    all: false,
    baseline: null,
    next: null,
    out: path.join(ROOT, 'design-shots/custom/migration'),
    waivers: path.join(ROOT, 'docs/characters/migration-waivers.md'),
    only: null,
    json: false
  };
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') args.all = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--new') args.next = path.resolve(argv[++i]);
    else if (arg === '--out') args.out = path.resolve(argv[++i]);
    else if (arg === '--waivers') args.waivers = path.resolve(argv[++i]);
    else if (arg === '--only') args.only = new Set(argv[++i].split(','));
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else positional.push(arg);
  }
  if (args.all) {
    args.baseline = path.join(ROOT, 'docs/characters/baseline');
    args.next ??= path.join(ROOT, 'out/characters/pixel-diff/new');
  } else {
    if (positional.length !== 2) {
      throw new Error('usage: pixel-diff.mjs <baselineDir> <newDir> | --all [--new <dir>]');
    }
    [args.baseline, args.next] = positional.map((p) => path.resolve(p));
  }
  return args;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  if (!existsSync(args.baseline) || !existsSync(args.next)) {
    console.error(`missing folder: ${!existsSync(args.baseline) ? args.baseline : args.next}`);
    process.exit(2);
  }

  let background = hexToRgb('#f2efe6');
  const manifestPath = path.join(args.baseline, 'manifest.json');
  const classes = {};
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (manifest.background) background = hexToRgb(manifest.background);
    for (const [id, item] of Object.entries(manifest.items)) classes[id] = item.class;
  }
  const waivers = existsSync(args.waivers)
    ? parseWaivers(await readFile(args.waivers, 'utf8'))
    : [];

  const ids = (await walkPngs(args.baseline)).filter((id) => {
    if (!args.only) return true;
    return args.only.has(id.split('/')[1]);
  });
  if (ids.length === 0) {
    console.error('no baseline panels found');
    process.exit(2);
  }

  await mkdir(args.out, { recursive: true });
  const rows = [];
  for (const id of ids) {
    const [variant, key, panel] = id.split('/');
    const cls = classes[id] ?? (panel.startsWith('room-') ? 'room' : 'sheet');
    const row = {
      id,
      variant,
      key,
      panel,
      class: cls,
      status: 'pass',
      ratio: 0,
      cluster: 0,
      iou: 1,
      reasons: [],
      waiver: null,
      strip: null
    };
    const newFile = path.join(args.next, `${id}.png`);
    if (!existsSync(newFile)) {
      row.status = 'missing';
      row.ratio = 1;
      row.iou = 0;
      row.reasons = ['no new render for this panel'];
    } else {
      const a = decodePng(await readFile(path.join(args.baseline, `${id}.png`)));
      const b = decodePng(await readFile(newFile));
      const metrics = comparePanel(a, b, background);
      row.ratio = metrics.ratio;
      row.cluster = metrics.cluster;
      row.iou = metrics.iou;
      row.reasons = judge(cls, metrics);
      if (row.reasons.length > 0) row.status = 'fail';
      if (metrics.mask) {
        const folder = path.join(args.out, key);
        await mkdir(folder, { recursive: true });
        const name = `${variant}-${panel}.png`;
        await writeFile(path.join(folder, name), strip(a, b, metrics.mask, metrics.silA, metrics.silB));
        row.strip = `${key}/${name}`;
      }
    }
    if (row.status !== 'pass') {
      const waiver = waiverFor(id, waivers);
      if (waiver && waiver.ticked) {
        row.status = 'waived';
        row.waiver = waiver.reason || '(no reason written)';
      } else if (waiver) {
        row.reasons.push('waiver listed but not ticked by the owner');
      }
    }
    rows.push(row);
  }

  await writeFile(path.join(args.out, 'index.html'), contactSheet(rows));
  const summary = {
    panels: rows.length,
    pass: rows.filter((r) => r.status === 'pass').length,
    waived: rows.filter((r) => r.status === 'waived').length,
    fail: rows.filter((r) => r.status === 'fail' || r.status === 'missing').length
  };
  const worst = {
    ratio: Math.max(0, ...rows.map((r) => r.ratio)),
    cluster: Math.max(0, ...rows.map((r) => r.cluster)),
    minIou: Math.min(1, ...rows.map((r) => r.iou))
  };
  await writeFile(
    path.join(args.out, 'report.json'),
    `${JSON.stringify({ summary, worst, thresholds: THRESHOLDS, rows: rows.map(({ ...r }) => r) }, null, 2)}\n`
  );

  if (args.json) {
    console.log(JSON.stringify({ summary, worst, rows }, null, 2));
  } else {
    for (const row of rows.filter((r) => r.status !== 'pass')) {
      console.log(
        `${row.status.toUpperCase().padEnd(7)} ${row.id}: ${row.reasons.join('; ') || 'waived'}`
      );
    }
    console.log(
      `${summary.panels} panels: ${summary.pass} pass, ${summary.waived} waived, ${summary.fail} failing. ` +
        `worst ratio ${(worst.ratio * 100).toFixed(2)} %, worst cluster ${worst.cluster} px, ` +
        `lowest IoU ${worst.minIou.toFixed(3)}`
    );
    console.log(`contact sheet: ${path.join(args.out, 'index.html')}`);
  }
  process.exit(summary.fail > 0 ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
