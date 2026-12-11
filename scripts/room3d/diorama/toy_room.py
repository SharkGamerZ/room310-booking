#!/usr/bin/env python3
"""Diorama room: the habbo room, rounded, regraded and light-baked.

Run from the project root (Blender 5):

  flock scan/.blender.lock nice -n 19 blender -b --threads 2 --factory-startup \
      --python scripts/room3d/diorama/toy_room.py > export.log 2>&1

Reads  public/room3d/habbo/room.glb      (the photo-matched room)
Writes public/room3d/diorama/room.glb    (override with TOY_OUT=<dir>)

What changes against the habbo glb:
  - every sharp edge is beveled and the shading smoothed (toy plastic),
  - the pixel-art fake shadows and the ceiling are dropped,
  - colours go through a saturating grade,
  - long edges are split so per-vertex lighting has ~14 cm resolution,
  - light is baked into COLOR_0: hemisphere sky/ground, a warm key from above
    with soft shadows, a cool fill, ambient occlusion with distance falloff and
    a small warm point light at the December tree,
  - materials collapse to three: `baked` (opaque, unlit at runtime), `glow`
    (screens, LEDs, the window: bloom candidates) and `glass` (alpha).

Node names, hierarchy and the chair-<n>/wall-<side>[-low]/tree contract are
unchanged, so src/lib/room3d/theme-scene.ts needs nothing new.
"""

import math
import os
import random
import sys
import time

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import toylib as T  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
# TOY_SRC: a plain (decompressed) copy of public/room3d/habbo, see decompress-glb.mjs
SRC = os.path.join(os.environ.get('TOY_SRC') or os.path.join(ROOT, 'public', 'room3d', 'habbo'), 'room.glb')
OUT_DIR = os.environ.get('TOY_OUT') or os.path.join(ROOT, 'public', 'room3d', 'diorama')
V = Vector

DROP_OBJECTS = {'ceiling'}
# Toy palette overrides (sRGB hex) for the colours the pixel palette keeps
# muted: a richer red wall, creamy walls and floor, bright desks and chairs.
OVERRIDES = {
    'habbo-r-red': '#873e38', 'habbo-r-cap-red': '#6a322d',  # pre-grade: T.grade lifts chroma
    'habbo-r-wall': '#f7eedb', 'habbo-r-cap': '#e9dfca', 'habbo-r-skirt': '#dccaa6',
    'habbo-r-floor': '#f3e0bb', 'habbo-r-grout': '#dcc79e', 'habbo-r-cup': '#f5efe2',
    'habbo-r-desk': '#fcf9f2', 'habbo-r-chair-red': '#da4a3b', 'habbo-r-soffit': '#eee5d2',
    'habbo-r-corridor': '#f6efe2', 'habbo-r-ped': '#c3c1bd', 'habbo-r-ped-top': '#cfcdc9',
    'habbo-r-sill': '#dcc59a', 'habbo-r-board': '#fbf7ee', 'toy-plinth': '#f7c68a',
}
PLINTH_BOXES = (  # x0, x1, depth0, depth1 (room z), metres
    (-0.12, 6.12, -0.12, 3.92),
    (2.23, 3.78, 3.70, 4.80),
)
DROP_MATERIALS = {'habbo-r-shadow'}
GLASS = {'habbo-r-glass'}
GLOW_PARTS = ('screen', 'code-', 'led', 'star', 'sky')
NO_BEVEL = {'floor', 'floor-recess'}
SUBDIVIDE = ('floor', 'wall-', 'desk-A', 'desk-B', 'desk-C', 'desk-D', 'desk-E', 'pedestals', 'drawers', 'box')
BEVEL_SEGMENTS = int(os.environ.get('TOY_SEGMENTS', '1'))
BEVEL = float(os.environ.get('TOY_BEVEL', '0.006'))
SPLIT = float(os.environ.get('TOY_SPLIT', '0.18'))
QUICK = os.environ.get('TOY_QUICK') == '1'

# ---------------------------------------------------------------- light rig
SUN_L = V((-0.34, -0.26, 0.90)).normalized()
# The window beam: sun from the north through the window opening (Blender +y).
BEAM_L = V((-0.12, 0.58, 0.80)).normalized()
BEAM_C = V((1.0, 0.80, 0.52))
WINDOW_OPEN = {'habbo-r-sky', 'habbo-r-shutter', 'habbo-r-glass'}
FILL_L = V((0.55, 0.45, 0.35)).normalized()
SKY = V((1.0, 0.95, 0.88))
GROUND = V((0.72, 0.56, 0.40))
SUN_C = V((1.0, 0.86, 0.66))
FILL_C = V((0.70, 0.82, 1.0))
TREE_P = V((1.95, -1.75, 1.07))   # Blender frame, near the tree on the side desk
TREE_C = V((1.0, 0.78, 0.45))

rnd = random.Random(3101)
AO_DIRS = []
AO_N = 14 if QUICK else 30
for _ in range(AO_N):
    u, w = rnd.random(), rnd.random()
    r = math.sqrt(u)
    a = 2 * math.pi * w
    AO_DIRS.append(V((r * math.cos(a), r * math.sin(a), math.sqrt(max(1.0 - u, 0.0)))))
SUN_JIT = []
for _ in range(3 if QUICK else 6):
    a = rnd.random() * 2 * math.pi
    r = math.radians(4.0) * math.sqrt(rnd.random())
    b1 = SUN_L.orthogonal().normalized()
    b2 = SUN_L.cross(b1)
    SUN_JIT.append((b1 * math.cos(a) + b2 * math.sin(a)) * r)


def build_bvh(objs, skip=(), skip_materials=(), only=None):
    verts, polys = [], []
    for ob in objs:
        if ob.name in skip or (only is not None and ob.name not in only):
            continue
        me = ob.data
        me.calc_loop_triangles()
        names = [m.name if m else '' for m in me.materials]
        base = len(verts)
        verts.extend(v.co.copy() for v in me.vertices)
        for tri in me.loop_triangles:
            if skip_materials and names[tri.material_index] in skip_materials:
                continue
            a, b, c = tri.vertices
            polys.append((base + a, base + b, base + c))
    return BVHTree.FromPolygons(verts, polys, all_triangles=True) if polys else None


class Baker(object):
    def __init__(self, ao_bvh, sun_bvh, beam_bvh):
        self.ao = ao_bvh
        self.sun = sun_bvh
        self.beam = beam_bvh
        self.cache = {}

    def light(self, p, n):
        key = (round(p.x, 3), round(p.y, 3), round(p.z, 3),
               round(n.x, 2), round(n.y, 2), round(n.z, 2))
        got = self.cache.get(key)
        if got is not None:
            return got
        t = n.orthogonal().normalized()
        b = n.cross(t)
        origin = p + n * 0.01
        occ = 0.0
        maxd = 1.0
        for d in AO_DIRS:
            v = t * d.x + b * d.y + n * d.z
            hit = self.ao.ray_cast(origin, v, maxd)
            if hit[0] is not None:
                f = 1.0 - hit[3] / maxd
                occ += f * f * 0.5 + f * 0.5
        occ /= len(AO_DIRS)
        ao = max(0.0, 1.0 - 1.35 * occ)
        ndl = max(0.0, n.dot(SUN_L))
        vis = 1.0
        if ndl > 0.0:
            free = 0
            for j in SUN_JIT:
                if self.sun.ray_cast(origin, (SUN_L + j).normalized(), 14.0)[0] is None:
                    free += 1
            vis = free / float(len(SUN_JIT))
        hemi = GROUND * (0.5 - 0.5 * n.z) + SKY * (0.5 + 0.5 * n.z)
        amb = hemi * (0.52 * (0.25 + 0.75 * ao))
        sun = SUN_C * (0.92 * ndl * vis * (0.50 + 0.50 * ao))
        beam = V((0, 0, 0))
        nb = n.dot(BEAM_L)
        if nb > 0.0 and self.beam is not None:
            free = 0
            for j in SUN_JIT[:3]:
                if self.beam.ray_cast(origin, (BEAM_L + j * 0.5).normalized(), 14.0)[0] is None:
                    free += 1
            beam = BEAM_C * (1.15 * nb * free / 3.0 * (0.6 + 0.4 * ao))
        fill = FILL_C * (0.16 * max(0.0, n.dot(FILL_L)) * (0.5 + 0.5 * ao))
        dv = TREE_P - p
        dd = dv.length
        glow = V((0, 0, 0))
        if 0.05 < dd < 1.6:
            glow = TREE_C * (0.22 * max(0.0, n.dot(dv / dd)) / (1.0 + 3.0 * dd * dd))
        bounce = V((0, 0, 0))
        if n.z < -0.2:
            bounce = V((0.92, 0.76, 0.52)) * (0.10 * -n.z)
        total = amb + sun + fill + glow + bounce + beam
        self.cache[key] = total
        return total


def tone(x):
    """Soft shoulder into 0..1 (linear): bright tops stay creamy, not clipped."""
    return 1.0 - math.exp(-1.45 * max(0.0, x))


def classify(name):
    if name in GLASS:
        return 'glass'
    short = name.replace('habbo-r-', '')
    for part in GLOW_PARTS:
        if short.startswith(part) or part in short.split('-'):
            return 'glow'
    return 'baked'


def drop_floor_sides(ob):
    """The floor slab's outer side faces sit exactly under the wall faces
    (z-fighting at the cut walls); nothing ever looks at them."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    kill = [f for f in bm.faces if abs(f.normal.z) < 0.3]
    if kill:
        bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(ob.data)
    bm.free()


def add_plinth():
    """A thick wooden slab under the whole room: the diorama base."""
    import bmesh
    bm = bmesh.new()
    top, bottom = -0.06, -0.30
    for x0, x1, d0, d1 in PLINTH_BOXES:
        out = bmesh.ops.create_cube(bm, size=1.0)
        # a unit cube centred on the origin -> the wanted box (Blender y = -z)
        for v in out['verts']:
            v.co = Vector((x0 + (v.co.x + 0.5) * (x1 - x0),
                           -(d0 + (v.co.y + 0.5) * (d1 - d0)),
                           bottom + (v.co.z + 0.5) * (top - bottom)))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    me = bpy.data.meshes.new('plinth')
    bm.to_mesh(me)
    bm.free()
    mat = bpy.data.materials.new('toy-plinth')
    me.materials.append(mat)
    ob = bpy.data.objects.new('plinth', me)
    bpy.context.scene.collection.objects.link(ob)
    T.planar_quads(ob)
    T.bevel(ob, 0.03, segments=2, angle=math.radians(30))
    T.triangulate(ob)
    T.smooth_by_angle(ob)
    return ob


def main():
    t0 = time.time()
    T.clear_scene()
    colours = T.material_colours(SRC)
    for name, hexcol in OVERRIDES.items():
        colours[name] = tuple(T.srgb_to_lin(int(hexcol[i:i + 2], 16) / 255.0) for i in (1, 3, 5))
    objs = [ob for ob in T.import_glb(SRC) if ob.type == 'MESH']
    keep = []
    for ob in objs:
        if ob.name in DROP_OBJECTS:
            bpy.data.objects.remove(ob, do_unlink=True)
            continue
        keep.append(ob)
    objs = keep
    for ob in objs:
        T.weld(ob)
        T.drop_faces(ob, DROP_MATERIALS)
        if ob.name == 'floor':
            drop_floor_sides(ob)
        T.planar_quads(ob)
        if ob.name not in NO_BEVEL:
            T.bevel(ob, BEVEL, segments=BEVEL_SEGMENTS)
        if ob.name.startswith(SUBDIVIDE):
            T.subdivide_long(ob, SPLIT)
        T.triangulate(ob)
        T.smooth_by_angle(ob)
    objs.append(add_plinth())
    print('prepared', len(objs), 'objects in %.0fs' % (time.time() - t0))

    walls = tuple(ob.name for ob in objs if ob.name.startswith('wall-'))
    # Walls that are cut away in some views do not darken the room (their soffit
    # left a blotch on the red wall); the window wall and the red wall stay.
    ao_bvh = build_bvh(objs, skip=('wall-s', 'wall-e', 'wall-s-recess'))
    sun_bvh = build_bvh(objs, skip=walls)
    # The beam sees the window wall with its glass open, plus all furniture.
    beam_bvh = build_bvh(objs, skip=tuple(w for w in walls if w != 'wall-n'),
                         skip_materials=WINDOW_OPEN)
    baker = Baker(ao_bvh, sun_bvh, beam_bvh)

    nodes = {}
    for ob in objs:
        nodes[ob.name] = T.Node(ob.name)
    for ob in objs:
        if ob.parent is not None and ob.parent.name in nodes:
            nodes[ob.name].parent = nodes[ob.parent.name]
            nodes[ob.parent.name].children.append(nodes[ob.name])

    materials = {
        'baked': {'color': (1, 1, 1, 1), 'roughness': 0.9},
        'glow': {'color': (1, 1, 1, 1), 'roughness': 1.0, 'emissive': (1, 1, 1)},
        'glass': {'color': (1, 1, 1, 1), 'roughness': 0.1, 'alpha': True, 'double': True},
    }

    for ob in objs:
        node = nodes[ob.name]
        prims = {}
        me = ob.data
        me.calc_loop_triangles()
        normals = me.corner_normals
        loops = me.loops
        mats = [m.name if m else '' for m in me.materials]
        albedo = {}
        for name in set(mats):
            base = colours.get(name, (0.8, 0.8, 0.8))
            albedo[name] = T.grade(base)
        for tri in me.loop_triangles:
            mi = tri.material_index
            mname = mats[mi] if 0 <= mi < len(mats) else ''
            cls = classify(mname)
            prim = prims.get(cls)
            if prim is None:
                prim = T.Prim(cls)
                prims[cls] = prim
            alb = albedo.get(mname, (0.8, 0.8, 0.8))
            for li in tri.loops:
                vi = loops[li].vertex_index
                p = me.vertices[vi].co
                n = normals[li].vector.normalized()
                if cls == 'glow':
                    dim = 0.60 if mname == 'habbo-r-sky' else 1.0
                    col = (alb[0] * dim, alb[1] * dim, alb[2] * dim, 1.0)
                else:
                    light = baker.light(p, n)
                    col = (tone(alb[0] * light.x), tone(alb[1] * light.y), tone(alb[2] * light.z),
                           0.30 if cls == 'glass' else 1.0)
                T.prim_add(prim, T.to_gltf_vec(p), (0, 0, 0), col, False)
        node.prims = [prims[k] for k in ('baked', 'glow', 'glass') if k in prims]
        print('TRIS %-14s %6d' % (ob.name, sum(len(q.idx) // 3 for q in node.prims)))

    ordered = list(nodes.values())
    path = os.path.join(OUT_DIR, 'room.glb')
    size = T.write_glb(path, ordered, materials)
    print('room.glb', size, 'bytes', T.tri_total(ordered), 'tris', '%.0fs' % (time.time() - t0))


main()
