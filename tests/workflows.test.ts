import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { REQUIRED_CHECKS } from '../scripts/lib/ci-status.mjs';

// These checks read the workflow files as text. They guard the rules that keep a public repository safe:
// pull requests from forks never meet a secret, and every action is pinned to a commit.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, '.github/workflows');
const files = readdirSync(DIR).filter((name) => /\.ya?ml$/.test(name));
const text = (name: string) => readFileSync(path.join(DIR, name), 'utf8');
const code = (name: string) =>
  text(name)
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');

describe('GitHub workflows', () => {
  it('has the two workflows this project relies on', () => {
    expect(files).toEqual(expect.arrayContaining(['ci.yml', 'deploy.yml']));
  });

  it.each(files)('%s never uses pull_request_target', (name) => {
    expect(code(name)).not.toContain('pull_request_target');
  });

  it.each(files)('%s pins every action to a full commit sha', (name) => {
    const uses = [...code(name).matchAll(/^\s*(?:-\s+)?uses:\s*(\S+)/gm)].map((match) => match[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const reference of uses) {
      if (reference.startsWith('./')) continue;
      expect(reference, `${name}: ${reference}`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
    }
  });

  it.each(files)('%s checks out without keeping the token', (name) => {
    const body = code(name);
    const checkouts = (body.match(/actions\/checkout@/g) ?? []).length;
    const safe = (body.match(/persist-credentials:\s*false/g) ?? []).length;
    expect(safe).toBe(checkouts);
  });

  it.each(files)('%s asks for read access only', (name) => {
    expect(code(name)).not.toMatch(/:\s*write\b/);
  });

  it('CI runs on pull requests and never touches a secret or an environment', () => {
    const ci = code('ci.yml');
    expect(ci).toMatch(/^\s*pull_request:/m);
    expect(ci).not.toMatch(/secrets\./);
    expect(ci).not.toMatch(/^\s*environment:/m);
  });

  it('only the deploy workflow reads secrets, and only the production deploy job', () => {
    for (const name of files.filter((file) => file !== 'deploy.yml')) expect(code(name)).not.toMatch(/secrets\./);
    const deploy = code('deploy.yml');
    const [plan, deployJob] = deploy.split(/^ {2}deploy:/m);
    expect(plan).not.toMatch(/secrets\./);
    expect(deployJob).toMatch(/environment:\s*\n\s+name:\s*production/);
    expect(deployJob).toMatch(/group:\s*deploy-production/);
    expect(deployJob).toMatch(/cancel-in-progress:\s*false/);
  });

  it('the deploy runs only after CI on a push to main of this repository, or by hand', () => {
    const deploy = code('deploy.yml');
    expect(deploy).toMatch(/workflow_run:/);
    expect(deploy).toContain("github.event.workflow_run.event == 'push'");
    expect(deploy).toContain('github.event.workflow_run.head_repository.full_name == github.repository');
    expect(deploy).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(deploy).toContain("github.ref == 'refs/heads/main'");
    expect(deploy).toMatch(/workflow_dispatch:/);
    expect(deploy).not.toMatch(/^\s*pull_request:/m);
  });

  it('secrets are given to the steps that need them, never to the whole job or the build', () => {
    const deploy = code('deploy.yml');
    // No secret above the "steps:" of any job (a job-level env would also reach npm ci and the build).
    const beforeSteps = deploy.split(/^\s+steps:/m).slice(0, -1).join('\n');
    expect(beforeSteps).not.toMatch(/secrets\./);
    for (const step of deploy.split(/^\s+- name:/m)) {
      if (/run:.*\n?.*(npm ci|deploy\.mjs --ci --expect "\$SHA" --dry-run)/.test(step)) expect(step).not.toMatch(/secrets\./);
    }
  });

  it('untrusted event text is never pasted into a shell script', () => {
    const deploy = code('deploy.yml');
    for (const block of deploy.matchAll(/run: [|>][-+]?\n((?:\s{10,}.*\n?)+)/g)) {
      expect(block[1]).not.toMatch(/\$\{\{\s*(github\.event|inputs\.|github\.head_ref)/);
    }
  });

  it('the required check names match the CI jobs', () => {
    const names = [...code('ci.yml').matchAll(/^\s{4}name:\s*(.+)$/gm)].map((match) => match[1].trim());
    expect(names.sort()).toEqual([...REQUIRED_CHECKS].sort());
  });

  it('dependabot keeps the pinned actions current', () => {
    const dependabot = readFileSync(path.join(ROOT, '.github/dependabot.yml'), 'utf8');
    expect(dependabot).toContain('github-actions');
  });
});
