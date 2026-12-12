#!/usr/bin/env node
/**
 * Variety acceptance and fuzz (task T21).
 *
 *   npm run characters:fuzz
 *   node scripts/characters/fuzz.mjs --count 500 --seed t21-launch
 *   node scripts/characters/fuzz.mjs --count 24 --seed t21-variety --emit design-shots/custom/variety/looks
 *
 * Generates seeded random looks with the editor's own randomizer, validates them with the real
 * `validateLook`, assembles them in node in both poses (no browser) and checks the triangle cap,
 * the five rig nodes and that every part loads. Also prints the parts-per-category coverage table
 * against the launch targets in docs/plans/2026-12-10-character-customization.md.
 *
 * Exit code: 0 all looks pass and every target is met, 1 a look fails or a category is below its
 * target, 2 bad usage.
 */

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'tsx/esm/api';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const INDEX = path.join(ROOT, 'public/room3d/habbo/parts/index.slim.json');
const DEFAULT_SEED = 't21-launch-2026-12-12';
const DEFAULT_COUNT = 500;

register();

const { FUZZ_BASE, coverageReport, runFuzz } = await import('../../src/lib/characters/fuzz.ts');
const { nodeLibrary } = await import('../../src/lib/characters/assemble.fixture.ts');

const USAGE = `usage: node scripts/characters/fuzz.mjs [--count <n>] [--seed <text>] [--emit <dir>] [--help]

  --count <n>   looks to generate (default ${DEFAULT_COUNT})
  --seed <text> fixed seed, the same seed and count give the same looks (default ${DEFAULT_SEED})
  --emit <dir>  also write the generated looks as repo-style JSON files (the contact sheet input)`;

function parseArgs(argv) {
  const args = { count: DEFAULT_COUNT, seed: DEFAULT_SEED, emit: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) {
        console.error(`${arg} needs a value.\n${USAGE}`);
        process.exit(2);
      }
      return next;
    };
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--count') args.count = Number(value());
    else if (arg === '--seed') args.seed = value();
    else if (arg === '--emit') args.emit = path.resolve(value());
    else {
      console.error(`Unknown option ${arg}.\n${USAGE}`);
      process.exit(2);
    }
  }
  if (!Number.isInteger(args.count) || args.count < 1) {
    console.error(`--count must be a positive whole number, not "${args.count}".\n${USAGE}`);
    process.exit(2);
  }
  return args;
}

function printCoverage(rows) {
  console.log('Launch coverage (parts in the slim index)');
  console.log('  group          parts  deprecated  target  status  categories');
  let ok = true;
  for (const row of rows) {
    const categories = Object.entries(row.byCategory)
      .map(([category, count]) => `${category} ${count}`)
      .join(', ');
    console.log(
      `  ${row.label.padEnd(14)} ${String(row.count).padStart(5)}  ${String(row.deprecated).padStart(10)}  ` +
        `${String(row.target).padStart(6)}  ${row.ok ? 'PASS  ' : 'BELOW '}  ${categories}`
    );
    if (!row.ok) {
      ok = false;
    }
  }
  if (!ok) {
    console.error('Coverage is below a launch target.');
  }
  return ok;
}

async function writeLooks(dir, looks, count) {
  await mkdir(dir, { recursive: true });
  const width = String(count).length;
  const written = [];
  for (let index = 0; index < looks.length; index += 1) {
    const number = String(index + 1).padStart(width, '0');
    const id = `variety-${number}`;
    const look = { ...looks[index], id, name: `Variety ${number}` };
    const file = path.join(dir, `${id}.json`);
    await writeFile(file, `${JSON.stringify(look, null, 2)}\n`);
    written.push(file);
  }
  console.log(`\nWrote ${written.length} look${written.length === 1 ? '' : 's'} under ${dir}`);
  return written;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (!existsSync(INDEX)) {
    console.error(`The part index is missing: ${path.relative(ROOT, INDEX)}. Build the parts first.`);
    return 1;
  }
  const index = JSON.parse(await readFile(INDEX, 'utf8'));

  const coverageOk = printCoverage(coverageReport(index));

  console.log(`\nFuzzing ${args.count} seeded looks (seed "${args.seed}") through validateLook and the assembler`);
  const started = Date.now();
  const result = await runFuzz({
    count: args.count,
    seed: args.seed,
    index,
    library: nodeLibrary(),
    base: FUZZ_BASE
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);

  for (const failure of result.failures) {
    console.error(
      `FAIL look ${failure.number} (${failure.seed}) [${failure.stage}] ${failure.message}\n` +
        `  look: ${JSON.stringify(failure.json)}`
    );
  }

  console.log(
    `${result.passed}/${result.count} looks passed in ${seconds}s, ` +
      `${result.failures.length} failure${result.failures.length === 1 ? '' : 's'}, ` +
      `max ${result.maxTris} triangles (cap 3600)`
  );

  if (args.emit) {
    await writeLooks(args.emit, result.looks, args.count);
  }

  return result.failures.length === 0 && coverageOk ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
}
