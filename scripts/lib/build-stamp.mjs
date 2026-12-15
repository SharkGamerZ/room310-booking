/**
 * Build stamp helpers shared by vite.config.ts, scripts/deploy.mjs and
 * scripts/verify-live.mjs. Plain Node, no dependencies.
 *
 * The stamp is what lets anyone compare the live site with the repo:
 *   sha          the git commit the build came from ("-dirty" when the tree had changes)
 *   builtAt      the commit time (not the wall clock, so a rebuild of the same commit is identical)
 *   assetsHash   SHA-256 over the sorted list of "path:sha256" of every file in dist (except version.json)
 *   partsHash    same, for dist/room3d/habbo/parts (null while that folder does not exist)
 *   charactersHash  SHA-256 of dist/room3d/habbo/characters*.json (null while none exist)
 *   schemaVersion   character file schema version
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** Character file schema version this build understands (spec section 4.1). */
export const SCHEMA_VERSION = 1;

/** Files in dist that never take part in assetsHash. */
export const HASH_EXCLUDE = new Set(['version.json']);

export function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** SHA-256 over a sorted list of [relativePath, fileSha256] pairs. Order of input does not matter. */
export function hashEntries(entries) {
  const lines = entries.map(([file, hash]) => `${file}:${hash}`).sort();
  return sha256Hex(lines.join('\n'));
}

/** Every file under `dir` as [posix relative path, sha256], skipping names in `exclude` at the top level. */
export function listFileHashes(dir, exclude = new Set()) {
  const out = [];
  const walk = (current, prefix) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path.join(current, entry.name), rel);
      } else if (entry.isFile() && !(prefix === '' && exclude.has(entry.name))) {
        out.push([rel, sha256Hex(readFileSync(path.join(current, entry.name)))]);
      }
    }
  };
  walk(dir, '');
  return out;
}

export function assetsHashOf(distDir) {
  return hashEntries(listFileHashes(distDir, HASH_EXCLUDE));
}

export function partsHashOf(distDir) {
  const dir = path.join(distDir, 'room3d/habbo/parts');
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return null;
  return hashEntries(listFileHashes(dir));
}

export function charactersHashOf(distDir) {
  const dir = path.join(distDir, 'room3d/habbo');
  if (!existsSync(dir)) return null;
  const names = readdirSync(dir).filter((name) => /^characters.*\.json$/.test(name));
  if (names.length === 0) return null;
  return hashEntries(names.map((name) => [name, sha256Hex(readFileSync(path.join(dir, name)))]));
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

/**
 * Git facts for a checkout. Returns { sha, commitTime, dirty, branch }.
 * Falls back to sha "unknown" outside a git checkout (for example a tarball build).
 * GIT_SHA in the environment wins, so a build in a container can pass it in.
 */
export function gitInfo(cwd, env = process.env) {
  let sha = 'unknown';
  let commitTime = '1970-01-01T00:00:00+00:00';
  let dirty = false;
  let branch = '';
  try {
    sha = git(['rev-parse', 'HEAD'], cwd);
    commitTime = git(['log', '-1', '--format=%cI'], cwd);
    dirty = git(['status', '--porcelain'], cwd).length > 0;
    branch = git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  } catch {
    // not a git checkout, keep the fallbacks
  }
  if (env.GIT_SHA) {
    // An explicit sha (a container build with no .git) is taken as given, not marked dirty.
    sha = env.GIT_SHA;
    dirty = false;
  }
  return { sha, commitTime, dirty, branch };
}

/** Value of the stamp sha: the commit, with "-dirty" appended when the tree had changes. */
export function stampSha(info) {
  return info.dirty && info.sha !== 'unknown' ? `${info.sha}-dirty` : info.sha;
}

/** The contents of dist/version.json. */
export function buildVersion(info, distDir) {
  return {
    sha: stampSha(info),
    builtAt: info.commitTime,
    assetsHash: assetsHashOf(distDir),
    partsHash: partsHashOf(distDir),
    charactersHash: charactersHashOf(distDir),
    schemaVersion: SCHEMA_VERSION
  };
}

/** Worker vars (wrangler --var) for a version.json. */
export function workerVars(version) {
  const vars = {
    GIT_SHA: version.sha,
    BUILT_AT: version.builtAt,
    SCHEMA_VERSION: String(version.schemaVersion)
  };
  if (version.partsHash) vars.PARTS_HASH = version.partsHash;
  if (version.charactersHash) vars.CHARACTERS_HASH = version.charactersHash;
  return vars;
}

/**
 * Deploy preconditions (spec 13.1 rule 1). `state` is
 * { clean, branch, head, originMain } where originMain is null when the repo has no remote.
 * Returns a list of readable problems; empty means the repo state allows a deploy.
 */
export function deployProblems(state) {
  const problems = [];
  if (!state.clean) problems.push('The working tree is not clean. Commit or move your changes first.');
  if (state.branch !== 'main') problems.push(`The branch is "${state.branch}", deploys only come from "main".`);
  if (state.originMain === null) {
    // No remote yet: allowed, the check starts once the repo has an origin.
  } else if (state.head !== state.originMain) {
    problems.push(`HEAD (${state.head.slice(0, 7)}) is not origin/main (${state.originMain.slice(0, 7)}). Push or pull first.`);
  }
  return problems;
}

/**
 * Deploy preconditions for the GitHub Actions deploy (`deploy.mjs --ci --expect <sha>`). The checkout there is a
 * detached HEAD at the commit the workflow chose, so the branch and origin/main checks do not apply: the workflow
 * itself already checked that the commit is on main and that CI passed on it. What must still hold is that the
 * tree is clean and that HEAD is exactly the commit that was approved. `state` is { clean, head }.
 */
export function ciDeployProblems(state, expectedSha) {
  const problems = [];
  if (!/^[0-9a-f]{40}$/.test(expectedSha ?? '')) problems.push('--expect needs the full 40 character commit sha.');
  if (!state.clean) problems.push('The working tree is not clean.');
  if (expectedSha && state.head !== expectedSha) {
    problems.push(`HEAD (${state.head.slice(0, 7)}) is not the approved commit (${expectedSha.slice(0, 7)}).`);
  }
  return problems;
}

/**
 * Compare what a live site reports with the repo.
 * `api` is the /api/version body, `file` is /version.json, `expectedSha` the commit it should be (or null).
 */
export function compareVersions(api, file, expectedSha) {
  const problems = [];
  if (!api || typeof api.sha !== 'string') problems.push('/api/version did not return a sha.');
  if (!file || typeof file.sha !== 'string') problems.push('/version.json did not return a sha.');
  if (problems.length > 0) return problems;
  if (api.sha !== file.sha) problems.push(`/api/version sha (${api.sha}) differs from /version.json sha (${file.sha}).`);
  if (api.sha.endsWith('-dirty')) problems.push('The live build was made from a dirty working tree.');
  if (api.sha === 'unknown' || api.sha === 'dev') problems.push(`The live sha is "${api.sha}", not a commit.`);
  if (expectedSha && api.sha !== expectedSha) {
    problems.push(`Live sha (${api.sha}) is not the expected commit (${expectedSha}).`);
  }
  if (api.partsHash !== undefined && api.partsHash !== file.partsHash) problems.push('partsHash differs between /api/version and /version.json.');
  if (api.charactersHash !== undefined && api.charactersHash !== file.charactersHash) {
    problems.push('charactersHash differs between /api/version and /version.json.');
  }
  return problems;
}
