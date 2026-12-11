#!/usr/bin/env node
/**
 * One command from a character file to a sheet PNG.
 *
 *   node scripts/characters/render-sheet.mjs matteo
 *   node scripts/characters/render-sheet.mjs characters/room310/matteo.json
 *   node scripts/characters/render-sheet.mjs ~/Downloads/my-look.json --out ~/Desktop
 *
 * Steps: find the file (a path, or a slug looked up in characters/<set>/<slug>.json),
 * validate it against the part index (same validator as the app and the worker),
 * start vite in this process (no wrangler, no second terminal), find a Chrome-family
 * browser on this machine, render the sheet through the app's real pixel pass and
 * write out/characters/<slug>.png. Without a browser it still validates and prints
 * the triangle count, and says how to get one.
 *
 * The sheet: six face close-ups, six body views (standing), the room crop at the app's
 * size from four azimuths seated and standing, and the room crop enlarged x3. Nothing
 * in it depends on the date or the machine's clock, so rendering twice gives the same
 * bytes (the pixels come from the software rasteriser; the caption font is the
 * machine's monospace font).
 *
 * Options
 *   --out <dir>        output folder (default out/characters, gitignored)
 *   --panels           also write every panel as its own PNG: <out>/<slug>/panels/<panel>.png
 *   --no-render        validate and print the triangle count only (no browser needed)
 *   --force            render even when validation fails (the errors are still printed and the
 *                      exit code stays 1); for looking at a work in progress
 *   --all              every characters/<set>/*.json; folders starting with "_" are skipped
 *   --layout baseline  not the sheet: the panel folders of docs/characters/baseline
 *                      (<out>/<seated|standing>/<slug>/<panel>.png), the input of
 *                      `node scripts/characters/pixel-diff.mjs --all`. Default --out for
 *                      this layout is out/characters/pixel-diff/new. --variants seated,standing
 *                      (add mug and point for the standing mug and point poses).
 *   --legacy-key <k>   render the hand-built glb person <k> instead of a look file (self-check
 *                      of the capture path against the baseline; goes away with the legacy glbs)
 *   --help
 *
 * Environment: CHROME_BIN (browser executable), SHEET_PORT (first vite port, default 5241),
 * CHARACTERS_SCRATCH (browser profile folder, default design-shots/.scratch).
 *
 * Exit code: 0 done, 1 invalid file or a render problem (missing parts included), 2 bad
 * usage or file not found, 3 no browser found (the file itself is valid).
 */

import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { decodePng, encodePng } from './png.mjs';
import { ROOT, PLAYWRIGHT_HINT, UserError, findBrowser, launchBrowser, startVite } from './render-lib.mjs';

const CHARACTERS_DIR = path.join(ROOT, 'characters');
const HABBO = path.join(ROOT, 'public/room3d/habbo');
const SLIM_INDEX = path.join(HABBO, 'parts/index.slim.json');
const PAGE = '/scripts/room3d/habbo/sheet.html';
const SCRATCH = process.env.CHARACTERS_SCRATCH
  ? path.resolve(process.env.CHARACTERS_SCRATCH)
  : path.join(ROOT, 'design-shots/.scratch');

const USAGE = `usage: node scripts/characters/render-sheet.mjs <slug | file.json> [--out <dir>] [--panels] [--no-render]
       node scripts/characters/render-sheet.mjs --all [--layout baseline] [--out <dir>]
Run with --help for the full list.`;

function parseArgs(argv) {
  const args = {
    targets: [],
    out: null,
    panels: false,
    render: true,
    force: false,
    all: false,
    layout: 'sheet',
    variants: 'seated,standing',
    legacyKey: null,
    help: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new UserError(`${arg} needs a value.\n${USAGE}`);
      return next;
    };
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--out') args.out = path.resolve(value());
    else if (arg === '--panels') args.panels = true;
    else if (arg === '--no-render') args.render = false;
    else if (arg === '--force') args.force = true;
    else if (arg === '--all') args.all = true;
    else if (arg === '--layout') args.layout = value();
    else if (arg === '--variants') args.variants = value();
    else if (arg === '--legacy-key') args.legacyKey = value();
    else if (arg.startsWith('--')) throw new UserError(`Unknown option ${arg}.\n${USAGE}`);
    else args.targets.push(arg);
  }
  if (!['sheet', 'baseline'].includes(args.layout)) {
    throw new UserError(`--layout must be "sheet" or "baseline", not "${args.layout}".`);
  }
  for (const variant of args.variants.split(',')) {
    if (!['seated', 'standing', 'mug', 'point'].includes(variant)) {
      throw new UserError(`--variants takes seated, standing, mug, point; not "${variant}".`);
    }
  }
  if (args.legacyKey !== null && !/^[a-z0-9-]+$/.test(args.legacyKey)) {
    throw new UserError(`--legacy-key "${args.legacyKey}" is not a person key.`);
  }
  args.out ??=
    args.layout === 'baseline'
      ? path.join(ROOT, 'out/characters/pixel-diff/new')
      : path.join(ROOT, 'out/characters');
  return args;
}

/** characters/<set>/<slug>.json files, sets starting with "_" (templates, work in progress) only when asked by name. */
function repoCharacterFiles({ includeHidden }) {
  const files = [];
  if (!existsSync(CHARACTERS_DIR)) return files;
  for (const set of readdirSync(CHARACTERS_DIR).sort()) {
    const dir = path.join(CHARACTERS_DIR, set);
    if (set === 'schema' || !statSync(dir).isDirectory()) continue;
    if (set.startsWith('_') && !includeHidden) continue;
    for (const name of readdirSync(dir).sort()) {
      if (name.endsWith('.json')) files.push(path.join(dir, name));
    }
  }
  return files;
}

function resolveTargets(args) {
  if (args.legacyKey !== null) return [{ legacyKey: args.legacyKey }];
  if (args.all) {
    const files = repoCharacterFiles({ includeHidden: false });
    // A validation run with nothing to validate passes: characters:check runs in CI before the first
    // character set exists. Rendering with nothing to render is still a usage error.
    if (files.length === 0) {
      if (!args.render) return [];
      throw new UserError('No character files under characters/<set>/ yet.');
    }
    return files.map((file) => ({ file }));
  }
  if (args.targets.length === 0) throw new UserError(USAGE);
  return args.targets.map((target) => {
    const looksLikePath = target.includes('/') || target.includes(path.sep) || target.endsWith('.json');
    if (looksLikePath) {
      const file = path.resolve(target);
      if (!existsSync(file)) throw new UserError(`File not found: ${target}`);
      return { file };
    }
    const matches = repoCharacterFiles({ includeHidden: true }).filter((file) => path.basename(file) === `${target}.json`);
    if (matches.length === 1) return { file: matches[0] };
    if (matches.length > 1) {
      throw new UserError(
        `"${target}" is in more than one set; give the path:\n${matches.map((m) => `  ${path.relative(ROOT, m)}`).join('\n')}`
      );
    }
    const known = repoCharacterFiles({ includeHidden: true }).map((file) => path.basename(file, '.json'));
    throw new UserError(
      `No characters/<set>/${target}.json found.` +
        (known.length > 0 ? `\nKnown slugs: ${known.join(', ')}` : '\nThere are no character files yet.') +
        '\nYou can also pass the path of a file anywhere on this machine.'
    );
  });
}

async function readLook(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    throw new UserError(`Cannot read ${file}: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new UserError(`${shown(file)} is not valid JSON: ${error.message}`);
  }
}

/** A path as the contributor knows it: relative to the repo inside it, absolute outside. */
function shown(file) {
  const relative = path.relative(ROOT, file);
  return relative.startsWith('..') || path.isAbsolute(relative) ? file : relative;
}

function formatIssues(file, errors) {
  const lines = errors.map((issue) => `  ${issue.path || '(file)'}: ${issue.message}`);
  return `${shown(file)} is not a valid character:\n${lines.join('\n')}`;
}

async function readSlimIndex() {
  if (!existsSync(SLIM_INDEX)) {
    throw new UserError(
      `The part index ${path.relative(ROOT, SLIM_INDEX)} is missing.\nBuild the parts first (docs/characters/PARTS-SDK.md): build_parts.py, then node scripts/characters/pack.mjs.`
    );
  }
  return JSON.parse(await readFile(SLIM_INDEX, 'utf8'));
}

/** PNG data URL from the page -> the bytes our own encoder writes (smaller, depends only on the pixels). */
function reencode(dataUrl) {
  const decoded = decodePng(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
  return { png: encodePng(decoded.width, decoded.height, decoded.data), width: decoded.width, height: decoded.height };
}

async function writePng(file, dataUrl) {
  const { png, width, height } = reencode(dataUrl);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, png);
  return { width, height, bytes: png.length };
}

/** Triangle counts without a browser: assemble the look in node from the built parts. */
async function nodeTriangles(server, look) {
  const { assembleCharacter } = await server.ssrLoadModule('/src/lib/characters/assemble.ts');
  const { nodeLibrary } = await server.ssrLoadModule('/src/lib/characters/assemble.fixture.ts');
  const library = nodeLibrary();
  await library.ready();
  const result = {};
  for (const pose of ['seated', 'stand']) {
    const person = await assembleCharacter(look, pose, library);
    result[pose] = { tris: person.tris, missing: person.missing };
    person.dispose();
  }
  return result;
}

/** Bad usage and files that are not found exit with 2, a rendering problem with 1. */
function asUsage(fn) {
  try {
    return fn();
  } catch (error) {
    if (error instanceof UserError) error.code = 2;
    throw error;
  }
}

async function main() {
  const args = asUsage(() => parseArgs(process.argv.slice(2)));
  if (args.help) {
    const header = (await readFile(new URL(import.meta.url), 'utf8')).split('*/')[0];
    console.log(header.replace(/^#!.*\n/, '').replace(/^\/\*\*\n/, '').replace(/^ \* ?/gm, ''));
    return 0;
  }
  // The browser link uses the built-in WebSocket, which is Node 22+. Validation alone needs no browser.
  if (args.render && Number(process.versions.node.split('.')[0]) < 22) {
    console.error(
      `render-sheet needs Node 22 or newer (found ${process.version}); validation works with --no-render`
    );
    return 2;
  }
  const targets = asUsage(() => resolveTargets(args));
  const slim = args.legacyKey === null ? await readSlimIndex() : null;
  const browserPath = args.render ? findBrowser() : null;

  const vite = await startVite(Number(process.env.SHEET_PORT ?? 5241));
  let browser = null;
  let exitCode = 0;
  try {
    const { validateLook } = await vite.server.ssrLoadModule('/src/lib/characters/validate.ts');
    const { MAX_ROSTER_TRIS } = await vite.server.ssrLoadModule('/src/lib/characters/types.ts');

    // Validate everything before any browser starts: a bad file fails fast and says why.
    const jobs = [];
    let invalid = 0;
    for (const target of targets) {
      if (target.legacyKey) {
        jobs.push({ id: target.legacyKey, name: target.legacyKey, look: null });
        continue;
      }
      const raw = await readLook(target.file);
      // The real people (characters/room310/) must carry `consent: true`; demo, template and wip sets need not.
      const requireConsent = path.basename(path.dirname(target.file)) === 'room310';
      const result = validateLook(raw, slim, { source: 'repo', maxTris: MAX_ROSTER_TRIS, requireConsent });
      if (!result.ok) {
        console.error(formatIssues(target.file, result.errors));
        invalid += 1;
        if (args.force && raw && typeof raw === 'object' && typeof raw.id === 'string') {
          jobs.push({ id: raw.id, name: raw.name ?? raw.id, look: raw, file: target.file });
        }
        continue;
      }
      jobs.push({ id: result.look.id, name: result.look.name, look: result.look, tris: result.tris, file: target.file });
    }
    if (invalid > 0) {
      exitCode = 1;
      if (!args.force) return exitCode;
    }

    for (const job of jobs) {
      if (job.look && job.tris !== undefined) console.log(`${job.id}: valid, ${job.tris} triangles by the part index`);
    }

    if (!args.render || !browserPath) {
      if (args.render && !browserPath) {
        console.error(
          `\nNo Chrome, Chromium or Thorium found, so no PNG was rendered.\n${PLAYWRIGHT_HINT}\nor set CHROME_BIN to a browser executable.`
        );
        exitCode = 3;
      }
      for (const job of jobs) {
        if (!job.look) continue;
        try {
          const counts = await nodeTriangles(vite.server, job.look);
          for (const [pose, entry] of Object.entries(counts)) {
            console.log(`${job.id}: ${pose} assembles to ${entry.tris} triangles${entry.missing.length ? ` (missing: ${entry.missing.join(', ')})` : ''}`);
          }
        } catch (error) {
          console.error(`${job.id}: could not assemble in node: ${error.message}`);
        }
      }
      return exitCode;
    }

    console.log(`browser: ${browserPath}`);
    browser = await launchBrowser(browserPath, SCRATCH);
    for (const job of jobs) {
      const subject = job.look ? `character=${encodeURIComponent(JSON.stringify(job.look))}` : `key=${encodeURIComponent(job.legacyKey ?? job.id)}`;
      const url = `${vite.base}${PAGE}?${subject}&layout=${args.layout}&variants=${encodeURIComponent(args.variants)}`;
      const state = await browser.goto(url);
      if (state === 'error') {
        const message = await browser.evaluate('window.__sheetError');
        console.error(`${job.id}: the sheet page failed:\n${message}`);
        if (browser.pageErrors.length > 0) console.error(browser.pageErrors.join('\n'));
        exitCode = 1;
        continue;
      }
      const result = JSON.parse(await browser.evaluate('JSON.stringify(window.__sheetResult)'));
      if (args.layout === 'baseline') {
        let count = 0;
        for (const [name, dataUrl] of Object.entries(result.panels)) {
          const [folder, panel] = name.split('/');
          // standing-mug -> standing/<slug>-mug, like docs/characters/baseline/standing/andrea-mug
          const [variant, extra] = folder.split('-');
          const key = extra ? `${result.id}-${extra}` : result.id;
          await writePng(path.join(args.out, variant, key, `${panel}.png`), dataUrl);
          count += 1;
        }
        console.log(`${job.id}: wrote ${count} panels under ${path.relative(process.cwd(), args.out) || '.'}`);
      } else {
        const file = path.join(args.out, `${result.id}.png`);
        const { width, height, bytes } = await writePng(file, result.composite);
        if (args.panels) {
          for (const [name, dataUrl] of Object.entries(result.panels)) {
            await writePng(path.join(args.out, result.id, 'panels', `${name}.png`), dataUrl);
          }
        }
        for (const entry of result.info) {
          console.log(`${job.id}: ${entry.pose}: ${entry.tris} triangles, ${entry.meshes} meshes`);
        }
        console.log(`wrote ${file} (${width}x${height}, ${Math.round(bytes / 1024)} KB)`);
      }
      if (result.missing.length > 0) {
        console.error(`${job.id}: parts that could not be loaded: ${result.missing.join(', ')}`);
        exitCode = 1;
      }
    }
    return exitCode;
  } finally {
    if (browser) await browser.close();
    await vite.close();
  }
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
