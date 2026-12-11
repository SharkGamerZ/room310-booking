#!/usr/bin/env node
/**
 * Public-repo audit (plan task P2). Scans the working tree AND the full git history for things that must not
 * become public: secrets and codes, absolute home paths, emails, personal photos, private notes, private hosts.
 *
 *   node scripts/audit-history.mjs                run both scans, write the report, print a summary
 *   node scripts/audit-history.mjs --no-history   working tree only (fast, about a second)
 *   node scripts/audit-history.mjs --no-tree      history only
 *   node scripts/audit-history.mjs --out <dir>    report folder (default out/audit, gitignored)
 *   node scripts/audit-history.mjs --strict       history findings also fail the run
 *   node scripts/audit-history.mjs --term <text>  extra personal term to search for (repeatable)
 *   node scripts/audit-history.mjs --secrets-from <dir>
 *                                                also read .prod-codes and .dev.vars from <dir> (repeatable);
 *                                                use it when auditing a fresh snapshot folder that has no secret
 *                                                files of its own
 *
 * Exit code: 1 when the working tree has a finding of severity "error" (a secret, a home path, an email, a private
 * host, a secrets file), else 0. History findings never fail the run by default: history cannot be edited, the
 * public repo gets a squashed snapshot instead (docs/PUBLISHING.md); they are listed so the owner can see them.
 * Severity "decision" is a thing only the owner can judge (a photo, a note about people); it is listed, never
 * deleted, and does not fail the run. Severity "info" is a heads-up (the D1 id, real names).
 *
 * Known secret values are read at run time from `.prod-codes` and `.dev.vars` (this checkout and the main
 * checkout) and from the wrangler login file, kept in memory, searched as literal strings, and printed only
 * redacted. The scan never writes them anywhere. History is scanned with `git log --all`, so it includes branches,
 * tags, stashes and tool checkpoint refs; each finding says which kind of ref reaches it.
 */

import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const SELF = 'scripts/audit-history.mjs';
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const flagValues = (name) => argv.flatMap((arg, i) => (arg === name && argv[i + 1] ? [argv[i + 1]] : []));
const DO_TREE = !flag('--no-tree');
const DO_HISTORY = !flag('--no-history');
const STRICT = flag('--strict');
const OUT_DIR = path.resolve(ROOT, flagValues('--out')[0] ?? 'out/audit');
const EXTRA_TERMS = flagValues('--term');
const EXTRA_SECRET_DIRS = flagValues('--secrets-from').map((dir) => path.resolve(dir));

// ---------------------------------------------------------------------------------------------------- git helpers

function git(args, options = {}) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'], ...options });
}

function tryGit(args) {
  try {
    return git(args).trim();
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------------------------------- rules

/** Severities: error fails the working-tree run; decision and info are listed only. */
const CONTENT_RULES = [
  { id: 'private-key', sev: 'error', secret: true, re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g, what: 'private key block' },
  { id: 'github-token', sev: 'error', secret: true, re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g, what: 'GitHub token' },
  { id: 'aws-key', sev: 'error', secret: true, re: /\bAKIA[0-9A-Z]{16}\b/g, what: 'AWS access key id' },
  { id: 'api-key-sk', sev: 'error', secret: true, re: /\bsk-[A-Za-z0-9_-]{24,}\b/g, what: 'API key (sk-...)' },
  { id: 'slack-token', sev: 'error', secret: true, re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, what: 'Slack token' },
  { id: 'google-api-key', sev: 'error', secret: true, re: /\bAIza[0-9A-Za-z_-]{35}\b/g, what: 'Google API key' },
  { id: 'jwt', sev: 'error', secret: true, re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, what: 'JSON web token' },
  { id: 'bearer-token', sev: 'error', secret: true, re: /\bBearer\s+[A-Za-z0-9._~+/-]{30,}=*/g, what: 'bearer token' },
  {
    id: 'cloudflare-credential',
    sev: 'error',
    secret: true,
    re: /\bCLOUDFLARE_(?:API_TOKEN|API_KEY|ACCOUNT_ID|EMAIL)\s*[=:]\s*["']?[A-Za-z0-9_@.-]{12,}/g,
    what: 'Cloudflare credential'
  },
  { id: 'wrangler-oauth', sev: 'error', secret: true, re: /\b(?:oauth_token|refresh_token)\s*=\s*"[^"]{10,}"/g, what: 'wrangler OAuth login state' },
  {
    id: 'secret-assignment',
    sev: 'error',
    secret: true,
    re: /\b[A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY)[A-Za-z0-9_]*["']?\s*[=:]\s*["']([^"'\s$<{(][^"'\s]{9,})["']/gi,
    what: 'quoted secret-like assignment',
    skipValue: (value) => /^(?:true|false|null|undefined|string|number|process\.|import\.|env\.)/i.test(value) || /^[A-Za-z]+$/.test(value) || /^[a-z_]+(?:\.[a-z_]+)+$/i.test(value)
  },
  {
    id: 'access-code-assignment',
    sev: 'error',
    secret: true,
    re: /\b(?:OFFICE_CODE|ADMIN_CODE)\b["']?\s*[=:]\s*["']?([A-Za-z0-9._-]{3,})/g,
    what: 'office or admin code assignment',
    // dev values are documented on purpose (README, tests, .dev.vars template); type names and variable reads are not values
    skipValue: (value) => DEV_VALUES.has(value.toLowerCase()) || /^[A-Za-z_]+(?:\.[A-Za-z_]+)+$/.test(value) || /^(?:string|env|process|import|undefined|null|true|false|c\.|ctx|this|body|c$)/i.test(value)
  },
  { id: 'home-path', sev: 'error', re: /(?:\/home\/[a-z_][a-z0-9._-]*|\/Users\/[A-Za-z0-9._-]+|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+)(?=[/\\])/g, what: 'absolute home path', skipValue: (value) => /^\/home\/(?:runner|user|me|you|name|username|linuxbrew|node|vscode)$/.test(value) },
  { id: 'email', sev: 'error', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, what: 'email address', skipValue: skipEmail },
  {
    id: 'private-host',
    sev: 'error',
    re: /\b(?:mini-server|[a-z0-9-]+\.ts\.net|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})\b/g,
    what: 'private host or network address',
    skipValue: (value) => /^(?:10\.0\.0\.0|10\.0\.0\.1|192\.168\.0\.1|192\.168\.1\.1)$/.test(value)
  },
  { id: 'd1-database-id', sev: 'info', re: /"database_id"\s*:\s*"[0-9a-f-]{36}"/g, what: 'Cloudflare D1 database id (an identifier, not a credential)' },
  { id: 'workers-dev-host', sev: 'info', re: /\b[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\b/g, what: 'deployed workers.dev host (public by design)' }
];

/** Codes that are documented dev defaults on purpose (README, tests). Never prod values. */
const DEV_VALUES = new Set(['room310', 'admin310', 'test', 'test-office', 'test-admin', 'office', 'admin', 'secret', 'changeme', 'x', 'xxx']);

const EMAIL_FILE_TLDS = new Set(['service', 'timer', 'socket', 'target', 'mount', 'path', 'test', 'invalid', 'localhost', 'example', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'glb', 'gltf', 'bin', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'json', 'css', 'html', 'md', 'py', 'ico', 'woff', 'woff2', 'ttf', 'txt', 'map', 'wasm', 'sh', 'yml', 'yaml', 'toml', 'svelte', 'sql', 'ktx2', 'webm', 'mp4']);

function skipEmail(value) {
  const lower = value.toLowerCase();
  const domain = lower.slice(lower.indexOf('@') + 1);
  const tld = domain.slice(domain.lastIndexOf('.') + 1);
  if (EMAIL_FILE_TLDS.has(tld)) return true; // icon@2x.png, file@3x.webp
  if (/^\d+x\./.test(domain)) return true;
  if (/(?:^|\.)noreply\.github\.com$/.test(domain) || lower.startsWith('noreply@') || lower.startsWith('no-reply@')) return true;
  if (/(?:^|\.)example\.(?:com|org|net)$/.test(domain)) return true;
  if (lower === 'git@github.com') return true;
  return false;
}

/** Path rules apply to working-tree paths and to every path that ever existed in history. */
const PATH_RULES = [
  { id: 'secrets-file', sev: 'error', re: /(?:^|\/)(?:\.dev\.vars(?:\..*)?|\.prod-codes|\.env(?:\.(?!example$|sample$|template$).*)?|\.npmrc|\.netrc|\.git-credentials|id_(?:rsa|ed25519|ecdsa)(?:\.pub)?|[^/]+\.(?:pem|p12|pfx|key|keystore|jks))$/, what: 'secrets or credentials file' },
  { id: 'wrangler-login', sev: 'error', re: /(?:^|\/)\.wrangler\/(?:config|auth)|(?:^|\/)default\.toml$/, what: 'wrangler login state' },
  { id: 'browser-profile', sev: 'error', re: /(?:^|\/)(?:\.photo-render-profile|\.chrome-profile|chrome-profile|\.playwright-profile|User Data)\/|(?:^|\/)(?:Cookies|Login Data(?: For Account)?|Web Data|Account Web Data|Local State)(?:-journal)?$/, what: 'browser profile (cookies, history, saved logins)' },
  { id: 'db-backup', sev: 'error', re: /(?:^|\/)backups\/|\.(?:sqlite3?|db|sqlite-wal|sqlite-shm)$|(?:^|\/)[^/]*(?:dump|backup)[^/]*\.sql$/i, what: 'database backup or dump' },
  { id: 'lidar-scan', sev: 'decision', re: /^scan\//, what: 'lidar scan or office photo folder' },
  { id: 'design-shots', sev: 'decision', re: /^design-shots\//, what: 'design screenshots (can show faces)' },
  { id: 'person-photo-folder', sev: 'decision', re: /(?:^|\/)(?:people|photos?|selfies?|faces?|portraits?)\/.*\.(?:png|jpe?g|webp|heic|heif|gif|avif|tiff?|bmp|raw|dng|cr2|nef)$/i, what: 'image in a folder that suggests photos of people' },
  { id: 'camera-photo-name', sev: 'decision', re: /(?:^|\/)(?:IMG_\d+|DSC_?\d+|PXL_\d+|P\d{7}|photo[-_ ]?\d*|selfie[^/]*|WhatsApp Image[^/]*)\.(?:jpe?g|png|heic|heif|webp)$/i, what: 'camera-style photo file name' },
  { id: 'photo-format', sev: 'decision', re: /\.(?:heic|heif|jpe?g)$/i, what: 'photo format (jpg or heic)' },
  { id: 'private-note', sev: 'decision', re: /(?:^|\/)(?:STATE\.md|CLAUDE\.md|AGENTS\.md|GEMINI\.md|NOTES?(?:[-_.][^/]*)?\.md|TODO(?:[-_.][^/]*)?\.md|PRIVATE[^/]*|\.claude|\.codex|memory|notes?)(?:\/|$)/i, what: 'private note or agent memory' },
  { id: 'built-output', sev: 'decision', re: /^out\//, what: 'generated output folder (gitignored today)' }
];

/** Image paths that are published on purpose; everything else the census lists is an owner decision. */
const PUBLISHED_IMAGE_DIRS = [/^public\//, /^docs\/characters\/baseline\//, /^docs\/art\/reference\//, /^tv-pi\//, /^characters\/[^/]+\/.*thumb/, /^docs\/characters\/.*\.png$/, /^parts\/.*\.png$/, /^tests\//, /^scripts\/room3d\/habbo\/koi-sheet\.png$/];

/** Reviewed findings that are fine. Each entry needs a reason; it is printed in the report. */
const ALLOW = [
  { rule: 'access-code-assignment', path: /^tests\//, reason: 'test fixtures: made-up office and admin codes for the in-memory test worker' },
  { rule: 'private-host', path: /^tv-pi\/tests\//, reason: 'test fixture URL that the updater must refuse (not https)' },
  { rule: 'email', path: /^(?:package-lock\.json)$/, reason: 'third-party package metadata' },
  { rule: 'd1-database-id', path: /^wrangler\.jsonc$/, reason: 'the D1 id is an identifier, not a credential; documented in docs/PUBLISHING.md' },
  { rule: 'workers-dev-host', path: /./, reason: 'the live URL is public by design' }
];

// ---------------------------------------------------------------------------------------------------- known secrets

function readKeyValues(file) {
  const out = [];
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*["']?([^"'\n]*?)["']?\s*$/.exec(line);
      if (match) out.push({ key: match[1], value: match[2] });
    }
  } catch {
    // file absent: fine
  }
  return out;
}

/** The main checkout of a git worktree is where the gitignored secret files live. */
function checkoutRoots() {
  const roots = new Set([ROOT, ...EXTRA_SECRET_DIRS]);
  const common = tryGit(['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (common) roots.add(path.dirname(common));
  return [...roots];
}

function loadKnownSecrets() {
  const secrets = []; // { label, value }
  const notes = [];
  for (const root of checkoutRoots()) {
    for (const name of ['.prod-codes', '.dev.vars']) {
      const file = path.join(root, name);
      if (!existsSync(file)) continue;
      for (const { key, value } of readKeyValues(file)) {
        if (value.length < 6) {
          notes.push(`${name} ${key} is shorter than 6 characters: not searched as a literal (too many false hits)`);
          continue;
        }
        if (name === '.dev.vars' && DEV_VALUES.has(value.toLowerCase())) continue; // documented dev default
        if (name === '.prod-codes' && DEV_VALUES.has(value.toLowerCase())) {
          notes.push(`.prod-codes ${key} equals a documented dev value: change the production secret before going public`);
          continue;
        }
        secrets.push({ label: `${name}:${key}`, value });
      }
    }
  }
  const wranglerFiles = [
    path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'), '.wrangler/config/default.toml'),
    path.join(os.homedir(), '.wrangler/config/default.toml')
  ];
  for (const file of wranglerFiles) {
    if (!existsSync(file)) continue;
    for (const { key, value } of readKeyValues(file)) {
      if (['oauth_token', 'refresh_token'].includes(key) && value.length >= 10) secrets.push({ label: `wrangler:${key}`, value });
    }
  }
  const seen = new Set();
  const unique = secrets.filter((s) => (seen.has(s.value) ? false : (seen.add(s.value), true)));
  notes.push(`${unique.length} known secret value(s) searched as literals (from .prod-codes, .dev.vars and the wrangler login file; never printed)`);
  return { secrets: unique, notes };
}

function redact(value) {
  if (value.length <= 8) return `${value[0] ?? ''}*** (${value.length} chars)`;
  return `${value.slice(0, 3)}…${value.slice(-2)} (${value.length} chars)`;
}

// ---------------------------------------------------------------------------------------------------- line scanning

const PERSONAL_TERMS = ['marcio', 'uniroma1', ...EXTRA_TERMS].map((term) => term.toLowerCase());

/** Returns findings for one text line: [{ rule, sev, match, what }]. */
function scanLine(line, filePath, known) {
  const found = [];
  if (filePath === SELF) return found; // this file spells out every pattern it looks for
  const windows = [];
  if (line.length <= 4000) windows.push(line);
  else for (let at = 0; at < line.length; at += 3800) windows.push(line.slice(at, at + 4000));
  for (const text of windows) {
    for (const rule of CONTENT_RULES) {
      if (rule.id === 'email' && /(?:^|\/)package-lock\.json$/.test(filePath)) continue;
      rule.re.lastIndex = 0;
      let match;
      while ((match = rule.re.exec(text)) !== null) {
        const value = match[1] ?? match[0];
        if (rule.skipValue && rule.skipValue(value)) continue;
        found.push({ rule: rule.id, sev: rule.sev, match: rule.secret ? `${rule.what}: ${redact(value)}` : match[0], what: rule.what });
        if (match[0].length === 0) rule.re.lastIndex += 1;
      }
    }
    const lower = text.toLowerCase();
    for (const term of PERSONAL_TERMS) {
      if (lower.includes(term)) found.push({ rule: 'personal-term', sev: 'decision', match: term, what: 'personal term' });
    }
  }
  for (const secret of known) {
    if (line.includes(secret.value)) found.push({ rule: 'known-secret', sev: 'error', match: `${secret.label}: ${redact(secret.value)}`, what: 'a real production or login secret' });
  }
  return found;
}

function allowed(finding, filePath) {
  return ALLOW.find((entry) => entry.rule === finding.rule && entry.path.test(filePath)) ?? null;
}

// ---------------------------------------------------------------------------------------------------- working tree

function isTextFile(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const buf = Buffer.alloc(8000);
    const n = readSync(fd, buf, 0, buf.length, 0);
    for (let i = 0; i < n; i += 1) if (buf[i] === 0) return false;
    return true;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function hasExif(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
    const buf = Buffer.alloc(65536);
    const n = readSync(fd, buf, 0, buf.length, 0);
    const head = buf.subarray(0, n);
    return head.includes('Exif\0\0') || head.includes('GPS');
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function scanTree(known) {
  const files = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean);
  const findings = [];
  const allowedFindings = [];
  const imageCensus = new Map(); // dir -> count
  let scanned = 0;
  let skippedBinary = 0;

  const add = (finding, file, line) => {
    const allow = allowed(finding, file);
    const entry = { ...finding, file, line };
    if (allow) allowedFindings.push({ ...entry, reason: allow.reason });
    else findings.push(entry);
  };

  for (const file of [...new Set(files)].sort()) {
    if (!existsSync(file)) continue;
    for (const rule of PATH_RULES) {
      if (rule.re.test(file)) {
        // a lone folder-style rule fires once per file; the report groups them
        add({ rule: rule.id, sev: rule.sev, match: file, what: rule.what, kind: 'path' }, file, 0);
      }
    }
    if (/\.(?:png|jpe?g|gif|webp|avif|heic|heif|bmp|tiff?)$/i.test(file)) {
      const dir = file.split('/').slice(0, Math.min(3, file.split('/').length - 1)).join('/') || '.';
      imageCensus.set(dir, (imageCensus.get(dir) ?? 0) + 1);
      if (!PUBLISHED_IMAGE_DIRS.some((re) => re.test(file))) {
        add({ rule: 'image-outside-published-dirs', sev: 'decision', match: file, what: 'image in a folder that is not a known published asset folder', kind: 'path' }, file, 0);
      }
      if (/\.jpe?g$/i.test(file) && hasExif(file)) {
        add({ rule: 'photo-exif', sev: 'error', match: file, what: 'photo with EXIF or GPS metadata', kind: 'path' }, file, 0);
      }
      continue;
    }
    let size = 0;
    try {
      size = statSync(file).size;
    } catch {
      continue;
    }
    if (size > 3_000_000 || !isTextFile(file)) {
      skippedBinary += 1;
      continue;
    }
    scanned += 1;
    const lines = readFileSync(file, 'utf8').split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      for (const finding of scanLine(lines[index], file, known)) add(finding, file, index + 1);
    }
  }
  return { findings, allowedFindings, imageCensus, scanned, skippedBinary, files: files.length };
}

// ---------------------------------------------------------------------------------------------------- history

function reachSets() {
  const main = tryGit(['rev-parse', '--verify', '--quiet', 'refs/heads/main']) ? 'refs/heads/main' : 'HEAD';
  const toSet = (args) => new Set(tryGit(['rev-list', ...args]).split('\n').filter(Boolean));
  return { mainRef: main, main: toSet([main]), branches: toSet(['--branches', '--tags']) };
}

function reachOf(sha, sets) {
  if (sets.main.has(sha)) return 'main';
  if (sets.branches.has(sha)) return 'other-branch';
  return 'ref-only';
}

const REACH_ORDER = { 'ref-only': 0, 'other-branch': 1, main: 2 };

function streamLines(args, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    const reader = createInterface({ input: child.stdout, crlfDelay: Infinity });
    reader.on('line', onLine);
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`git ${args.join(' ')} exited ${code}: ${stderr}`))));
  });
}

async function scanHistory(known) {
  const sets = reachSets();
  const refs = tryGit(['for-each-ref', '--format=%(refname)']).split('\n').filter(Boolean);
  const refKinds = {};
  for (const ref of refs) {
    const kind = ref.startsWith('refs/heads/') ? 'branches' : ref.startsWith('refs/tags/') ? 'tags' : ref.startsWith('refs/remotes/') ? 'remote branches' : ref.startsWith('refs/stash') ? 'stash' : ref.split('/').slice(0, 2).join('/');
    refKinds[kind] = (refKinds[kind] ?? 0) + 1;
  }
  const commits = tryGit(['rev-list', '--all', '--count']);

  // 1. every path that ever existed
  const pathHits = new Map(); // rule|path -> { rule, sev, what, path, commits:Set reach }
  let commit = '';
  const seenPathCommit = new Set();
  await streamLines(['log', '--all', '--name-only', '--no-renames', '--format=@@@%H'], (line) => {
    if (line.startsWith('@@@')) {
      commit = line.slice(3);
      return;
    }
    if (!line) return;
    for (const rule of PATH_RULES) {
      if (!rule.re.test(line)) continue;
      const key = `${rule.id}|${line}`;
      let hit = pathHits.get(key);
      if (!hit) pathHits.set(key, (hit = { rule: rule.id, sev: rule.sev, what: rule.what, path: line, commits: 0, reach: 'ref-only' }));
      const seen = `${key}|${commit}`;
      if (!seenPathCommit.has(seen)) {
        seenPathCommit.add(seen);
        hit.commits += 1;
      }
      const reach = reachOf(commit, sets);
      if (REACH_ORDER[reach] > REACH_ORDER[hit.reach]) hit.reach = reach;
    }
  });

  // 2. every added text line
  const contentHits = new Map(); // rule|file|match -> hit
  commit = '';
  let file = '';
  let addedLines = 0;
  await streamLines(['log', '--all', '-p', '-U0', '--no-color', '--no-renames', '--format=@@@%H'], (line) => {
    if (line.startsWith('@@@') && line.length === 43) {
      commit = line.slice(3);
      file = '';
      return;
    }
    if (line.startsWith('+++ ')) {
      file = line.startsWith('+++ b/') ? line.slice(6) : '';
      return;
    }
    if (!line.startsWith('+') || file === '') return;
    addedLines += 1;
    for (const finding of scanLine(line.slice(1), file, known)) {
      if (allowed(finding, file)) continue;
      const key = `${finding.rule}|${file}|${finding.match}`;
      let hit = contentHits.get(key);
      if (!hit) contentHits.set(key, (hit = { ...finding, file, commits: new Set(), reach: 'ref-only', firstCommit: commit, lastCommit: commit }));
      hit.commits.add(commit);
      hit.firstCommit = commit; // log runs newest first, so the last assignment is the oldest commit
      const reach = reachOf(commit, sets);
      if (REACH_ORDER[reach] > REACH_ORDER[hit.reach]) hit.reach = reach;
    }
  });

  // 2b. commit messages
  commit = '';
  await streamLines(['log', '--all', '--no-patch', '--format=@@@%H%n%B'], (line) => {
    if (line.startsWith('@@@') && line.length === 43) {
      commit = line.slice(3);
      return;
    }
    if (!line) return;
    for (const finding of scanLine(line, '(commit message)', known)) {
      const key = `${finding.rule}|(commit message)|${finding.match}`;
      let hit = contentHits.get(key);
      if (!hit) contentHits.set(key, (hit = { ...finding, file: '(commit message)', commits: new Set(), reach: 'ref-only', firstCommit: commit, lastCommit: commit }));
      hit.commits.add(commit);
      const reach = reachOf(commit, sets);
      if (REACH_ORDER[reach] > REACH_ORDER[hit.reach]) hit.reach = reach;
    }
  });

  // 3. who wrote the commits (these identities become public if history is published)
  const authors = new Map();
  for (const line of tryGit(['log', '--all', '--format=%an <%ae>|%cn <%ce>']).split('\n')) {
    for (const who of line.split('|')) if (who) authors.set(who, (authors.get(who) ?? 0) + 1);
  }

  return {
    commits: Number(commits),
    refKinds,
    mainRef: sets.mainRef,
    mainCommits: sets.main.size,
    branchCommits: sets.branches.size,
    addedLines,
    pathHits: [...pathHits.values()],
    contentHits: [...contentHits.values()].map((hit) => ({ ...hit, commits: hit.commits.size })),
    authors: [...authors.entries()].sort((a, b) => b[1] - a[1])
  };
}

// ---------------------------------------------------------------------------------------------------- report

function groupPathHits(hits) {
  const groups = new Map();
  for (const hit of hits) {
    const top = hit.path.split('/').slice(0, hit.path.includes('/') ? Math.min(2, hit.path.split('/').length - 1) : 0).join('/') || '(top level)';
    const key = `${hit.rule}|${top}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { rule: hit.rule, sev: hit.sev, what: hit.what, folder: top, paths: [], commits: 0, reach: 'ref-only' }));
    group.paths.push(hit.path);
    group.commits = Math.max(group.commits, hit.commits);
    if (REACH_ORDER[hit.reach] > REACH_ORDER[group.reach]) group.reach = hit.reach;
  }
  return [...groups.values()].sort((a, b) => a.rule.localeCompare(b.rule) || a.folder.localeCompare(b.folder));
}

function groupContentHits(hits) {
  const groups = new Map();
  for (const hit of hits) {
    const key = `${hit.rule}|${hit.file}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { rule: hit.rule, sev: hit.sev, what: hit.what, file: hit.file, matches: new Set(), commits: 0, reach: 'ref-only', firstCommit: hit.firstCommit }));
    group.matches.add(hit.match);
    group.commits = Math.max(group.commits, hit.commits);
    if (REACH_ORDER[hit.reach] > REACH_ORDER[group.reach]) group.reach = hit.reach;
  }
  return [...groups.values()].map((group) => ({ ...group, matches: [...group.matches] })).sort((a, b) => a.rule.localeCompare(b.rule) || a.file.localeCompare(b.file));
}

function groupTreeFindings(findings) {
  const groups = new Map();
  for (const finding of findings) {
    const key = `${finding.sev}|${finding.rule}|${finding.file}`;
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { ...finding, lines: [], matches: new Set() }));
    if (finding.line) group.lines.push(finding.line);
    group.matches.add(finding.match);
  }
  return [...groups.values()].map((group) => ({ ...group, matches: [...group.matches] }));
}

const SEV_ORDER = { error: 0, decision: 1, info: 2 };

function clip(text, max = 160) {
  const flat = String(text).replace(/\s+/g, ' ');
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function renderReport({ tree, history, notes, stamp }) {
  const out = [];
  out.push('# Public repo audit', '', `Generated by \`node scripts/audit-history.mjs\` at ${stamp}. Secret values are redacted.`, '');
  if (notes.length) out.push(...notes.map((note) => `- ${note}`), '');

  if (tree) {
    const grouped = groupTreeFindings(tree.findings).sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev] || a.rule.localeCompare(b.rule) || a.file.localeCompare(b.file));
    const counts = { error: 0, decision: 0, info: 0 };
    for (const group of grouped) counts[group.sev] += 1;
    out.push('## Working tree', '');
    out.push(`Scanned ${tree.scanned} text files of ${tree.files} (${tree.skippedBinary} binary or large files skipped).`);
    out.push(`Findings: **${counts.error} error**, ${counts.decision} owner decision, ${counts.info} info. Errors fail the run.`, '');
    for (const sev of ['error', 'decision', 'info']) {
      const rows = grouped.filter((group) => group.sev === sev);
      if (!rows.length) continue;
      out.push(`### ${sev === 'error' ? 'Errors' : sev === 'decision' ? 'Owner decision' : 'Info'}`, '');
      out.push('| Rule | File | Where | Match |', '|---|---|---|---|');
      for (const row of rows) {
        const where = row.lines.length ? row.lines.slice(0, 6).join(', ') + (row.lines.length > 6 ? ` (+${row.lines.length - 6})` : '') : 'path';
        out.push(`| ${row.rule} | \`${row.file}\` | ${where} | ${row.matches.slice(0, 3).map((m) => `\`${clip(m, 90).replace(/\|/g, '\\|')}\``).join('<br>')}${row.matches.length > 3 ? ` (+${row.matches.length - 3})` : ''} |`);
      }
      out.push('');
    }
    if (tree.allowedFindings.length) {
      const byReason = new Map();
      for (const hit of tree.allowedFindings) {
        const key = `${hit.rule}|${hit.reason}`;
        byReason.set(key, (byReason.get(key) ?? 0) + 1);
      }
      out.push('### Reviewed and allowed', '', '| Rule | Count | Reason |', '|---|---|---|');
      for (const [key, count] of byReason) {
        const [rule, reason] = key.split('|');
        out.push(`| ${rule} | ${count} | ${reason} |`);
      }
      out.push('');
    }
    out.push('### Image census (working tree)', '', '| Folder | Images |', '|---|---|');
    for (const [dir, count] of [...tree.imageCensus.entries()].sort()) out.push(`| \`${dir}\` | ${count} |`);
    out.push('');
  }

  if (history) {
    out.push('## Git history', '');
    out.push(`${history.commits} commits reachable from \`git log --all\`; ${history.mainCommits} of them from \`${history.mainRef}\`, ${history.branchCommits} from any branch or tag. The rest are reached only by other refs (stash, tool checkpoints).`);
    out.push(`Refs: ${Object.entries(history.refKinds).map(([kind, count]) => `${count} ${kind}`).join(', ')}. ${history.addedLines} added text lines scanned.`);
    out.push('', '"Reach" says which refs hold the commit: `main` (the current line), `other-branch` (a local branch or tag) or `ref-only` (stash or checkpoint refs only). A squashed public snapshot (docs/PUBLISHING.md) carries none of this history.', '');

    const pathGroups = groupPathHits(history.pathHits).sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev] || a.rule.localeCompare(b.rule));
    out.push('### Paths that ever existed', '', '| Severity | Rule | Folder | Files | Commits | Reach | Examples |', '|---|---|---|---|---|---|---|');
    for (const group of pathGroups) {
      out.push(`| ${group.sev} | ${group.rule} | \`${group.folder}\` | ${group.paths.length} | ${group.commits} | ${group.reach} | ${group.paths.slice(0, 2).map((p) => `\`${clip(p, 60)}\``).join('<br>')} |`);
    }
    out.push('');

    const contentGroups = groupContentHits(history.contentHits).sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev] || a.rule.localeCompare(b.rule) || a.file.localeCompare(b.file));
    out.push('### Content that was ever added', '', '| Severity | Rule | File | Commits | Reach | Matches |', '|---|---|---|---|---|---|');
    for (const group of contentGroups) {
      out.push(`| ${group.sev} | ${group.rule} | \`${clip(group.file, 70)}\` | ${group.commits} | ${group.reach} | ${group.matches.slice(0, 3).map((m) => `\`${clip(m, 70).replace(/\|/g, '\\|')}\``).join('<br>')}${group.matches.length > 3 ? ` (+${group.matches.length - 3})` : ''} |`);
    }
    out.push('');

    out.push('### Commit identities in history', '', '| Identity | Commits |', '|---|---|');
    for (const [who, count] of history.authors) out.push(`| ${who.replace(/</g, '&lt;').replace(/>/g, '&gt;')} | ${count} |`);
    out.push('');
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------------------------------- main

async function main() {
  const { secrets: known, notes } = loadKnownSecrets();
  const stamp = new Date().toISOString();
  const tree = DO_TREE ? scanTree(known) : null;
  const history = DO_HISTORY ? await scanHistory(known) : null;

  mkdirSync(OUT_DIR, { recursive: true });
  const report = renderReport({ tree, history, notes, stamp });
  writeFileSync(path.join(OUT_DIR, 'audit-report.md'), report);
  writeFileSync(
    path.join(OUT_DIR, 'audit-report.json'),
    `${JSON.stringify({ stamp, tree: tree && { findings: tree.findings, allowed: tree.allowedFindings.length }, history: history && { ...history, contentHits: history.contentHits, pathHits: history.pathHits.length } }, null, 1)}\n`
  );

  const treeErrors = tree ? groupTreeFindings(tree.findings).filter((group) => group.sev === 'error') : [];
  const treeDecisions = tree ? groupTreeFindings(tree.findings).filter((group) => group.sev === 'decision') : [];
  const historyErrors = history ? groupContentHits(history.contentHits).filter((g) => g.sev === 'error').length + groupPathHits(history.pathHits).filter((g) => g.sev === 'error').length : 0;

  console.log(`report: ${path.relative(ROOT, path.join(OUT_DIR, 'audit-report.md'))}`);
  if (tree) {
    console.log(`working tree: ${treeErrors.length} error group(s), ${treeDecisions.length} owner-decision group(s), ${tree.allowedFindings.length} reviewed-and-allowed hit(s)`);
    for (const group of treeErrors.slice(0, 40)) {
      console.log(`  error ${group.rule}: ${group.file}${group.lines.length ? `:${group.lines[0]}` : ''}  ${clip(group.matches[0], 100)}`);
    }
    if (treeErrors.length > 40) console.log(`  ... ${treeErrors.length - 40} more (see the report)`);
  }
  if (history) {
    console.log(`history: ${history.commits} commits scanned, ${historyErrors} error group(s) (listed in the report; the squashed snapshot drops them)`);
  }
  const failed = treeErrors.length > 0 || (STRICT && historyErrors > 0);
  console.log(failed ? 'AUDIT FAILED' : 'AUDIT OK (working tree has no errors)');
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(2);
});
