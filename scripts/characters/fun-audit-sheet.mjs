#!/usr/bin/env node
/**
 * Writes sheet.html from the panels of render-fun-audit.mjs (stream W16, round 2026-12-12).
 *
 *   node scripts/characters/fun-audit-sheet.mjs --out design-shots/round-1212/W16 --notes scripts/characters/fun-audit-notes.json
 *
 * One self-contained page: the panels it shows are copied into <out>/img/ and referenced relatively, so the
 * folder can be moved as it is. Parts are grouped by category (accessories, hair, statement clothes). Each part
 * has a one-line note and an "unsure" mark from the notes file ({ "<id>": { "note": "...", "unsure": true } }),
 * then room-size panels at x1 and x4, seated and standing, a zoomed head or body view, the three colour sets,
 * the broad and curvy presets and the combos of its category.
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
};
const out = path.resolve(arg('--out', '.'));
const title = arg('--title', 'Fun parts: accessories, wild hair and statement clothes');
const notes = arg('--notes') ? JSON.parse(await readFile(path.resolve(arg('--notes')), 'utf8')) : {};
const manifest = JSON.parse(await readFile(path.join(out, 'manifest.json'), 'utf8'));
await mkdir(path.join(out, 'img'), { recursive: true });

const GROUPS = [
  ['Accessories: eyewear, headwear, jewellery, neck, bags', ['eyewear', 'hat', 'headband', 'earring', 'neck', 'wrist', 'bag', 'belt', 'pin']],
  ['Wild hairstyles', ['hair']],
  ['Statement clothes', ['top', 'outer']]
];
const HEADY = new Set(['hair', 'hat', 'headband', 'eyewear', 'earring']);

const used = new Set();
const img = async (part, job, name, scale, label) => {
  const file = `${part}__${job}.${name}.png`;
  const from = path.join(out, 'panels', part, `${job}.${name}.png`);
  try {
    await copyFile(from, path.join(out, 'img', file));
  } catch {
    return '';
  }
  used.add(file);
  return `<figure><img class="s${scale}" src="img/${file}" alt="${part} ${job} ${name}" loading="lazy"><figcaption>${label ?? name}</figcaption></figure>`;
};
const row = async (items) => {
  const done = (await Promise.all(items)).filter(Boolean);
  return done.length ? `<div class="row">${done.join('')}</div>` : '';
};
const LABELS = {
  'colour-1': 'Colour set 1', 'colour-2': 'Colour set 2', 'body-broad': 'Broad body', 'body-curvy': 'Curvy body, short',
  'combo-cap-beard': 'With cap, beard and glasses', 'combo-bandana': 'With bandana', 'combo-sweatband': 'With sweatband',
  'combo-jacket-scarf': 'With open jacket and scarf', 'combo-beard-glasses': 'With beard and glasses', 'combo-cap-glasses': 'With cap and glasses',
  'combo-jacket': 'With open jacket', 'combo-hoodie-bag': 'With hoodie and backpack', 'combo-beard-cap': 'With beard and cap',
  'combo-long-hair': 'With long hair and glasses', 'combo-hoodie-cap': 'With hoodie and cap', 'combo-long-sleeve': 'With long-sleeve tee',
  'combo-bag-cap-beard': 'With backpack, cap, beard and glasses', 'combo-skirt-tie': 'With skirt and tie', 'combo-hoodie': 'With hoodie',
  'combo-skirt-scarf': 'With skirt, scarf and belt'
};

let html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>
body{margin:0;padding:24px;background:#f2efe6;color:#2a2622;font:14px/1.45 system-ui,sans-serif}
h1{margin:0 0 4px;font-size:22px}h2.g{margin:44px 0 0;font-size:20px;background:#2a2622;color:#f2efe6;padding:6px 12px;border-radius:4px}
h2{margin:30px 0 4px;font-size:18px;border-top:2px solid #cfc8b8;padding-top:14px}
h3{margin:14px 0 4px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#6c6457}
.meta{color:#6c6457;margin:0 0 6px}.note{margin:0 0 6px}.unsure{display:inline-block;background:#f0c9a8;border-radius:4px;padding:1px 7px;margin-left:8px;font-size:12px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start}figure{margin:0}figcaption{font-size:11px;color:#6c6457}
img{display:block;image-rendering:pixelated;background:#f2efe6;border:1px solid #d9d2c1}
img.s1{width:138px}img.s4{width:552px}img.s2{width:276px}img.b{width:300px}img.c{width:300px}
nav a{margin-right:10px}
</style></head><body><h1>${title}</h1>
<p class="meta">Pixelated room render (the app's real pixel pass, 28 px/m) at x1 and x4, plus close-ups, colour sets, body presets and combos. Standing and seated, four directions. Parts marked <span class="unsure">unsure</span> are shipped but weaker than the rest.</p>`;

for (const [heading, cats] of GROUPS) {
  const ids = Object.entries(manifest).filter(([, e]) => cats.includes(e.category)).sort((a, b) => (a[1].category + a[0] < b[1].category + b[0] ? -1 : 1));
  if (!ids.length) continue;
  html += `<h2 class="g">${heading}</h2>`;
  for (const [id, entry] of ids) {
    const n = notes[id] ?? {};
    const heady = HEADY.has(entry.category);
    html += `<h2>${id}${n.unsure ? '<span class="unsure">unsure</span>' : ''}</h2><p class="meta">${entry.category} · ${entry.name} · tris ${JSON.stringify(entry.tris)} · ${entry.bytes ?? '?'} bytes</p>`;
    if (n.note) html += `<p class="note">${n.note}</p>`;
    html += '<h3>Room size, x4</h3>' + (await row([
      img(id, 'main', 'room-seated-45', 4, 'seated 45'), img(id, 'main', 'room-seated-225', 4, 'seated 225'),
      img(id, 'main', 'room-stand-45', 4, 'standing 45'), img(id, 'main', 'room-stand-225', 4, 'standing 225')]));
    html += '<h3>Room size, x1, four directions (seated, then standing)</h3>' + (await row([
      ...[45, 135, 225, 315].map((a) => img(id, 'main', `room-seated-${a}`, 1, `seated ${a}`)),
      ...[45, 135, 225, 315].map((a) => img(id, 'main', `room-stand-${a}`, 1, `standing ${a}`))]));
    html += heady
      ? '<h3>Zoomed head, four directions</h3>' + (await row([45, 135, 225, 315].map((a) => img(id, 'main', `close-seated-${a}`, 'c', `head ${a}`))))
      : '<h3>Zoomed body</h3>' + (await row([
        img(id, 'main', 'body-seated-45', 'b', 'seated 45'), img(id, 'main', 'body-seated-225', 'b', 'seated 225'),
        img(id, 'main', 'body-stand-45', 'b', 'standing 45'), img(id, 'main', 'body-stand-225', 'b', 'standing 225')]));
    html += '<h3>Colour sets</h3>' + (await row([
      ...['colour-1', 'colour-2'].flatMap((job) => [
        img(id, job, 'room-seated-45', 2, `${LABELS[job]} seated`), img(id, job, 'room-stand-45', 2, `${LABELS[job]} standing`),
        heady ? img(id, job, 'close-seated-45', 'c', `${LABELS[job]} head`) : img(id, job, 'body-stand-45', 'b', `${LABELS[job]} body`)])]));
    html += '<h3>Broad and curvy bodies</h3>' + (await row([
      img(id, 'body-broad', 'body-stand-45', 'b', 'broad standing 45'), img(id, 'body-broad', 'body-stand-225', 'b', 'broad standing 225'),
      img(id, 'body-broad', 'body-seated-45', 'b', 'broad seated 45'),
      img(id, 'body-curvy', 'body-stand-45', 'b', 'curvy standing 45'), img(id, 'body-curvy', 'body-stand-225', 'b', 'curvy standing 225'),
      img(id, 'body-curvy', 'body-seated-45', 'b', 'curvy seated 45')]));
    for (const job of Object.keys(entry.jobs)) {
      if (!job.startsWith('combo-') && !job.startsWith('hair-')) continue;
      const label = job.startsWith('hair-') ? `With hair ${job.slice(5)}` : LABELS[job] ?? job;
      html += `<h3>${label}</h3>` + (await row(heady
        ? [img(id, job, 'close-seated-45', 'c', 'head 45'), img(id, job, 'close-seated-225', 'c', 'head 225'),
          img(id, job, 'room-seated-45', 2, 'room seated 45'), img(id, job, 'body-stand-45', 'b', 'standing 45')]
        : [img(id, job, 'body-seated-45', 'b', 'seated 45'), img(id, job, 'body-seated-225', 'b', 'seated 225'),
          img(id, job, 'body-stand-45', 'b', 'standing 45'), img(id, job, 'body-stand-225', 'b', 'standing 225'),
          img(id, job, 'room-seated-45', 2, 'room seated 45'), img(id, job, 'room-stand-45', 2, 'room standing 45')]));
    }
  }
}
html += '</body></html>\n';
await writeFile(path.join(out, 'sheet.html'), html);
console.log(`wrote ${path.join(out, 'sheet.html')} with ${used.size} images`);
