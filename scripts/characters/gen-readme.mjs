// Writes characters/README.md from characters/schema/character-1.schema.json.
//   node scripts/characters/gen-readme.mjs          write the file
//   node scripts/characters/gen-readme.mjs --check  exit 1 when the file is out of date
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const schemaPath = join(root, 'characters', 'schema', 'character-1.schema.json');
const readmePath = join(root, 'characters', 'README.md');

function resolveRef(schema, node) {
  if (node.$ref) {
    const target = node.$ref.replace('#/definitions/', '');
    return { ...schema.definitions[target], ...node, $ref: undefined };
  }
  return node;
}

let currentSchema = null;
function refTarget(ref) {
  return currentSchema.definitions[ref.replace('#/definitions/', '')];
}

function typeOf(node) {
  if (node.enum) return node.enum.map((value) => `\`${value}\``).join(' \\| ');
  if (node.const !== undefined) return `\`${node.const}\``;
  if (node.type === 'array') {
    const inner = node.items ? typeOf(node.items.$ref ? { ...node.items, ...refTarget(node.items.$ref) } : node.items) : 'any';
    return `list of ${inner}${node.maxItems ? ` (max ${node.maxItems})` : ''}`;
  }
  if (node.type === 'number' && node.minimum !== undefined) return `number ${node.minimum} to ${node.maximum}`;
  if (node.pattern === '^#[0-9a-f]{6}$') return 'colour `#rrggbb`';
  if (node.pattern?.startsWith('^[a-z0-9]')) return 'id (lowercase, digits, hyphens)';
  return node.type ?? 'object';
}

function rows(schema, node, path, required, out) {
  const resolved = resolveRef(schema, node);
  out.push({
    path,
    type: typeOf(resolved),
    required: required ? 'yes' : 'no',
    text: (node.description ?? resolved.description ?? '').replace(/\|/g, '\\|')
  });
  if (resolved.type === 'array' && resolved.items) {
    const item = resolveRef(schema, resolved.items);
    if (item.type === 'object' && item.properties) {
      rows2(schema, item, `${path}[]`, out);
    }
  }
  if (resolved.type === 'object' && resolved.properties) {
    if (path === 'wear') {
      // One row per slot, then the item fields once for every slot.
      for (const [slot, child] of Object.entries(resolved.properties)) {
        out.push({ path: `wear.${slot}`, type: 'worn item', required: ['top', 'bottom'].includes(slot) ? 'see rules' : 'no', text: child.description });
      }
      const item = resolveRef(schema, Object.values(resolved.properties)[0]);
      rows2(schema, item, 'wear.<slot>', out);
    } else {
      rows2(schema, resolved, path, out);
    }
  }
}

function rows2(schema, node, path, out) {
  const need = new Set(node.required ?? []);
  for (const [key, child] of Object.entries(node.properties)) {
    rows(schema, child, path ? `${path}.${key}` : key, need.has(key), out);
  }
}

export function renderReadme(schema) {
  currentSchema = schema;
  const out = [];
  rows2(schema, schema, '', out);
  const table = [
    '| Field | Type or allowed values | Required | Meaning |',
    '|---|---|---|---|',
    ...out.map((row) => `| \`${row.path}\` | ${row.type} | ${row.required} | ${row.text} |`)
  ].join('\n');
  return `# Characters

One JSON file per person: \`characters/<set>/<slug>.json\`. The file picks parts and colours; the app assembles the
3D person from them. Start from [_template.json](_template.json), or see
[CONTRIBUTING-characters.md](../CONTRIBUTING-characters.md) once it exists.

This page is generated from [schema/character-1.schema.json](schema/character-1.schema.json) by
\`node scripts/characters/gen-readme.mjs\`. Do not edit it by hand.

## Rules

- JSON, 2-space indent, keys in the order below. Start the file with
  \`"$schema": "../schema/character-1.schema.json"\` so your editor autocompletes and underlines mistakes. The template sits
  one folder higher, so it says \`./schema/...\`: change it to \`../schema/...\` when you copy it into a set folder.
- Strict: an unknown key is an error. Colours are lowercase \`#rrggbb\`. Ids are lowercase letters, digits and hyphens.
- One item per slot, so conflicts cannot be written. A one-piece (a dress) fills more than one slot.
- \`top\` and \`bottom\` are required, directly or through a one-piece. Empty \`shoes\` means bare feet.
- Part ids, colour channel names and option values are checked against the part index, not by the schema. The
  validator tells you which ids exist.
- Hard caps: 4096 bytes, at most 24 worn items (tattoos included), 3600 triangles (the shipped roster stays at or
  below 2900).
- Only \`id\` is required inside a worn item. Missing colour channels use the part defaults.

## Field reference

${table}
`;
}

const schema = JSON.parse(readFileSync(schemaPath, 'utf8'));
const text = renderReadme(schema);
if (process.argv.includes('--check')) {
  const current = (() => {
    try {
      return readFileSync(readmePath, 'utf8');
    } catch {
      return '';
    }
  })();
  if (current !== text) {
    console.error('characters/README.md is out of date: run node scripts/characters/gen-readme.mjs');
    process.exit(1);
  }
  console.log('characters/README.md is up to date');
} else {
  writeFileSync(readmePath, text);
  console.log(`wrote ${readmePath}`);
}
