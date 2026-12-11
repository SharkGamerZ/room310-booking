import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { LICENCES, PART_SOURCES } from '../../src/lib/characters/types';

/**
 * The static META rules of scripts/characters/check_parts.py (no Blender): `licence` is CC0-1.0 only and
 * `source` is `human` or `ai-assisted`, absent allowed. The script runs with `--meta-dir` on fixture parts.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'scripts/characters/check_parts.py');
const work = mkdtempSync(path.join(tmpdir(), 'part-meta-test-'));
let counter = 0;

afterAll(() => rmSync(work, { recursive: true, force: true }));

/** One fixture library with a single part whose META is `dict(id=..., licence=..., <extra>)`. */
function check(licence: string, extra = ''): { code: number | null; out: string } {
  const dir = path.join(work, `lib-${counter++}`);
  mkdirSync(path.join(dir, 'hair'), { recursive: true });
  const meta = `META = dict(id='fixture', name='Fixture', category='hair', author='room310', licence='${licence}'${extra})\n`;
  writeFileSync(path.join(dir, 'hair', 'fixture.py'), `${meta}\ndef build(ctx, **options):\n    pass\n`);
  const result = spawnSync('python3', ['-I', SCRIPT, '--meta-dir', dir], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 });
  return { code: result.status, out: result.stdout + result.stderr };
}

describe('part META licence', () => {
  it('lists CC0-1.0 only', () => {
    expect([...LICENCES]).toEqual(['CC0-1.0']);
  });

  it('accepts CC0-1.0', () => {
    expect(check('CC0-1.0').code).toBe(0);
  });

  it.each(['MIT', 'CC-BY-4.0', 'CC-BY-SA-4.0', ''])('rejects %j', (licence) => {
    const result = check(licence);
    expect(result.code).toBe(1);
    expect(result.out).toContain('fixture: META licence');
  });
});

describe('part META source', () => {
  it('lists human and ai-assisted', () => {
    expect([...PART_SOURCES]).toEqual(['human', 'ai-assisted']);
  });

  it('is valid when absent', () => {
    expect(check('CC0-1.0').code).toBe(0);
  });

  it.each(['human', 'ai-assisted'])('accepts %s', (source) => {
    expect(check('CC0-1.0', `, source='${source}'`).code).toBe(0);
  });

  it.each(['AI', 'ai', 'robot', ''])('rejects %j', (source) => {
    const result = check('CC0-1.0', `, source='${source}'`);
    expect(result.code).toBe(1);
    expect(result.out).toContain('fixture: META source');
  });

  it('rejects a source that is not a string literal', () => {
    const result = check('CC0-1.0', ', source=who()');
    expect(result.code).toBe(1);
    expect(result.out).toContain('fixture: META source');
  });
});
