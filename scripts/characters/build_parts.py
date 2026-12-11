#!/usr/bin/env python3
"""Build the part library: parts/<category>/<id>.py -> public/room3d/habbo/parts/<category>/<id>.glb.

Run from the project root, one Blender at a time (the repo's lock):

  flock scan/.blender.lock nice -n 19 blender -b --threads 2 --factory-startup \
      --python scripts/characters/build_parts.py -- [part-id ...]

With no ids every part is built. For each part this runs `build(ctx, **options)` once per option
combination and pose on the reference body (lib/sdk.py), writes `<id>.glb` (seated and shared nodes)
and `<id>.stand.glb` (standing, mug and point nodes) with the node and material names of
docs/characters/FORMAT.md section 3, compresses them with scripts/room3d/compress-glb.mjs, and
writes parts/index.json (full), parts/index.slim.json (what the worker, validator and editor read)
and a copy of the slim index under public/room3d/habbo/parts/. Then run
`node scripts/characters/pack.mjs` for the roster pack, and `python3 -I scripts/characters/check_parts.py`.

Output does not depend on Blender's exporter: lib/glbwriter.py writes the files from the Part meshes
in a canonical order, so a second build is byte-identical.
After the run, grep the log for "Traceback|SyntaxError": Blender exits 0 on script errors.
"""

import importlib.util
import itertools
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'characters'))

from lib import formats as F  # noqa: E402
from lib.colour import HEX_RE, derive_tone, hex_to_rgb  # noqa: E402
from lib.glbwriter import build_glb  # noqa: E402
from lib.srchash import source_hash  # noqa: E402

PARTS_DIR = os.path.join(ROOT, 'parts')
OUT_DIR = os.path.join(ROOT, 'public', 'room3d', 'habbo', 'parts')
SLIM_PATH = os.path.join(PARTS_DIR, 'index.slim.json')
FULL_PATH = os.path.join(PARTS_DIR, 'index.json')
ALIASES_PATH = os.path.join(PARTS_DIR, 'aliases.json')

DEFAULT_POSES = ['seated', 'stand']


class BuildError(Exception):
    pass


def discover():
    found = {}
    for category in sorted(os.listdir(PARTS_DIR)):
        folder = os.path.join(PARTS_DIR, category)
        if not os.path.isdir(folder):
            continue
        for name in sorted(os.listdir(folder)):
            if name.endswith('.py') and not name.startswith('_'):
                path = os.path.join(folder, name)
                part_id = name[:-3]
                if part_id in found:
                    raise BuildError('part id %r is used twice (%s and %s): ids are unique '
                                     'library-wide' % (part_id, found[part_id][1], path))
                found[part_id] = (category, path)
    return found


def load_module(part_id, path):
    spec = importlib.util.spec_from_file_location('part_' + part_id.replace('-', '_'), path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def normalize_meta(raw, category, part_id, path):
    errors = []
    meta = dict(raw)
    if meta.get('id') != part_id:
        errors.append('META id %r must equal the file name %r' % (meta.get('id'), part_id))
    if not F.ID_PATTERN.match(part_id):
        errors.append('id %r does not match %s' % (part_id, F.ID_PATTERN.pattern))
    if meta.get('category') != category:
        errors.append('META category %r must equal the folder %r' % (meta.get('category'), category))
    if category not in F.CATEGORIES:
        errors.append('unknown category %r' % category)
    for key in ('name', 'author'):
        if not isinstance(meta.get(key), str) or not meta[key].strip():
            errors.append('META %s is required' % key)
    if meta.get('licence') not in F.LICENCES:
        errors.append('licence %r is not one of %s' % (meta.get('licence'), F.LICENCES))
    if meta.get('source', F.DEFAULT_SOURCE) not in F.PART_SOURCES:
        errors.append('source %r is not one of %s' % (meta.get('source'), F.PART_SOURCES))
    meta['tags'] = sorted(set(meta.get('tags', [])))
    meta['legacy'] = bool(meta.get('legacy', False))
    meta['deprecated'] = bool(meta.get('deprecated', False))
    meta['slot'] = list(meta.get('slot', F.CATEGORY_DEFAULT_SLOTS.get(category, [])))
    meta['occupies'] = list(meta.get('occupies', []))
    for slot in meta['slot'] + meta['occupies']:
        if slot not in F.SLOTS:
            errors.append('unknown slot %r' % slot)
    meta['layer'] = int(meta.get('layer', 0))
    meta['hides'] = list(meta.get('hides', []))
    meta['conflicts'] = list(meta.get('conflicts', []))
    meta['patterns'] = list(meta.get('patterns', []))
    for pattern in meta['patterns']:
        if pattern not in F.PATTERN_IDS:
            errors.append('unknown pattern %r' % pattern)
    meta['seated'] = meta.get('seated', 'show')
    if meta['seated'] not in F.SEATED_MODES:
        errors.append('seated must be one of %s' % F.SEATED_MODES)
    meta['poses'] = list(meta.get('poses', DEFAULT_POSES))
    for pose in meta['poses']:
        if pose not in F.POSES:
            errors.append('unknown pose %r' % pose)
    channels = {}
    for name, spec in dict(meta.get('channels', {})).items():
        if spec.get('family') not in F.CHANNEL_FAMILIES:
            errors.append('channel %s: family must be one of %s' % (name, F.CHANNEL_FAMILIES))
        if not HEX_RE.match(str(spec.get('default', ''))):
            errors.append('channel %s: default must be lowercase #rrggbb' % name)
        channels[name] = {'label': spec.get('label', name), 'default': spec.get('default'),
                          'family': spec.get('family')}
    meta['channels'] = channels
    options = {name: list(values) for name, values in dict(meta.get('options', {})).items()}
    variants = 1
    for values in options.values():
        variants *= max(1, len(values))
    if variants > F.MAX_OPTION_VARIANTS:
        errors.append('%d option variants, at most %d are allowed' % (variants, F.MAX_OPTION_VARIANTS))
    meta['options'] = options
    if errors:
        raise BuildError('%s: %s' % (os.path.relpath(path, ROOT), '; '.join(errors)))
    return meta


def option_variants(options):
    names = list(options)
    if not names:
        return [{}]
    return [dict(zip(names, values)) for values in itertools.product(*[options[n] for n in names])]


def variant_suffix(variant):
    if not variant:
        return ''
    return '#' + ','.join('%s=%s' % (k, v) for k, v in variant.items())


def container_name(node, pose, variant, shared):
    from lib.formats import POSE_NODES
    suffix = ''
    if not shared:
        suffix = '@' + POSE_NODES[pose][node]
    return node + suffix + variant_suffix(variant)


def material_colour(group, meta, fx_colours):
    if group == 'atlas':
        return '#ffffff'
    if group.startswith('fx:'):
        return fx_colours[group]
    if group.startswith('ch:'):
        bits = group.split(':')
        colour = meta['channels'][bits[1]]['default']
        if len(bits) == 3 and bits[2] == 's1':
            # shadow tone: the colour mixed 12 % into #2e211c (`shadowTone` in palettes.ts)
            return '#' + ''.join('%02x' % int(round(min(255, max(0, c * 255 + (t - c * 255) * 0.12)))) for c, t in
                                 zip(hex_to_rgb(colour), (0x2e, 0x21, 0x1c)))
        if len(bits) == 3 and bits[2] in ('v1', 'v2'):
            # veil tone: the part's `main` colour mixed into the skin (`veilTone` in palettes.ts); the glb keeps
            # the colour for the reference skin, the assembler recolours it per wearer
            share = {'v1': 0.4, 'v2': 0.62}[bits[2]]
            main = meta['channels']['main']['default']
            return '#' + ''.join('%02x' % int(round(min(255, max(0, s + (c * 255 - s) * share)))) for c, s in
                                 zip(hex_to_rgb(main), (0xe8, 0xb5, 0x92)))
        return derive_tone(colour, bits[2]) if len(bits) == 3 else colour
    raise BuildError('material group %r: parts may only use ch:<channel>, fx:<name> and atlas '
                     '(wrap legacy palette names in ctx.channel or ctx.fx)' % group)


def run_part(module, meta, variant, pose):
    from lib.sdk import PartContext
    ctx = PartContext(meta, pose, variant)
    module.build(ctx, **variant)
    return ctx


def nodes_of(ctx, variant, pose, include):
    """Writer nodes for one build: {container name: {'prims': [...], 'children': [...]}} plus materials."""
    containers = {}
    fx = dict(ctx.fx_colours)
    groups = set()
    for (node, tag), part in sorted(ctx._parts.items(), key=lambda kv: (kv[0][0], kv[0][1] or '')):
        if not include(node):
            continue
        shared = node in ('torso', 'head')
        name = container_name(node, pose, variant, shared)
        entry = containers.setdefault(name, {'name': name, 'prims': [], 'children': []})
        prims = [(g, t) for g, t in part.gltf_triangles(uv_groups=('atlas',)) if t]
        groups.update(g for g, _ in prims)
        if tag is None:
            entry['prims'] = prims
        else:
            entry['children'].append({'name': 'tag:%s' % tag, 'prims': prims, 'children': []})
    return containers, fx, groups


def summarize(node):
    """Per material: triangle count, bounds and coordinate sums of a container (and its tag children)."""
    out = {}
    def walk(n, prefix):
        for material, tris in n['prims']:
            key = prefix + material
            count = out.setdefault(key, {'tris': 0, 'sum': [0.0, 0.0, 0.0], 'min': [9e9] * 3, 'max': [-9e9] * 3})
            count['tris'] += len(tris)
            for tri in tris:
                for corner in tri:
                    for k in range(3):
                        count['sum'][k] += corner[k]
                        count['min'][k] = min(count['min'][k], corner[k])
                        count['max'][k] = max(count['max'][k], corner[k])
        for child in n['children']:
            walk(child, prefix + child['name'] + '/')
    walk(node, '')
    return out


def corner_points(node):
    """Every corner position of a container (and its tag children), glTF metres."""
    points = []
    def walk(n):
        for _material, tris in n['prims']:
            for tri in tris:
                for corner in tri:
                    points.append((corner[0], corner[1], corner[2]))
        for child in n['children']:
            walk(child)
    walk(node)
    return points


def same_points(a, b, tol=5e-6):
    """Every point of `a` has a point of `b` within `tol` and the other way round. Unlike a sum of
    coordinates it does not change when Blender flips the diagonal of a rectangle: the absolute
    heights differ between poses, so float32 noise decides ties of the triangulation."""
    def grid(points):
        cells = {}
        for p in points:
            cells.setdefault(tuple(int(round(v / tol)) for v in p), []).append(p)
        return cells
    def covered(src, cells):
        for p in src:
            base = tuple(int(round(v / tol)) for v in p)
            found = False
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for dz in (-1, 0, 1):
                        for q in cells.get((base[0] + dx, base[1] + dy, base[2] + dz), ()):
                            if abs(p[0] - q[0]) <= tol and abs(p[1] - q[1]) <= tol and abs(p[2] - q[2]) <= tol:
                                found = True
                                break
                        if found:
                            break
                    if found:
                        break
                if found:
                    break
            if not found:
                return False
        return True
    return covered(a, grid(b)) and covered(b, grid(a))


def same_geometry(a, b):
    """True when two builds of a shared node agree. Blender stores coordinates as float32 and the
    absolute heights differ between poses, so values agree to about 2e-7 m, not bit for bit."""
    if a.keys() != b.keys():
        return False
    for key in a:
        x, y = a[key], b[key]
        if x['tris'] != y['tris']:
            return False
        for k in range(3):
            if abs(x['min'][k] - y['min'][k]) > 5e-6 or abs(x['max'][k] - y['max'][k]) > 5e-6:
                return False
    return True


def build_part(part_id, category, path, existing):
    module = load_module(part_id, path)
    if not hasattr(module, 'META') or not hasattr(module, 'build'):
        raise BuildError('%s needs META and build(ctx, **options)' % path)
    meta = normalize_meta(module.META, category, part_id, path)
    seated_nodes, stand_nodes = [], []
    materials = {}
    tri_seated = tri_stand = 0
    node_info = {}
    for variant in option_variants(meta['options']):
        shared_digest = {}
        shared_stats = {}
        seated_tris = stand_tris = 0
        for pose in meta['poses']:
            ctx = run_part(module, meta, variant, pose)
            if pose == 'seated':
                include = lambda node: True  # noqa: E731
            elif pose == 'stand':
                include = lambda node: True  # noqa: E731
            else:
                # mug: both arms (the legacy short-sleeve mug pose rebuilds the left arm as the swept
                # tube too); point: the right arm only
                include = lambda node: node == 'arm-r' or (pose == 'mug' and node == 'arm-l')  # noqa: E731
            containers, fx, groups = nodes_of(ctx, variant, pose, include)
            for group in sorted(groups):
                materials[group] = material_colour(group, meta, fx)
            for name, node in containers.items():
                base = name.split('@')[0].split('#')[0]
                shared = base in ('torso', 'head')
                if shared and pose != 'seated':
                    # torso and head live in <id>.glb; the standing build must give the same geometry
                    previous = shared_digest.get(name, ({}, []))
                    if not (same_geometry(summarize(node), previous[0])
                            and same_points(corner_points(node), previous[1])):
                        raise BuildError('%s: %s differs between seated and %s; torso and head '
                                         'geometry must not depend on the pose (build it through '
                                         'ctx.M_torso and ctx.M_head)' % (part_id, name, pose))
                    continue
                if shared:
                    shared_digest[name] = (summarize(node), corner_points(node))
                (seated_nodes if pose == 'seated' else stand_nodes).append(node)
        # per-variant triangle counts
        seated_glb, seated_stats = build_glb([n for n in seated_nodes if variant_of(n['name']) == variant], materials)
        stand_glb, stand_stats = build_glb([n for n in stand_nodes if variant_of(n['name']) == variant], materials)
        # torso, head and their `tag:` sub-meshes are shared by every pose
        shared_tris = sum(s['tris'] for n, s in seated_stats.items()
                          if n.startswith('tag:') or n.split('@')[0].split('#')[0] in ('torso', 'head'))
        for n, s in seated_stats.items():
            node_info[n] = {'tris': s['tris'], 'min': s['min'], 'max': s['max']}
        for n, s in stand_stats.items():
            node_info[n] = {'tris': s['tris'], 'min': s['min'], 'max': s['max']}
        seated_tris = sum(s['tris'] for s in seated_stats.values())
        stand_only = sum(s['tris'] for n, s in stand_stats.items()
                         if not n.split('#')[0].endswith(('@mug', '@point')))
        stand_tris = shared_tris + stand_only
        tri_seated = max(tri_seated, seated_tris)
        # a standing person wears the shared nodes too, so they count even without a .stand.glb
        tri_stand = max(tri_stand, stand_tris)
    glb_seated, _ = build_glb(seated_nodes, materials)
    files = {}
    base_path = os.path.join(OUT_DIR, category, part_id)
    os.makedirs(os.path.dirname(base_path), exist_ok=True)
    with open(base_path + '.glb', 'wb') as handle:
        handle.write(glb_seated)
    files['seated'] = '%s/%s.glb' % (category, part_id)
    files['stand'] = None
    stand_path = base_path + '.stand.glb'
    if stand_nodes:
        glb_stand, _ = build_glb(stand_nodes, materials)
        with open(stand_path, 'wb') as handle:
            handle.write(glb_stand)
        files['stand'] = '%s/%s.stand.glb' % (category, part_id)
    # A stale <id>.stand.glb from an older build is left alone; check_parts.py reports it.
    entry = {
        'id': part_id, 'name': meta['name'], 'category': category, 'tags': meta['tags'],
        'author': meta['author'], 'licence': meta['licence'], 'legacy': meta['legacy'],
        'slots': meta['slot'], 'occupies': meta['occupies'], 'layer': meta['layer'],
        'hides': meta['hides'], 'conflicts': meta['conflicts'], 'channels': meta['channels'],
        'options': meta['options'], 'patterns': meta['patterns'], 'seated': meta['seated'],
        'deprecated': meta['deprecated'], 'poses': meta['poses'], 'files': files,
        'nodes': dict(sorted(node_info.items())), 'materials': dict(sorted(materials.items())),
        'tris': {'seated': tri_seated, 'stand': tri_stand},
        'source_hash': source_hash(path), 'bytes': 0,
    }
    return entry


def variant_of(name):
    if '#' not in name:
        return {}
    return dict(item.split('=', 1) for item in name.split('#', 1)[1].split(','))


def slim_part(entry):
    slim = {'id': entry['id'], 'name': entry['name'], 'category': entry['category'],
            'slots': entry['slots'], 'channels': {n: {'default': c['default'], 'family': c['family'],
                                                      'label': c['label']}
                                                  for n, c in entry['channels'].items()},
            'tris': entry['tris']}
    for key in ('occupies', 'tags', 'hides', 'conflicts', 'options', 'patterns'):
        if entry[key]:
            slim[key] = entry[key]
    if entry['seated'] != 'show':
        slim['seated'] = entry['seated']
    if entry['deprecated']:
        slim['deprecated'] = True
    return slim


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as handle:
        json.dump(data, handle, indent=2, ensure_ascii=False)
        handle.write('\n')


def compress():
    script = os.path.join(ROOT, 'scripts', 'room3d', 'compress-glb.mjs')
    result = subprocess.run(['node', script, OUT_DIR], cwd=ROOT, capture_output=True, text=True)
    sys.stdout.write(result.stdout[-600:])
    if result.returncode != 0:
        raise BuildError('compress-glb.mjs failed: %s' % result.stderr.strip())


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    found = discover()
    wanted = args or sorted(found)
    for part_id in wanted:
        if part_id not in found:
            raise BuildError('no part %r under parts/' % part_id)
    existing = {}
    if os.path.exists(FULL_PATH):
        with open(FULL_PATH, encoding='utf-8') as handle:
            existing = json.load(handle).get('parts', {})
    parts = {pid: e for pid, e in existing.items() if pid in found}
    for part_id in wanted:
        category, path = found[part_id]
        entry = build_part(part_id, category, path, existing)
        parts[part_id] = entry
        print('%-28s %5d seated, %5d standing tris' % (category + '/' + part_id,
                                                       entry['tris']['seated'], entry['tris']['stand']))
    compress()
    for entry in parts.values():
        total = 0
        for kind in ('seated', 'stand'):
            rel = entry['files'][kind]
            if rel:
                total += os.path.getsize(os.path.join(OUT_DIR, rel))
        entry['bytes'] = total
    ordered = {pid: parts[pid] for pid in sorted(parts)}
    base = ordered.get('standard') if ordered.get('standard', {}).get('category') == 'head' else None
    slim = {'version': 1,
            'baseTris': {'seated': base['tris']['seated'] if base else 0,
                         'stand': base['tris']['stand'] if base else 0},
            'parts': {pid: slim_part(e) for pid, e in ordered.items()}}
    if os.path.exists(ALIASES_PATH):
        with open(ALIASES_PATH, encoding='utf-8') as handle:
            aliases = json.load(handle)
        if aliases:
            slim['aliases'] = aliases
    write_json(FULL_PATH, {'version': 1, 'parts': ordered})
    write_json(SLIM_PATH, slim)
    write_json(os.path.join(OUT_DIR, 'index.slim.json'), slim)
    print('wrote %d parts' % len(ordered))


if __name__ == '__main__':
    try:
        main()
    except BuildError as error:
        print('Traceback (build error): %s' % error)
        raise
