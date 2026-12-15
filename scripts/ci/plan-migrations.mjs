#!/usr/bin/env node
/**
 * Decide what the deploy workflow does about database migrations. No network, no database access: it compares
 * the list of already applied migrations (saved from D1 by the workflow) with the files in migrations/.
 *
 *   node scripts/ci/plan-migrations.mjs --applied applied.json [--dir migrations] [--expect-none]
 *
 * --expect-none is the check after the migrations were applied: anything still pending is a failure.
 * Exit 0: nothing pending, or every pending file is additive (the workflow may apply them after a backup).
 * Exit 3: a pending file is not additive, or the list could not be understood. The workflow stops before it
 *         touches the database or the live site and tells the owner to apply the migration by hand.
 * With GITHUB_OUTPUT set it also writes `pending` (how many) and `names` (comma separated).
 */

import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { appliedNames, diffMigrations, migrationFiles, nonAdditiveProblems, parseJsonOutput } from '../lib/migrations.mjs';

const args = process.argv.slice(2);
const option = (flag, fallback) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : fallback;
};
const appliedFile = option('--applied', null);
const dir = option('--dir', 'migrations');
const expectNone = args.includes('--expect-none');
if (!appliedFile) {
  console.error('Usage: node scripts/ci/plan-migrations.mjs --applied <applied.json> [--dir migrations] [--expect-none]');
  process.exit(2);
}

function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

function stop(lines) {
  console.error('\nSTOP: the database step needs you.');
  for (const line of lines) console.error(`  - ${line}`);
  console.error('\nApply the migration by hand (docs/DEPLOY.md, "A migration that is not additive"), then run this workflow again.');
  process.exit(3);
}

let applied;
try {
  applied = appliedNames(parseJsonOutput(readFileSync(appliedFile, 'utf8')));
} catch (error) {
  stop([`Could not read the applied migrations from D1: ${error.message}`]);
}

const files = migrationFiles(readdirSync(dir));
const { pending, unknownApplied } = diffMigrations(files, applied);

console.log(`${files.length} migration files in ${dir}/, ${applied.length} applied on the live database.`);
if (unknownApplied.length > 0) {
  console.log(`Note: the live database has migrations this commit does not have: ${unknownApplied.join(', ')}.`);
  console.log('That is normal when you redeploy an older commit. The old code must work with the newer schema.');
}

if (pending.length === 0) {
  console.log('No pending migrations.');
  setOutput('pending', '0');
  setOutput('names', '');
  process.exit(0);
}

console.log(`Pending: ${pending.join(', ')}`);
if (expectNone) stop([`These migrations are still pending after the apply step: ${pending.join(', ')}.`]);
const reasons = [];
for (const name of pending) {
  const problems = nonAdditiveProblems(readFileSync(path.join(dir, name), 'utf8'));
  for (const problem of problems) reasons.push(`${name}: ${problem}`);
}
if (reasons.length > 0) stop(reasons);

console.log('Every pending migration is additive: the workflow may apply it after a backup.');
setOutput('pending', String(pending.length));
setOutput('names', pending.join(','));
