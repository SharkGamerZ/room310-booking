import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

/**
 * The browserless half of scripts/characters/render-sheet.mjs: file lookup, validation messages,
 * exit codes and the triangle count. The rendering itself (browser, pixel pass) is checked by the
 * byte parity run against docs/characters/baseline, see docs/characters/RENDER-SHEET.md.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'scripts/characters/render-sheet.mjs');
const work = mkdtempSync(path.join(tmpdir(), 'render-sheet-test-'));

afterAll(() => rmSync(work, { recursive: true, force: true }));

function run(args: string[]) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 90_000 });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

function writeLook(name: string, look: unknown): string {
  const file = path.join(work, name);
  writeFileSync(file, typeof look === 'string' ? look : JSON.stringify(look));
  return file;
}

const DEMO = {
  version: 1,
  id: 'demo',
  name: 'Demo',
  body: { height: 1.75, build: 'average', legs: 'average', head: 'standard', skin: '#e8b592' },
  face: {
    eyes: { style: 'round', color: '#2c201b' },
    brows: { style: 'straight', color: '#3a2a23' },
    mouth: { style: 'smile', color: '#9a4b3c' },
    nose: 'small'
  },
  wear: {
    hair: { id: 'short-crop', colors: { main: '#3a2a23', fade: '#8e684e' } },
    top: { id: 'tee-crew', colors: { main: '#8e8f91' } },
    shoes: { id: 'sneakers-low' }
  }
};

describe('render-sheet.mjs without a browser', { timeout: 30_000 }, () => {
  it('says what is wrong with a file that is not JSON, and exits 1', () => {
    const result = run([writeLook('broken.json', '{ "version": 1, '), '--no-render']);
    expect(result.code).toBe(1);
    expect(result.err).toContain('is not valid JSON');
  });

  it('lists every validation error with its path, and exits 1', () => {
    const result = run([writeLook('bad.json', { ...DEMO, wear: { hair: { id: 'no-such-hair' } } }), '--no-render']);
    expect(result.code).toBe(1);
    expect(result.err).toContain('is not a valid character');
    expect(result.err).toContain('wear.hair.id');
    expect(result.err).toContain('"top" is required');
  });

  it('exits 2 and lists nothing misleading for an unknown slug or no argument', () => {
    const slug = run(['no-such-person', '--no-render']);
    expect(slug.code).toBe(2);
    expect(slug.err).toContain('No characters/<set>/no-such-person.json');
    const none = run([]);
    expect(none.code).toBe(2);
    expect(none.err).toContain('usage:');
    const flag = run(['--bogus']);
    expect(flag.code).toBe(2);
    expect(flag.err).toContain('Unknown option --bogus');
  });

  it('with --force still prints the errors but assembles the file and counts triangles', () => {
    const result = run([writeLook('demo.json', DEMO), '--force', '--no-render']);
    expect(result.code).toBe(1);
    expect(result.err).toContain('"bottom" is required');
    expect(result.out).toMatch(/demo: seated assembles to \d+ triangles/);
    expect(result.out).toMatch(/demo: stand assembles to \d+ triangles/);
  });
});
