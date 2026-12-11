#!/usr/bin/env python3
"""Order-independent geometry hash of the habbo people glbs.

golden.py --strict hashes the raw vertex streams. Blender's glTF export of the
people is not stable run to run: the same script writes the same triangles with
a different vertex and triangle order (tris, bounds, materials and atlas stay
equal). So a fresh export can never match the committed glbs byte for byte, and
the strict hash only says "same file as the committed one".

This tool answers the question the T2 refactor needs: "is it the same
geometry?". For every node it collects each triangle as three corner tuples
(position, normal, uv, colour, rounded to 4 decimals), sorts the corners inside
the triangle by rotation-invariant order, sorts all triangles, and hashes the
list together with the primitive's material name. Compare two folders:

    python3 -I scripts/characters/canon.py <folder-a> <folder-b>

or write and compare against a JSON file:

    python3 -I scripts/characters/canon.py <folder> --write out.json
    python3 -I scripts/characters/canon.py <folder> --compare out.json

Folders are glb trees as golden.py reads them (compressed or plain). Standard
library plus the one node call golden.py already makes. Exit 0 = identical.
"""

import argparse
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)

import golden  # noqa: E402  (T0's reader: glb parsing, accessor bytes)

COMPONENT = {5120: ('b', 1), 5121: ('B', 1), 5122: ('h', 2), 5123: ('H', 2),
             5125: ('I', 4), 5126: ('f', 4)}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def read_accessor(gltf, binary, index):
    accessor = gltf['accessors'][index]
    raw = golden.accessor_bytes(gltf, binary, index)
    fmt, size = COMPONENT[accessor['componentType']]
    width = WIDTH[accessor['type']]
    count = accessor['count']
    values = struct.unpack('<%d%s' % (count * width, fmt), raw[:count * width * size])
    if accessor.get('normalized'):
        scale = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}[accessor['componentType']]
        values = [v / scale for v in values]
    if accessor['componentType'] != 5126 and not accessor.get('normalized'):
        return [tuple(values[i * width:(i + 1) * width]) for i in range(count)]
    return [tuple(round(v + 0.0, 4) + 0.0 for v in values[i * width:(i + 1) * width])
            for i in range(count)]


def winding(streams, ids):
    """+1 when the triangle's winding agrees with its vertex normals, -1 when it
    opposes them, 0 for slivers (their winding is numerical noise)."""
    p = [streams['POSITION'][i] for i in ids]
    a = [p[1][k] - p[0][k] for k in range(3)]
    b = [p[2][k] - p[0][k] for k in range(3)]
    n = (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
    area = (n[0] ** 2 + n[1] ** 2 + n[2] ** 2) ** 0.5
    if area < 1e-6 or 'NORMAL' not in streams:
        return 0
    vn = [sum(streams['NORMAL'][i][k] for i in ids) for k in range(3)]
    dot = n[0] * vn[0] + n[1] * vn[1] + n[2] * vn[2]
    if abs(dot) < 1e-3 * area:
        return 0
    return 1 if dot > 0 else -1


def canon_glb(path):
    gltf, binary = golden.read_glb(path)
    out = {}

    def walk(index, parent):
        node = gltf['nodes'][index]
        here = '%s/%s' % (parent, node.get('name', '')) if parent else node.get('name', '')
        if 'mesh' in node:
            digest = hashlib.sha256()
            triangles = []
            for primitive in gltf['meshes'][node['mesh']].get('primitives', []):
                material = (gltf['materials'][primitive['material']].get('name', '')
                            if 'material' in primitive else '')
                streams = {name: read_accessor(gltf, binary, acc)
                           for name, acc in sorted(primitive['attributes'].items())}
                if 'indices' in primitive:
                    indices = [i[0] for i in read_accessor(gltf, binary, primitive['indices'])]
                else:
                    indices = list(range(len(streams['POSITION'])))
                for t in range(0, len(indices), 3):
                    ids = indices[t:t + 3]
                    corners = [repr([streams[name][vi] for name in sorted(streams)]) for vi in ids]
                    # Corner order is not stable for sliver triangles, so sort
                    # the corners and keep the winding as one sign.
                    triangles.append('%s|%d|%s' % (material, winding(streams, ids),
                                                   '|'.join(sorted(corners))))
            triangles.sort()
            for line in triangles:
                digest.update(line.encode())
            out[here] = {'tris': len(triangles), 'sha256': digest.hexdigest()}
        for child in node.get('children', []):
            walk(child, here)

    for root in gltf['scenes'][gltf.get('scene', 0)].get('nodes', []):
        walk(root, '')
    return out


def collect(folder):
    scratch = os.path.join(ROOT, 'design-shots', '.scratch', 'canon-%d' % os.getpid())
    os.makedirs(os.path.dirname(scratch), exist_ok=True)
    try:
        result = subprocess.run(
            ['node', os.path.join(ROOT, 'scripts', 'room3d', 'decompress-glb.mjs'), folder, scratch],
            cwd=ROOT, capture_output=True, text=True)
        if result.returncode != 0:
            raise RuntimeError('decompress-glb.mjs failed: %s' % result.stderr.strip())
        files = {}
        for base, _, names in sorted(os.walk(scratch)):
            for name in sorted(names):
                if name.endswith('.glb'):
                    rel = os.path.relpath(os.path.join(base, name), scratch).replace(os.sep, '/')
                    files[rel] = canon_glb(os.path.join(base, name))
        return files
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def diff(a, b):
    problems = []
    for name in sorted(set(a) | set(b)):
        if name not in a or name not in b:
            problems.append('%s: only in one side' % name)
        elif a[name] != b[name]:
            for node in sorted(set(a[name]) | set(b[name])):
                if a[name].get(node) != b[name].get(node):
                    problems.append('%s: node %s differs' % (name, node))
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('folder', help='glb folder')
    parser.add_argument('other', nargs='?', help='second glb folder to compare with')
    parser.add_argument('--write', help='write the canonical dump of FOLDER to this json file')
    parser.add_argument('--compare', help='compare FOLDER with a json file written by --write')
    args = parser.parse_args()
    folder = os.path.abspath(args.folder)
    mine = collect(folder)
    if not mine:
        print('no glbs in %s' % folder, file=sys.stderr)
        return 2
    if args.write:
        with open(args.write, 'w', encoding='utf-8') as handle:
            json.dump(mine, handle, indent=1, sort_keys=True)
        print('wrote %d glbs to %s' % (len(mine), args.write))
        return 0
    if args.compare:
        with open(args.compare, encoding='utf-8') as handle:
            other = json.load(handle)
    elif args.other:
        other = collect(os.path.abspath(args.other))
    else:
        parser.error('give a second folder, --write or --compare')
    problems = diff(other, mine)
    if problems:
        for line in problems[:60]:
            print(line)
        print('FAIL: %d difference(s)' % len(problems))
        return 1
    print('OK: %d glbs have identical geometry (order independent)' % len(mine))
    return 0


if __name__ == '__main__':
    sys.exit(main())
