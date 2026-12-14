export function migrationFiles(names: string[]): string[];
export function parseJsonOutput(text: string): unknown;
export function appliedNames(json: unknown): string[];
export function diffMigrations(
  files: string[],
  applied: string[]
): { pending: string[]; unknownApplied: string[] };
export function stripSql(sql: string): string;
export function splitStatements(stripped: string): string[];
export function statementProblem(statement: string): string | null;
export function nonAdditiveProblems(sql: string): string[];
