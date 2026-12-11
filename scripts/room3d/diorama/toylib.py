"""Shared helpers for the diorama ("toy") exporter, run inside Blender.

The diorama theme is derived from the habbo glbs (public/room3d/habbo/), which
are rebuilt from the office photos: same layout, same furniture, same props,
same people. This module holds what both the room and the people share:

  - reading the habbo glb (material name -> linear base colour),
  - importing it into Blender with welded vertices,
  - rounding (bmesh bevel), subdividing long edges so vertex baking has
    resolution, triangulating,
  - the colour grade that turns the muted pixel-art palette into clean,
    saturated toy colours,
  - a small glb writer (positions, optional normals, COLOR_0, per-material
    primitives, node hierarchy).

Blender frame: x east, y = -z of three.js, z up. glTF: (x, z, -y).
"""

import colorsys
import json
import math
import os
import struct

import bmesh
import bpy
from mathutils import Matrix, Vector


# ---------------------------------------------------------------- colour
def srgb_to_lin(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def lin_to_srgb(v):
    v = max(0.0, min(1.0, v))
    return v * 12.92 if v <= 0.0031308 else 1.055 * (v ** (1 / 2.4)) - 0.055


def grade(rgb, sat=1.22, val=1.04, lift=0.0):
    """Linear rgb -> graded linear rgb: a chroma lift for the toy palette."""
    r, g, b = (lin_to_srgb(c) for c in rgb[:3])
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    # Saturate mid-chroma colours more than near-greys, so cream walls and
    # desks stay clean white-ish while reds, greens and blues pop.
    s = min(1.0, s * (1.0 + (sat - 1.0) * min(1.0, 0.3 + s * 2.5)))
    v = min(1.0, v * val + lift)
    r, g, b = colorsys.hsv_to_rgb(h, s, v)
    return (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b))


# ---------------------------------------------------------------- glb in
def read_glb_json(path):
    with open(path, 'rb') as handle:
        data = handle.read()
    length = struct.unpack('<I', data[12:16])[0]
    return json.loads(data[20:20 + length])


def material_colours(path):
    """name -> (linear rgb tuple, emissive?) from the habbo glb."""
    gltf = read_glb_json(path)
    out = {}
    for mat in gltf.get('materials', []):
        pbr = mat.get('pbrMetallicRoughness', {})
        base = pbr.get('baseColorFactor', [1, 1, 1, 1])
        out[mat['name']] = tuple(base[:3])
    return out


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for item in list(coll):
            coll.remove(item)


def import_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [ob for ob in bpy.data.objects if ob not in before]


def weld(obj, dist=1e-5):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(obj.data)
    bm.free()


def drop_faces(obj, material_names):
    """Delete every face whose material name is in `material_names`."""
    names = set(material_names)
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    kill = []
    for face in bm.faces:
        idx = face.material_index
        if 0 <= idx < len(mesh.materials) and mesh.materials[idx] \
                and mesh.materials[idx].name in names:
            kill.append(face)
    if kill:
        bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(mesh)
    bm.free()


def planar_quads(obj, angle=math.radians(1.0)):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.join_triangles(bm, faces=bm.faces, angle_face_threshold=angle,
                             angle_shape_threshold=math.radians(40.0))
    bm.to_mesh(obj.data)
    bm.free()


def bevel(obj, width, segments=2, angle=math.radians(32.0)):
    """Round every sharp edge of the object (toy plastic corners)."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.edges.ensure_lookup_table()
    edges = []
    for edge in bm.edges:
        if len(edge.link_faces) != 2:
            continue
        if edge.calc_face_angle(0.0) >= angle:
            edges.append(edge)
    if edges:
        try:
            bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type='OFFSET',
                            segments=segments, profile=0.5, affect='EDGES',
                            clamp_overlap=True, loop_slide=True, harden_normals=False)
        except Exception as error:  # a degenerate part keeps its sharp corners
            print('bevel skipped for', obj.name, error)
    bm.to_mesh(obj.data)
    bm.free()


def subdivide_long(obj, max_len, rounds=4):
    """Split every edge longer than max_len, so vertex baking has resolution."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for _ in range(rounds):
        long_edges = [e for e in bm.edges if e.calc_length() > max_len]
        if not long_edges:
            break
        bmesh.ops.subdivide_edges(bm, edges=long_edges, cuts=1,
                                  use_grid_fill=True, use_single_edge=False)
    bm.to_mesh(obj.data)
    bm.free()


def triangulate(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()


def smooth_by_angle(obj, angle=math.radians(38.0), soft_prefixes=(), soft_angle=math.radians(85.0)):
    """Smooth shading with sharp creases above `angle`; faces whose material
    name starts with one of `soft_prefixes` (hair, beards) use the wider
    `soft_angle`, so clumps of low-poly bumps read as soft blobs."""
    mesh = obj.data
    names = [m.name if m else '' for m in mesh.materials]
    bm = bmesh.new()
    bm.from_mesh(mesh)
    for edge in bm.edges:
        if len(edge.link_faces) != 2:
            continue
        limit = angle
        if soft_prefixes:
            soft = True
            for face in edge.link_faces:
                nm = names[face.material_index] if face.material_index < len(names) else ''
                if not any(nm.startswith(pre) or pre in nm for pre in soft_prefixes):
                    soft = False
            if soft:
                limit = soft_angle
        edge.smooth = edge.calc_face_angle(0.0) <= limit
    for face in bm.faces:
        face.smooth = True
    bm.to_mesh(mesh)
    bm.free()


# ---------------------------------------------------------------- glb out
class Prim(object):
    def __init__(self, material):
        self.material = material
        self.pos = []
        self.nrm = []
        self.col = []
        self.idx = []
        self.index = {}


class Node(object):
    def __init__(self, name, parent=None, translation=None, rotation=None, scale=None):
        self.name = name
        self.parent = parent
        self.translation = translation
        self.rotation = rotation
        self.scale = scale
        self.prims = []
        self.children = []


def prim_add(prim, p, n, c, with_normals):
    key = (round(p[0], 5), round(p[1], 5), round(p[2], 5),
           round(n[0], 2) if with_normals else 0, round(n[1], 2) if with_normals else 0,
           round(n[2], 2) if with_normals else 0,
           int(c[0] * 1023), int(c[1] * 1023), int(c[2] * 1023), int(c[3] * 255))
    got = prim.index.get(key)
    if got is None:
        got = len(prim.pos)
        prim.index[key] = got
        prim.pos.append(p)
        prim.nrm.append(n)
        prim.col.append(c)
    prim.idx.append(got)


def _pad(blob, fill=b'\x00'):
    while len(blob) % 4:
        blob += fill
    return blob


def write_glb(path, nodes, materials, with_normals=False, extras=None):
    """materials: name -> dict(color=(r,g,b,a), emissive=(r,g,b)|None,
    alpha=bool, double=bool). Vertex colours are written as COLOR_0."""
    binary = bytearray()
    views = []
    accessors = []

    def add_view(blob, target=None):
        start = len(binary)
        binary.extend(blob)
        while len(binary) % 4:
            binary.append(0)
        view = {'buffer': 0, 'byteOffset': start, 'byteLength': len(blob)}
        if target:
            view['target'] = target
        views.append(view)
        return len(views) - 1

    def add_acc(view, ctype, count, atype, mn=None, mx=None, normalized=False):
        acc = {'bufferView': view, 'componentType': ctype, 'count': count, 'type': atype}
        if mn is not None:
            acc['min'] = mn
            acc['max'] = mx
        if normalized:
            acc['normalized'] = True
        accessors.append(acc)
        return len(accessors) - 1

    mat_index = {}
    gltf_materials = []
    for name, spec in materials.items():
        mat_index[name] = len(gltf_materials)
        base = list(spec.get('color', (1, 1, 1, 1)))
        entry = {
            'name': name,
            'pbrMetallicRoughness': {
                'baseColorFactor': [float(v) for v in base],
                'metallicFactor': 0.0,
                'roughnessFactor': float(spec.get('roughness', 0.7)),
            },
        }
        if spec.get('emissive'):
            entry['emissiveFactor'] = [float(v) for v in spec['emissive']]
        if spec.get('alpha'):
            entry['alphaMode'] = 'BLEND'
        if spec.get('double'):
            entry['doubleSided'] = True
        gltf_materials.append(entry)

    order = []

    def walk(node):
        order.append(node)
        for child in node.children:
            walk(child)

    roots = [n for n in nodes if n.parent is None]
    for root in roots:
        walk(root)
    node_id = {id(n): i for i, n in enumerate(order)}

    gltf_nodes = []
    gltf_meshes = []
    for node in order:
        entry = {'name': node.name}
        if node.translation is not None:
            entry['translation'] = [float(v) for v in node.translation]
        if node.rotation is not None:
            entry['rotation'] = [float(v) for v in node.rotation]
        if node.scale is not None:
            entry['scale'] = [float(v) for v in node.scale]
        prims = [p for p in node.prims if p.idx]
        if prims:
            gl_prims = []
            for prim in prims:
                n = len(prim.pos)
                pos = b''.join(struct.pack('<3f', *p) for p in prim.pos)
                xs = [p[0] for p in prim.pos]
                ys = [p[1] for p in prim.pos]
                zs = [p[2] for p in prim.pos]
                pv = add_view(pos, 34962)
                attrs = {'POSITION': add_acc(
                    pv, 5126, n, 'VEC3', [min(xs), min(ys), min(zs)], [max(xs), max(ys), max(zs)])}
                if with_normals:
                    nrm = b''.join(struct.pack('<3f', *v) for v in prim.nrm)
                    attrs['NORMAL'] = add_acc(add_view(nrm, 34962), 5126, n, 'VEC3')
                # float32 colours, like the Blender-exported people: the runtime
                # draws them faster than normalised uint16 on software GL, and
                # compress-glb.mjs keeps them lossless.
                col = b''.join(struct.pack('<4f', *[float(v) for v in c]) for c in prim.col)
                attrs['COLOR_0'] = add_acc(add_view(col, 34962), 5126, n, 'VEC4')
                # Triangles that collapsed to a line or point draw nothing and
                # break the meshopt index round trip: drop them here.
                tris = [prim.idx[i:i + 3] for i in range(0, len(prim.idx), 3)]
                tris = [t for t in tris if len(set(t)) == 3]
                flat = [i for t in tris for i in t]
                use32 = n > 65535
                idx = b''.join(struct.pack('<I' if use32 else '<H', i) for i in flat)
                iv = add_view(idx, 34963)
                ia = add_acc(iv, 5125 if use32 else 5123, len(flat), 'SCALAR')
                gl_prims.append({'attributes': attrs, 'indices': ia,
                                 'material': mat_index[prim.material], 'mode': 4})
            gltf_meshes.append({'name': node.name, 'primitives': gl_prims})
            entry['mesh'] = len(gltf_meshes) - 1
        if node.children:
            entry['children'] = [node_id[id(c)] for c in node.children]
        gltf_nodes.append(entry)

    gltf = {
        'asset': {'version': '2.0', 'generator': 'room310 diorama toy exporter'},
        'scene': 0,
        'scenes': [{'nodes': [node_id[id(r)] for r in roots]}],
        'nodes': gltf_nodes,
        'meshes': gltf_meshes,
        'materials': gltf_materials,
        'accessors': accessors,
        'bufferViews': views,
        'buffers': [{'byteLength': len(binary)}],
    }
    if extras:
        gltf['extras'] = extras
    text = _pad(json.dumps(gltf, separators=(',', ':')).encode('utf-8'), b' ')
    blob = bytes(binary)
    out = bytearray()
    out += struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(text) + 8 + len(blob))
    out += struct.pack('<II', len(text), 0x4E4F534A) + text
    out += struct.pack('<II', len(blob), 0x004E4942) + blob
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as handle:
        handle.write(bytes(out))
    return len(out)


def to_gltf_vec(v):
    """Blender (x, y, z) -> glTF (x, z, -y)."""
    return (v.x, v.z, -v.y)


def tri_total(nodes):
    return sum(len(p.idx) // 3 for n in nodes for p in n.prims)
