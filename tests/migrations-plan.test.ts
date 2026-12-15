import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ciProblems, onMain, REQUIRED_CHECKS } from '../scripts/lib/ci-status.mjs';
import {
  appliedNames,
  diffMigrations,
  migrationFiles,
  nonAdditiveProblems,
  parseJsonOutput,
  splitStatements,
  stripSql
} from '../scripts/lib/migrations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAN = path.join(ROOT, 'scripts/ci/plan-migrations.mjs');
const CHECK_CI = path.join(ROOT, 'scripts/ci/check-ci.mjs');

describe('migration lists', () => {
  it('sorts sql files only', () => {
    expect(migrationFiles(['0002_b.sql', 'notes.md', '0001_a.sql'])).toEqual(['0001_a.sql', '0002_b.sql']);
  });

  it('reads the names wrangler d1 execute returns', () => {
    const json = [{ results: [{ name: '0001_init.sql' }, { name: '0002_x.sql' }], success: true }];
    expect(appliedNames(json)).toEqual(['0001_init.sql', '0002_x.sql']);
  });

  it('refuses output it does not understand instead of guessing', () => {
    expect(() => appliedNames({})).toThrow();
    expect(() => appliedNames([])).toThrow();
    expect(() => appliedNames([{ success: false, results: [] }])).toThrow();
    expect(() => appliedNames([{ results: [{ id: 1 }], success: true }])).toThrow();
  });

  it('finds the JSON list even when wrangler logs around it', () => {
    const text = ' ⛅️ wrangler 4\n[{"results":[{"name":"a.sql"}],"success":true}]\nDone\n';
    expect(appliedNames(parseJsonOutput(text))).toEqual(['a.sql']);
    expect(() => parseJsonOutput('no json here')).toThrow();
  });

  it('splits pending from applied, and names applied files this commit does not have', () => {
    const diff = diffMigrations(['0001.sql', '0002.sql', '0003.sql'], ['0001.sql', '0009_future.sql']);
    expect(diff.pending).toEqual(['0002.sql', '0003.sql']);
    expect(diff.unknownApplied).toEqual(['0009_future.sql']);
  });
});

describe('additive migration check', () => {
  it.each([
    ['create table', 'CREATE TABLE IF NOT EXISTS t (id TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0);'],
    ['create index', 'CREATE UNIQUE INDEX idx_t ON t(id);'],
    ['add column', 'ALTER TABLE people ADD COLUMN color TEXT;'],
    ['add column, no COLUMN keyword', 'ALTER TABLE people ADD color TEXT;'],
    ['insert', "INSERT INTO t (id) VALUES ('a;b');"],
    ['insert or ignore', "INSERT OR IGNORE INTO t (id) VALUES ('a');"],
    ['comments and semicolons in strings', "-- DROP TABLE x;\n/* DELETE FROM y; */ INSERT INTO t (id) VALUES ('; drop table z');"],
    ['foreign key text is not a delete', 'CREATE TABLE c (p TEXT REFERENCES t(id) ON DELETE CASCADE);']
  ])('allows %s', (_label, sql) => {
    expect(nonAdditiveProblems(sql)).toEqual([]);
  });

  it.each([
    ['drop table', 'DROP TABLE bookings;'],
    ['delete', 'DELETE FROM bookings WHERE demo = 1;'],
    ['update', 'UPDATE people SET visitor = 1;'],
    ['rename', 'ALTER TABLE a RENAME TO b;'],
    ['drop column', 'ALTER TABLE a DROP COLUMN c;'],
    ['pragma', 'PRAGMA defer_foreign_keys = true;'],
    ['insert or replace', 'INSERT OR REPLACE INTO t (id) VALUES (1);'],
    ['upsert', 'INSERT INTO t (id) VALUES (1) ON CONFLICT(id) DO UPDATE SET id = 2;'],
    ['trigger', 'CREATE TRIGGER x BEFORE DELETE ON t BEGIN SELECT RAISE(ABORT, "no"); END;'],
    ['an additive statement hiding a drop after it', 'CREATE TABLE a (x);\nDROP TABLE b;'],
    ['an empty file', '-- nothing\n']
  ])('stops for %s', (_label, sql) => {
    expect(nonAdditiveProblems(sql).length).toBeGreaterThan(0);
  });

  it('keeps a trigger body in one piece', () => {
    const sql = 'CREATE TRIGGER t BEFORE DELETE ON e BEGIN SELECT 1; SELECT 2; END;\nCREATE TABLE a (x);';
    expect(splitStatements(stripSql(sql))).toHaveLength(2);
  });

  it('classifies the real migrations in this repository as expected', () => {
    const dir = path.join(ROOT, 'migrations');
    const verdict = Object.fromEntries(
      readdirSync(dir)
        .filter((name) => name.endsWith('.sql'))
        .map((name) => [name, nonAdditiveProblems(readFileSync(path.join(dir, name), 'utf8')).length === 0])
    );
    // These rebuild tables, delete or update rows, or add a trigger: the workflow must stop for them.
    expect(verdict['0002_hours_guests.sql']).toBe(false);
    expect(verdict['0003_office_hours_7_19.sql']).toBe(false);
    expect(verdict['0005_visitors.sql']).toBe(false);
    expect(verdict['0008_event_log.sql']).toBe(false);
    // Plain additions: the workflow may apply these.
    expect(verdict['0003_whiteboard.sql']).toBe(true);
    expect(verdict['0006_people_color.sql']).toBe(true);
    expect(verdict['0009_auth_attempts.sql']).toBe(true);
  });
});

function runPlan(appliedJson: unknown, files: Record<string, string>, extra: string[] = []) {
  const dir = mkdtempSync(path.join(tmpdir(), 'room310-plan-'));
  const migrations = path.join(dir, 'migrations');
  mkdirSync(migrations);
  for (const [name, sql] of Object.entries(files)) writeFileSync(path.join(migrations, name), sql);
  const applied = path.join(dir, 'applied.json');
  writeFileSync(applied, typeof appliedJson === 'string' ? appliedJson : JSON.stringify(appliedJson));
  const output = path.join(dir, 'output');
  writeFileSync(output, '');
  const result = spawnSync('node', [PLAN, '--applied', applied, '--dir', migrations, ...extra], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_OUTPUT: output }
  });
  return { ...result, outputs: readFileSync(output, 'utf8') };
}

const appliedList = (names: string[]) => [{ results: names.map((name) => ({ name })), success: true }];

describe('scripts/ci/plan-migrations.mjs', () => {
  it('passes with nothing pending', () => {
    const run = runPlan(appliedList(['0001_a.sql']), { '0001_a.sql': 'CREATE TABLE a (x);' });
    expect(run.status).toBe(0);
    expect(run.outputs).toContain('pending=0');
  });

  it('passes and names an additive pending file', () => {
    const run = runPlan(appliedList(['0001_a.sql']), {
      '0001_a.sql': 'CREATE TABLE a (x);',
      '0002_b.sql': 'ALTER TABLE a ADD COLUMN y TEXT;'
    });
    expect(run.status).toBe(0);
    expect(run.outputs).toContain('pending=1');
    expect(run.outputs).toContain('names=0002_b.sql');
  });

  it('stops (exit 3) for a destructive pending file and says which statement', () => {
    const run = runPlan(appliedList(['0001_a.sql']), {
      '0001_a.sql': 'CREATE TABLE a (x);',
      '0002_b.sql': 'DROP TABLE a;'
    });
    expect(run.status).toBe(3);
    expect(run.stderr).toContain('0002_b.sql');
    expect(run.stderr).toContain('DROP TABLE a');
    expect(run.outputs).not.toContain('pending=');
  });

  it('stops (exit 3) when the applied list cannot be read', () => {
    const run = runPlan('not json at all', { '0001_a.sql': 'CREATE TABLE a (x);' });
    expect(run.status).toBe(3);
  });

  it('with --expect-none it fails when something is still pending', () => {
    const run = runPlan(appliedList([]), { '0001_a.sql': 'CREATE TABLE a (x);' }, ['--expect-none']);
    expect(run.status).toBe(3);
    expect(run.stderr).toContain('still pending');
  });

  it('a note, not a stop, when the live database is ahead of this commit (a roll back)', () => {
    const run = runPlan(appliedList(['0001_a.sql', '0002_newer.sql']), { '0001_a.sql': 'CREATE TABLE a (x);' });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain('0002_newer.sql');
  });
});

describe('CI gate before a deploy', () => {
  const ok = (name: string) => ({ name, status: 'completed', conclusion: 'success', started_at: '2026-12-14T10:00:00Z' });

  it('passes when every required job succeeded', () => {
    expect(ciProblems(REQUIRED_CHECKS.map(ok))).toEqual([]);
  });

  it('names a missing, running or failed job', () => {
    const runs = [
      ok('Checks'),
      { name: 'Character pixel diff', status: 'in_progress', conclusion: null, started_at: '2026-12-14T10:00:00Z' }
    ];
    const problems = ciProblems(runs);
    expect(problems.join('\n')).toContain('Character pixel diff');
    expect(problems.join('\n')).toContain('Display program (tv-pi)');
    const failed = ciProblems([...REQUIRED_CHECKS.slice(0, 2).map(ok), { ...ok('Display program (tv-pi)'), conclusion: 'failure' }]);
    expect(failed.join('\n')).toContain('failure');
  });

  it('judges a re-run by its latest run', () => {
    const runs = [
      { ...ok('Checks'), conclusion: 'failure', started_at: '2026-12-14T10:00:00Z' },
      { ...ok('Checks'), started_at: '2026-12-14T11:00:00Z' },
      ...REQUIRED_CHECKS.slice(1).map(ok)
    ];
    expect(ciProblems(runs)).toEqual([]);
  });

  it('only accepts a commit that is in the history of main', () => {
    expect(onMain('identical')).toBe(true);
    expect(onMain('ahead')).toBe(true);
    expect(onMain('behind')).toBe(false);
    expect(onMain('diverged')).toBe(false);
  });

  it('check-ci.mjs reads one JSON run per line and sets the exit code', () => {
    const lines = (runs: object[]) => runs.map((run) => JSON.stringify(run)).join('\n');
    const good = spawnSync('node', [CHECK_CI], { input: lines(REQUIRED_CHECKS.map(ok)), encoding: 'utf8' });
    expect(good.status).toBe(0);
    const bad = spawnSync('node', [CHECK_CI], { input: lines([ok('Checks')]), encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('Character pixel diff');
    const garbage = spawnSync('node', [CHECK_CI], { input: 'not json', encoding: 'utf8' });
    expect(garbage.status).toBe(2);
  });
});

