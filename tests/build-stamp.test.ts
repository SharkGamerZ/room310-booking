import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assetsHashOf,
  buildVersion,
  charactersHashOf,
  compareVersions,
  deployProblems,
  gitInfo,
  hashEntries,
  partsHashOf,
  stampSha,
  workerVars
} from '../scripts/lib/build-stamp.mjs';
import { commitUrl, shortSha } from '../src/lib/build-info';
import { versionBody } from '../worker/version';

function makeDist(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'room310-dist-'));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

describe('assetsHash', () => {
  it('does not depend on the order of the entries', () => {
    expect(hashEntries([['a', '1'], ['b', '2']])).toBe(hashEntries([['b', '2'], ['a', '1']]));
  });

  it('changes when a file changes, is added or is renamed', () => {
    const base = assetsHashOf(makeDist({ 'index.html': 'x', 'assets/a.js': 'a' }));
    expect(assetsHashOf(makeDist({ 'index.html': 'x', 'assets/a.js': 'a' }))).toBe(base);
    expect(assetsHashOf(makeDist({ 'index.html': 'x', 'assets/a.js': 'b' }))).not.toBe(base);
    expect(assetsHashOf(makeDist({ 'index.html': 'x', 'assets/a.js': 'a', 'extra.txt': '1' }))).not.toBe(base);
    expect(assetsHashOf(makeDist({ 'index.html': 'x', 'assets/b.js': 'a' }))).not.toBe(base);
  });

  it('ignores version.json at the top level only', () => {
    const base = assetsHashOf(makeDist({ 'index.html': 'x' }));
    expect(assetsHashOf(makeDist({ 'index.html': 'x', 'version.json': '{}' }))).toBe(base);
    expect(assetsHashOf(makeDist({ 'index.html': 'x', 'sub/version.json': '{}' }))).not.toBe(base);
  });

  it('hashes parts and characters only when they exist', () => {
    const none = makeDist({ 'index.html': 'x' });
    expect(partsHashOf(none)).toBeNull();
    expect(charactersHashOf(none)).toBeNull();
    const some = makeDist({
      'index.html': 'x',
      'room3d/habbo/parts/hair/a.glb': 'g',
      'room3d/habbo/characters.json': '{}'
    });
    expect(partsHashOf(some)).toMatch(/^[0-9a-f]{64}$/);
    expect(charactersHashOf(some)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('stamp', () => {
  const info = { sha: 'a'.repeat(40), commitTime: '2026-12-10T10:00:00+01:00', dirty: false, branch: 'main' };

  it('marks a dirty tree and leaves a clean one alone', () => {
    expect(stampSha(info)).toBe(info.sha);
    expect(stampSha({ ...info, dirty: true })).toBe(`${info.sha}-dirty`);
    expect(stampSha({ ...info, sha: 'unknown', dirty: true })).toBe('unknown');
  });

  it('takes an explicit GIT_SHA as given, never dirty', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'room310-nogit-'));
    const explicit = gitInfo(dir, { GIT_SHA: 'd'.repeat(40) });
    expect(explicit.sha).toBe('d'.repeat(40));
    expect(stampSha(explicit)).toBe('d'.repeat(40));
    expect(gitInfo(dir, {}).sha).toBe('unknown');
  });

  it('builds a version file and the worker vars from it', () => {
    const dist = makeDist({ 'index.html': 'x', 'room3d/habbo/characters.json': '{}' });
    const version = buildVersion(info, dist);
    expect(version.sha).toBe(info.sha);
    expect(version.builtAt).toBe(info.commitTime);
    expect(version.partsHash).toBeNull();
    expect(version.schemaVersion).toBe(1);
    const vars = workerVars(version);
    expect(vars.GIT_SHA).toBe(info.sha);
    expect(vars.SCHEMA_VERSION).toBe('1');
    expect(vars.CHARACTERS_HASH).toBe(version.charactersHash);
    expect('PARTS_HASH' in vars).toBe(false);
  });

  it('shortens shas and builds commit links only for a known repo', () => {
    expect(shortSha('a'.repeat(40))).toBe('aaaaaaa');
    expect(shortSha(`${'b'.repeat(40)}-dirty`)).toBe('bbbbbbb-dirty');
    expect(shortSha('dev')).toBe('dev');
    expect(commitUrl('a'.repeat(40), '')).toBeNull();
    expect(commitUrl('dev', 'https://example.test/x/y')).toBeNull();
    expect(commitUrl(`${'c'.repeat(40)}-dirty`, 'https://example.test/x/y/')).toBe(`https://example.test/x/y/commit/${'c'.repeat(40)}`);
  });
});

describe('/api/version body', () => {
  it('reports dev when no vars are set', () => {
    expect(versionBody({})).toEqual({
      sha: 'dev',
      shortSha: 'dev',
      builtAt: null,
      schemaVersion: null,
      partsHash: null,
      charactersHash: null
    });
  });

  it('echoes the deploy vars', () => {
    const body = versionBody({
      GIT_SHA: 'abcdef0123456789',
      BUILT_AT: '2026-12-10T10:00:00+01:00',
      SCHEMA_VERSION: '1',
      PARTS_HASH: 'p',
      CHARACTERS_HASH: 'c'
    });
    expect(body).toEqual({
      sha: 'abcdef0123456789',
      shortSha: 'abcdef0',
      builtAt: '2026-12-10T10:00:00+01:00',
      schemaVersion: 1,
      partsHash: 'p',
      charactersHash: 'c'
    });
  });
});

describe('deployProblems', () => {
  const ok = { clean: true, branch: 'main', head: 'a'.repeat(40), originMain: 'a'.repeat(40) };

  it('allows a clean main at origin/main', () => {
    expect(deployProblems(ok)).toEqual([]);
  });

  it('allows a repo with no remote yet', () => {
    expect(deployProblems({ ...ok, originMain: null })).toEqual([]);
  });

  it('refuses a dirty tree, another branch and a HEAD that is not origin/main', () => {
    expect(deployProblems({ ...ok, clean: false })).toHaveLength(1);
    expect(deployProblems({ ...ok, branch: 't3/work' })[0]).toContain('t3/work');
    expect(deployProblems({ ...ok, head: 'b'.repeat(40) })[0]).toContain('origin/main');
    expect(deployProblems({ clean: false, branch: 'x', head: 'b'.repeat(40), originMain: 'a'.repeat(40) })).toHaveLength(3);
  });
});

describe('compareVersions', () => {
  const sha = 'a'.repeat(40);
  const api = { sha, partsHash: null, charactersHash: null };
  const file = { sha, partsHash: null, charactersHash: null };

  it('passes when both agree and match the expected commit', () => {
    expect(compareVersions(api, file, sha)).toEqual([]);
    expect(compareVersions(api, file, null)).toEqual([]);
  });

  it('reports disagreement, dirty builds, dev builds and a wrong commit', () => {
    expect(compareVersions({ ...api, sha: 'b'.repeat(40) }, file, null)[0]).toContain('differs');
    expect(compareVersions({ ...api, sha: `${sha}-dirty` }, { ...file, sha: `${sha}-dirty` }, null)[0]).toContain('dirty');
    expect(compareVersions({ ...api, sha: 'dev' }, { ...file, sha: 'dev' }, null)[0]).toContain('"dev"');
    expect(compareVersions(api, file, 'c'.repeat(40))[0]).toContain('expected commit');
    expect(compareVersions({ ...api, partsHash: 'x' }, file, sha)[0]).toContain('partsHash');
  });

  it('reports a missing body', () => {
    expect(compareVersions(null, file, sha)).toHaveLength(1);
    expect(compareVersions(api, {} as never, sha)).toHaveLength(1);
  });
});
