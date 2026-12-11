#!/usr/bin/env node
/**
 * Publishes the Raspberry Pi client code with the site, so the Pi installs and updates itself from it.
 *
 * Program files = tvpi/*.py and requirements.txt (the pinned, hash-checked pygame-ce wheel list).
 *
 * Writes (into <out>/tv-pi/, normally dist/tv-pi/):
 *   install.sh                       the one-line installer (curl -fsSL <site>/tv-pi/install.sh | sudo sh)
 *   client/manifest.json             what the Pi's self-update reads: a version and a sha256 per file
 *   client/manifest.sha256           the same list as plain text, for the POSIX sh installer
 *   client/files/tvpi/*.py, requirements.txt
 *                                    the program (self-update replaces these; a changed requirements.txt also
 *                                    makes it build a new virtual environment)
 *   client/files/ctl.py, room310-tv.service, room310-tv.sh, README.md, install.sh
 *                                    install-time files (only the installer, which runs as root, places these)
 *
 * The output is a pure function of the source files: the same code gives byte-identical output and the same
 * version, so an unrelated deploy leaves the Pi alone. The version is the first 12 hex digits of a sha256 over the
 * program files only ("path:sha256" lines, sorted).
 *
 *   node scripts/tv-pi/build-client.mjs [--out dist]
 *
 * `npm run build` runs this from vite.config.ts after the bundle is written (before version.json is hashed).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');

/** Install-time files: source path under tv-pi/ and the name they are published under. */
export const INSTALL_FILES = ['ctl.py', 'install.sh', 'room310-tv.service', 'room310-tv.sh', 'README.md'];

/** Same rule as tv-pi/tvpi/update.py (CODE_PATH): the only names the Pi will ever write into its code folder. */
export const CODE_PATH = /^(tvpi\/[A-Za-z0-9_][A-Za-z0-9_.-]*\.py|requirements\.txt)$/;

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** The version of a set of program files: 12 hex digits over sorted "path:sha256" lines. */
export function codeVersion(files) {
  const lines = Object.keys(files)
    .sort()
    .map((name) => `${name}:${files[name].sha256}`);
  return sha256(lines.join('\n')).slice(0, 12);
}

function entry(data) {
  return { sha256: sha256(data), size: data.length };
}

/** Reads the source files and returns { contents: Map(published path -> Buffer), manifest, shaList }. */
export function collectClient(root = REPO) {
  const tvpiDir = path.join(root, 'tv-pi/tvpi');
  const contents = new Map();
  const files = {};
  const names = readdirSync(tvpiDir)
    .filter((name) => name.endsWith('.py'))
    .sort();
  for (const name of names) {
    const rel = `tvpi/${name}`;
    if (!CODE_PATH.test(rel)) throw new Error(`tv-pi client: file name not allowed: ${rel}`);
    const data = readFileSync(path.join(tvpiDir, name));
    contents.set(rel, data);
    files[rel] = entry(data);
  }
  if (names.length === 0) throw new Error('tv-pi client: no tvpi/*.py files found');
  const requirements = readFileSync(path.join(root, 'tv-pi/requirements.txt'));
  contents.set('requirements.txt', requirements);
  files['requirements.txt'] = entry(requirements);

  const install = {};
  for (const name of INSTALL_FILES) {
    const data = readFileSync(path.join(root, 'tv-pi', name));
    contents.set(name, data);
    install[name] = entry(data);
  }

  const manifest = { schema: 1, version: codeVersion(files), files, install };
  return { contents, manifest };
}

/** The plain-text list for install.sh: "<sha256>  <path>" per file (sha256sum format), headed by the version. */
export function shaList(manifest, manifestJson) {
  const lines = ['# room310-tv client manifest', `# version ${manifest.version}`];
  for (const section of [manifest.files, manifest.install]) {
    for (const name of Object.keys(section).sort()) lines.push(`${section[name].sha256}  ${name}`);
  }
  lines.push(`${sha256(manifestJson)}  manifest.json`);
  return `${lines.join('\n')}\n`;
}

/** Writes the whole tree under <outDir>/tv-pi. Returns the manifest. */
export function buildClient({ root = REPO, outDir }) {
  const { contents, manifest } = collectClient(root);
  const base = path.join(outDir, 'tv-pi');
  const client = path.join(base, 'client');
  rmSync(client, { recursive: true, force: true });
  for (const [rel, data] of contents) {
    const target = path.join(client, 'files', rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, data);
  }
  const manifestJson = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(path.join(client, 'manifest.json'), manifestJson);
  writeFileSync(path.join(client, 'manifest.sha256'), shaList(manifest, manifestJson));
  mkdirSync(base, { recursive: true });
  writeFileSync(path.join(base, 'install.sh'), contents.get('install.sh'));
  // Short link: curl -sL <site>/pi | sudo sh -s <display code>
  writeFileSync(path.join(outDir, 'pi'), contents.get('install.sh'));
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--out');
  const outDir = path.resolve(at > 0 ? process.argv[at + 1] : path.join(REPO, 'dist'));
  const manifest = buildClient({ outDir });
  console.log(`tv-pi client ${manifest.version}: ${Object.keys(manifest.files).length} program files -> ${path.join(outDir, 'tv-pi')}`);
}
