#!/usr/bin/env python3
"""Golden dump of the habbo glbs: proof that a refactor changed nothing.

    python3 -I scripts/characters/golden.py              # write docs/characters/baseline/golden.json
    python3 -I scripts/characters/golden.py --compare    # recompute, diff against the committed file

For every glb below public/room3d/habbo (people, standing, props, room) it
records node names, parents and local transforms, triangle counts, world
bounds, material names and colours, and the hashes of the embedded atlas PNGs
(file bytes and decoded pixels). With --strict --compare the hash of the
decoded vertex data (positions, normals, UVs, colours, indices) is gated too.

The glbs are meshopt-compressed (scripts/room3d/compress-glb.mjs); Python cannot
decode that, so the script asks node to write plain copies into a scratch
folder (scripts/room3d/decompress-glb.mjs) and reads those. Python standard
library only, plus that one node call.

Used by the T2 refactor of scripts/room3d/habbo/export.py (the golden fields
must not move) and by every later task that touches the people export.
Exit 0 = identical (or file written), 1 = differences, 2 = usage or input error.
"""

import argparse
import hashlib
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
HABBO = os.path.join(ROOT, 'public', 'room3d', 'habbo')
# T20: the baked per-person glbs (people/, standing/) live here now; the dump keys stay people/<key>.glb.
LEGACY = os.path.join(ROOT, 'archive', 'legacy-people')
GOLDEN = os.path.join(ROOT, 'docs', 'characters', 'baseline', 'golden.json')
SCRATCH = os.path.join(ROOT, 'design-shots', '.scratch')

COMPONENT_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
TYPE_COMPONENTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

# Fields compared by default. file_bytes and file_sha256 only describe the
# compressed container and are informational; geometry is gated by --strict.
GATED = ('nodes', 'tris', 'bounds', 'materials', 'images')


def sha(data):
    return hashlib.sha256(data).hexdigest()


def rounded(values, digits=6):
    return [round(v + 0.0, digits) + 0.0 for v in values]


def read_glb(path):
    with open(path, 'rb') as handle:
        data = handle.read()
    magic, version, length = struct.unpack_from('<III', data, 0)
    if magic != 0x46546C67 or version != 2 or length != len(data):
        raise ValueError('%s is not a valid GLB 2' % path)
    offset = 12
    gltf = None
    binary = b''
    while offset < length:
        chunk_length, chunk_type = struct.unpack_from('<II', data, offset)
        chunk = data[offset + 8:offset + 8 + chunk_length]
        if chunk_type == 0x4E4F534A:
            gltf = json.loads(chunk.decode('utf-8'))
        elif chunk_type == 0x004E4942:
            binary = chunk
        offset += 8 + chunk_length
    return gltf, binary


def accessor_bytes(gltf, binary, index):
    """Raw element bytes of one accessor (tightly packed), None for sparse or empty."""
    accessor = gltf['accessors'][index]
    if 'bufferView' not in accessor:
        return b''
    view = gltf['bufferViews'][accessor['bufferView']]
    count = accessor['count']
    size = COMPONENT_SIZE[accessor['componentType']] * TYPE_COMPONENTS[accessor['type']]
    stride = view.get('byteStride', size)
    start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
    if stride == size:
        return bytes(binary[start:start + count * size])
    return b''.join(bytes(binary[start + i * stride:start + i * stride + size]) for i in range(count))


def matrix_identity():
    return [[1.0 if i == j else 0.0 for j in range(4)] for i in range(4)]


def matrix_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def node_matrix(node):
    if 'matrix' in node:
        c = node['matrix']
        return [[c[0], c[4], c[8], c[12]], [c[1], c[5], c[9], c[13]],
                [c[2], c[6], c[10], c[14]], [c[3], c[7], c[11], c[15]]]
    matrix = matrix_identity()
    if 'scale' in node:
        s = node['scale']
        matrix = matrix_mul(matrix, [[s[0], 0, 0, 0], [0, s[1], 0, 0], [0, 0, s[2], 0], [0, 0, 0, 1]])
    if 'rotation' in node:
        x, y, z, w = node['rotation']
        matrix = matrix_mul(matrix, [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0],
            [0, 0, 0, 1]])
    if 'translation' in node:
        t = node['translation']
        matrix = matrix_mul(matrix, [[1, 0, 0, t[0]], [0, 1, 0, t[1]], [0, 0, 1, t[2]], [0, 0, 0, 1]])
    return matrix


def apply(matrix, point):
    return [matrix[i][0] * point[0] + matrix[i][1] * point[1] + matrix[i][2] * point[2] + matrix[i][3]
            for i in range(3)]


def png_pixels_hash(data):
    """Hash of the decoded scanlines (filters undone) plus the header fields."""
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('embedded image is not a PNG')
    offset = 8
    header = None
    idat = []
    while offset < len(data):
        length, = struct.unpack_from('>I', data, offset)
        kind = data[offset + 4:offset + 8]
        body = data[offset + 8:offset + 8 + length]
        if kind == b'IHDR':
            header = struct.unpack('>IIBBBBB', body)
        elif kind == b'IDAT':
            idat.append(body)
        offset += 12 + length
    width, height, depth, color, _, _, interlace = header
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color]
    if depth != 8 or interlace != 0:
        return sha(data), width, height  # unusual encoding: fall back to the file hash
    raw = zlib.decompress(b''.join(idat))
    stride = width * channels
    prev = bytearray(stride)
    out = bytearray()
    for y in range(height):
        kind = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for x in range(stride):
            left = line[x - channels] if x >= channels else 0
            up = prev[x]
            up_left = prev[x - channels] if x >= channels else 0
            if kind == 1:
                line[x] = (line[x] + left) & 255
            elif kind == 2:
                line[x] = (line[x] + up) & 255
            elif kind == 3:
                line[x] = (line[x] + ((left + up) >> 1)) & 255
            elif kind == 4:
                p = left + up - up_left
                pa, pb, pc = abs(p - left), abs(p - up), abs(p - up_left)
                pred = left if pa <= pb and pa <= pc else (up if pb <= pc else up_left)
                line[x] = (line[x] + pred) & 255
        out += line
        prev = line
    prefix = struct.pack('>IIBB', width, height, depth, color)
    return sha(prefix + bytes(out)), width, height


def dump_glb(path, rel):
    gltf, binary = read_glb(path)
    nodes_out = []
    geometry = hashlib.sha256()
    total_tris = 0
    lo = [math.inf] * 3
    hi = [-math.inf] * 3
    materials = gltf.get('materials', [])

    def walk(index, parent_path, parent_matrix):
        nonlocal total_tris
        node = gltf['nodes'][index]
        name = node.get('name', '')
        here = '%s/%s' % (parent_path, name) if parent_path else name
        matrix = matrix_mul(parent_matrix, node_matrix(node))
        entry = {'path': here}
        for key in ('translation', 'rotation', 'scale', 'matrix'):
            if key in node:
                entry[key] = rounded(node[key])
        if 'mesh' in node:
            mesh = gltf['meshes'][node['mesh']]
            prims = []
            for primitive in mesh.get('primitives', []):
                position = gltf['accessors'][primitive['attributes']['POSITION']]
                tris = (gltf['accessors'][primitive['indices']]['count']
                        if 'indices' in primitive else position['count']) // 3
                total_tris += tris
                for cx in (position['min'][0], position['max'][0]):
                    for cy in (position['min'][1], position['max'][1]):
                        for cz in (position['min'][2], position['max'][2]):
                            point = apply(matrix, (cx, cy, cz))
                            for i in range(3):
                                lo[i] = min(lo[i], point[i])
                                hi[i] = max(hi[i], point[i])
                material = materials[primitive['material']].get('name', '') if 'material' in primitive else ''
                prims.append({'material': material, 'tris': tris})
                geometry.update(here.encode())
                for attribute in sorted(primitive['attributes']):
                    geometry.update(attribute.encode())
                    geometry.update(accessor_bytes(gltf, binary, primitive['attributes'][attribute]))
                if 'indices' in primitive:
                    geometry.update(accessor_bytes(gltf, binary, primitive['indices']))
            entry['primitives'] = prims
        nodes_out.append(entry)
        for child in node.get('children', []):
            walk(child, here, matrix)

    for root in gltf['scenes'][gltf.get('scene', 0)].get('nodes', []):
        walk(root, '', matrix_identity())

    mats = []
    for material in materials:
        pbr = material.get('pbrMetallicRoughness', {})
        item = {'name': material.get('name', '')}
        if 'baseColorFactor' in pbr:
            item['color'] = rounded(pbr['baseColorFactor'], 5)
        if 'baseColorTexture' in pbr:
            item['texture'] = pbr['baseColorTexture']['index']
        if material.get('alphaMode', 'OPAQUE') != 'OPAQUE':
            item['alphaMode'] = material['alphaMode']
        if material.get('doubleSided'):
            item['doubleSided'] = True
        mats.append(item)

    images = []
    for image in gltf.get('images', []):
        view = gltf['bufferViews'][image['bufferView']]
        start = view.get('byteOffset', 0)
        data = bytes(binary[start:start + view['byteLength']])
        pixels, width, height = png_pixels_hash(data)
        images.append({'name': image.get('name', ''), 'width': width, 'height': height,
                       'png_sha256': sha(data), 'pixels_sha256': pixels})

    return {
        'nodes': nodes_out,
        'tris': total_tris,
        'bounds': {'min': rounded(lo, 5), 'max': rounded(hi, 5)} if total_tris else None,
        'materials': mats,
        'images': images,
        'geometry_sha256': geometry.hexdigest(),
    }


def collect(glb_dir):
    """Dump every glb under glb_dir (compressed or plain), keyed by path below public/room3d."""
    os.makedirs(SCRATCH, exist_ok=True)
    plain = os.path.join(SCRATCH, 'golden-%d' % os.getpid())
    try:
        result = subprocess.run(
            ['node', os.path.join(ROOT, 'scripts', 'room3d', 'decompress-glb.mjs'), glb_dir, plain],
            cwd=ROOT, capture_output=True, text=True)
        if result.returncode != 0:
            raise RuntimeError('decompress-glb.mjs failed: %s' % result.stderr.strip())
        files = {}
        for folder, _, names in sorted(os.walk(plain)):
            for name in sorted(names):
                if not name.endswith('.glb'):
                    continue
                relative = os.path.relpath(os.path.join(folder, name), plain).replace(os.sep, '/')
                if relative.startswith('parts/'):
                    # the part library (T2) is gated by check_parts.py, not by the legacy dump
                    continue
                source = os.path.join(glb_dir, relative)
                entry = dump_glb(os.path.join(folder, name), relative)
                with open(source, 'rb') as handle:
                    raw = handle.read()
                entry['file_bytes'] = len(raw)
                entry['file_sha256'] = sha(raw)
                files[relative] = entry
        return files
    finally:
        shutil.rmtree(plain, ignore_errors=True)


def diff(old, new, strict):
    """Human readable list of differences in the gated fields."""
    problems = []
    for name in sorted(set(old) | set(new)):
        if name not in new:
            problems.append('%s: missing now' % name)
            continue
        if name not in old:
            problems.append('%s: new file, not in the golden dump' % name)
            continue
        fields = GATED + (('geometry_sha256',) if strict else ())
        for field in fields:
            if old[name].get(field) != new[name].get(field):
                problems.append('%s: %s changed' % (name, field))
    return problems


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--compare', action='store_true', help='compare with the committed golden.json')
    parser.add_argument('--strict', action='store_true', help='with --compare, also gate the vertex data hash')
    parser.add_argument('--glb-dir', default=HABBO, help='folder with the glbs (default public/room3d/habbo plus archive/legacy-people)')
    parser.add_argument('--out', default=GOLDEN, help='golden file to write or compare against')
    args = parser.parse_args()
    glb_dir = os.path.abspath(args.glb_dir)
    if not os.path.isdir(glb_dir):
        print('no such folder: %s' % glb_dir, file=sys.stderr)
        return 2
    files = collect(glb_dir)
    if glb_dir == os.path.abspath(HABBO) and os.path.isdir(LEGACY):
        # Same keys as before the move: people/<key>.glb, standing/<key>.glb.
        files.update(collect(LEGACY))
    if not files:
        print('no glbs found in %s' % glb_dir, file=sys.stderr)
        return 2

    if args.compare:
        with open(args.out, encoding='utf-8') as handle:
            old = json.load(handle)['files']
        problems = diff(old, files, args.strict)
        if problems:
            print('\n'.join(problems))
            print('FAIL: %d difference(s) against %s' % (len(problems), args.out))
            return 1
        print('OK: %d glbs match the golden dump%s' % (len(files), ' (vertex data included)' if args.strict else ''))
        return 0

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    document = {
        'version': 1,
        'note': 'Golden dump of public/room3d/habbo/**/*.glb before the people-export refactor. '
                'Regenerate with python3 -I scripts/characters/golden.py; check with --compare.',
        'files': files,
    }
    with open(args.out, 'w', encoding='utf-8') as handle:
        json.dump(document, handle, indent=1, sort_keys=True)
        handle.write('\n')
    print('wrote %d glbs to %s' % (len(files), args.out))
    return 0


if __name__ == '__main__':
    sys.exit(main())
