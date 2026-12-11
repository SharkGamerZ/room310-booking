#!/usr/bin/env node
/**
 * Check that a live site matches the repo (spec 13.1 rule 4).
 *
 *   node scripts/verify-live.mjs <url> [--rebuild] [--expect <sha>]
 *
 * 1. fetches <url>/api/version and <url>/version.json and checks they agree with each other
 * 2. checks the sha against `git rev-parse origin/main` (or --expect <sha>; with neither, against local HEAD
 *    and prints a note)
 * 3. with --rebuild (best effort): clones that sha into a fresh folder, runs `npm ci` and `vite build`, and
 *    compares assetsHash with the live one. Needs the same Node and lockfile. The glbs are committed, so
 *    Blender is not needed.
 * Exit code 0 only when every check that ran passed.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { compareVersions } from './lib/build-stamp.mjs';

const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith('--')));
const positional = args.filter((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--expect');
const expectIndex = args.indexOf('--expect');
const expectArg = expectIndex >= 0 ? args[expectIndex + 1] : null;

const url = positional[0];
if (!url) {
  console.error('Usage: node scripts/verify-live.mjs <url> [--rebuild] [--expect <sha>]');
  process.exit(2);
}
const base = url.replace(/\/+$/, '');

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

async function getJson(pathname) {
  const response = await fetch(`${base}${pathname}`, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error(`${pathname} answered ${response.status}`);
  return response.json();
}

let api;
let file;
try {
  [api, file] = await Promise.all([getJson('/api/version'), getJson('/version.json')]);
} catch (error) {
  console.error(`Could not read the live version: ${error.message}`);
  process.exit(1);
}

let expected = expectArg;
let expectedFrom = '--expect';
if (!expected) {
  try {
    expected = git(['rev-parse', 'origin/main']);
    expectedFrom = 'origin/main';
  } catch {
    try {
      expected = git(['rev-parse', 'HEAD']);
      expectedFrom = 'local HEAD (no origin/main in this checkout)';
    } catch {
      expected = null;
    }
  }
}

console.log(`live /api/version  sha ${api.sha}`);
console.log(`live /version.json sha ${file.sha}  built ${file.builtAt}`);
console.log(`expected           sha ${expected ?? '(unknown)'}  from ${expectedFrom ?? 'nothing'}`);

const problems = compareVersions(api, file, expected);

if (flags.has('--rebuild') && problems.length === 0) {
  const work = mkdtempSync(path.join(tmpdir(), 'room310-verify-'));
  const repoDir = path.join(work, 'repo');
  const sh = (command, commandArgs, cwd) => {
    const result = spawnSync(command, commandArgs, { cwd, stdio: 'inherit' });
    if (result.status !== 0) throw new Error(`${command} ${commandArgs.join(' ')} failed`);
  };
  try {
    const source = git(['rev-parse', '--show-toplevel']);
    sh('git', ['clone', '--quiet', source, repoDir], work);
    sh('git', ['checkout', '--quiet', api.sha], repoDir);
    sh('npm', ['ci', '--silent'], repoDir);
    sh('npx', ['vite', 'build', '--logLevel', 'error'], repoDir);
    const rebuilt = JSON.parse(readFileSync(path.join(repoDir, 'dist/version.json'), 'utf8'));
    console.log(`rebuilt assetsHash ${rebuilt.assetsHash}`);
    console.log(`live    assetsHash ${file.assetsHash}`);
    if (rebuilt.assetsHash !== file.assetsHash) problems.push('The rebuilt assetsHash differs from the live one.');
  } catch (error) {
    problems.push(`Rebuild check could not finish: ${error.message}`);
  }
}

if (problems.length > 0) {
  console.error('\nNOT OK:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('\nOK: the live site reports one commit in both places and it is the expected one.');
