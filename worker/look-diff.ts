/**
 * A short, readable diff of two character looks for the history log: which parts changed, not the whole JSON.
 *
 *   wear.head: cap > beanie        a worn part was swapped
 *   +wear.neck: scarf              a part was put on
 *   -wear.top                      a part was taken off
 *   face.eyes: round > wide        a setting changed
 *   wear.top.colors.main: #aa3322 > #223344
 *   tattoos: 2 > 3 items           lists are compared by length and content
 *
 * At most MAX_LINES lines of at most MAX_LINE characters, then "+N more". Pure: no worker bindings.
 */

export const LOOK_DIFF_MAX_LINES = 12;
const MAX_LINE = 70;
const MAX_DEPTH = 4;
/** Fields that say nothing about the look itself. */
const SKIP = new Set(['$schema', 'version', 'github', 'consent']);

type Json = unknown;

function isObject(value: Json): value is Record<string, Json> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function show(value: Json): string {
  if (value === undefined || value === null) return 'none';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `${value.length} items`;
  return '{...}';
}

function clip(line: string): string {
  return line.length <= MAX_LINE ? line : `${line.slice(0, MAX_LINE - 1)}…`;
}

/** Missing, null, an empty list and an empty object all mean "nothing there". */
function nothing(value: Json): boolean {
  return (
    value === undefined ||
    value === null ||
    (Array.isArray(value) && value.length === 0) ||
    (isObject(value) && Object.keys(value).length === 0)
  );
}

function walk(before: Json, after: Json, path: string, depth: number, out: string[]): void {
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  if (nothing(before) && nothing(after)) return;

  const wornNow = isObject(after) && typeof after.id === 'string';
  const wornBefore = isObject(before) && typeof before.id === 'string';
  if (path.startsWith('wear.') && path.split('.').length === 2) {
    // One worn slot: put on, taken off, or the part (and its colours) changed.
    if (!wornBefore && wornNow) return void out.push(`+${path}: ${(after as { id: string }).id}`);
    if (wornBefore && !wornNow) return void out.push(`-${path}`);
    if (wornBefore && wornNow && (before as { id: string }).id !== (after as { id: string }).id) {
      return void out.push(`${path}: ${(before as { id: string }).id} > ${(after as { id: string }).id}`);
    }
  }

  if (depth >= MAX_DEPTH || !(isObject(before) || isObject(after))) {
    if (Array.isArray(before) || Array.isArray(after)) {
      const was = Array.isArray(before) ? before.length : 0;
      const now = Array.isArray(after) ? after.length : 0;
      out.push(`${path}: ${was === now ? `${now} items, edited` : `${was} > ${now} items`}`);
    } else {
      out.push(`${path}: ${show(before)} > ${show(after)}`);
    }
    return;
  }

  const left = isObject(before) ? before : {};
  const right = isObject(after) ? after : {};
  for (const key of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
    if (depth === 0 && SKIP.has(key)) continue;
    walk(left[key], right[key], path === '' ? key : `${path}.${key}`, depth + 1, out);
  }
}

/** Short diff lines between the stored look (JSON text or an object, null when there was none) and the new one. */
export function lookDiff(before: string | Json | null, after: Json): string[] {
  let old: Json = null;
  if (typeof before === 'string') {
    try {
      old = JSON.parse(before) as Json;
    } catch {
      old = null;
    }
  } else {
    old = before;
  }
  if (old === null || old === undefined) return ['first saved look'];
  const lines: string[] = [];
  walk(old, after ?? {}, '', 0, lines);
  const clipped = lines.map(clip);
  if (clipped.length <= LOOK_DIFF_MAX_LINES) return clipped;
  const rest = clipped.length - (LOOK_DIFF_MAX_LINES - 1);
  return [...clipped.slice(0, LOOK_DIFF_MAX_LINES - 1), `+${rest} more`];
}
