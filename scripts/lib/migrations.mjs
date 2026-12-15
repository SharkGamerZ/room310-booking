/**
 * Helpers for the deploy workflow's database step (docs/DEPLOY.md). Plain Node, no dependencies.
 *
 * The workflow applies pending D1 migrations by itself only when every statement in every pending file is
 * ADDITIVE: it creates something new or adds data, and cannot lose or rewrite what is already there. Anything
 * else (drop, delete, update, rename, table rebuild, trigger, pragma, an unknown statement) makes the workflow
 * stop before it touches the database or the live site, and ask the owner to apply the file by hand.
 * The check is deliberately strict: a false alarm costs one manual command, a missed destructive statement costs
 * real data.
 */

/** Names of the .sql files in a folder listing, in the order wrangler applies them (file name order). */
export function migrationFiles(names) {
  return names.filter((name) => /\.sql$/i.test(name)).sort();
}

/**
 * Parse the JSON that `wrangler ... --json` printed. Wrangler may add a log line before or after the JSON, so
 * the text between the first "[" and the last "]" is taken. Throws when there is none.
 */
export function parseJsonOutput(text) {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end < start) throw new Error('The wrangler output has no JSON list in it.');
  return JSON.parse(text.slice(start, end + 1));
}

/**
 * Applied migration names from `wrangler d1 execute <db> --remote --json --command "SELECT name FROM d1_migrations"`.
 * That output is a JSON array with one { results: [{ name }], success } entry per statement.
 * Throws when the shape is not what we expect: the caller must then stop and ask, never guess.
 */
export function appliedNames(json) {
  if (!Array.isArray(json) || json.length === 0) throw new Error('The migration list from D1 is not a JSON array.');
  const first = json[0];
  if (!first || first.success === false || !Array.isArray(first.results)) {
    throw new Error('D1 did not return a result list for the migrations query.');
  }
  return first.results.map((row) => {
    if (!row || typeof row.name !== 'string') throw new Error('A row of the migration list has no name.');
    return row.name;
  });
}

/**
 * Migration files in `files` that are not in `applied`, in apply order, and applied names this checkout does not
 * have (a hand-applied migration that is not merged, or a rollback to an older commit).
 */
export function diffMigrations(files, applied) {
  const have = new Set(applied);
  const known = new Set(files);
  return {
    pending: files.filter((name) => !have.has(name)),
    unknownApplied: applied.filter((name) => !known.has(name)).sort()
  };
}

/** Remove SQL comments and the content of string literals, so keywords inside them are never seen. */
export function stripSql(sql) {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const two = sql.slice(i, i + 2);
    if (two === '--') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
    } else if (two === '/*') {
      const end = sql.indexOf('*/', i + 2);
      i = end === -1 ? sql.length : end + 2;
      out += ' ';
    } else if (sql[i] === "'") {
      i += 1;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") i += 2;
        else if (sql[i] === "'") break;
        else i += 1;
      }
      i += 1;
      out += "''";
    } else {
      out += sql[i];
      i += 1;
    }
  }
  return out;
}

/** Split stripped SQL into statements. A trigger body (BEGIN ... END;) holds semicolons and stays in one piece. */
export function splitStatements(stripped) {
  const statements = [];
  let current = '';
  for (const piece of stripped.split(';')) {
    current = current === '' ? piece : `${current};${piece}`;
    const text = current.trim();
    if (text === '') {
      current = '';
      continue;
    }
    const isTrigger = /^create\s+(temp\s+|temporary\s+)?trigger\b/i.test(text);
    if (isTrigger && !/\bend\s*$/i.test(text)) continue;
    statements.push(text);
    current = '';
  }
  if (current.trim() !== '') statements.push(current.trim());
  return statements;
}

/**
 * Why a statement is not additive, or null when it is. Allowed, and nothing else:
 *   CREATE TABLE / VIRTUAL TABLE / INDEX / VIEW      new objects
 *   ALTER TABLE x ADD [COLUMN] ...                   a new column (SQLite itself rejects an unsafe one)
 *   INSERT [OR IGNORE] INTO ...                      new rows, never overwriting (no OR REPLACE, no ON CONFLICT DO UPDATE)
 */
export function statementProblem(statement) {
  const text = statement.replace(/\s+/g, ' ').trim();
  const lower = text.toLowerCase();
  const head = text.length > 60 ? `${text.slice(0, 57)}...` : text;
  if (/^create (temp |temporary )?(virtual )?table\b/.test(lower)) return null;
  if (/^create (unique )?index\b/.test(lower)) return null;
  if (/^create (temp |temporary )?view\b/.test(lower)) return null;
  if (/^alter table [^ ]+ add( column)? /.test(lower)) return null;
  if (/^insert (or ignore )?into\b/.test(lower)) {
    if (/\bon conflict\b[^;]*\bdo update\b/.test(lower)) return `"${head}" can overwrite existing rows (ON CONFLICT DO UPDATE).`;
    return null;
  }
  if (/^create (temp |temporary )?trigger\b/.test(lower)) {
    return `"${head}" adds a trigger, which can change how every later write behaves. Apply it by hand after a look.`;
  }
  return `"${head}" is not on the list of additive statements.`;
}

/** Every reason a migration file is not additive. An empty list means the workflow may apply it. */
export function nonAdditiveProblems(sql) {
  const statements = splitStatements(stripSql(sql));
  if (statements.length === 0) return ['The file has no statements.'];
  const problems = [];
  for (const statement of statements) {
    const problem = statementProblem(statement);
    if (problem) problems.push(problem);
  }
  return problems;
}
