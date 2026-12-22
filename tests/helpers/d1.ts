/**
 * A small D1 stand-in on node:sqlite, so tests can run the real migrations and
 * the real Worker routes. Same surface the Worker uses: prepare / bind / first /
 * all / run / batch (batch is one transaction, like D1).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import type { D1Database, D1PreparedStatement } from '../../worker/env';

const MIGRATIONS = join(__dirname, '..', '..', 'migrations');

type Param = string | number | null | Uint8Array;

class Statement implements D1PreparedStatement {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    readonly params: Param[] = []
  ) {}

  bind(...values: unknown[]): D1PreparedStatement {
    // D1 binds an ArrayBuffer as a BLOB; node:sqlite wants a Uint8Array.
    return new Statement(
      this.db,
      this.sql,
      values.map((value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value)) as Param[]
    );
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return (colName ? row[colName] : { ...row }) as T;
  }

  async all<T = unknown>() {
    const rows = this.db.prepare(this.sql).all(...this.params);
    return {
      results: rows.map((row) => ({ ...row })) as T[],
      success: true,
      meta: {}
    };
  }

  async run() {
    return this.runSync();
  }

  /** One statement of a batch: rows when it reads or returns some, else the change count (like D1). */
  batchSync() {
    if (!/^\s*SELECT\b|\bRETURNING\b/i.test(this.sql)) return this.runSync();
    const rows = this.db.prepare(this.sql).all(...this.params);
    return { results: rows.map((row) => ({ ...row })), success: true, meta: {} };
  }

  runSync() {
    const result = this.db.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes: Number(result.changes) } };
  }
}

export interface TestDb extends D1Database {
  raw: DatabaseSync;
}

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql'))
    .sort();
}

/** An in-memory database with foreign keys on, migrated up to `upTo` (a file name prefix, inclusive). */
export function createDb(upTo?: string): TestDb {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  for (const name of migrationFiles()) {
    if (upTo && name > `${upTo}~`) break;
    raw.exec(readFileSync(join(MIGRATIONS, name), 'utf8'));
  }
  return {
    raw,
    prepare: (sql: string) => new Statement(raw, sql),
    async batch(statements: D1PreparedStatement[]) {
      raw.exec('BEGIN');
      try {
        const results = statements.map((statement) =>
          (statement as Statement).batchSync()
        );
        raw.exec('COMMIT');
        return results;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

export function applyMigration(db: TestDb, name: string): void {
  db.raw.exec(readFileSync(join(MIGRATIONS, name), 'utf8'));
}
