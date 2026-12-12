#!/usr/bin/env node
/**
 * Writes sheet.html next to the panels of render-lower-audit.mjs (stream W15, round 2026-12-12).
 *
 *   node scripts/characters/lower-audit-sheet.mjs --out design-shots/round-1212/W15 [--title "..."] [--unsure part,part]
 *
 * One self-contained page (inline CSS, images referenced next to it): for every part the pixelated room
 * render at x1 and x4 in two views (seated and standing), the four room directions, the whole-figure close
 * ups, and the combos with a jacket, a hat with a beard and glasses, and a backpack.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
};
const out = path.resolve(arg('--out', '.'));
const title = arg('--title', 'Bottoms and shoes');
const unsure = new Set((arg('--unsure', '') || '').split(',').filter(Boolean));
const only = (arg('--part', '') || '').split(',').filter(Boolean);
const manifest = JSON.parse(await readFile(path.join(out, 'manifest.json'), 'utf8'));

const img = (part, job, name, scale, label) => {
  const src = `panels/${part}/${job}.${name}.png`;
  return `<figure><img class="s${scale}" src="${src}" alt="${part} ${job} ${name}"><figcaption>${label ?? name}</figcaption></figure>`;
};
const row = (items) => `<div class="row">${items.join('')}</div>`;

let html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>
body{margin:0;padding:24px;background:#f2efe6;color:#2a2622;font:14px/1.45 system-ui,sans-serif}
h1{margin:0 0 4px;font-size:22px}h2{margin:30px 0 4px;font-size:18px;border-top:2px solid #cfc8b8;padding-top:14px}
h3{margin:14px 0 4px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:#6c6457}
.meta{color:#6c6457;margin:0 0 6px}.unsure{display:inline-block;background:#f0c9a8;border-radius:4px;padding:1px 7px;margin-left:8px;font-size:12px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-start}figure{margin:0}figcaption{font-size:11px;color:#6c6457}
img{display:block;image-rendering:pixelated;background:#f2efe6;border:1px solid #d9d2c1}
img.s1{width:138px}img.s4{width:552px}img.s2{width:276px}img.b{width:300px}
</style></head><body><h1>${title}</h1>
<p class="meta">Pixelated room render (the app's real pixel pass, 28 px/m) at x1 and x4, plus close-ups and combos. Standing and seated, four directions.</p>`;

for (const [id, entry] of Object.entries(manifest)) {
  if (only.length && !only.includes(id)) continue;
  html += `<h2>${id}${unsure.has(id) ? '<span class="unsure">unsure</span>' : ''}</h2><p class="meta">${entry.category} · ${entry.name} · ${JSON.stringify(entry.tris)}</p>`;
  html += '<h3>Room size, x4, two views</h3>' + row([
    img(id, 'main', 'room-seated-45', 4, 'seated 45'), img(id, 'main', 'room-seated-225', 4, 'seated 225'),
    img(id, 'main', 'room-stand-45', 4, 'standing 45'), img(id, 'main', 'room-stand-225', 4, 'standing 225')]);
  html += '<h3>Room size, x1, four directions (seated, then standing)</h3>' + row([
    ...[45, 135, 225, 315].map((a) => img(id, 'main', `room-seated-${a}`, 1, `seated ${a}`)),
    ...[45, 135, 225, 315].map((a) => img(id, 'main', `room-stand-${a}`, 1, `standing ${a}`))]);
  html += '<h3>Close-up of the whole figure</h3>' + row([
    img(id, 'main', 'body-seated-45', 'b', 'seated 45'), img(id, 'main', 'body-seated-225', 'b', 'seated 225'),
    img(id, 'main', 'body-stand-45', 'b', 'standing 45'), img(id, 'main', 'body-stand-225', 'b', 'standing 225')]);
  if (entry.jobs.main.views.some((v) => v.startsWith('feet'))) {
    html += '<h3>Feet</h3>' + row([
      ...[45, 135, 225].map((a) => img(id, 'main', `feet-seated-${a}`, 'b', `seated feet ${a}`)),
      ...[45, 135, 225].map((a) => img(id, 'main', `feet-stand-${a}`, 'b', `standing feet ${a}`))]);
  }
  if (entry.jobs['under-slim']) {
    html += '<h3>Under slim jeans, bermuda shorts and the mini skirt (standing feet, then the whole figure)</h3>' + row([
      img(id, 'under-slim', 'feet-stand-45', 'b', 'slim jeans'), img(id, 'under-shorts', 'feet-stand-45', 'b', 'shorts'), img(id, 'under-skirt', 'feet-stand-45', 'b', 'skirt'),
      img(id, 'under-shorts', 'body-seated-45', 'b', 'shorts seated'), img(id, 'under-skirt', 'body-stand-225', 'b', 'skirt back')]);
  }
  for (const [job, label] of [['combo-hat-beard', 'With cap, beard and glasses'], ['combo-jacket', 'With open jacket and belt'], ['combo-bag', 'With backpack and hoodie']]) {
    if (!entry.jobs[job]) continue;
    html += `<h3>${label}</h3>` + row([
      img(id, job, 'body-seated-45', 'b', 'seated 45'), img(id, job, 'body-stand-45', 'b', 'standing 45'), img(id, job, 'body-stand-225', 'b', 'standing 225'),
      img(id, job, 'room-seated-45', 2, 'room seated 45'), img(id, job, 'room-stand-45', 2, 'room standing 45')]);
  }
}
html += '</body></html>\n';
await writeFile(path.join(out, 'sheet.html'), html);
console.log(`wrote ${path.join(out, 'sheet.html')}`);
