#!/usr/bin/env python3
"""Checks for the part library. Pure standard library, no Blender, runs in CI.

  python3 -I scripts/characters/check_parts.py            parts, glbs, indexes, budgets, bands, hashes
  python3 -I scripts/characters/check_parts.py --formats  lib/formats.py against src/lib/characters/types.ts
  python3 -I scripts/characters/check_parts.py --body     lib/body.py against the legacy people in
                                                          docs/characters/baseline/golden.json
  python3 -I scripts/characters/check_parts.py --all      all three
  python3 -I scripts/characters/check_parts.py --meta-dir D  only the static META rules (licence, source) of every
                                                          D/<category>/<id>.py; the tests point it at fixtures

Exit 0 when everything passes, 1 otherwise. Messages name the part and the rule.
"""

import ast
import json
import os
import re
import statistics
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'characters'))

from lib import formats as F  # noqa: E402
from lib.body import LEGACY_BODIES, body_frame, reference_frame  # noqa: E402
from lib.glbwriter import read_json_chunk  # noqa: E402
from lib.srchash import source_hash  # noqa: E402

PARTS_DIR = os.path.join(ROOT, 'parts')
OUT_DIR = os.path.join(ROOT, 'public', 'room3d', 'habbo', 'parts')
TYPES_TS = os.path.join(ROOT, 'src', 'lib', 'characters', 'types.ts')
GOLDEN = os.path.join(ROOT, 'docs', 'characters', 'baseline', 'golden.json')

# radial offset band from the reference body surface (spec 5.4), cm, plus slack for the box arms
BANDS = {'top': (0.4, 1.0), 'outer': (1.2, 2.2), 'bottom': (0.4, 1.0), 'shoes': (0.5, 1.2)}
BAND_SLACK = 0.6

PART_BYTES_HARD = 32 * 1024
MATERIAL_RE = re.compile(r'^(atlas|ch:[a-z0-9-]+(:d[12]|:l1|:s1|:v[12])?|fx:[a-z0-9-]+)$')
NODE_RE = re.compile(r'^(?:(torso|head|arm-l|arm-r|legs)(?:@([a-z]+))?'
                     r'(?:#([a-z0-9-]+=[a-z0-9-]+(?:,[a-z0-9-]+=[a-z0-9-]+)*))?|tag:[a-z0-9-]+)$')

errors = []


def fail(part, message):
    errors.append('%s: %s' % (part, message))


# ------------------------------------------------------------------ coordinates

def to_person(rig, pose, box, f):
    """A node bbox (glTF metres, node frame) as person-frame centimetres: (x0, x1, front0, front1, up0, up1),
    adding the node pivot of the pose (FORMAT.md section 2, docs/characters/PARTS-SDK.md section 3)."""
    seated = pose == 'seated'
    root = f['t0'] if seated else 0.0
    px = 0.0
    pup = 0.0
    if rig == 'head':
        pup = f['h0'] - root
    elif rig in ('arm-l', 'arm-r'):
        pup = f['shoulderZ'] - root
        px = f['armX'] if rig == 'arm-l' else -f['armX']
    elif rig == 'torso':
        pup = 0.0 if seated else f['t0']
    lo, hi = box['min'], box['max']
    # glTF +Z is the front of the person (the moustache of a part glb has z = +19 cm)
    return (lo[0] * 100 + px, hi[0] * 100 + px, lo[2] * 100, hi[2] * 100,
            lo[1] * 100 + pup, hi[1] * 100 + pup)


# ------------------------------------------------------------------ static META of the part sources

def static_meta(path):
    """The literal keys of `META = dict(...)` (or a dict literal) in a part source, read with `ast` so that no
    Blender and no part code runs. Returns None when the file has no such assignment."""
    tree = ast.parse(open(path, encoding='utf-8').read(), filename=path)
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'META' for t in node.targets):
            value = node.value
            pairs = []
            if isinstance(value, ast.Call) and isinstance(value.func, ast.Name) and value.func.id == 'dict':
                pairs = [(kw.arg, kw.value) for kw in value.keywords if kw.arg]
            elif isinstance(value, ast.Dict):
                pairs = [(k.value, v) for k, v in zip(value.keys, value.values)
                         if isinstance(k, ast.Constant) and isinstance(k.value, str)]
            meta = {}
            for key, expr in pairs:
                try:
                    meta[key] = ast.literal_eval(expr)
                except ValueError:
                    meta[key] = None  # not a literal: the rules below then reject it
            return meta
    return None


def check_static_meta(pid, meta):
    """`licence` is CC0-1.0 only; `source` is `human` or `ai-assisted` and may be absent (then `human`)."""
    if meta.get('licence') not in F.LICENCES:
        fail(pid, 'META licence %r must be one of %s' % (meta.get('licence'), F.LICENCES))
    if 'source' in meta and meta['source'] not in F.PART_SOURCES:
        fail(pid, 'META source %r must be one of %s (or absent, meaning %r)'
             % (meta['source'], F.PART_SOURCES, F.DEFAULT_SOURCE))


def check_part_sources(parts_dir):
    """Every parts/<category>/<id>.py (files starting with `_` are helpers and skipped)."""
    checked = 0
    for category in sorted(os.listdir(parts_dir)):
        folder = os.path.join(parts_dir, category)
        if not os.path.isdir(folder):
            continue
        for name in sorted(os.listdir(folder)):
            if not name.endswith('.py') or name.startswith('_'):
                continue
            pid = name[:-3]
            meta = static_meta(os.path.join(folder, name))
            if meta is None:
                fail(pid, 'no META = dict(...) at the top level of %s/%s' % (category, name))
                continue
            check_static_meta(pid, meta)
            checked += 1
    print('part sources checked: %d META blocks' % checked)


# ------------------------------------------------------------------ one part

def check_meta(pid, entry):
    if not F.ID_PATTERN.match(pid):
        fail(pid, 'bad id')
    if entry.get('category') not in F.CATEGORIES:
        fail(pid, 'unknown category %r' % entry.get('category'))
    if entry.get('licence') not in F.LICENCES:
        fail(pid, 'licence %r not in %s' % (entry.get('licence'), F.LICENCES))
    if not entry.get('author'):
        fail(pid, 'author missing')
    if not entry.get('name'):
        fail(pid, 'name missing')
    for slot in entry.get('slots', []) + entry.get('occupies', []):
        if slot not in F.SLOTS:
            fail(pid, 'unknown slot %r' % slot)
    if entry.get('seated') not in F.SEATED_MODES:
        fail(pid, 'seated mode %r' % entry.get('seated'))
    for name, channel in entry.get('channels', {}).items():
        if not re.match(r'^[a-z0-9-]+$', name):
            fail(pid, 'channel name %r' % name)
        if channel.get('family') not in F.CHANNEL_FAMILIES:
            fail(pid, 'channel %s family %r' % (name, channel.get('family')))
        if not F.HEX_PATTERN.match(channel.get('default', '')):
            fail(pid, 'channel %s default %r is not #rrggbb' % (name, channel.get('default')))
    options = entry.get('options', {})
    variants = 1
    for name, values in options.items():
        variants *= max(len(values), 1) if isinstance(values, list) else 1
    if variants > F.MAX_OPTION_VARIANTS:
        fail(pid, '%d option variants, at most %d' % (variants, F.MAX_OPTION_VARIANTS))


def check_files(pid, entry):
    """Glb files exist, node and material names are valid, node set matches the index. Returns the byte sizes."""
    sizes = {}
    seen_nodes = {}
    for kind in ('seated', 'stand'):
        rel = entry['files'].get(kind)
        if not rel:
            continue
        path = os.path.join(OUT_DIR, rel)
        if not os.path.exists(path):
            fail(pid, 'missing file %s (run build_parts.py)' % rel)
            continue
        sizes[kind] = os.path.getsize(path)
        try:
            gltf = read_json_chunk(path)
        except (ValueError, OSError, KeyError) as exc:
            fail(pid, '%s: %s' % (rel, exc))
            continue
        if 'KHR_mesh_quantization' not in gltf.get('extensionsUsed', []) and \
                'EXT_meshopt_compression' not in gltf.get('extensionsUsed', []):
            fail(pid, '%s is not meshopt compressed (run compress-glb.mjs)' % rel)
        walk = list(gltf['scenes'][0]['nodes'])
        for index in walk:
            node = gltf['nodes'][index]
            walk.extend(node.get('children', []))
            name = node['name']
            match = NODE_RE.match(name)
            if not match:
                fail(pid, '%s: node name %r' % (rel, name))
                continue
            rig, pose, _variant = match.groups()
            if rig:
                allowed = F.VALID_SUFFIXES[rig]
                if pose and pose not in allowed:
                    fail(pid, '%s: node %r has pose %r not valid for %s' % (rel, name, pose, rig))
                suffixes = F.SEATED_FILE_SUFFIXES if kind == 'seated' else F.STAND_FILE_SUFFIXES
                if pose and pose not in (suffixes if pose in suffixes else set()):
                    fail(pid, '%s: pose suffix %r belongs in the other file' % (rel, pose))
            seen_nodes[name] = kind
            for prim in gltf['meshes'][node['mesh']]['primitives'] if 'mesh' in node else []:
                material = gltf['materials'][prim['material']]['name']
                if not MATERIAL_RE.match(material):
                    fail(pid, '%s: material %r is not atlas, ch:<name> or fx:<name>' % (rel, material))
                elif material.startswith('ch:'):
                    channel = material.split(':')[1]
                    if channel not in entry.get('channels', {}):
                        fail(pid, '%s: material %r uses a channel the part does not declare' % (rel, material))
    for name in entry.get('nodes', {}):
        if name not in seen_nodes:
            fail(pid, 'index lists node %r that no file contains' % name)
    for name in seen_nodes:
        if name not in entry.get('nodes', {}):
            fail(pid, 'file node %r is missing from the index' % name)
    return sizes


def check_budget(pid, entry):
    budget = F.TRI_BUDGET.get(entry['category'], 0)
    ceiling = F.LEGACY_TRI_CEILING if entry.get('legacy') else budget
    for pose, tris in entry['tris'].items():
        if tris > ceiling:
            fail(pid, '%d %s tris, budget %d%s' % (tris, pose, ceiling, ' (legacy ceiling)' if entry.get('legacy') else ''))
        elif tris > budget and not entry.get('legacy'):
            fail(pid, '%d %s tris over budget %d' % (tris, pose, budget))


def check_source(pid, entry):
    path = os.path.join(PARTS_DIR, entry['category'], pid + '.py')
    if not os.path.exists(path):
        fail(pid, 'source %s missing' % os.path.relpath(path, ROOT))
        return
    if source_hash(path) != entry.get('source_hash'):
        fail(pid, 'source_hash differs from the source: rebuild (build_parts.py %s)' % pid)


def check_bands(pid, entry):
    """Coarse layer band and placement checks against the reference body, from the node bboxes in the index."""
    category = entry['category']
    legacy = bool(entry.get('legacy'))
    for pose in ('seated', 'stand'):
        f = reference_frame(pose == 'seated')
        for name, box in entry.get('nodes', {}).items():
            match = NODE_RE.match(name)
            if not match or not match.group(1):
                if name.startswith('tag:'):
                    box_rig = 'head'
                else:
                    continue
                rig, suffix = box_rig, None
            else:
                rig, suffix, _ = match.group(1), match.group(2), match.group(3)
            file_pose = 'seated' if (suffix in F.SEATED_FILE_SUFFIXES or suffix is None) else 'stand'
            if suffix is not None and file_pose != ('seated' if pose == 'seated' else 'stand'):
                continue
            x0, x1, y0, y1, z0, z1 = to_person(rig, pose, box, f)
            where = '%s %s' % (name, pose)
            if category in BANDS and rig == 'torso':
                lo, hi = BANDS[category]
                if not legacy and max(abs(x0), abs(x1)) < f['tw'] / 2 + lo - BAND_SLACK:
                    fail(pid, '%s: inside the body (x %.1f, needs %.1f to %.1f)' % (where, max(abs(x0), abs(x1)), f['tw'] / 2 + lo, f['tw'] / 2 + hi))
                if not legacy and max(abs(x0), abs(x1)) > f['tw'] / 2 + hi + BAND_SLACK:
                    fail(pid, '%s: x half-width %.1f cm leaves the %s band (max %.1f)' % (where, max(abs(x0), abs(x1)), category, f['tw'] / 2 + hi))
                if not legacy and max(abs(y0), abs(y1)) > f['td'] / 2 + hi + BAND_SLACK:
                    fail(pid, '%s: y half-depth %.1f cm leaves the %s band (max %.1f)' % (where, max(abs(y0), abs(y1)), category, f['td'] / 2 + hi))
            if category == 'shoes':
                floor = -f['t0'] if pose == 'seated' else 0.0
                if z0 < floor - 1.0 or z1 > floor + 20.0:
                    fail(pid, '%s: shoes z %.1f to %.1f, expected within the foot zone (%.1f to %.1f)' % (where, z0, z1, floor - 1.0, floor + 20.0))
            if category in ('hat', 'hair', 'headband') and rig == 'head':
                if z1 > f['h0'] + f['hh'] + 16 - (f['t0'] if pose == 'seated' else 0.0) + 0.0001 and not legacy:
                    fail(pid, '%s: reaches %.1f cm, more than 16 cm over the head top' % (where, z1))
            if category == 'eyewear' and rig == 'head':
                if y1 < f['hd'] / 2 - 2.0:
                    fail(pid, '%s: nowhere near the face (front %.1f cm)' % (where, y1))


# ------------------------------------------------------------------ library

def check_library():
    index_path = os.path.join(PARTS_DIR, 'index.json')
    slim_path = os.path.join(PARTS_DIR, 'index.slim.json')
    if not os.path.exists(index_path) or not os.path.exists(slim_path):
        fail('library', 'parts/index.json or parts/index.slim.json missing (run build_parts.py)')
        return None
    index = json.load(open(index_path, encoding='utf-8'))
    slim = json.load(open(slim_path, encoding='utf-8'))
    public_slim = os.path.join(OUT_DIR, 'index.slim.json')
    if not os.path.exists(public_slim) or open(public_slim, encoding='utf-8').read() != open(slim_path, encoding='utf-8').read():
        fail('library', 'public/room3d/habbo/parts/index.slim.json differs from parts/index.slim.json')
    parts = index['parts']
    if set(parts) != set(slim['parts']):
        fail('library', 'index.json and index.slim.json list different parts')

    expected_files = {'index.slim.json'}
    hair_ok_bytes = []
    all_bytes = []
    library_bytes = 0
    sources = {}
    for category in os.listdir(PARTS_DIR):
        folder = os.path.join(PARTS_DIR, category)
        if os.path.isdir(folder):
            for name in os.listdir(folder):
                if name.endswith('.py') and not name.startswith('_'):
                    sources.setdefault(name[:-3], []).append(category)
    for pid, categories in sources.items():
        if len(categories) > 1:
            fail(pid, 'id used in several categories: %s' % categories)
        if pid not in parts:
            fail(pid, 'source exists but the part is not in parts/index.json (run build_parts.py)')

    for pid, entry in sorted(parts.items()):
        check_meta(pid, entry)
        if pid not in sources:
            fail(pid, 'in the index but parts/%s/%s.py is gone' % (entry.get('category'), pid))
        sizes = check_files(pid, entry)
        for rel in entry['files'].values():
            if rel:
                expected_files.add(rel)
        check_budget(pid, entry)
        check_source(pid, entry)
        check_bands(pid, entry)
        total = sum(sizes.values())
        library_bytes += total
        if entry.get('bytes') != total:
            fail(pid, 'index says %s bytes, files are %d' % (entry.get('bytes'), total))
        # legacy hair keeps the hand-built triangles (curls-short is 1576), so it gets no byte cap like it gets
        # the legacy triangle ceiling; the library and roster pack caps still apply
        if entry['category'] == 'hair' and not entry.get('legacy') and sizes.get('seated', 0) > F.HAIR_PART_BYTES:
            fail(pid, 'hair glb is %d bytes, at most %d' % (sizes['seated'], F.HAIR_PART_BYTES))
        if total > PART_BYTES_HARD * 2 and not entry.get('legacy'):
            fail(pid, '%d bytes in all, at most %d' % (total, PART_BYTES_HARD * 2))
        # legacy wraps of today's people are exempt from size caps (see above), so they stay out of the median
        if not entry.get('legacy'):
            all_bytes.append(sizes.get('seated', 0))
        if entry['category'] != 'hair':
            hair_ok_bytes.append(sizes.get('seated', 0))

    if len(parts) >= 12 and statistics.median(all_bytes) > F.MEDIAN_PART_BYTES:
        fail('library', 'median part is %d bytes, at most %d' % (statistics.median(all_bytes), F.MEDIAN_PART_BYTES))
    if library_bytes > F.LIBRARY_BYTES:
        fail('library', 'library is %d bytes, at most %d' % (library_bytes, F.LIBRARY_BYTES))

    # stale files: anything in the output folder that no part owns (pack files are written by pack.mjs)
    for dirpath, _dirs, files in os.walk(OUT_DIR):
        for name in files:
            rel = os.path.relpath(os.path.join(dirpath, name), OUT_DIR)
            if name.endswith('.glb') and rel not in expected_files and not rel.startswith('pack'):
                fail('library', 'stale file %s (no part builds it)' % rel)
    print('%d parts, %d bytes, median seated glb %s bytes' % (
        len(parts), library_bytes, int(statistics.median(all_bytes)) if all_bytes else 0))
    return index


# ------------------------------------------------------------------ --formats

def ts_list(source, name):
    match = re.search(r'export const %s = \[(.*?)\]\s*as const' % name, source, re.S)
    if not match:
        fail('formats', 'cannot find %s in types.ts' % name)
        return None
    return re.findall(r"'([^']+)'", match.group(1))


def check_formats():
    source = open(TYPES_TS, encoding='utf-8').read()
    pairs = [('SLOTS', F.SLOTS), ('CATEGORIES', F.CATEGORIES), ('CHANNEL_FAMILIES', F.CHANNEL_FAMILIES),
             ('SEATED_MODES', F.SEATED_MODES), ('LICENCES', F.LICENCES), ('PART_SOURCES', F.PART_SOURCES), ('RIG_NODES', F.RIG_NODES),
             ('POSES', F.POSES), ('PATTERN_IDS', F.PATTERN_IDS)]
    for name, python in pairs:
        ts = ts_list(source, name)
        if ts is not None and ts != python:
            fail('formats', '%s differs: types.ts %s, formats.py %s' % (name, ts, python))
    print('formats checked against types.ts')


# ------------------------------------------------------------------ --body

def check_body():
    golden = json.load(open(GOLDEN, encoding='utf-8'))['files']
    near = lambda a, b: abs(a - b) < 2e-4  # noqa: E731
    checked = 0
    for slug, (height, build, legs, head) in LEGACY_BODIES.items():
        for folder, seated in (('people', True), ('standing', False)):
            entry = golden.get('%s/%s.glb' % (folder, slug))
            if not entry:
                continue
            f = body_frame(seated=seated, height=height, build=build, legs=legs, head=head)
            root = f['t0'] if seated else 0.0
            nodes = {n['path'].split('/', 1)[1]: n for n in entry['nodes'] if '/' in n['path']}
            expected = {'head': (0.0, (f['h0'] - root) / 100.0), 'arm-l': (f['armX'] / 100.0, (f['shoulderZ'] - root) / 100.0),
                        'arm-r': (-f['armX'] / 100.0, (f['shoulderZ'] - root) / 100.0)}
            for name, (x, y) in expected.items():
                node = nodes.get(name)
                if not node or not node.get('translation'):
                    fail('body', '%s/%s: node %s has no translation' % (folder, slug, name))
                    continue
                tx, ty, tz = node['translation']
                if not (near(tx, x) and near(ty, y) and near(tz, 0.0)):
                    fail('body', '%s/%s %s: glb pivot (%.4f, %.4f), body_frame (%.4f, %.4f)' % (folder, slug, name, tx, ty, x, y))
            checked += 1
    print('body frames match the pivots of %d legacy glbs' % checked)


def main():
    args = sys.argv[1:]
    if '--meta-dir' in args:
        check_part_sources(args[args.index('--meta-dir') + 1])
        if errors:
            print('\n'.join(errors))
            print('FAILED: %d problem(s)' % len(errors))
            return 1
        print('check_parts OK')
        return 0
    run_all = '--all' in args
    selected = [a for a in args if a != '--all']
    if not selected or run_all:
        check_part_sources(PARTS_DIR)
        check_library()
    if '--formats' in selected or run_all:
        check_formats()
    if '--body' in selected or run_all:
        check_body()
    if errors:
        print('\n'.join(errors))
        print('FAILED: %d problem(s)' % len(errors))
        return 1
    print('check_parts OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
