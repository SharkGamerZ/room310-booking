#!/usr/bin/env node
/**
 * Exit 0 only when every required CI job succeeded on a commit. Used by the first job of
 * .github/workflows/deploy.yml.
 *
 *   gh api --paginate repos/<owner>/<repo>/commits/<sha>/check-runs --jq '.check_runs[]' | node scripts/ci/check-ci.mjs
 *
 * stdin is one JSON check run per line (what `--jq '.check_runs[]'` prints).
 */

import { readFileSync } from 'node:fs';
import { ciProblems } from '../lib/ci-status.mjs';

const lines = readFileSync(0, 'utf8').split('\n').filter((line) => line.trim() !== '');
let runs;
try {
  runs = lines.map((line) => JSON.parse(line));
} catch (error) {
  console.error(`Could not read the check runs: ${error.message}`);
  process.exit(2);
}

const problems = ciProblems(runs);
if (problems.length > 0) {
  console.error('CI is not green on this commit:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`CI is green: ${runs.length} check runs seen, every required job succeeded.`);
