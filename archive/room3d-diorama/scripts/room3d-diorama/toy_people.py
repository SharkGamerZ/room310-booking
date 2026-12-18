#!/usr/bin/env python3
"""Diorama people: chibi toys built from the habbo people glbs.

Run from the project root (Blender 5):

  flock scan/.blender.lock nice -n 19 blender -b --threads 2 --factory-startup \
      --python scripts/room3d/diorama/toy_people.py > people.log 2>&1

Environment:
  TOY_OUT   output folder (default public/room3d/diorama)
  TOY_ONLY  comma separated person keys (default: all twelve)

Reads  archive/legacy-people/people/<key>.glb  (current looks: hair, beards,
       glasses, clothes, prints, all modelled or textured by the habbo exporter)
Writes <TOY_OUT>/people/<key>.glb

What changes against the habbo people:
  - the painted pixel face is replaced by modelled chibi features: big glossy
    eyes with two highlights, brows in the hair colour, a small nose, a
    smile and a touch of blush, placed on the skin (or the beard) surface,
  - the head grows to HEAD_SCALE x around the neck (toy proportions) and the
    limbs and torso are rounded with a bevel,
  - colours go through a gentle saturating grade (textures stay as painted),
  - per-corner ambient occlusion is baked into COLOR_0; the runtime lights the
    people with a toon ramp and a rim light (src/lib/room3d/materials.ts).

The node contract is the habbo one: person-<key> root with torso, head
(child glasses), arm-l, arm-r and legs, origin on the seat cushion under the
hips, facing +Z in glTF.
"""

import math
import os
import sys
import time

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import toylib as T  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
# TOY_SRC: a plain (decompressed) copy of archive/legacy-people (T20: the baked habbo people moved
# there), see decompress-glb.mjs
SRC_DIR = os.path.join(os.environ.get('TOY_SRC') or os.path.join(ROOT, 'archive', 'legacy-people'), 'people')
OUT_DIR = os.environ.get('TOY_OUT') or os.path.join(ROOT, 'public', 'room3d', 'diorama')
KEYS = ['lorenzo', 'matteo', 'chiara', 'francesco', 'vladimiro', 'elia', 'marco', 'andrea',
        'taha', 'desensi', 'pontarelli', 'saverio', 'guest']
ONLY = [k for k in os.environ.get('TOY_ONLY', '').split(',') if k]
if ONLY:
    KEYS = ONLY

HEAD_SCALE = float(os.environ.get('TOY_HEAD', '1.35'))
BODY_BEVEL = 0.011
V = Vector

# Face geometry in the head's local frame (Blender: -Y is the front). The skin
# box front is at y = FACE_Y; the glasses lenses span z 0.19 .. 0.29.
FACE_Y = -0.192
EYE_X = 0.098
EYE_Z = 0.236
EYE_RX, EYE_RY, EYE_RZ = 0.031, 0.022, 0.040
BROW_Z = 0.305
NOSE_Z = 0.172
MOUTH_Z = 0.118


def principled(mat):
    if not mat.use_nodes or mat.node_tree is None:
        return None
    for node in mat.node_tree.nodes:
        if node.type == 'BSDF_PRINCIPLED':
            return node
    return None


def new_material(name, rgb, rough=0.55):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    node = principled(mat)
    node.inputs['Base Color'].default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    node.inputs['Roughness'].default_value = rough
    node.inputs['Metallic'].default_value = 0.0
    return mat


def hexlin(text):
    text = text.lstrip('#')
    return tuple(T.srgb_to_lin(int(text[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


def regrade(mat):
    """Saturating grade for untextured base colours; textures stay as painted."""
    node = principled(mat)
    if node is None:
        return
    socket = node.inputs['Base Color']
    if socket.is_linked:
        return
    base = socket.default_value
    name = mat.name
    if name.startswith('habbo-skin'):
        rgb = T.grade(base[:3], sat=1.10, val=1.03)
    elif name.startswith('hair') or '-b-' in name:
        rgb = T.grade(base[:3], sat=1.12, val=1.0)
    else:
        rgb = T.grade(base[:3], sat=1.22, val=1.04)
    socket.default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    node.inputs['Roughness'].default_value = 0.75
    node.inputs['Metallic'].default_value = 0.0
    if 'Specular IOR Level' in node.inputs:
        node.inputs['Specular IOR Level'].default_value = 0.2


def mesh_object(name, bm, mat, parent, loc=(0, 0, 0)):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    ob.parent = parent
    ob.location = loc
    for poly in me.polygons:
        poly.use_smooth = True
    return ob


def ellipsoid(centre, radii, rings=7, segs=12, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    for v in bm.verts:
        v.co = V((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2]))
    if rot is not None:
        bmesh.ops.rotate(bm, verts=bm.verts, cent=V((0, 0, 0)), matrix=rot)
    bmesh.ops.translate(bm, verts=bm.verts, vec=V(centre))
    return bm


def tube(points, radius, sides=6, taper=0.0):
    """Closed tube along a polyline (x, y, z in head space)."""
    bm = bmesh.new()
    rings = []
    count = len(points)
    for i, p in enumerate(points):
        a = points[max(0, i - 1)]
        b = points[min(count - 1, i + 1)]
        tangent = (V(b) - V(a)).normalized()
        side = tangent.cross(V((0, -1, 0)))
        if side.length < 1e-4:
            side = V((1, 0, 0))
        side.normalize()
        up = side.cross(tangent).normalized()
        k = 1.0 - taper * abs(2.0 * i / max(1, count - 1) - 1.0)
        ring = []
        for s in range(sides):
            ang = 2 * math.pi * s / sides
            ring.append(bm.verts.new(V(p) + (side * math.cos(ang) + up * math.sin(ang)) * radius * k))
        rings.append(ring)
    for i in range(count - 1):
        for s in range(sides):
            bm.faces.new((rings[i][s], rings[i][(s + 1) % sides],
                          rings[i + 1][(s + 1) % sides], rings[i + 1][s]))
    for ring in (rings[0], rings[-1]):
        bm.faces.new(ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def head_surface(head_ob, x, z, beard=False):
    """Front-most y of the head skin (and the beard when asked) at (x, z)."""
    me = head_ob.data
    names = [m.name if m else '' for m in me.materials]
    # build a BVH from skin (+ beard) triangles
    me.calc_loop_triangles()
    verts = [v.co.copy() for v in me.vertices]
    tris = []
    for tri in me.loop_triangles:
        nm = names[tri.material_index] if tri.material_index < len(names) else ''
        if nm.startswith('habbo-skin') or (beard and '-b-' in nm):
            tris.append(tuple(tri.vertices))
    if not tris:
        return FACE_Y
    bvh = BVHTree.FromPolygons(verts, tris, all_triangles=True)
    hit = bvh.ray_cast(V((x, -0.6, z)), V((0, 1, 0)), 1.0)
    if hit[0] is None:
        return FACE_Y
    return hit[0].y


def hair_colour(head_ob):
    for mat in head_ob.data.materials:
        if mat and mat.name.startswith('hair') and not mat.name.endswith(('-d', '-r')):
            node = principled(mat)
            if node:
                c = node.inputs['Base Color'].default_value
                return (c[0] * 0.85, c[1] * 0.85, c[2] * 0.85)
    return hexlin('#2a1d17')


def skin_material(head_ob):
    for mat in head_ob.data.materials:
        if mat and mat.name.startswith('habbo-skin') and 'cheek' not in mat.name \
                and 'shine' not in mat.name:
            return mat
    return head_ob.data.materials[0]


def swap_face_decal(head_ob, key):
    """Point the painted face decal polygons at the skin material instead."""
    me = head_ob.data
    skin_idx = None
    for i, m in enumerate(me.materials):
        if m and m.name.startswith('habbo-skin') and 'cheek' not in m.name \
                and 'shine' not in m.name:
            skin_idx = i
            break
    if skin_idx is None:
        skin_idx = 0
    for i, m in enumerate(me.materials):
        if m and m.name == 'detail-' + key:
            for poly in me.polygons:
                if poly.material_index == i:
                    poly.material_index = skin_idx


def add_face(head_ob, key, look):
    glasses = any(c.name == 'glasses' for c in head_ob.children)
    skin = skin_material(head_ob)
    skin_rgb = principled(skin).inputs['Base Color'].default_value
    brow_rgb = hair_colour(head_ob)
    eye = new_material('toy-eye', hexlin('#1c120f'), 0.25)
    iris = new_material('toy-eye-iris', hexlin('#6b4630'), 0.3)
    shine = new_material('toy-eye-shine', (1.0, 1.0, 1.0), 0.2)
    brow = new_material('toy-brow', brow_rgb, 0.7)
    nose = new_material('toy-nose', T.grade((skin_rgb[0] * 0.82, skin_rgb[1] * 0.70, skin_rgb[2] * 0.66),
                                            sat=1.0, val=1.0), 0.7)
    mouth = new_material('toy-mouth', hexlin('#a4443d'), 0.5)
    blush = new_material('toy-blush', hexlin('#f2988a'), 0.8)

    big = 1.0 if glasses else 1.12
    for side in (-1, 1):
        x = side * EYE_X
        y = head_surface(head_ob, x, EYE_Z) - 0.004
        rx, ry, rz = EYE_RX * big, EYE_RY, EYE_RZ * big
        mesh_object('eye%d' % side, ellipsoid((x, y, EYE_Z), (rx, ry, rz)), eye, head_ob)
        mesh_object('iris%d' % side,
                    ellipsoid((x, y - 0.004, EYE_Z - rz * 0.28), (rx * 0.80, ry * 0.8, rz * 0.62)),
                    iris, head_ob)
        mesh_object('shine%d' % side,
                    ellipsoid((x - side * rx * 0.28, y - 0.011, EYE_Z + rz * 0.38),
                              (rx * 0.30, 0.006, rz * 0.26), rings=4, segs=7), shine, head_ob)
        mesh_object('shine2-%d' % side,
                    ellipsoid((x + side * rx * 0.35, y - 0.010, EYE_Z - rz * 0.40),
                              (rx * 0.14, 0.005, rz * 0.13), rings=4, segs=6), shine, head_ob)
        # brow: a short rounded bar, tilted up towards the middle
        bx = side * (EYE_X + 0.004)
        by = head_surface(head_ob, bx, BROW_Z) - 0.012
        tilt = side * math.radians(-7)
        half = 0.036 if not look.get('browthin') else 0.030
        rad = 0.0085 if not look.get('browthin') else 0.0055
        pts = [(bx - half * math.cos(tilt), by, BROW_Z - half * math.sin(tilt)),
               (bx, by - 0.003, BROW_Z),
               (bx + half * math.cos(tilt), by, BROW_Z + half * math.sin(tilt))]
        mesh_object('brow%d' % side, tube(pts, rad, 5, taper=0.5), brow, head_ob)
        # blush
        cx = side * 0.165
        cy = head_surface(head_ob, cx, 0.148) - 0.001
        mesh_object('blush%d' % side, ellipsoid((cx, cy, 0.148), (0.034, 0.006, 0.020), rings=4, segs=8), blush, head_ob)

    ny = head_surface(head_ob, 0.0, NOSE_Z, beard=False) - 0.010
    mesh_object('nose', ellipsoid((0, ny, NOSE_Z), (0.017, 0.015, 0.014), rings=5, segs=8), nose, head_ob)
    my = head_surface(head_ob, 0.0, MOUTH_Z, beard=True) - 0.004
    pts = []
    for i in range(7):
        t = i / 6.0
        x = (t - 0.5) * 0.095
        pts.append((x, my - 0.006 * (1 - abs(2 * t - 1)) * 0.0, MOUTH_Z + 0.022 * (2 * t - 1) ** 2 - 0.006))
    mesh_object('mouth', tube(pts, 0.0065, 5, taper=0.6), mouth, head_ob)


FACE_PREFIXES = ('eye', 'iris', 'shine', 'brow', 'mouth', 'nose', 'blush')


def join_face(head_ob):
    """Merge the modelled face parts into the head mesh (one node, a draw call
    per material instead of one per part)."""
    parts = [c for c in head_ob.children if c.name.startswith(FACE_PREFIXES)]
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        part.select_set(True)
    head_ob.select_set(True)
    bpy.context.view_layer.objects.active = head_ob
    bpy.ops.object.join()


def soft_head_normals(head_ob, centre=(0.0, 0.0, 0.26), blend=0.7):
    """Shade the head, hair and beards as one puffy mass: vertex-averaged
    normals everywhere, and hair/beard vertices pulled towards the radial
    direction from the head centre. The silhouette keeps its curls; the light
    stops showing every bump facet."""
    me = head_ob.data
    names = [m.name if m else '' for m in me.materials]
    me.calc_loop_triangles()
    corner = [n.vector.copy() for n in me.corner_normals]
    acc = [V((0, 0, 0)) for _ in me.vertices]
    for li, loop in enumerate(me.loops):
        acc[loop.vertex_index] += corner[li]
    soft_vert = set()
    for poly in me.polygons:
        nm = names[poly.material_index] if poly.material_index < len(names) else ''
        if nm.startswith('hair') or '-b-' in nm or nm.startswith('habbo-t-fade'):
            for vi in poly.vertices:
                soft_vert.add(vi)
    c = V(centre)
    normals = []
    for li, loop in enumerate(me.loops):
        vi = loop.vertex_index
        n = acc[vi].normalized() if acc[vi].length > 1e-8 else corner[li]
        if vi in soft_vert:
            radial = (me.vertices[vi].co - c)
            if radial.length > 1e-6:
                n = (n * (1.0 - blend) + radial.normalized() * blend).normalized()
        normals.append(n)
    me.normals_split_custom_set(normals)


def prepare(key):
    T.clear_scene()
    path = os.path.join(SRC_DIR, key + '.glb')
    objs = T.import_glb(path)
    by = {ob.name: ob for ob in objs}
    for mat in list(bpy.data.materials):
        regrade(mat)
    for image in bpy.data.images:
        # the painted atlas stays; linear filtering for the toy look is a
        # runtime texture setting
        pass
    return by


def round_body(ob):
    T.weld(ob)
    T.planar_quads(ob)
    T.bevel(ob, BODY_BEVEL, segments=1, angle=math.radians(35))
    T.triangulate(ob)
    T.smooth_by_angle(ob, math.radians(52))


def bake_ao(objs, ground=None):
    """Per-corner AO into 'Col'. `ground` is a z height of a virtual floor (a
    desk top for props) that occludes like real geometry."""
    verts, polys = [], []
    for ob in objs:
        me = ob.data
        me.calc_loop_triangles()
        mw = ob.matrix_world
        base = len(verts)
        verts.extend((mw @ v.co) for v in me.vertices)
        for tri in me.loop_triangles:
            a, b, c = tri.vertices
            polys.append((base + a, base + b, base + c))
    if ground is not None:
        base = len(verts)
        r = 3.0
        verts.extend([V((-r, -r, ground)), V((r, -r, ground)), V((r, r, ground)), V((-r, r, ground))])
        polys.extend([(base, base + 1, base + 2), (base, base + 2, base + 3)])
    bvh = BVHTree.FromPolygons(verts, polys, all_triangles=True)
    import random
    rnd = random.Random(7)
    dirs = []
    for _ in range(20):
        u, w = rnd.random(), rnd.random()
        r = math.sqrt(u)
        a = 2 * math.pi * w
        dirs.append(V((r * math.cos(a), r * math.sin(a), math.sqrt(max(1 - u, 0)))))
    for ob in objs:
        me = ob.data
        if 'Col' in me.color_attributes:
            me.color_attributes.remove(me.color_attributes['Col'])
        attr = me.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='CORNER')
        me.color_attributes.active_color = attr
        me.calc_loop_triangles()
        normals = me.corner_normals
        mw = ob.matrix_world
        m3 = mw.to_3x3()
        names = [m.name if m else '' for m in me.materials]
        face_loops = set()
        for poly in me.polygons:
            nm = names[poly.material_index] if poly.material_index < len(names) else ''
            if nm.startswith('toy-'):
                face_loops.update(poly.loop_indices)
        cache = {}
        for li, loop in enumerate(me.loops):
            if li in face_loops:
                attr.data[li].color = (1, 1, 1, 1)
                continue
            p = mw @ me.vertices[loop.vertex_index].co
            n = (m3 @ normals[li].vector).normalized()
            key = (round(p.x, 3), round(p.y, 3), round(p.z, 3), round(n.x, 2), round(n.y, 2), round(n.z, 2))
            val = cache.get(key)
            if val is None:
                t = n.orthogonal().normalized()
                b = n.cross(t)
                origin = p + n * 0.006
                occ = 0.0
                maxd = 0.16
                for d in dirs:
                    hit = bvh.ray_cast(origin, t * d.x + b * d.y + n * d.z, maxd)
                    if hit[0] is not None:
                        f = 1.0 - hit[3] / maxd
                        occ += f
                occ /= len(dirs)
                val = max(0.42, 1.0 - 1.1 * occ)
                cache[key] = val
            attr.data[li].color = (val, val, val, 1.0)


def export_person(key):
    by = prepare(key)
    head = by['head']
    look = {'browthin': key == 'chiara'}
    swap_face_decal(head, key)
    add_face(head, key, look)
    join_face(head)
    for name in ('torso', 'arm-l', 'arm-r', 'legs'):
        if name in by:
            round_body(by[name])
    # head and its modelled glasses: smooth only (hair keeps its clumps)
    T.weld(head)
    T.triangulate(head)
    T.smooth_by_angle(head, math.radians(55), soft_prefixes=('hair', '-b-', 'habbo-t-fade'))
    soft_head_normals(head)
    head.scale = (HEAD_SCALE, HEAD_SCALE, HEAD_SCALE)
    bpy.context.view_layer.update()
    meshes = [ob for ob in bpy.data.objects if ob.type == 'MESH']
    bake_ao(meshes)
    tris = 0
    for ob in meshes:
        ob.data.calc_loop_triangles()
        tris += len(ob.data.loop_triangles)
    path = os.path.join(OUT_DIR, 'people', key + '.glb')
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_yup=True, export_apply=False,
        export_materials='EXPORT', export_vertex_color='ACTIVE',
        export_active_vertex_color_when_no_material=True,
        export_normals=True, export_texcoords=True, export_animations=False,
        export_cameras=False, export_lights=False, export_skins=False,
        export_image_format='AUTO')
    print('PERSON %-10s %5d tris %7d bytes' % (key, tris, os.path.getsize(path)))


def main():
    t0 = time.time()
    for key in KEYS:
        export_person(key)
    print('people done in %.0fs' % (time.time() - t0))


if __name__ == '__main__':
    main()
