#!/usr/bin/env node
/**
 * The migration pixel-diff gate in one command (M12).
 *
 *   node scripts/characters/migration-gate.mjs [--only a,b] [--out <dir>] [--no-render]
 *   npm run characters:diff
 *
 * Renders every character file of the active roster in every pose and view of the baseline
 * (seated, standing, mug, point; four room azimuths and the sheet close-ups) with
 * `render-sheet.mjs --all --layout baseline`, then compares every panel with the legacy baseline
 * (`docs/characters/baseline`) with `pixel-diff.mjs --all`: room crops at most 0.8 % differing
 * pixels and a 12 px cluster, sheet panels at most 2.5 % and silhouette IoU at least 0.985
 * (spec 7.3). A panel over its limit passes only when `docs/characters/migration-waivers.md` lists
 * it with the owner's tick `[x]`; a proposal `[ ]` still fails.
 *
 * Exit code: 0 green (waived panels listed), 1 an unwaived failing panel, 2 usage, 3 no browser,
 * 4 the render step failed. Output: `out/characters/pixel-diff/new` (renders, gitignored) and
 * `design-shots/custom/migration` (strips, index.html, report.json) unless `--out` is given.
 *
 * Options: `--only a,b` person keys (`lorenzo,lorenzo-mug`) restrict the comparison (the render
 * still covers everyone, it takes under a minute); `--no-render` compares the renders already on
 * disk; `--out <dir>` where the strips and the contact sheet go.
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const here = (file) => path.join(ROOT, 'scripts/characters', file);

const args = process.argv.slice(2);
let render = true;
const diffArgs = [];
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--no-render') render = false;
  else if (arg === '--only' || arg === '--out') {
    if (args[i + 1] === undefined) {
      console.error(`${arg} needs a value`);
      process.exit(2);
    }
    diffArgs.push(arg, args[(i += 1)]);
  } else if (arg === '--help' || arg === '-h') {
    console.log((await import('node:fs')).readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
    process.exit(0);
  } else {
    console.error(`unknown option ${arg}`);
    process.exit(2);
  }
}

if (render) {
  const rendered = spawnSync(
    process.execPath,
    [here('render-sheet.mjs'), '--all', '--layout', 'baseline', '--variants', 'seated,standing,mug,point'],
    { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] }
  );
  if (rendered.status === 3) process.exit(3);
  if (rendered.status !== 0) {
    console.error(`render step failed (exit ${rendered.status})`);
    process.exit(4);
  }
}

const diff = spawnSync(process.execPath, [here('pixel-diff.mjs'), '--all', ...diffArgs], {
  cwd: ROOT,
  stdio: 'inherit'
});
process.exit(diff.status ?? 1);
