import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { CODE_PATH, buildClient, codeVersion, collectClient } from '../scripts/tv-pi/build-client.mjs';

const ROOT = path.resolve(__dirname, '..');
const temps: string[] = [];
const temp = (prefix: string) => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
};
afterAll(() => temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

function walk(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(path.join(dir, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`]
  );
}

/** A copy of the tv-pi sources, so a test can change a file. */
function sourceCopy(): string {
  const root = temp('tvpi-src-');
  cpSync(path.join(ROOT, 'tv-pi'), path.join(root, 'tv-pi'), {
    recursive: true,
    filter: (src) => !src.includes('__pycache__') && !src.includes(`${path.sep}tests`) && !src.includes(`${path.sep}tools`)
  });
  return root;
}

describe('tv-pi client publishing (scripts/tv-pi/build-client.mjs)', () => {
  it('writes install.sh, the manifests and every file the manifest lists', () => {
    const out = temp('tvpi-out-');
    const manifest = buildClient({ outDir: out });
    expect(manifest.schema).toBe(1);
    expect(manifest.version).toMatch(/^[0-9a-f]{12}$/);
    expect(existsSync(path.join(out, 'tv-pi/install.sh'))).toBe(true);
    expect(readFileSync(path.join(out, 'tv-pi/install.sh'), 'utf8')).toBe(readFileSync(path.join(ROOT, 'tv-pi/install.sh'), 'utf8'));
    for (const section of [manifest.files, manifest.install]) {
      for (const [name, info] of Object.entries(section as Record<string, { sha256: string; size: number }>)) {
        const data = readFileSync(path.join(out, 'tv-pi/client/files', name));
        expect(sha(data), name).toBe(info.sha256);
        expect(data.length, name).toBe(info.size);
      }
    }
    expect(Object.keys(manifest.files)).toContain('tvpi/update.py');
    expect(Object.keys(manifest.files)).toContain('requirements.txt');
    expect(Object.keys(manifest.install).sort()).toEqual(['README.md', 'ctl.py', 'install.sh', 'room310-tv.service', 'room310-tv.sh']);
  });

  it('only publishes program files whose names the Pi accepts', () => {
    const { manifest } = collectClient(ROOT);
    for (const name of Object.keys(manifest.files)) expect(name).toMatch(CODE_PATH);
    expect(CODE_PATH.test('tvpi/../x.py')).toBe(false);
    expect(CODE_PATH.test('tvpi/sub/x.py')).toBe(false);
    expect(CODE_PATH.test('/etc/passwd')).toBe(false);
    expect(CODE_PATH.test('tvpi/.x.py')).toBe(false);
  });

  it('is deterministic: the same code gives byte-identical output and the same version', () => {
    const a = temp('tvpi-a-');
    const b = temp('tvpi-b-');
    const first = buildClient({ outDir: a });
    const second = buildClient({ outDir: b });
    expect(second.version).toBe(first.version);
    const names = walk(a);
    expect(walk(b)).toEqual(names);
    for (const name of names) expect(readFileSync(path.join(a, name)).equals(readFileSync(path.join(b, name))), name).toBe(true);
  });

  it('the version follows the program files only; an install-time change keeps it', () => {
    const base = buildClient({ root: sourceCopy(), outDir: temp('tvpi-v0-') });
    const installOnly = sourceCopy();
    writeFileSync(path.join(installOnly, 'tv-pi/room310-tv.service'), `${readFileSync(path.join(ROOT, 'tv-pi/room310-tv.service'), 'utf8')}# comment\n`);
    const unitChanged = buildClient({ root: installOnly, outDir: temp('tvpi-v1-') });
    expect(unitChanged.version).toBe(base.version);
    expect(unitChanged.install['room310-tv.service'].sha256).not.toBe(base.install['room310-tv.service'].sha256);

    const codeChanged = sourceCopy();
    writeFileSync(path.join(codeChanged, 'tv-pi/tvpi/app.py'), `${readFileSync(path.join(ROOT, 'tv-pi/tvpi/app.py'), 'utf8')}\n# change\n`);
    expect(buildClient({ root: codeChanged, outDir: temp('tvpi-v2-') }).version).not.toBe(base.version);

    const reqChanged = sourceCopy();
    writeFileSync(path.join(reqChanged, 'tv-pi/requirements.txt'), '# other\n');
    expect(buildClient({ root: reqChanged, outDir: temp('tvpi-v3-') }).version).not.toBe(base.version);
  });

  it('codeVersion hashes sorted "path:sha256" lines', () => {
    const files = { 'tvpi/b.py': { sha256: 'bb' }, 'tvpi/a.py': { sha256: 'aa' } };
    expect(codeVersion(files)).toBe(sha('tvpi/a.py:aa\ntvpi/b.py:bb').slice(0, 12));
  });

  it('manifest.sha256 is in sha256sum format and verifies with sha256sum -c', () => {
    const out = temp('tvpi-sum-');
    const manifest = buildClient({ outDir: out });
    const text = readFileSync(path.join(out, 'tv-pi/client/manifest.sha256'), 'utf8');
    expect(text.split('\n')[1]).toBe(`# version ${manifest.version}`);
    const lines = text.split('\n').filter((line) => line && !line.startsWith('#'));
    expect(lines.length).toBe(Object.keys(manifest.files).length + Object.keys(manifest.install).length + 1);
    // manifest.json is published next to the list, the other files under files/
    const listed = lines.filter((line) => !line.endsWith('  manifest.json')).join('\n');
    writeFileSync(path.join(out, 'tv-pi/client/files/.list'), `${listed}\n`);
    try {
      execFileSync('sha256sum', ['-c', '.list'], { cwd: path.join(out, 'tv-pi/client/files'), stdio: 'pipe' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; // no sha256sum on this machine
      throw error;
    }
    const jsonLine = lines.find((line) => line.endsWith('  manifest.json'))!;
    expect(jsonLine.split('  ')[0]).toBe(sha(readFileSync(path.join(out, 'tv-pi/client/manifest.json'))));
  });
});
