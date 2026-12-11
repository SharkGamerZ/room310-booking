import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DEPLOY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../scripts/deploy.mjs');

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'ignore' });
}

function makeRepo(branch: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'room310-deploy-'));
  git(dir, 'init', '--quiet', '-b', branch);
  git(dir, 'config', 'user.email', 'test@example.test');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  writeFileSync(path.join(dir, 'file.txt'), 'one\n');
  git(dir, 'add', 'file.txt');
  git(dir, 'commit', '--quiet', '-m', 'first');
  return dir;
}

function runDeploy(cwd: string) {
  return spawnSync('node', [DEPLOY, '--dry-run'], { cwd, encoding: 'utf8' });
}

describe('scripts/deploy.mjs refuses before running anything', () => {
  it('refuses a dirty tree on main', () => {
    const dir = makeRepo('main');
    writeFileSync(path.join(dir, 'file.txt'), 'changed\n');
    const result = runDeploy(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('not clean');
    expect(result.stdout).not.toContain('typecheck');
  });

  it('refuses a clean tree on a branch other than main', () => {
    const dir = makeRepo('t3/work');
    const result = runDeploy(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('"t3/work"');
    expect(result.stdout).not.toContain('typecheck');
  });

  it('refuses when HEAD is not origin/main', () => {
    const remote = makeRepo('main');
    const dir = mkdtempSync(path.join(tmpdir(), 'room310-deploy-clone-'));
    execFileSync('git', ['clone', '--quiet', remote, dir], { stdio: 'ignore' });
    git(dir, 'config', 'user.email', 'test@example.test');
    git(dir, 'config', 'user.name', 'Test');
    git(dir, 'config', 'commit.gpgsign', 'false');
    writeFileSync(path.join(dir, 'file.txt'), 'two\n');
    git(dir, 'commit', '--quiet', '-am', 'local only');
    const result = runDeploy(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('origin/main');
  });
});
