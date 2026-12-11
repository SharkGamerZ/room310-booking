"""Deterministic glb writer for the part build (pure Python, no Blender).

Blender's own glTF exporter is not stable run to run: the same script writes the same triangles
with a different vertex and triangle order (see scripts/characters/canon.py). Parts are therefore
written here from the corner data of the Part meshes: corners are rounded, triangles are rotated
to start at their smallest corner and sorted, vertices are numbered by first use. The same input
always gives the same bytes, so a second build is byte-identical.

Input node: {'name': str, 'prims': [(material_name, [tri, ...]), ...], 'children': [node, ...]}
with tri = three corners and corner = (px, py, pz, nx, ny, nz, u, v) in glTF metres and Y up
(u and v are None for primitives without texture coordinates). Materials map a name to an sRGB hex.
"""

import json
import math
import struct

from .colour import hex_to_linear

POS_DIGITS = 7
NRM_DIGITS = 6
UV_DIGITS = 6


def quantize(value, digits):
    """Round to `digits` decimals, ties pushed up by a hair.

    The builders add decimal literals, so many coordinates sit exactly on a rounding tie (20.268545
    cm) and floating point noise of 1e-14 flips them between runs. Nudging by 0.001 of the last
    digit moves every tie to a stable side; no value that is not a tie is near enough to flip.
    """
    scale = 10 ** digits
    return math.floor(value * scale + 0.501) / scale + 0.0


def _round_corner(corner):
    px, py, pz, nx, ny, nz, u, v = corner
    return (quantize(px, POS_DIGITS), quantize(py, POS_DIGITS), quantize(pz, POS_DIGITS),
            quantize(nx, NRM_DIGITS), quantize(ny, NRM_DIGITS), quantize(nz, NRM_DIGITS),
            None if u is None else quantize(u, UV_DIGITS),
            None if v is None else quantize(v, UV_DIGITS))


def _sort_key(corner):
    # None never compares with a float; primitives are uniform, so map it to 0
    return tuple(0.0 if value is None else value for value in corner)


def canonical_primitive(tris):
    """Rounded corners -> (vertices, indices) in an order that does not depend on input order."""
    canon = []
    for tri in tris:
        corners = [_round_corner(c) for c in tri]
        if len({corner[0:3] for corner in corners}) < 3:
            # a collapsed triangle (a bevel clamped to zero, a cut through a vertex): no area, and
            # meshopt's index codec cannot round-trip a triangle with a repeated corner
            continue
        keys = [_sort_key(c) for c in corners]
        low = keys.index(min(keys))
        corners = corners[low:] + corners[:low]
        canon.append(corners)
    canon.sort(key=lambda t: [_sort_key(c) for c in t])
    index = {}
    vertices = []
    indices = []
    for tri in canon:
        for corner in tri:
            key = _sort_key(corner)
            if key not in index:
                index[key] = len(vertices)
                vertices.append(corner)
            indices.append(index[key])
    return vertices, indices


def _pad4(data):
    return data + b'\x00' * ((4 - len(data) % 4) % 4)


def build_glb(nodes, materials, generator='room310 part build'):
    """Return (glb bytes, stats). stats: {node name: {'tris': int, 'min': [...], 'max': [...]}}."""
    gltf = {'asset': {'version': '2.0', 'generator': generator}, 'scene': 0, 'scenes': [{'nodes': []}],
            'nodes': [], 'meshes': [], 'materials': [], 'accessors': [], 'bufferViews': [],
            'buffers': []}
    binary = bytearray()
    material_index = {}
    stats = {}

    def material_for(name):
        if name not in material_index:
            if name not in materials:
                raise KeyError('material %r has no colour' % name)
            r, g, b = hex_to_linear(materials[name])
            material_index[name] = len(gltf['materials'])
            gltf['materials'].append({
                'name': name,
                'pbrMetallicRoughness': {'baseColorFactor': [round(r, 6), round(g, 6), round(b, 6), 1.0],
                                         'metallicFactor': 0.0, 'roughnessFactor': 1.0}})
        return material_index[name]

    def add_view(data, target):
        offset = len(binary)
        binary.extend(_pad4(data))
        gltf['bufferViews'].append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(data),
                                    'target': target})
        return len(gltf['bufferViews']) - 1

    def add_accessor(view, component, count, kind, low=None, high=None):
        accessor = {'bufferView': view, 'componentType': component, 'count': count, 'type': kind}
        if low is not None:
            accessor['min'] = low
            accessor['max'] = high
        gltf['accessors'].append(accessor)
        return len(gltf['accessors']) - 1

    def emit(node):
        entry = {'name': node['name']}
        index = len(gltf['nodes'])
        gltf['nodes'].append(entry)
        primitives = []
        total = 0
        low = [float('inf')] * 3
        high = [float('-inf')] * 3
        for material, tris in node.get('prims', []):
            if not tris:
                continue
            vertices, indices = canonical_primitive(tris)
            total += len(indices) // 3
            positions = b''.join(struct.pack('<3f', *v[0:3]) for v in vertices)
            normals = b''.join(struct.pack('<3f', *v[3:6]) for v in vertices)
            pmin = [min(v[k] for v in vertices) for k in range(3)]
            pmax = [max(v[k] for v in vertices) for k in range(3)]
            for k in range(3):
                low[k] = min(low[k], pmin[k])
                high[k] = max(high[k], pmax[k])
            attributes = {'POSITION': add_accessor(add_view(positions, 34962), 5126, len(vertices),
                                                   'VEC3', pmin, pmax),
                          'NORMAL': add_accessor(add_view(normals, 34962), 5126, len(vertices), 'VEC3')}
            if vertices[0][6] is not None:
                uvs = b''.join(struct.pack('<2f', v[6], v[7]) for v in vertices)
                attributes['TEXCOORD_0'] = add_accessor(add_view(uvs, 34962), 5126, len(vertices),
                                                        'VEC2')
            wide = len(vertices) > 65535
            packed = struct.pack('<%d%s' % (len(indices), 'I' if wide else 'H'), *indices)
            primitives.append({'attributes': attributes,
                               'indices': add_accessor(add_view(packed, 34963), 5125 if wide else 5123,
                                                       len(indices), 'SCALAR'),
                               'material': material_for(material), 'mode': 4})
        if primitives:
            gltf['meshes'].append({'name': node['name'], 'primitives': primitives})
            entry['mesh'] = len(gltf['meshes']) - 1
            stats[node['name']] = {'tris': total, 'min': [round(v, 6) for v in low],
                                   'max': [round(v, 6) for v in high]}
        children = [emit(child) for child in node.get('children', [])]
        children = [c for c in children if c is not None]
        if children:
            entry['children'] = children
        if not primitives and not children:
            gltf['nodes'].pop()
            return None
        return index

    for node in nodes:
        top = emit(node)
        if top is not None:
            gltf['scenes'][0]['nodes'].append(top)
    gltf['buffers'].append({'byteLength': len(binary)})
    if not gltf['meshes']:
        del gltf['meshes']
    payload = _pad4_json(json.dumps(gltf, separators=(',', ':')).encode('utf-8'))
    blob = _pad4(bytes(binary))
    total = 12 + 8 + len(payload) + 8 + len(blob)
    out = struct.pack('<III', 0x46546C67, 2, total)
    out += struct.pack('<II', len(payload), 0x4E4F534A) + payload
    out += struct.pack('<II', len(blob), 0x004E4942) + blob
    return out, stats


def _pad4_json(data):
    return data + b' ' * ((4 - len(data) % 4) % 4)


def read_json_chunk(path):
    """The JSON chunk of a glb (compressed or plain); stdlib readers use it for checks."""
    with open(path, 'rb') as handle:
        data = handle.read()
    magic, version, length = struct.unpack_from('<III', data, 0)
    if magic != 0x46546C67 or version != 2:
        raise ValueError('%s is not a glb 2' % path)
    chunk_length, chunk_type = struct.unpack_from('<II', data, 12)
    if chunk_type != 0x4E4F534A:
        raise ValueError('%s: first chunk is not JSON' % path)
    return json.loads(data[20:20 + chunk_length].decode('utf-8'))
