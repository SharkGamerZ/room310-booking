#!/usr/bin/env node
/**
 * Safe deploy (spec 13.1 rule 1). Deploys only a clean commit of main.
 *
 *   node scripts/deploy.mjs            run every gate, build, deploy
 *   node scripts/deploy.mjs --dry-run  run every gate and the build, print the wrangler command, deploy nothing
 *
 * Refuses unless: the working tree is clean, the branch is main, HEAD equals origin/main (once the repo has an
 * origin), and typecheck, vitest, the character and part checks (when those npm scripts exist) and the bundle
 * check pass. Then it builds, checks dist/version.json names HEAD, and runs
 * `wrangler deploy --var GIT_SHA:<sha> ...` so /api/version reports the same commit as /version.json.
 * There is no flag to skip a gate.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { deployProblems, workerVars } from './lib/build-stamp.mjs';

const ROOT = process.cwd();
const dryRun = process.argv.includes('--dry-run');

function gitOut(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function refuse(lines) {
  console.error('Deploy refused:');
  for (const line of lines) console.error(`  - ${line}`);
  process.exit(1);
}

function repoState() {
  let head;
  let branch;
  let clean;
  try {
    head = gitOut(['rev-parse', 'HEAD']);
    branch = gitOut(['rev-parse', '--abbrev-ref', 'HEAD']);
    clean = gitOut(['status', '--porcelain']).length === 0;
  } catch (error) {
    refuse([`This is not a git checkout (${error.message.split('\n')[0]}).`]);
  }
  let hasRemote = false;
  try {
    hasRemote = gitOut(['remote']).split('\n').includes('origin');
  } catch {
    // no remotes
  }
  let originMain = null;
  if (hasRemote) {
    try {
      gitOut(['fetch', '--quiet', 'origin', 'main']);
    } catch {
      refuse(['Could not fetch origin/main, so HEAD cannot be compared with it. Check the network and try again.']);
    }
    originMain = gitOut(['rev-parse', 'origin/main']);
  }
  return { clean, branch, head, originMain, hasRemote };
}

function run(label, command, args) {
  console.log(`\n> ${label}`);
  const result = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit' });
  if (result.status !== 0) refuse([`${label} failed.`]);
}

const state = repoState();
const problems = deployProblems(state);
if (problems.length > 0) refuse(problems);
if (!state.hasRemote) console.warn('Note: this repo has no origin remote yet, HEAD was not compared with origin/main.');

const scripts = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts ?? {};
run('typecheck', 'npx', ['tsc', '--noEmit', '-p', '.']);
run('vitest', 'npx', ['vitest', 'run']);
for (const name of ['characters:check', 'parts:check']) {
  if (scripts[name]) run(name, 'npm', ['run', name]);
  else console.log(`\n> ${name}: no such npm script yet, skipped`);
}
run('vite build', 'npx', ['vite', 'build']);
run('bundle check', 'node', ['scripts/room3d/check-bundle.mjs']);

// check-bundle may have built other entries, so rebuild to leave dist as the real deploy artefact.
run('vite build (final)', 'npx', ['vite', 'build']);

const version = JSON.parse(readFileSync(path.join(ROOT, 'dist/version.json'), 'utf8'));
if (version.sha !== state.head) {
  refuse([`dist/version.json says ${version.sha} but HEAD is ${state.head}. The build is not from this commit.`]);
}

const vars = workerVars(version);
const wranglerArgs = ['wrangler', 'deploy'];
for (const [key, value] of Object.entries(vars)) wranglerArgs.push('--var', `${key}:${value}`);

if (dryRun) {
  console.log('\nDry run: every gate passed. Would run:\n  npx ' + wranglerArgs.join(' '));
  process.exit(0);
}
run('wrangler deploy', 'npx', wranglerArgs);
console.log(`\nDeployed ${version.sha.slice(0, 7)}. Check it with: node scripts/verify-live.mjs <url>`);
