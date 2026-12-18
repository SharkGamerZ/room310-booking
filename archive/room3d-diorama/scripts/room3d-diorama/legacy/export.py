"""Export the approved chibi diorama room and its people as unlit glbs.

Run from the repo root:

  flock scan/.blender.lock nice -n 19 blender -b --threads 2 --factory-startup \
      -P scripts/room3d/diorama/export.py

Writes public/room3d/diorama/room.glb, people/<key>.glb (12 keys) and
manifest.json. Geometry, colours and faces come from the approved mockup
scripts/mockups-opus/diorama/full.py (the builders below are a verbatim copy of
its scene-building half); lighting is baked into vertex colours with AgX.
"""
import bpy
import bmesh
import math
import sys
import time
import random
import json
import os
import struct

from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree
import PyOpenColorIO as ocio

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DEFAULT_OUT = os.path.join(ROOT, "public", "room3d", "diorama")
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = os.path.abspath(argv[0]) if argv else DEFAULT_OUT
PEOPLE_OUT = os.path.join(OUT, "people")
os.makedirs(PEOPLE_OUT, exist_ok=True)

random.seed(310)
MODE = "view0"
VIEW = 0
LINEUP = False
SAMPLES = 16

for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for m in list(bpy.data.meshes):
    bpy.data.meshes.remove(m)
scene = bpy.context.scene
COL = scene.collection
V = Vector


def L(x, ry, z=0.0):
    """Room cm (x, y from the window wall, without the 42 cm map offset) to Blender metres."""
    return V((x / 100.0, -ry / 100.0, z))


# ---------------------------------------------------------------- materials
MATS = {}


def lin(h):
    """sRGB hex to linear RGB."""
    h = h.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def _bsdf(m):
    return m.node_tree.nodes.get('Principled BSDF')


def mat(name, color, rough=0.6, metal=0.0, emit=0.0, alpha=1.0, coat=0.0, spec=0.5):
    if name in MATS:
        return MATS[name]
    if isinstance(color, str):
        color = lin(color)
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = _bsdf(m)
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Specular IOR Level'].default_value = spec
    if emit:
        b.inputs['Emission Color'].default_value = (*color, 1)
        b.inputs['Emission Strength'].default_value = emit
    if coat:
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.25
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    m.diffuse_color = (*color, 1)
    MATS[name] = m
    return m


def C(c):
    return lin(c) if isinstance(c, str) else c


def _co(nt, kind='Object'):
    return nt.nodes.new('ShaderNodeTexCoord').outputs[kind]


def mix_rgb(nt, fac, a, b):
    mx = nt.nodes.new('ShaderNodeMix')
    mx.data_type = 'RGBA'
    nt.links.new(fac, mx.inputs[0])
    for i, c in ((6, a), (7, b)):
        if isinstance(c, (tuple, str)):
            mx.inputs[i].default_value = (*C(c), 1)
        else:
            nt.links.new(c, mx.inputs[i])
    return mx.outputs[2]


def math_node(nt, op, a, b=None):
    n = nt.nodes.new('ShaderNodeMath')
    n.operation = op
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def bands(nt, co, axis, scale, width=0.5):
    """Square stripes along one object-space axis (the Wave node's band axis
    proved unreliable across builds, so this is explicit)."""
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(co, sep.inputs[0])
    mul = math_node(nt, 'MULTIPLY', sep.outputs[axis], scale)
    fr = math_node(nt, 'FRACT', mul)
    return math_node(nt, 'LESS_THAN', fr, width)


def stripes_mat(name, c1, c2, scale, axis='Z', width=0.5, rough=0.7):
    if name in MATS:
        return MATS[name]
    m = mat(name, c1, rough)
    nt = m.node_tree
    f = bands(nt, _co(nt), axis, scale, width)
    nt.links.new(mix_rgb(nt, f, c1, c2), _bsdf(m).inputs['Base Color'])
    return m


def plaid_mat(name, base, c1, c2, scale, rough=0.8, w1=0.35, w2=0.25):
    """Check: c1 bands along X and Z over base, c2 thin bands, darker where they cross."""
    if name in MATS:
        return MATS[name]
    m = mat(name, base, rough)
    nt = m.node_tree
    co = _co(nt)
    fx = bands(nt, co, 'X', scale, w1)
    fz = bands(nt, co, 'Z', scale, w1)
    col = mix_rgb(nt, math_node(nt, 'MAXIMUM', fx, fz), base, c1)
    both = math_node(nt, 'MULTIPLY', fx, fz)
    dark = tuple(0.55 * v for v in C(c1))
    col = mix_rgb(nt, both, col, dark)
    gx = bands(nt, co, 'X', scale * 2.0, w2 * 0.3)
    gz = bands(nt, co, 'Z', scale * 2.0, w2 * 0.3)
    col = mix_rgb(nt, math_node(nt, 'MAXIMUM', gx, gz), col, c2)
    nt.links.new(col, _bsdf(m).inputs['Base Color'])
    return m


def zsplit_mat(name, low, high, z_split, pattern=None, rough=0.7, band=None):
    """Two-tone garment split at local height z_split; optional speckle pattern on the upper part,
    optional band (z0, z1, colour)."""
    if name in MATS:
        return MATS[name]
    m = mat(name, low, rough)
    nt = m.node_tree
    co = _co(nt)
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(co, sep.inputs[0])
    up = math_node(nt, 'GREATER_THAN', sep.outputs['Z'], z_split)
    hi = high
    if pattern:
        vor = nt.nodes.new('ShaderNodeTexVoronoi')
        vor.feature = 'DISTANCE_TO_EDGE'
        vor.inputs['Scale'].default_value = 22
        nt.links.new(co, vor.inputs['Vector'])
        lt = math_node(nt, 'LESS_THAN', vor.outputs['Distance'], 0.06)
        hi = mix_rgb(nt, lt, high, pattern)
    col = mix_rgb(nt, up, low, hi)
    if band:
        z0, z1, bc = band
        inb = math_node(nt, 'MULTIPLY', math_node(nt, 'GREATER_THAN', sep.outputs['Z'], z0),
                        math_node(nt, 'LESS_THAN', sep.outputs['Z'], z1))
        col = mix_rgb(nt, inb, col, bc)
    nt.links.new(col, _bsdf(m).inputs['Base Color'])
    return m


def tiles_mat(name, c1, c2, grout, scale):
    m = mat(name, c1, 0.5)
    nt = m.node_tree
    br = nt.nodes.new('ShaderNodeTexBrick')
    br.offset = 0.5
    br.inputs['Color1'].default_value = (*C(c1), 1)
    br.inputs['Color2'].default_value = (*C(c2), 1)
    br.inputs['Mortar'].default_value = (*C(grout), 1)
    br.inputs['Scale'].default_value = scale
    br.inputs['Mortar Size'].default_value = 0.01
    br.inputs['Brick Width'].default_value = 1.0
    br.inputs['Row Height'].default_value = 0.5
    br.inputs['Bias'].default_value = 0.0
    nt.links.new(_co(nt), br.inputs['Vector'])
    nt.links.new(br.outputs['Color'], _bsdf(m).inputs['Base Color'])
    return m


def screen_mat(name, accent, accent2):
    m = mat(name, '#141C33', 0.3)
    nt = m.node_tree
    br = nt.nodes.new('ShaderNodeTexBrick')
    br.inputs['Color1'].default_value = (0, 0, 0, 1)
    br.inputs['Color2'].default_value = (1, 1, 1, 1)
    br.inputs['Mortar'].default_value = (0, 0, 0, 1)
    br.inputs['Scale'].default_value = 1
    br.inputs['Mortar Size'].default_value = 0.02
    br.inputs['Brick Width'].default_value = 0.10
    br.inputs['Row Height'].default_value = 0.06
    br.offset = 0.37
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(_co(nt, 'Generated'), sep.inputs[0])
    cmb = nt.nodes.new('ShaderNodeCombineXYZ')
    nt.links.new(sep.outputs['X'], cmb.inputs['X'])
    nt.links.new(sep.outputs['Z'], cmb.inputs['Y'])
    nt.links.new(cmb.outputs[0], br.inputs['Vector'])
    on = math_node(nt, 'GREATER_THAN', br.outputs['Color'], 0.55)
    second = math_node(nt, 'GREATER_THAN', br.outputs['Fac'], 0.5)
    lit = mix_rgb(nt, second, accent, accent2)
    col = mix_rgb(nt, on, '#1A2442', lit)
    b = _bsdf(m)
    nt.links.new(col, b.inputs['Base Color'])
    nt.links.new(col, b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = 1.3
    return m


# palette: clean whites, warm floor, saturated accents
WHITE_DESK = mat('desk_top', '#F7F6F2', 0.35, coat=0.4)
DESK_EDGE = mat('desk_edge', '#E4E2DC', 0.5)
METAL = mat('metal', '#C8CDD3', 0.3, 0.7)
DARKMETAL = mat('dark_metal', '#2B2E35', 0.4, 0.4)
CHAIR_RED = mat('chair_red', '#E2362C', 0.55, coat=0.2)
CHAIR_BLACK = mat('chair_black', '#2A2B31', 0.5)
CHAIR_BASE = mat('chair_base', '#33363D', 0.4, 0.3)
PLASTIC = mat('plastic_dark', '#1F2229', 0.35)
PLASTIC_W = mat('plastic_white', '#F2F2EE', 0.35)
RED_WALL = mat('red_wall', '#7A1020', 0.8)
WALL = mat('wall', '#FBF4E7', 0.85)
WALL_CAP = mat('wall_cap', '#FFFBF2', 0.7)
CUT = mat('cut', '#EADFC9', 0.8)
RED_CUT = mat('red_cut', '#C9505A', 0.8)
PANEL = mat('panel', '#EEECE6', 0.5)
SKIRT = mat('skirt', '#E6E2DA', 0.5)
SLAB = mat('slab', '#B97B45', 0.6)
SLAB_DARK = mat('slab_dark', '#9B6334', 0.6)
FLOOR = tiles_mat('floor', '#EFD3A8', '#E9CB9C', '#D9B583', 2.4)
CARD = mat('cardboard', '#CF975C', 0.8)
TAPE = mat('tape', '#E8C083', 0.4)
PAPER = mat('paper', '#FFFFFF', 0.9)
PRINT = mat('print', '#8A93A6', 0.8)
BOARD = mat('board', '#FFFFFF', 0.2)
MUGS = [mat('mug_y', '#FFC93C', 0.3, coat=0.6), mat('mug_t', '#22C3B0', 0.3, coat=0.6),
        mat('mug_c', '#FF6B5E', 0.3, coat=0.6), mat('mug_b', '#3E7BFA', 0.3, coat=0.6),
        mat('mug_w', '#FAFAF7', 0.3, coat=0.6)]
COFFEE = mat('coffee', '#4A2716', 0.1)
LEAF = mat('leaf', '#3DAA5C', 0.55)
LEAF2 = mat('leaf2', '#2E8B4E', 0.55)
POT = mat('pot', '#DE7A4C', 0.6)
INK_B = mat('ink_blue', '#2456E8', 0.5)
INK_R = mat('ink_red', '#E53935', 0.5)
INK_G = mat('ink_green', '#21A04A', 0.5)
EYE = mat('eye', '#241713', 0.25)
EYE_W = mat('eye_white', '#FFF8F2', 0.35)
SHINE = mat('shine', (1, 1, 1), 0.2, emit=2.0)
LIP = mat('lip', '#8A3B36', 0.6)
LIP_BEARD = mat('lip_beard', '#B7655A', 0.6)
BLUSH = mat('blush', '#F2A69B', 0.6)
SILVER = mat('silver', '#E6E8EE', 0.15, 1.0)
GOLD = mat('gold', '#F2C14E', 0.2, 1.0)
GLASS = mat('glass', '#BFD9EE', 0.05, alpha=0.18)
GLASS_LENS = mat('glass_lens', '#E2F0FA', 0.08)
GLASS_SCREEN = mat('glass_screen', '#7FA8D6', 0.05, alpha=0.28)
CABLE = mat('cable', '#1E2026', 0.5)
SKY = mat('sky', '#5FAEEB', 0.4, emit=0.7)

# ---------------------------------------------------------------- mesh helpers
SMOOTH_ANGLE = math.radians(48)


def make(name, bm, m, parent=None, smooth=True, organic=False, mats=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        if not organic:
            me.set_sharp_from_angle(angle=SMOOTH_ANGLE)
    ob = bpy.data.objects.new(name, me)
    COL.objects.link(ob)
    for mm in (mats or [m]):
        me.materials.append(mm)
    if parent:
        ob.parent = parent
    return ob


def empty(name, loc, angle=0.0, parent=None):
    e = bpy.data.objects.new(name, None)
    COL.objects.link(e)
    e.location = loc
    e.rotation_euler = (0, 0, angle)
    if parent:
        e.parent = parent
    return e


def rbox(name, size, loc, m, r=0.008, seg=2, rot=None, parent=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=V(size), verts=bm.verts)
    if r > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(r, min(size) * 0.45), segments=seg,
                        profile=0.5, affect='EDGES', clamp_overlap=True)
    if rot:
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(rot[1], 3, rot[0]))
    bmesh.ops.translate(bm, vec=V(loc), verts=bm.verts)
    return make(name, bm, m, parent)


def blob(name, loc, scale, m, seg=10, rings=6, parent=None, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1)
    s = scale if hasattr(scale, '__len__') else (scale, scale, scale)
    bmesh.ops.scale(bm, vec=V(s), verts=bm.verts)
    if rot is not None:
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=rot)
    bmesh.ops.translate(bm, vec=V(loc), verts=bm.verts)
    return make(name, bm, m, parent, organic=True)


def capsule(name, p0, p1, r0, r1, m, seg=7, rings=3, parent=None, sx=1.0, sy=1.0):
    p0, p1 = V(p0), V(p1)
    d = p1 - p0
    ln = d.length
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1)
    for v in bm.verts:
        x, y, z = v.co
        if z >= -1e-6:
            v.co = V((x * r1 * sx, y * r1 * sy, z * r1 + ln))
        else:
            v.co = V((x * r0 * sx, y * r0 * sy, z * r0))
    q = d.normalized().to_track_quat('Z', 'Y') if ln > 1e-6 else Matrix().to_quaternion()
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=q.to_matrix())
    bmesh.ops.translate(bm, vec=p0, verts=bm.verts)
    return make(name, bm, m, parent, organic=True)


def tube(name, pts, r, m, sides=6, parent=None, cap=True):
    """Polyline tube with round-ish caps (smile, brows, cables, letters)."""
    pts = [V(p) for p in pts]
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        a = t.orthogonal().normalized()
        b = t.cross(a)
        rr = r[i] if hasattr(r, '__len__') else r
        rings.append([bm.verts.new(p + (a * math.cos(2 * math.pi * k / sides) + b * math.sin(2 * math.pi * k / sides)) * rr)
                      for k in range(sides)])
    for i in range(len(rings) - 1):
        for k in range(sides):
            bm.faces.new((rings[i][k], rings[i][(k + 1) % sides], rings[i + 1][(k + 1) % sides], rings[i + 1][k]))
    if cap:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return make(name, bm, m, parent, organic=True)


def cyl(name, loc, r, h, m, seg=10, r2=None, parent=None, caps=True, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=r,
                          radius2=r if r2 is None else r2, depth=h)
    bmesh.ops.translate(bm, vec=V((0, 0, h / 2)), verts=bm.verts)
    if rot:
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(rot[1], 3, rot[0]))
    bmesh.ops.translate(bm, vec=V(loc), verts=bm.verts)
    return make(name, bm, m, parent)


def torus(name, loc, R, r, m, seg=14, sides=5, axis='Y', parent=None, sz=1.0, arc=1.0, a0=0.0):
    bm = bmesh.new()
    rows = []
    n = seg if arc >= 1 else seg + 1
    for i in range(n):
        a = a0 + 2 * math.pi * arc * i / seg
        row = []
        for j in range(sides):
            b = 2 * math.pi * j / sides
            rr = R + r * math.cos(b)
            row.append(bm.verts.new(V((rr * math.cos(a), rr * math.sin(a) * sz, r * math.sin(b)))))
        rows.append(row)
    for i in range(seg if arc >= 1 else seg):
        i2 = (i + 1) % len(rows)
        for j in range(sides):
            bm.faces.new((rows[i][j], rows[i][(j + 1) % sides], rows[i2][(j + 1) % sides], rows[i2][j]))
    if axis == 'Y':
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    elif axis == 'X':
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    bmesh.ops.translate(bm, vec=V(loc), verts=bm.verts)
    return make(name, bm, m, parent)


def text(name, body, loc, size, m, rot=(math.pi / 2, 0, 0), parent=None, align='CENTER'):
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = body
    cu.size = size
    cu.align_x = align
    cu.align_y = 'CENTER'
    cu.resolution_u = 2
    cu.extrude = 0.0
    cu.fill_mode = 'FRONT'
    ob = bpy.data.objects.new(name, cu)
    ob.data.materials.append(m)
    COL.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = rot
    if parent:
        ob.parent = parent
    return ob


def curve(name, pts, r, m, parent=None):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = 0
    cu.resolution_u = 3
    sp = cu.splines.new('BEZIER')
    sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = V(p)
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    ob = bpy.data.objects.new(name, cu)
    ob.data.materials.append(m)
    COL.objects.link(ob)
    if parent:
        ob.parent = parent
    return ob


def ik(s, t, a, b, pole):
    s, t, pole = V(s), V(t), V(pole)
    d = t - s
    dist = min(d.length, (a + b) * 0.995)
    ax = d.normalized()
    along = (a * a - b * b + dist * dist) / (2 * dist)
    h = math.sqrt(max(a * a - along * along, 0))
    p = (pole - ax * pole.dot(ax)).normalized()
    return s + ax * along + p * h, s + ax * dist


MB_SCALE = 1.0 / 0.74   # an isolated ball's surface sits at ~0.6 of its radius


def mball(name, elems, m, parent, res=0.03, thresh=0.6, target=560, rs=1.15,
          grow=1.0, center=None):
    """Sculpted shape from metaball elements, converted to a mesh.
    elems: (co, radius, size xyz or None, negative, rotation quaternion or None).
    grow scales the finished mesh about `center`, compensating the shrink that
    collapse decimation and the relax pass put into thin shells."""
    mb = bpy.data.metaballs.new(name + '_mb')
    mb.resolution = res
    mb.render_resolution = res
    mb.threshold = thresh
    for co, r, size, neg, q in elems:
        el = mb.elements.new(type='ELLIPSOID' if size else 'BALL')
        el.co = V(co)
        el.radius = r * MB_SCALE * rs
        el.stiffness = 2.0
        if size:
            el.size_x, el.size_y, el.size_z = size
        el.use_negative = neg
        if q is not None:
            el.rotation = q
    ob = bpy.data.objects.new(name + '_mbo', mb)
    COL.objects.link(ob)
    ob.parent = parent
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(deps))
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.metaballs.remove(mb)
    me.name = name
    for p in me.polygons:
        p.use_smooth = True
    me.materials.clear()
    me.materials.append(m)
    out = bpy.data.objects.new(name, me)
    COL.objects.link(out)
    out.parent = parent
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    if nt > target:
        dm = out.modifiers.new('dec', 'DECIMATE')
        dm.ratio = target / nt
        dm.use_collapse_triangulate = True
        bpy.context.view_layer.update()
        dg = bpy.context.evaluated_depsgraph_get()
        me2 = bpy.data.meshes.new_from_object(out.evaluated_get(dg))
        out.modifiers.clear()
        out.data = me2
        bpy.data.meshes.remove(me)
        me2.name = name
        # Collapse decimation leaves big planar triangles.  A gentle relax
        # rounds the worst creases back off without spending triangles, so the
        # curl clumps read as soft lumps instead of cut gems.
        bm2 = bmesh.new()
        bm2.from_mesh(me2)
        for _ in range(2):
            bmesh.ops.smooth_vert(bm2, verts=bm2.verts[:], factor=0.35,
                                  use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm2.to_mesh(me2)
        bm2.free()
        me2.update()
        for p in me2.polygons:
            p.use_smooth = True
    if grow != 1.0 and center is not None:
        cen = V(center)
        for v in out.data.vertices:
            v.co = cen + (v.co - cen) * grow
        out.data.update()
    # decimation can leave pin-hole boundaries at thin cut edges; a hair-coloured
    # patch closes them before the bake, instead of letting the background or
    # the head show through as a light blotch.
    bm3 = bmesh.new()
    bm3.from_mesh(out.data)
    bmesh.ops.holes_fill(bm3, edges=bm3.edges[:], sides=0)
    bmesh.ops.recalc_face_normals(bm3, faces=bm3.faces[:])
    bm3.to_mesh(out.data)
    bm3.free()
    out.data.update()
    return out


# ================================================================= ROOM
RW, RD, WALL_H, T = 6.00, 3.80, 2.55, 0.10
CUT_H = 0.20
# which walls face away from the camera (full height); the others are cut low
BACK = {0: ('red', 'window'), 1: ('window', 'right'), 2: ('right', 'door'), 3: ('door', 'red')}[VIEW]
if MODE in ('zoomL', 'zoomR', 'phone'):
    BACK = BACK
FULL = lambda w: w in BACK


def wall_box(name, size, loc, m, wall):
    """A wall piece; on a cut wall it is clipped to CUT_H and gets a cut colour cap."""
    sx, sy, sz = size
    x, y, z = loc
    if FULL(wall):
        return rbox(name, size, loc, m, r=0.004, seg=1)
    z0, z1 = z - sz / 2, min(z + sz / 2, CUT_H)
    if z1 <= z0:
        return None
    ob = rbox(name, (sx, sy, z1 - z0), (x, y, (z0 + z1) / 2), m, r=0.004, seg=1)
    rbox(name + '_cutcap', (sx + 0.004, sy + 0.004, 0.012), (x, y, z1), RED_CUT if m is RED_WALL else CUT, r=0.003, seg=1)
    return ob


def build_room():
    # plinth and floor (floor continues into the door recess)
    rbox('slab', (RW + 2 * T + 0.06, RD + 2 * T + 0.06, 0.16), (RW / 2, -RD / 2, -0.10), SLAB, r=0.02, seg=2)
    rbox('slab_recess', (1.15 + 2 * T + 0.06, 0.80 + 0.06, 0.16), (3.005, -RD - 0.40 - T / 2, -0.10), SLAB, r=0.02, seg=2)
    rbox('floor', (RW, RD, 0.02), (RW / 2, -RD / 2, -0.01), FLOOR, r=0.002, seg=1)
    rbox('floor_recess', (1.15, 0.80 + T, 0.02), (3.005, -RD - 0.40 - T / 2 + 0.05, -0.01), FLOOR, r=0.002, seg=1)
    sh = mat('drop', '#5C5470', 1.0, alpha=0.22)
    rbox('drop_shadow', (RW + 0.9, RD + 1.3, 0.002), (RW / 2 + 0.1, -RD / 2 - 0.25, -0.185), sh, r=0.35, seg=4)

    # red wall (x = 0)
    wall_box('wall_red', (T, RD + 2 * T, WALL_H), (-T / 2, -RD / 2, WALL_H / 2), RED_WALL, 'red')
    # right wall (x = 6)
    wall_box('wall_right', (T, RD + 2 * T, WALL_H), (RW + T / 2, -RD / 2, WALL_H / 2), WALL, 'right')
    # window wall (y = 0) with the opening x 2.45-3.63, z 0.80-2.40
    wx0, wx1, wz0, wz1 = 2.45, 3.63, 0.80, 2.40
    wall_box('wall_win_l', (wx0 + T, T, WALL_H), ((wx0 - T) / 2, T / 2, WALL_H / 2), WALL, 'window')
    wall_box('wall_win_r', (RW - wx1 + T, T, WALL_H), ((wx1 + RW + T) / 2, T / 2, WALL_H / 2), WALL, 'window')
    wall_box('wall_win_b', (wx1 - wx0, T, wz0), ((wx0 + wx1) / 2, T / 2, wz0 / 2), WALL, 'window')
    wall_box('wall_win_t', (wx1 - wx0, T, WALL_H - wz1), ((wx0 + wx1) / 2, T / 2, (WALL_H + wz1) / 2), WALL, 'window')
    if FULL('window'):
        rbox('win_glass', (wx1 - wx0, 0.01, wz1 - wz0), ((wx0 + wx1) / 2, 0.07, (wz0 + wz1) / 2), SKY, r=0)
        rbox('win_sill', (wx1 - wx0 + 0.08, 0.10, 0.03), ((wx0 + wx1) / 2, -0.02, wz0), WALL_CAP, r=0.008)
        for k, xx in enumerate((wx0, wx1)):
            rbox(f'win_frame{k}', (0.03, 0.04, wz1 - wz0), (xx, 0.02, (wz0 + wz1) / 2), METAL, r=0.005)
        rbox('win_frame_m', (0.025, 0.03, wz1 - wz0), ((wx0 + wx1) / 2, 0.05, (wz0 + wz1) / 2), METAL, r=0.005)
        # vertical blinds, slightly open
        rbox('blind_rail', (wx1 - wx0 + 0.12, 0.05, 0.04), ((wx0 + wx1) / 2, -0.05, wz1 + 0.04), PLASTIC_W, r=0.01)
        blind = mat('blind', '#F4F1E8', 0.7)
        n = 12
        for k in range(n):
            xx = wx0 - 0.02 + (k + 0.5) * (wx1 - wx0 + 0.04) / n
            open_k = 1.45 if k < 8 else 0.35
            rbox(f'blind{k}', (0.088, 0.006, wz1 - wz0 + 0.05), (xx, -0.06, (wz0 + wz1) / 2 - 0.03), blind, r=0, rot=('Z', open_k), parent=None)
    # door wall (y = -3.8) with the recess x 2.43-3.58
    dx0, dx1, dy = 2.43, 3.58, -RD
    wall_box('wall_door_l', (dx0 + T, T, WALL_H), ((dx0 - T) / 2, dy - T / 2, WALL_H / 2), WALL, 'door')
    wall_box('wall_door_r', (RW - dx1 + T, T, WALL_H), ((dx1 + RW + T) / 2, dy - T / 2, WALL_H / 2), WALL, 'door')
    wall_box('wall_door_top', (dx1 - dx0, T, WALL_H - 2.10), ((dx0 + dx1) / 2, dy - T / 2, (WALL_H + 2.10) / 2), WALL, 'door')
    for k, xx in enumerate((dx0 - T / 2, dx1 + T / 2)):
        wall_box(f'recess_side{k}', (T, 0.80, WALL_H), (xx, dy - 0.40 - T / 2, WALL_H / 2), WALL, 'door')
    # glass door at the end of the recess, frosted with aluminium frame
    door = empty('door', V((3.005, dy - 0.78, 0)))
    frosted = mat('frosted', '#D3ECF8', 0.15, alpha=0.55)
    if FULL('door'):
        rbox('door_back', (1.15, 0.04, WALL_H), (0, -0.06, WALL_H / 2), WALL, r=0, parent=door)
        rbox('door_glass', (0.84, 0.012, 1.98), (0, 0, 1.02), frosted, r=0, parent=door)
        for nm, sz, lc in (('l', (0.04, 0.05, 2.05), (-0.44, 0, 1.025)), ('r', (0.04, 0.05, 2.05), (0.44, 0, 1.025)),
                           ('t', (0.92, 0.05, 0.05), (0, 0, 2.03)), ('b', (0.92, 0.05, 0.10), (0, 0, 0.05))):
            rbox('door_frame_' + nm, sz, lc, METAL, r=0.006, parent=door)
        rbox('door_bar', (0.03, 0.06, 0.55), (0.35, 0.04, 1.05), SILVER, r=0.01, parent=door)
        rbox('door_sign', (0.22, 0.01, 0.10), (0, 0.02, 1.55), mat('sign', '#2B3A67', 0.4), r=0.004, parent=door)
        text('door_310', '310', (0, 0.03, 1.55), 0.075, WALL_CAP, parent=door)
    # built-in cupboards on the door wall (22 cm deep)
    cup_d = 0.22
    for side, x0, x1 in (('l', 0.0, dx0), ('r', dx1, RW)):
        h = 2.40 if FULL('door') else CUT_H + 0.02
        cx = (x0 + x1) / 2
        cb = empty('cupboard_' + side, V((cx, dy + cup_d / 2, 0)))
        rbox(f'cup_{side}_body', (x1 - x0 - 0.01, cup_d, h), (0, 0, h / 2), PLASTIC_W, r=0.006, parent=cb)
        if FULL('door'):
            nd = max(2, round((x1 - x0) / 0.6))
            w = (x1 - x0) / nd
            for k in range(nd):
                xx = -(x1 - x0) / 2 + (k + 0.5) * w
                rbox(f'cup_{side}_door{k}', (w - 0.012, 0.012, h - 0.12), (xx, cup_d / 2 + 0.004, h / 2 + 0.03), WALL_CAP, r=0.004, parent=cb)
                hx = xx + (w / 2 - 0.05) * (1 if k % 2 == 0 else -1)
                rbox(f'cup_{side}_handle{k}', (0.012, 0.02, 0.16), (hx, cup_d / 2 + 0.02, 1.05), METAL, r=0.005, parent=cb)
        else:
            rbox(f'cup_{side}_cut', (x1 - x0, cup_d + 0.004, 0.012), (0, 0, h), CUT, r=0.003, parent=cb)
    # skirting
    if True:
        rbox('skirt_red', (0.012, RD, 0.07), (0.006, -RD / 2, 0.035), mat('skirt_red', '#7E1622', 0.6), r=0.003, seg=1)
        rbox('skirt_win', (RW, 0.012, 0.07), (RW / 2, -0.006, 0.035), SKIRT, r=0.003, seg=1)
        rbox('skirt_right', (0.012, RD, 0.07), (RW - 0.006, -RD / 2, 0.035), SKIRT, r=0.003, seg=1)
    # protection panels 75-110 cm on the side walls
    if FULL('red'):
        rbox('panel_red', (0.016, RD - 0.10, 0.35), (0.008, -RD / 2 - 0.02, 0.925), PANEL, r=0.005, seg=1)
    if FULL('right'):
        rbox('panel_right', (0.016, RD - 0.30, 0.35), (RW - 0.008, -RD / 2 + 0.05, 0.925), PANEL, r=0.005, seg=1)
        # a light switch and a thermostat
        rbox('switch', (0.012, 0.08, 0.12), (RW - 0.006, -3.35, 1.10), PLASTIC_W, r=0.004)
    if FULL('window'):
        build_whiteboard()


def build_whiteboard():
    wb = empty('whiteboard', V((0.985, 0, 0)))
    rbox('wb_frame', (1.57, 0.03, 1.0), (0, -0.015, 1.45), METAL, r=0.01, parent=wb)
    rbox('wb_face', (1.53, 0.01, 0.96), (0, -0.031, 1.45), BOARD, r=0.002, seg=1, parent=wb)
    rbox('wb_tray', (1.2, 0.06, 0.02), (0, -0.05, 0.95), METAL, r=0.006, parent=wb)
    for i, mm in enumerate((INK_B, INK_R, INK_G)):
        capsule(f'marker{i}', (-0.40 + i * 0.09, -0.05, 0.97), (-0.30 + i * 0.09, -0.05, 0.97), 0.01, 0.01, mm, seg=6, rings=2, parent=wb)
    rbox('wb_eraser', (0.13, 0.05, 0.030), (0.40, -0.055, 0.974),
         mat('eraser', '#2B5FA8', 0.7), r=0.006, seg=1, parent=wb)
    Y = -0.038

    def line(n, pts, mm, r=0.007):
        tube(n, [(p[0], Y, p[1]) for p in pts], r, mm, sides=4, parent=wb)
    # block diagram: CPU -> FPGA -> board, a loop arrow, a bar chart and a little smiley
    for k, (x0, z0, w, h, mm) in enumerate(((-0.66, 1.62, 0.28, 0.18, INK_B), (-0.20, 1.62, 0.28, 0.18, INK_B),
                                            (0.26, 1.62, 0.28, 0.18, INK_G))):
        line(f'bx{k}', [(x0, z0), (x0 + w, z0), (x0 + w, z0 + h), (x0, z0 + h), (x0, z0 + 0.003)], mm)
        for j in range(2):
            line(f'bx{k}t{j}', [(x0 + 0.05, z0 + 0.12 - j * 0.06), (x0 + w - 0.06 - j * 0.06, z0 + 0.12 - j * 0.06)], mm, 0.005)
    for k, x0 in enumerate((-0.38, 0.08)):
        line(f'arrow{k}', [(x0, 1.71), (x0 + 0.17, 1.71)], INK_R)
        line(f'arrowh{k}', [(x0 + 0.13, 1.745), (x0 + 0.175, 1.71), (x0 + 0.13, 1.675)], INK_R)
    line('loop', [(0.40, 1.60), (0.38, 1.50), (0.0, 1.47), (-0.52, 1.50), (-0.54, 1.60)], INK_R, 0.006)
    line('loophead', [(-0.57, 1.57), (-0.54, 1.61), (-0.50, 1.57)], INK_R, 0.006)
    for k, h in enumerate((0.10, 0.17, 0.13, 0.26)):
        line(f'bar{k}', [(0.30 + k * 0.08, 1.06), (0.30 + k * 0.08, 1.06 + h)], [INK_G, INK_B, INK_G, INK_R][k], r=0.02)
    line('axis', [(0.25, 1.05), (0.62, 1.05)], INK_B, r=0.005)
    line('axis2', [(0.25, 1.05), (0.25, 1.36)], INK_B, r=0.005)
    line('sq', [(-0.66, 1.22), (-0.55, 1.30), (-0.44, 1.18), (-0.30, 1.32), (-0.18, 1.20), (-0.05, 1.28)], INK_B, r=0.006)
    torus('smiley', (-0.50, Y + 0.003, 1.08), 0.06, 0.006, INK_R, seg=14, sides=4, axis='Y', parent=wb)
    line('smiley_m', [(-0.535, 1.065), (-0.50, 1.05), (-0.465, 1.065)], INK_R, 0.005)
    for s in (-1, 1):
        blob(f'smiley_e{s}', (-0.50 + s * 0.022, Y, 1.10), 0.008, INK_R, seg=6, rings=3, parent=wb)


# ---------------------------------------------------------------- furniture
def desk(name, x, ry, w, d, parent=None):
    c = L(x + w / 2, ry + d / 2)
    de = empty(name, c)
    W, D = w / 100, d / 100
    rbox(name + '_top', (W, D, 0.03), (0, 0, 0.735), WHITE_DESK, r=0.01, parent=de)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(f'{name}_leg{sx}{sy}', (sx * (W / 2 - 0.05), sy * (D / 2 - 0.06), 0), 0.02, 0.72, METAL, seg=5, parent=de)
    rbox(name + '_apron', (W - 0.12, D - 0.14, 0.04), (0, 0, 0.70), DESK_EDGE, r=0.004, seg=1, parent=de)
    return de


def chair(name, parent, red=True, turn=0.0):
    ch = empty(name, (0, 0, 0), turn, parent=parent)
    cm = CHAIR_RED if red else CHAIR_BLACK
    cyl(name + '_hub', (0, 0, 0.06), 0.035, 0.05, CHAIR_BASE, seg=8, parent=ch)
    for k in range(5):
        a = k * 2 * math.pi / 5 + math.pi / 2
        e = V((0.25 * math.cos(a), 0.25 * math.sin(a), 0.05))
        capsule(f'{name}_leg{k}', (0, 0, 0.075), e, 0.018, 0.015, CHAIR_BASE, seg=5, rings=2, parent=ch, sy=0.7)
        blob(f'{name}_wheel{k}', (e.x, e.y, 0.026), (0.026, 0.018, 0.026), PLASTIC, seg=4, rings=3, parent=ch)
    cyl(name + '_lift', (0, 0, 0.09), 0.02, 0.27, METAL, seg=6, parent=ch)
    rbox(name + '_seat', (0.46, 0.44, 0.075), (0, 0.02, 0.385), cm, r=0.032, seg=1, parent=ch)
    capsule(name + '_spine', (0, -0.15, 0.36), (0, -0.25, 0.58), 0.018, 0.018, CHAIR_BASE, seg=6, rings=2, parent=ch, sx=1.8)
    rbox(name + '_back', (0.42, 0.065, 0.42), (0, -0.27, 0.80), cm, r=0.03, seg=1, rot=('X', -0.10), parent=ch)
    for s in (-1, 1):
        capsule(f'{name}_arm{s}', (s * 0.24, -0.12, 0.42), (s * 0.24, -0.10, 0.58), 0.014, 0.014, CHAIR_BASE, seg=6, rings=2, parent=ch)
        rbox(f'{name}_armpad{s}', (0.06, 0.24, 0.03), (s * 0.24, -0.02, 0.60), PLASTIC, r=0.012, seg=1, parent=ch)
    return ch


SCREEN_ACC = [('#38E1C4', '#FFB547'), ('#8F7BFF', '#5BD3FF'), ('#FF7AA8', '#FFE066'), ('#5BD3FF', '#7CFF8A')]

# ---------------------------------------------------------------- screen UI
# The mockup draws its screens with fine procedural shaders.  Vertex colours
# cannot carry that, so each monitor gets a chunky 2D UI built from real quads:
# a code editor, a terminal, a chart or a browser page, one per seat.
_UI = {}


def _uim(key, colour, emit=0.0):
    if key not in _UI:
        _UI[key] = mat('ui_' + key, colour, 0.35, emit=emit)
    return _UI[key]


UI_MATS = ['bg_code', 'bg_term', 'bg_chart', 'bg_page', 'chrome', 'chrome2',
           'gutter', 'text', 'muted', 'white', 'teal', 'amber', 'purple', 'pink',
           'blue', 'green', 'red', 'page_card', 'page_ink', 'page_blue', 'page_teal',
           'page_amber', 'sel']
UI_COLS = {
    'bg_code': ('#151D30', 0.10), 'bg_term': ('#0A0F14', 0.06),
    'bg_chart': ('#101827', 0.08), 'bg_page': ('#F3F1EA', 0.05),
    'chrome': ('#2B3650', 0.12), 'chrome2': ('#1E273A', 0.08),
    'gutter': ('#0D1320', 0.04), 'text': ('#A9B8D4', 0.26),
    'muted': ('#5A6C8C', 0.16), 'white': ('#E8EEF8', 0.30),
    'teal': ('#46E0C6', 0.58), 'amber': ('#FFB547', 0.58),
    'purple': ('#9B8CFF', 0.58), 'pink': ('#FF7AA8', 0.58),
    'blue': ('#5BD3FF', 0.58), 'green': ('#7CFF8A', 0.58),
    'red': ('#FF6B5A', 0.58), 'page_card': ('#FFFFFF', 0.02),
    'page_ink': ('#7D8794', 0.02), 'page_blue': ('#A9D4EE', 0.02),
    'page_teal': ('#B9E2DA', 0.02), 'page_amber': ('#F0D2A0', 0.02),
    'sel': ('#43537A', 0.20),
}


def _ui_mats():
    return [_uim(k, *UI_COLS[k]) for k in UI_MATS]


SCREEN_KIND = {1: 'code', 2: 'code', 3: 'chart', 4: 'terminal', 5: 'code',
               6: 'code', 8: 'browser', 9: 'chart', 10: 'terminal'}
SCREEN_TINT = {1: ('teal', 'amber'), 2: ('purple', 'blue'), 6: ('amber', 'pink'),
               8: ('blue', 'green')}


def screen_ui(name, parent, R, w, h, seat):
    """Panel-sized UI in monitor-local space (screen faces +Y, z is up)."""
    ws, hs = w - 0.05, h - 0.05
    z0 = 0.205
    mats = _ui_mats()
    midx = {k: i for i, k in enumerate(UI_MATS)}
    bm = bmesh.new()

    def P(u, v):
        th = (u - 0.5) * ws / R
        return (R * math.sin(th), R * (1 - math.cos(th)) + 0.0045, z0 + 0.003 + v * (hs - 0.006))

    def quad(u0, u1, v0, v1, key, seg=1):
        if u1 - u0 <= 0.0005 or v1 - v0 <= 0.0005:
            return
        for i in range(seg):
            a = u0 + (u1 - u0) * i / seg
            b = u0 + (u1 - u0) * (i + 1) / seg
            vs = [bm.verts.new(P(a, v0)), bm.verts.new(P(b, v0)),
                  bm.verts.new(P(b, v1)), bm.verts.new(P(a, v1))]
            f = bm.faces.new(vs)
            f.material_index = midx[key]

    kind = SCREEN_KIND.get(seat, 'code')
    rnd = random.Random(seat * 37 + 11)
    if kind == 'code':
        a, b = SCREEN_TINT.get(seat, ('teal', 'amber'))
        ass = [a, b, 'white', 'text', 'purple' if a != 'purple' else 'blue']
        quad(0, 1, 0, 1, 'bg_code', seg=6)
        quad(0, 1, 0.90, 1.0, 'chrome', seg=4)
        for k, (x0, x1) in enumerate(((0.02, 0.18), (0.19, 0.33), (0.34, 0.48))):
            quad(x0, x1, 0.905, 0.995, 'chrome2')
            quad(x0 + 0.015, x0 + 0.055, 0.918, 0.935, a)
        quad(0, 0.085, 0.06, 0.88, 'gutter')
        v = 0.845
        for i in range(13):
            u0 = 0.105 + (0, 0.035, 0.07)[i % 3]
            ln = rnd.uniform(0.12, 0.52)
            quad(u0, min(u0 + ln, 0.88), v - 0.018, v, ass[i % len(ass)])
            if rnd.random() < 0.45:
                u2 = min(u0 + ln + 0.035, 0.89)
                quad(u2, min(u2 + rnd.uniform(0.03, 0.10), 0.90), v - 0.018, v,
                     ass[(i + 2) % len(ass)])
            v -= 0.058
        for k in range(7):
            quad(0.925, 0.965, 0.78 - k * 0.095, 0.78 - k * 0.095 + rnd.uniform(0.012, 0.05),
                 'sel' if k % 3 else a)
        quad(0, 1, 0, 0.045, 'chrome2', seg=4)
        quad(0.02, 0.34, 0.012, 0.032, a)
        quad(0.62, 0.97, 0.012, 0.030, 'muted')
        quad(0.42, 0.43, 0.06, 0.86, a)          # caret column
    elif kind == 'terminal':
        quad(0, 1, 0, 1, 'bg_term', seg=6)
        quad(0, 1, 0.91, 1.0, 'chrome2', seg=4)
        for k in range(3):
            quad(0.025 + k * 0.035, 0.045 + k * 0.035, 0.94, 0.97, ('red', 'amber', 'green')[k])
        quad(0.16, 0.48, 0.942, 0.965, 'muted')
        v = 0.84
        for i in range(9):
            quad(0.03, 0.06, v - 0.02, v, 'green')   # prompt
            ln = rnd.uniform(0.18, 0.62)
            quad(0.08, min(0.08 + ln, 0.94), v - 0.02, v,
                 ('white', 'text', 'green', 'white', 'text', 'amber', 'text', 'white', 'green')[i])
            if rnd.random() < 0.55:
                u2 = min(0.08 + ln + 0.03, 0.95)
                quad(u2, min(u2 + rnd.uniform(0.04, 0.16), 0.96), v - 0.02, v, 'muted')
            v -= 0.085
        quad(0.03, 0.06, 0.05, 0.075, 'green')
        quad(0.075, 0.11, 0.05, 0.075, 'white')
    elif kind == 'chart':
        quad(0, 1, 0, 1, 'bg_chart', seg=6)
        quad(0, 1, 0.93, 1.0, 'chrome', seg=4)
        quad(0.03, 0.42, 0.948, 0.975, 'white')
        quad(0.05, 0.30, 0.895, 0.912, 'muted')
        quad(0.12, 0.94, 0.115, 0.125, 'muted')       # x axis
        quad(0.12, 0.127, 0.115, 0.80, 'muted')       # y axis
        for k in range(4):
            quad(0.12, 0.94, 0.22 + k * 0.14, 0.225 + k * 0.14, 'sel')
        bars = [0.28, 0.46, 0.35, 0.62, 0.50, 0.72, 0.58, 0.40]
        for k, hh in enumerate(bars):
            x = 0.16 + k * 0.095
            quad(x, x + 0.060, 0.125, 0.125 + hh * 0.66,
                 ('teal', 'purple', 'blue', 'green')[k % 4])
        quad(0.16, 0.92, 0.60, 0.612, 'amber')        # trend line
        quad(0.16, 0.92, 0.68, 0.692, 'pink')
        for k in range(3):
            quad(0.66 + k * 0.09, 0.675 + k * 0.09, 0.94, 0.955,
                 ('teal', 'amber', 'purple')[k])
    else:   # browser page
        quad(0, 1, 0, 1, 'bg_page', seg=6)
        quad(0, 1, 0.88, 1.0, 'chrome', seg=4)
        for k in range(3):
            quad(0.025 + k * 0.032, 0.043 + k * 0.032, 0.935, 0.965, ('red', 'amber', 'green')[k])
        quad(0.15, 0.60, 0.905, 0.985, 'white')       # tab
        quad(0.63, 0.96, 0.905, 0.985, 'chrome2')     # address bar
        quad(0.65, 0.75, 0.925, 0.955, 'page_ink')
        quad(0.02, 0.98, 0.80, 0.875, 'page_card')
        for k in range(4):
            quad(0.05 + k * 0.16, 0.11 + k * 0.16, 0.825, 0.855, 'page_ink')
        quad(0.05, 0.95, 0.50, 0.77, 'page_blue')
        quad(0.08, 0.50, 0.60, 0.735, 'white')
        quad(0.10, 0.44, 0.635, 0.655, 'page_ink')
        quad(0.10, 0.38, 0.585, 0.605, 'page_ink')
        quad(0.72, 0.93, 0.54, 0.75, 'page_amber')
        for k in range(3):
            x = 0.05 + k * 0.31
            quad(x, x + 0.28, 0.10, 0.42, 'page_card')
            quad(x, x + 0.28, 0.34, 0.42, ('page_teal', 'page_amber', 'page_blue')[k])
            quad(x + 0.02, x + 0.24, 0.24, 0.255, 'page_ink')
            quad(x + 0.02, x + 0.19, 0.17, 0.185, 'page_ink')
            quad(x + 0.02, x + 0.21, 0.10, 0.115, 'page_ink')
    ob = make(name + '_ui', bm, mats[0], parent=parent, organic=True, mats=mats)
    return ob


def laptop_ui(name, lid):
    """Small dark code panel on a laptop lid (lid local space, screen faces +Y)."""
    mats = _ui_mats()
    midx = {k: i for i, k in enumerate(UI_MATS)}
    bm = bmesh.new()

    def quad(x0, x1, z0, z1, key):
        vs = [bm.verts.new((x0, 0.008, z0)), bm.verts.new((x1, 0.008, z0)),
              bm.verts.new((x1, 0.008, z1)), bm.verts.new((x0, 0.008, z1))]
        f = bm.faces.new(vs)
        f.material_index = midx[key]

    quad(-0.145, 0.145, 0.030, 0.196, 'bg_code')
    quad(-0.145, 0.145, 0.180, 0.196, 'chrome')
    quad(-0.13, -0.105, 0.184, 0.192, 'teal')
    v = 0.165
    for i in range(6):
        x = -0.13 + (0, 0.01)[i % 2]
        quad(x, min(x + 0.06 + (i % 3) * 0.03, 0.13), v - 0.008, v,
             ('text', 'teal', 'purple', 'amber', 'text', 'blue')[i])
        v -= 0.022
    quad(0.115, 0.13, 0.040, 0.175, 'sel')
    make(name + '_ui', bm, mats[0], parent=lid, organic=True, mats=mats)


def monitor(name, parent, kind='ultra', seat=1):
    """kind: ultra (curved 72 cm), flat (55 cm). Local frame: screen faces +Y."""
    mo = empty(name, (0, 0, 0), parent=parent)
    if kind == 'ultra':
        w, h, t, R, N = 0.72, 0.31, 0.025, 1.0, 10
    else:
        w, h, t, R, N = 0.54, 0.32, 0.022, 99.0, 1
    bm = bmesh.new()
    front, back = [], []
    for i in range(N + 1):
        th = (i / N - 0.5) * w / R
        x, y = R * math.sin(th), R * (1 - math.cos(th))
        front.append((bm.verts.new((x, y, 0)), bm.verts.new((x, y, h))))
        back.append((bm.verts.new((x, y - t, 0)), bm.verts.new((x, y - t, h))))
    for i in range(N):
        f0, f1, b0, b1 = front[i], front[i + 1], back[i], back[i + 1]
        bm.faces.new((f0[0], f1[0], f1[1], f0[1]))
        bm.faces.new((b1[0], b0[0], b0[1], b1[1]))
        bm.faces.new((f0[1], f1[1], b1[1], b0[1]))
        bm.faces.new((b0[0], b1[0], f1[0], f0[0]))
    bm.faces.new((back[0][0], front[0][0], front[0][1], back[0][1]))
    bm.faces.new((front[N][0], back[N][0], back[N][1], front[N][1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, vec=V((0, 0, 0.19)), verts=bm.verts)
    body = make(name + '_body', bm, PLASTIC, parent=mo)
    bm = bmesh.new()
    # 2.5 cm body border around the panel reads as a bezel at room distance
    ws, hs = w - 0.05, h - 0.05
    rows = []
    for i in range(N + 1):
        th = (i / N - 0.5) * ws / R
        x, y = R * math.sin(th), R * (1 - math.cos(th)) + 0.002
        rows.append((bm.verts.new((x, y, 0.203)), bm.verts.new((x, y, 0.203 + hs))))
    for i in range(N):
        bm.faces.new((rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1]))
    scr = make(name + '_screen', bm, mat('screen_base', '#10151F', 0.3, emit=0.06), parent=mo)
    screen_ui(name, mo, R, w, h, seat)
    bm = bmesh.new()
    brow = []
    for i in range(N + 1):
        th = (i / N - 0.5) * (w - 0.012) / R
        x, y = R * math.sin(th), R * (1 - math.cos(th)) + 0.004
        brow.append((bm.verts.new((x, y, 0.190)), bm.verts.new((x, y, 0.202))))
    for i in range(N):
        bm.faces.new((brow[i][0], brow[i + 1][0], brow[i + 1][1], brow[i][1]))
    make(name + '_chin', bm, DARKMETAL, parent=mo)
    capsule(name + '_neck', (0, -0.05, 0.02), (0, -0.04, 0.30), 0.018, 0.018, DARKMETAL, seg=6, rings=2, parent=mo, sx=1.8)
    rbox(name + '_foot', (0.22, 0.16, 0.014), (0, -0.03, 0.007), DARKMETAL, r=0.007, parent=mo)
    for ob in [mo] + list(mo.children):
        ob['mon'] = name
    return mo


def keyboard(name, parent, loc, dark=False, mouse_side=1):
    kb = empty(name, loc, parent=parent)
    base = mat('kb_d' if dark else 'kb_w', '#2A2D33' if dark else '#F4F4F1', 0.45)
    caps = mat('caps_d' if dark else 'caps_w', '#3B3F47' if dark else '#D9DCE1', 0.5)
    rbox(name + '_base', (0.40, 0.13, 0.016), (0, 0, 0.008), base, r=0.006, seg=1, parent=kb)
    # three key rows plus the space bar read as a keyboard even at room distance
    for k in range(3):
        rbox(f'{name}_krow{k}', (0.36, 0.024, 0.006), (0, 0.031 - k * 0.027, 0.019),
             caps, r=0, seg=1, parent=kb)
    rbox(name + '_space', (0.13, 0.024, 0.006), (0, -0.048, 0.019), caps, r=0, seg=1, parent=kb)
    rbox(name + '_pad', (0.20, 0.20, 0.003), (mouse_side * 0.32, 0.0, 0.0015), mat('pad', '#2F3A55', 0.8), r=0.012, seg=1, parent=kb)
    blob(name + '_mouse', (mouse_side * 0.32, 0.0, 0.014), (0.03, 0.05, 0.017), base, seg=8, rings=4, parent=kb)
    return kb


def mug(name, parent, loc, m):
    mg = empty(name, loc, parent=parent)
    cyl(name + '_cup', (0, 0, 0), 0.04, 0.095, m, seg=10, parent=mg)
    cyl(name + '_coffee', (0, 0, 0.0951), 0.034, 0.001, COFFEE, seg=10, parent=mg)
    torus(name + '_handle', (0.045, 0, 0.05), 0.025, 0.008, m, seg=8, sides=4, axis='Y', parent=mg)
    return mg


def bottle(name, parent, loc, m):
    b = empty(name, loc, parent=parent)
    cyl(name + '_b', (0, 0, 0), 0.035, 0.20, m, seg=8, parent=b)
    cyl(name + '_cap', (0, 0, 0.20), 0.02, 0.03, PLASTIC_W, seg=8, parent=b)
    return b


def paper(name, parent, loc, ang, n=2):
    p = empty(name, loc, ang, parent=parent)
    for j in range(n):
        rbox(f'{name}_{j}', (0.21, 0.297, 0.002), (0.015 * j, 0.01 * j, 0.001 + 0.002 * j), PAPER, r=0, rot=('Z', 0.1 * j), parent=p)
    for k in range(4):
        rbox(f'{name}_l{k}', (0.14 - (k % 2) * 0.04, 0.008, 0.001), (0.015 * (n - 1), 0.09 - k * 0.03, 0.002 * n + 0.001), PRINT, r=0, parent=p)
    return p


def plant(name, parent, loc, big=False):
    pl = empty(name, loc, parent=parent)
    s = 1.6 if big else 1.0
    cyl(name + '_pot', (0, 0, 0), 0.045 * s, 0.08 * s, POT, seg=10, r2=0.055 * s, parent=pl)
    for k in range(9):
        a = k * 2 * math.pi / 9
        hgt = (0.17 + 0.05 * (k % 3)) * s
        capsule(f'{name}_leaf{k}', (0, 0, 0.08 * s),
                 (0.065 * s * math.cos(a), 0.065 * s * math.sin(a), hgt),
                 0.011 * s, 0.026 * s, LEAF if k % 2 else LEAF2, seg=6, rings=3,
                 parent=pl, sx=1.0, sy=0.45)
    return pl


def laptop(name, parent, loc, colour='#B9BEC6'):
    lp = empty(name, loc, parent=parent)
    alu = mat('alu_' + colour, colour, 0.3, 0.6)
    rbox(name + '_base', (0.34, 0.23, 0.016), (0, 0, 0.008), alu, r=0.006, parent=lp)
    rbox(name + '_keys', (0.29, 0.10, 0.003), (0, 0.03, 0.017), PLASTIC, r=0, parent=lp)
    lid = empty(name + '_hinge', (0, -0.115, 0.016), 0, parent=lp)
    lid.rotation_euler = (-0.28, 0, 0)
    rbox(name + '_lid', (0.34, 0.008, 0.22), (0, 0, 0.11), alu, r=0.005, parent=lid)
    rbox(name + '_disp', (0.31, 0.002, 0.19), (0, 0.005, 0.113),
         mat('laptop_screen', '#10151F', 0.3, emit=0.05), r=0, parent=lid)
    laptop_ui(name, lid)
    for ob in [lid] + list(lid.children):
        ob['mon'] = name
    return lp


def headphones(name, parent, loc, m):
    hp = empty(name, loc, 0.4, parent=parent)
    torus(name + '_band', (0, 0, 0.012), 0.08, 0.012, m, seg=10, sides=4, axis='Z', parent=hp, arc=0.5)
    for s in (-1, 1):
        cyl(f'{name}_cup{s}', (s * 0.08, 0, 0), 0.04, 0.03, m, seg=10, parent=hp)
    return hp


# ================================================================= PEOPLE
PEOPLE = []          # (name, root, head world, head radius)
HEADS = {}


# Chibi pass: the head is about 10% larger than the mockup builders, so faces
# still read at room distance.  The seated hip is 1.5 cm lower to keep every
# head top inside the contract's 1.0 m envelope without shrinking anyone.
RH_GROW = 1.10
SEAT_HIP = 0.455


def person(spec, root, seated=True, hands=None, look=None):
    """Chibi figure in the root's local frame (forward +Y, up +Z)."""
    n = spec['name']
    H = spec['real'] / 1.75 * 1.30
    rh = 0.235 * (H / 1.30) ** 0.35 * RH_GROW
    wk = (H / 1.30) ** 0.45                    # body girth grows a little with height
    skin = mat('skin_' + n, spec['skin'], 0.5)
    pants, shoe = spec['pants'], spec['shoes']
    neck_stand = H - 0.03 - 1.92 * rh
    hip_stand = 0.56 * neck_stand
    torso_len = neck_stand - hip_stand
    leg = hip_stand - 0.045
    thigh, shin = leg * 0.5, leg * 0.5
    lr = 0.058 * wk
    hip_z = SEAT_HIP + lr * 0.6 if seated else hip_stand
    pel = V((0, 0.0, hip_z))
    lean = math.radians(8 if seated else 0)
    neck = pel + V((0, math.sin(lean) * torso_len, math.cos(lean) * torso_len))
    ctx = dict(n=n, H=H, rh=rh, pel=pel, neck=neck, root=root, wk=wk, seated=seated, skin=skin)
    top = spec['top'](ctx) if callable(spec['top']) else spec['top']
    ctx['top'] = top
    # legs
    for s in (-1, 1):
        hip = pel + V((s * 0.065 * wk, 0.0, 0))
        if seated:
            knee = hip + V((s * 0.012, thigh, 0.015))
            ank = knee + V((0, 0.05, -shin))
        else:
            knee = hip + V((s * 0.004, 0.006, -thigh))
            ank = knee + V((0, -0.006, -shin + 0.0))
        capsule(f'{n}_thigh{s}', hip, knee, lr, lr * 0.93, pants, parent=root)
        capsule(f'{n}_shin{s}', knee, ank, lr * 0.93, lr * 0.85, spec.get('shin_m', pants), parent=root)
        sole = ank + V((0, 0.035, -0.035))
        rbox(f'{n}_shoe{s}', (0.085 * wk, 0.15, 0.065), sole, shoe, r=0.03, seg=1, parent=root)
        if spec.get('soles'):
            rbox(f'{n}_sole{s}', (0.088 * wk, 0.155, 0.018), sole - V((0, 0, 0.026)), spec['soles'], r=0, seg=1, parent=root)
        if spec.get('pockets'):
            mid = hip.lerp(knee, 0.55) if not seated else hip.lerp(knee, 0.6)
            rbox(f'{n}_pocket{s}', (0.03, 0.07, 0.08) if not seated else (0.03, 0.08, 0.06),
                 mid + V((s * lr * 0.95, 0, 0 if seated else 0)), spec['pockets'], r=0, seg=1, parent=root)
        if spec.get('stripe_shoe'):
            rbox(f'{n}_shoestripe{s}', (0.09 * wk, 0.03, 0.02), sole + V((0, 0.0, 0.0)), spec['stripe_shoe'], r=0, seg=1, parent=root)
    # pelvis + torso
    blob(n + '_pelvis', pel + V((0, -0.005, 0.02)), (0.135 * wk, 0.105 * wk, 0.095), pants, seg=8, rings=5, parent=root)
    tr0, tr1 = 0.122 * wk, 0.118 * wk
    up0 = (neck - pel).normalized()
    capsule(n + '_torso', pel + up0 * 0.13, neck - V((0, 0, 0.02)), tr0, tr1, top, seg=spec.get('torso_seg', 10), rings=spec.get('torso_rings', 5), parent=root, sx=1.12, sy=0.82)
    ctx['tr'] = tr1
    # front-of-chest anchor (on the torso surface, 35% below the neck)
    up = (neck - pel).normalized()
    fwd = V((0, math.cos(lean), -math.sin(lean)))
    ctx['up'], ctx['fwd'] = up, fwd
    ctx['chest'] = neck - up * torso_len * 0.32 + fwd * tr1 * 0.80
    ctx['belly'] = pel + up * torso_len * 0.25 + fwd * tr0 * 0.80
    # head
    head = neck + V((0, 0.012, 0.035 + 0.86 * rh))
    ctx['head'] = head
    fcw = spec.get('face', {})
    ctx['hs'] = (fcw.get('fw', 1.0), 0.96, 0.97 * fcw.get('fz', 1.0))
    blob(n + '_head', head, (rh * fcw.get('fw', 1.0), rh * 0.96, rh * 0.97 * fcw.get('fz', 1.0)), skin, seg=16, rings=11, parent=root)
    cyl(n + '_neckp', neck - V((0, 0, 0.03)), 0.045 * wk, 0.09, skin, seg=8, parent=root)
    # arms
    ua = fa = 0.158 * (H / 1.30) ** 0.8
    ar = 0.044 * wk
    for s in (-1, 1):
        sh = neck + V((s * (tr1 * 1.12 + 0.005), 0.0, -0.045))
        if hands and s in hands:
            tgt = V(hands[s])
            pole = V((s * 0.9, -0.5, -0.9))
        else:
            tgt = sh + V((s * 0.05, 0.03, -(ua + fa) * 0.97))
            pole = V((s * 0.3, -0.6, 0))
        if spec.get('poles') and s in spec['poles'] and not seated:
            pole = V(spec['poles'][s])
        el, wr = ik(sh, tgt, ua, fa, pole)
        um, fm = spec.get('upper', top), spec.get('forearm', spec.get('upper', top))
        if spec.get('short_sleeve'):
            capsule(f'{n}_sleeve{s}', sh, sh.lerp(el, 0.6), ar * 1.2, ar * 1.12, um, parent=root, seg=7, rings=3)
            capsule(f'{n}_uarm{s}', sh, el, ar * 0.85, ar * 0.82, spec.get('arm_m', skin), parent=root, seg=7, rings=3)
            capsule(f'{n}_farm{s}', el, wr, ar * 0.82, ar * 0.72, spec.get('arm_m', skin), parent=root, seg=7, rings=3)
        else:
            capsule(f'{n}_uarm{s}', sh, el, ar, ar * 0.95, um, parent=root, seg=7, rings=3)
            capsule(f'{n}_farm{s}', el, wr, ar * 0.95, ar * 0.9, fm, parent=root, seg=7, rings=3)
            if spec.get('cuff'):
                capsule(f'{n}_cuff{s}', el.lerp(wr, 0.86), wr, ar * 1.0, ar * 1.0, spec['cuff'], parent=root, seg=8, rings=2)
        blob(f'{n}_hand{s}', wr + (wr - el).normalized() * 0.03, (0.045, 0.05, 0.035), skin, seg=6, rings=4, parent=root)
        ctx[f'wrist{s}'] = wr
        ctx[f'elbow{s}'] = el
    face(spec, ctx)
    for f in spec.get('extras', []):
        f(spec, ctx)
    bpy.context.view_layer.update()
    PEOPLE.append((n, root, root.matrix_world @ head, rh))
    HEADS[n] = (root, head, rh, H)


MOUTH_IN = mat('mouth_in', '#5E1B22', 0.5)
TEETH = mat('teeth', '#FFFFFF', 0.4)


def face(spec, c):
    n, head, rh, root, skin = c['n'], c['head'], c['rh'], c['root'], c['skin']
    fc = spec.get('face', {})
    HS = V((fc.get('fw', 1.0), 0.96, 0.97 * fc.get('fz', 1.0)))

    def on(d, k=1.0):
        u = V(d).normalized()
        return head + V((u.x * HS.x, u.y * HS.y, u.z * HS.z)) * rh * k
    es, ex = fc.get('es', 1.0), fc.get('ex', 0.24)
    ez = fc.get('ez', -0.17)
    bt, ba = fc.get('bt', 1.0), fc.get('ba', 0.0)
    shade_c = tuple(min(1.0, v * 0.92) for v in C(spec['skin']))
    shade = mat('skin_shade_' + n, shade_c, 0.6)
    for s in (-1, 1):
        # one small dark eye with a single highlight, no white sclera
        blob(f'{n}_eye{s}', on((s * ex, 0.94, ez), 0.965),
             (0.095 * rh * es, 0.045 * rh, 0.140 * rh * es * fc.get('eh', 1.0)),
             EYE, seg=8, rings=5, parent=root)
        blob(f'{n}_shine{s}', on((s * ex - 0.030 * es, 0.95, ez + 0.058 * es), 1.035),
             0.030 * rh * es, SHINE, seg=5, rings=3, parent=root)
        if not spec.get('hide_ears'):
            blob(f'{n}_ear{s}', head + V((s * rh * 1.00 * HS.x, -0.02 * rh, -0.15 * rh)),
                 (0.10 * rh, 0.13 * rh, 0.19 * rh), skin, seg=7, rings=4, parent=root)
        bz = fc.get('brow_z', 0.030) + (0.045 if fc.get('brow_up') == s else 0.0)
        pts = [on((s * 0.08, 0.97, bz + 0.004 + ba), 1.0),
               on((s * 0.20, 0.94, bz + 0.020 + ba * 0.6), 1.0),
               on((s * 0.31, 0.89, bz + 0.010 + ba * 0.3), 1.0),
               on((s * 0.38, 0.81, bz - 0.010 - ba * 0.4), 0.99)]
        tube(f'{n}_brow{s}', pts, [0.010 * rh * bt, 0.014 * rh * bt, 0.012 * rh * bt, 0.007 * rh * bt],
             spec.get('brow_m', spec.get('hair_m', EYE)), sides=5, parent=root)
        blob(f'{n}_blush{s}', on((s * 0.50, 0.84, -0.36), 0.975),
             (0.085 * rh, 0.025 * rh, 0.050 * rh), BLUSH, seg=6, rings=3, parent=root)
    ns = fc.get('nose', 1.0)
    blob(n + '_nose', on((0, 1, -0.300), 0.995),
         (0.042 * rh * ns, 0.012 * rh, 0.024 * rh * ns), shade, seg=6, rings=3, parent=root)
    k = spec.get('mouth_k', 1.12 if spec.get('beard') and spec.get('beard_m') else 1.0)
    sm, w = fc.get('smile', 'closed'), fc.get('w', 1.0)
    lip = spec.get('lip', LIP_BEARD if spec.get('beard_m') else LIP)
    if sm == 'soft':      # tiny open smile for the three who smile in photos
        blob(n + '_mouth', on((0, 0.94, -0.470), k), (0.085 * rh * w, 0.024 * rh, 0.028 * rh),
             MOUTH_IN, seg=8, rings=4, parent=root)
        blob(n + '_teeth', on((0, 0.955, -0.451), k + 0.008), (0.060 * rh * w, 0.012 * rh, 0.009 * rh),
             TEETH, seg=6, rings=3, parent=root)
        pts = []
        for i in range(7):
            x = (-0.085 + 0.17 * i / 6) * w
            pts.append(on((x, 0.93, -0.450 + 2.2 * x * x), k + 0.008))
        tube(n + '_smile', pts, 0.012 * rh, lip, sides=5, parent=root)
    else:
        span, curve, z0, th = {'closed': (0.125, 2.4, -0.480, 0.016),
                               'gentle': (0.105, 2.6, -0.475, 0.014),
                               'broad': (0.150, 2.2, -0.480, 0.017)}.get(sm, (0.125, 2.4, -0.480, 0.016))
        span *= w
        pts = []
        for i in range(7):
            x = -span + 2 * span * i / 6
            pts.append(on((x, 0.93, z0 + curve * x * x), k))
        tube(n + '_smile', pts, th * rh, lip, sides=5, parent=root)
    if spec.get('glasses'):
        gm, gs = spec['glasses'], spec.get('glasses_shape', 'round')
        R = (0.145 if gs == 'round' else 0.155) * rh * max(es, 0.95)
        rim = 0.011 * rh
        for s in (-1, 1):
            torus(f'{n}_lens{s}', on((s * ex, 0.94, ez), 1.11), R, rim, gm,
                  seg=12 if gs == 'round' else 10, sides=4, axis='Y', parent=root,
                  sz=1.0 if gs == 'round' else 0.78)
            # clear lenses: the thin rim alone reads as glasses at this scale
            tube(f'{n}_temple{s}', [on((s * (ex + 0.13), 0.88, ez + 0.02), 1.10),
                                    head + V((s * rh * 1.01 * HS.x, -0.05 * rh, ez * rh + 0.03 * rh)),
                                    head + V((s * rh * 0.99 * HS.x, -0.30 * rh, ez * rh - 0.03 * rh))],
                 0.009 * rh, gm, sides=4, parent=root)
        tube(n + '_bridge', [on((-0.10, 0.995, ez + 0.06), 1.11), on((0, 1.0, ez + 0.07), 1.115),
                             on((0.10, 0.995, ez + 0.06), 1.11)],
             0.010 * rh, gm, sides=4, parent=root)
    spec['hair'](spec, c)
    if spec.get('beard'):
        spec['beard'](spec, c)


# ---------------------------------------------------------------- hair (metaball sculpts)
def U(c, u, k=1.0):
    h = c.get('hs', (1.0, 1.0, 1.0))
    return c['head'] + V((u[0] * h[0], u[1] * h[1], u[2] * h[2])) * c['rh'] * k


def hair_base(spec, c):
    """Thin hair-coloured scalp dome just over the head.

    Decimated curl clumps can leave pinholes / slits between islands; without a
    backing surface the cream background (or the skin) shows through as the
    'light blotches'.  The dome is ~1.5% larger than the head, open only at the
    face, and hidden under the outer curls elsewhere."""
    rh = c['rh']
    fc = spec.get('face', {})
    fw, fz = fc.get('fw', 1.0), fc.get('fz', 1.0)
    hk = spec.get('hairbase_r', 1.045)
    sx, sy, sz = rh * fw * hk, rh * 0.96 * hk, rh * 0.97 * fz * hk
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=5, radius=1.0)
    for v in bm.verts:
        v.co = V((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    drop = []
    for f in bm.faces:
        ctr = f.calc_center_median()
        u = V((ctr.x / sx, ctr.y / sy, ctr.z / sz))
        if abs(u.x) < 0.55 and u.y > 0.52 and u.z < 0.28:
            drop.append(f)
    if drop:
        bmesh.ops.delete(bm, geom=drop, context='FACES')
    bmesh.ops.translate(bm, vec=c['head'], verts=bm.verts)
    make(c['n'] + '_hairbase', bm, spec['hair_m'], c['root'], organic=True)


def face_cut(c, hairline=0.30, width=0.70, depth=1.0, sides=False):
    """Negative volume that clears the face below the hairline."""
    rh = c['rh']
    out = [(U(c, (0, 1.10, hairline - 0.95)), rh * 1.0, (width, 0.55 * depth, 0.95), True, None)]
    if sides:
        for s_ in (-1, 1):
            out.append((U(c, (s_ * 1.05, 0.55, -0.45)), rh * 0.62, (0.8, 0.9, 0.9), True, None))
    return out


def lumps(c, n, rad, shell, region, jitter=0.12, seed=1):
    rnd = random.Random(seed)
    out = []
    for i in range(n * 3):
        z = 1 - 2 * (i + 0.5) / (n * 3)
        rr = math.sqrt(max(1 - z * z, 0))
        a = i * math.pi * (3 - math.sqrt(5))
        u = V((rr * math.cos(a), rr * math.sin(a), z))
        if region(u):
            k = shell + rnd.uniform(-jitter, jitter)
            out.append((U(c, u, k), c['rh'] * rad * rnd.uniform(0.85, 1.15), None, False, None))
    return out


def hair_lobes(c, n, rad, shell, z0, z1, seed, jit=0.05, arc=1.5):
    """Big round curl lumps around the sides and back, skipping the face.

    Angle 0 is the right ear, +pi/2 the nose; the 1.5 pi arc runs front-right
    -> right -> nape -> left -> front-left, so the middle of the face stays free.
    The lobes are large on purpose: the silhouette has to read as separate curls
    at room distance, not as a smooth cap."""
    rnd = random.Random(seed)
    out = []
    for i in range(n):
        a = math.pi * 0.25 - (i / max(n - 1, 1)) * math.pi * arc
        t = 0.5 + 0.5 * math.sin(i * 2.31 + seed * 0.7)
        z = z0 + (z1 - z0) * t
        u = V((math.cos(a), math.sin(a), z)).normalized()
        out.append((U(c, u, shell + rnd.uniform(-jit, jit)),
                    c['rh'] * rad * rnd.uniform(0.90, 1.12), None, False, None))
    return out


def hair_crown(c, n, rad, shell, seed, spread=0.72, jit=0.03):
    """A ring of round curls plus one on the very top, so the crown reads as a
    cluster of lumps instead of two horns or a smooth cap."""
    rnd = random.Random(seed)
    out = []
    for i in range(n):
        a = 2 * math.pi * i / n + 0.37 * seed
        u = V((spread * math.cos(a), spread * math.sin(a), 1.0)).normalized()
        out.append((U(c, u, shell + rnd.uniform(-jit, jit)),
                    c['rh'] * rad * rnd.uniform(0.90, 1.10), None, False, None))
    return out


def hair_fringe(c, n, rad, z, seed, shell=1.0, y=0.90, jit=0.03):
    """A row of curls tumbling over the forehead."""
    rnd = random.Random(seed)
    out = []
    for i in range(n):
        x = -0.58 + 1.16 * i / max(n - 1, 1)
        u = V((x, y, z + 0.05 * math.cos(i * 2.0 + seed))).normalized()
        out.append((U(c, u, shell + rnd.uniform(-jit, jit)),
                    c['rh'] * rad * rnd.uniform(0.90, 1.10), None, False, None))
    return out


def hair_curly(n, rad, shell, jitter, seed, cap=1.04, tall=0.0, fore=False, temple=False,
               face_w=0.68, target=1150):
    """Curly mass from big merged lobes.  Lorenzo: short tight; Matteo: tall
    voluminous; Vladimiro: short loose.  Threshold 0.6 + rs 1.15 make every
    lump a real ball (at 0.95 they shrank inside the cap and the mass read as a
    smooth mushroom)."""
    def f(spec, c):
        rh = c['rh']
        el = [(U(c, (0, -0.04, 0.08 + 0.10 * tall)), rh * (cap + 0.02 * tall),
               (1.0, 1.02, 1.02 + 0.05 * tall), False, None)]
        el += hair_lobes(c, n, rad, shell, -0.16, 0.70, seed, jitter)
        el += hair_crown(c, max(3, n // 3), rad * 0.90, shell + 0.06 + 0.03 * tall,
                         seed + 4)
        if fore:   # curls tumbling onto the forehead
            el += hair_fringe(c, 4 if tall else 3, rad * 0.80, 0.54 + 0.03 * tall, seed + 2, shell=1.12)
            for x in (-0.24, 0.21):
                el.append((U(c, (x, 1.02, 0.46), 1.10), rh * rad * 0.62, None, False, None))
        if temple:  # close the temples so no skin shows between the curls
            for s_ in (-1, 1):
                el.append((U(c, (s_ * 0.88, 0.55, 0.24), 1.10), rh * 0.26, None, False, None))
                el.append((U(c, (s_ * 0.92, 0.42, -0.06), 1.10), rh * 0.22, None, False, None))
        el += face_cut(c, 0.38 if fore else 0.35, face_w)
        el.append((U(c, (0, 0, -1.30)), rh * 1.05, (1.2, 1.2, 0.8), True, None))
        mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.018, thresh=0.6,
              target=target, rs=1.15)
    return f


def hair_bob(spec, c):
    """Chiara: shoulder-length bob, side parting, swept fringe."""
    rh = c['rh']
    el = [(U(c, (0, -0.04, 0.10)), rh * 1.10, (1.04, 1.04, 1.0), False, None)]
    for s in (-1, 1):
        for k, z in enumerate((-0.2, -0.65, -1.05, -1.30)):
            el.append((U(c, (s * (0.86 + 0.05 * k), -0.12 - 0.04 * k, z)), rh * (0.46 - 0.03 * k), (0.8, 1.0, 1.1), False, None))
    for k, z in enumerate((-0.3, -0.75, -1.10)):
        el.append((U(c, (0, -0.62 - 0.04 * k, z)), rh * 0.55, (1.45, 0.45, 1.0), False, None))
    el.append((U(c, (0.32, 0.68, 0.62), 1.10), rh * 0.40, (1.3, 0.8, 0.7), False, None))
    el += hair_fringe(c, 3, rh * 0.27, 0.56, 23, shell=1.10)
    el += face_cut(c, 0.28, 0.66)
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.02, thresh=0.6,
          target=1350, rs=1.15)


def hair_ear(spec, c):
    """Francesco: dark ear-length mop, heavy uneven fringe, curl lumps at the ends."""
    rh = c['rh']
    rnd = random.Random(7)
    el = [(U(c, (0, -0.04, 0.08)), rh * 1.14, (1.05, 1.05, 0.98), False, None)]
    # sides: four hanging locks each, with their own rounded ends
    for s_ in (-1, 1):
        for k, (y, z) in enumerate(((0.32, -0.12), (0.04, -0.30), (-0.28, -0.38), (-0.54, -0.44))):
            el.append((U(c, (s_ * (1.04 - 0.03 * k), y, z)), rh * 0.30, (0.55, 0.80, 1.45), False, None))
        for k, z in enumerate((-0.20, -0.46)):
            el.append((U(c, (s_ * 1.10, 0.10, z)), rh * 0.25, (0.55, 0.9, 0.9), False, None))
    # back: uneven ends
    for x, z in ((-0.48, -0.34), (-0.15, -0.42), (0.18, -0.36), (0.50, -0.30)):
        el.append((U(c, (x, -1.02 + 0.16 * abs(x), z)), rh * 0.31, (0.80, 0.60, 1.35), False, None))
    # heavy fringe: a full row over the forehead, uneven lengths, slight tilt
    for k, x in enumerate((-0.60, -0.36, -0.12, 0.12, 0.36, 0.60)):
        tilt = Quaternion((0, 1, 0), 0.22 * x)
        el.append((U(c, (x, 1.05, 0.46 - 0.05 * (k % 3)), 1.02), rh * 0.245,
                   (0.62, 0.55, 1.30), False, tilt))
    # crown curl lobes: round bumps along the top silhouette
    el += hair_crown(c, 5, rh * 0.30, 1.04, 31, spread=0.74)
    el += hair_lobes(c, 6, rh * 0.30, 1.02, -0.05, 0.42, 33, jit=0.03, arc=1.35)
    el += face_cut(c, 0.16, 0.64)
    el.append((U(c, (0, 0.1, -1.45)), rh * 0.9, (1.3, 1.3, 0.7), True, None))
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.018, thresh=0.6,
          target=1050, rs=1.15)


def hair_wavy(spec, c):
    """Elia: short dark wavy hair swept up and back in a few ridges."""
    rh = c['rh']
    el = [(U(c, (0, -0.08, 0.08)), rh * 1.55, (1.0, 1.04, 0.98), False, None)]
    for x in (-0.42, -0.05, 0.36):
        for t in (0.0, 0.33, 0.66, 1.0):
            a_ = math.radians(30 + 110 * t)             # from the forehead over the crown
            y, z = math.cos(a_) * 0.95, math.sin(a_) * 0.95
            q = Quaternion((1, 0, 0), math.atan2(-y, z))
            k = 1.05 + 0.10 * (1 - t)                    # higher at the front: swept up
            el.append((U(c, (x + 0.05 * math.sin(6 * t + x * 4), y, z), k), rh * 0.27, (0.85, 1.7, 0.75), False, q))
    el.append((U(c, (0.0, 0.62, 0.80), 1.10), rh * 0.30, (2.0, 0.9, 0.8), False, None))
    for s_ in (-1, 1):
        el.append((U(c, (s_ * 0.92, 0.48, 0.02), 1.02), rh * 0.27, None, False, None))
    el += face_cut(c, 0.38)
    el.append((U(c, (0, 0.0, -1.25)), rh * 1.0, (1.3, 1.3, 0.75), True, None))
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.016, thresh=0.95, target=940, rs=1.0,
          grow=1.05, center=c['head'])


def hair_crop(spec, c):
    """Taha: short crop, tight sides, defined hairline."""
    rh = c['rh']
    el = [(U(c, (0, -0.06, 0.14)), rh * 1.20, (0.95, 1.03, 1.0), False, None)]
    el += lumps(c, 10, 0.16, 0.99, lambda u: u.z > 0.45 and u.y < 0.7, 0.02, 66)
    el.append((U(c, (0, 1.12, -0.58)), rh * 1.0, (0.82, 0.55, 1.0), True, None))     # straight hairline
    for s_ in (-1, 1):                                                                # tight sides
        el.append((U(c, (s_ * 1.18, 0.0, -0.20)), rh * 0.55, (0.6, 1.4, 0.9), True, None))
    el.append((U(c, (0, 0.0, -1.2)), rh * 1.0, (1.3, 1.3, 0.8), True, None))
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.018, target=700,
          grow=1.05, center=c['head'])


def hair_messy(spec, c):
    """Saverio: short, slightly messy dark curls with distinct round lumps."""
    rh = c['rh']
    rnd = random.Random(91)
    el = [(U(c, (0, -0.05, 0.10)), rh * 1.10, (1.02, 1.03, 1.0), False, None)]
    el += hair_lobes(c, 9, rh * 0.30, 1.10, -0.10, 0.60, 92, jit=0.05)
    el += hair_crown(c, 4, rh * 0.27, 1.14, 95, spread=0.74)
    el += hair_fringe(c, 3, rh * 0.24, 0.58, 97, shell=1.12)
    el += face_cut(c, 0.40, 0.66)
    el.append((U(c, (0, 0.0, -1.2)), rh * 1.0, (1.3, 1.3, 0.8), True, None))
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.018, thresh=0.6,
          target=800, rs=1.15)


def hair_long(bandana=False, wavy=False):
    """Marco (bandana, long brown) and Andrea (long wavy light brown): hair past the shoulders."""
    def f(spec, c):
        rh = c['rh']
        el = [(U(c, (0, -0.06, 0.10)), rh * 1.18, (1.05, 1.06, 1.0), False, None)]
        for s in (-1, 1):
            for k, z in enumerate((-0.25, -0.75, -1.25, -1.70)):
                wob = (0.08 * (1 if k % 2 else -1)) if wavy else 0
                el.append((U(c, (s * (0.86 + 0.05 * k + wob), -0.25 - 0.05 * k, z)), rh * (0.40 - 0.035 * k), (0.7, 1.0, 1.15), False, None))
        for k, z in enumerate((-0.3, -0.8, -1.3, -1.75)):
            wob = (0.12 * (1 if k % 2 else -1)) if wavy else 0
            el.append((U(c, (wob, -0.86 - 0.06 * k, z)), rh * (0.55 - 0.04 * k), (1.45, 0.7, 1.0), False, None))
        if wavy:
            # Andrea: round wavy lobes on the crown and at the outline, a real
            # fringe of curls instead of the old flat blob, and thicker side
            # locks that close the temple gaps.
            el += hair_lobes(c, 10, rh * 0.40, 1.12, 0.10, 0.78, 41, jit=0.04, arc=1.35)
            el += hair_crown(c, 6, rh * 0.36, 1.18, 43, spread=0.74)
            el += hair_fringe(c, 5, rh * 0.30, 0.56, 45, shell=1.14)
            for s_ in (-1, 1):
                el.append((U(c, (s_ * 0.99, 0.58, 0.14), 1.10), rh * 0.28, None, False, None))
                el.append((U(c, (s_ * 1.03, 0.46, -0.24), 1.10), rh * 0.25, None, False, None))
                el.append((U(c, (s_ * 1.00, 0.56, -0.04), 1.09), rh * 0.26, None, False, None))
            el += face_cut(c, 0.24, 0.62)
            el.append((U(c, (0, 0.0, -1.35)), rh * 1.0, (1.2, 1.2, 0.8), True, None))
            mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.02, thresh=0.6,
                  target=900, rs=1.15)
            return
        el += face_cut(c, 0.22 if not bandana else 0.18, 0.66)
        mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.024, target=620,
              grow=1.05, center=c['head'])
        if bandana:
            band = mat('bandana', '#16161A', 0.6)
            head_band(c['n'] + '_bandana', U(c, (0, -0.02, 0.22), 1.0), rh * 1.08,
                      rh * 1.08 * 0.94, rh * 0.21, band, c['root'], seg=16)
            blob(c['n'] + '_bandana_knot', U(c, (0, -1.02, 0.16), 1.04),
                 (rh * 0.14, rh * 0.10, rh * 0.12), band, seg=6, rings=4, parent=c['root'])
            for s in (-1, 1):   # knot tails at the back
                capsule(f"{c['n']}_knot{s}", U(c, (0, -1.04, 0.12)), U(c, (s * 0.27, -1.22, -0.36)), rh * 0.06, rh * 0.09, band, parent=c['root'], sy=0.4)
    return f


def hair_bald(spec, c):
    return


def beard(kind):
    """kind: full (De Sensi), long (Andrea), short (Taha, Saverio), stubble (Vladimiro)."""
    def f(spec, c):
        rh, n = c['rh'], c['n']
        bm_ = spec.get('beard_m')
        if kind == 'stubble':
            bm_ = mat('stubble_' + n, spec['beard_c'], 0.9)
        depth = {'full': 1.0, 'long': 0.7, 'short': 0.25, 'stubble': 0.0}[kind]
        b_target = {'full': 500, 'long': 420, 'short': 210, 'stubble': 230}[kind]
        rk = {'short': 0.95, 'stubble': 0.90}.get(kind, 1.0)
        el = [(U(c, (0, 0.10, -0.40 - 0.08 * depth)), rh * (0.93 + 0.05 * depth) * rk, (1.0, 0.98, 0.80 + 0.12 * depth), False, None)]
        if depth > 0.5:   # chin volume
            el.append((U(c, (0, 0.55, -0.95 - 0.12 * depth), 0.9), rh * (0.30 + 0.12 * depth), (1.25, 0.9, 1.0), False, None))
        if kind != 'stubble':
            el.append((U(c, (0, 0.98, -0.30), 1.0), rh * 0.16, (2.0, 0.7, 0.55), False, None))      # moustache
        el.append((U(c, (0, 0.62, 0.36)), rh * 1.0, (1.25, 0.95, 0.64), True, None))            # clear the face above the moustache
        el.append((U(c, (0, -0.95, -0.15)), rh * 0.95, (1.4, 0.8, 1.2), True, None))           # and the back of the neck
        # No negative mouth pocket: on a beard this thin it punched straight
        # through to the skin and read as the pale patch on De Sensi, Andrea,
        # Saverio and Taha.  The mouth tube is drawn onto the beard instead.
        mball(n + '_beard', el, bm_, c['root'], res=0.018, rs=1.15, target=b_target)
        if kind == 'long':   # sideburns join the beard to the long hair
            for s in (-1, 1):
                blob(f'{n}_sideburn{s}', U(c, (s * 0.92, 0.60, -0.08)),
                     (rh * 0.15, rh * 0.10, rh * 0.30), bm_, seg=6, rings=4,
                     parent=c['root'])
    return f


# ---------------------------------------------------------------- clothing extras
def head_band(name, centre, rx, ry, height, m, parent, seg=14):
    """Flat fabric band around a head/neck (collar, bandana, hood ring).
    Cheaper than a four-sided torus and reads cleaner at this scale."""
    bm = bmesh.new()
    top, bot = [], []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        x, y = rx * math.cos(a), ry * math.sin(a)
        bot.append(bm.verts.new((x, y, -height / 2)))
        top.append(bm.verts.new((x, y, height / 2)))
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    bmesh.ops.translate(bm, vec=centre, verts=bm.verts)
    return make(name, bm, m, parent, organic=True)


def collar(colour, r=0.07, t=0.02):
    def f(spec, c):
        head_band(c['n'] + '_collar', c['neck'] + V((0, 0.0, -0.005)), r * c['wk'], r * c['wk'], 2.4 * t,
                  mat(c['n'] + '_collar', colour, 0.7) if isinstance(colour, str) else colour,
                  c['root'], seg=12)
    return f


def on_chest(c, dx, dz, out=0.0):
    """Point on the chest surface offset dx sideways and dz along the torso."""
    p = c['chest'] + V((dx, 0, 0)) + c['up'] * dz
    tr = c['tr']
    # push onto the ellipse surface for |dx|
    k = max(0.0, 1 - (dx / (tr * 1.12)) ** 2)
    return p + c['fwd'] * (tr * 0.82 * (math.sqrt(k) - 0.80) + out)


def v_panel(colour, depth=0.14, width=0.065):
    """Shirt/tee visible in the V of an open jacket."""
    def f(spec, c):
        m = mat(c['n'] + '_vpanel', colour, 0.8) if isinstance(colour, str) else colour
        top = c['neck'] + c['fwd'] * c['tr'] * 0.86 - c['up'] * 0.01
        bot = top - c['up'] * depth + c['fwd'] * 0.025
        capsule(c['n'] + '_vpanel', top, bot, width, 0.012, m, seg=8, rings=4, parent=c['root'], sy=0.35)
    return f


def shirt_panel(colour, depth=0.30, width=0.26, nx=10, nz=14):
    """Curved grid shirt front filling the open jacket.

    A vertex-colour bake can only carry a pattern as fine as the mesh, so the
    plaid gets a real 10 x 14 grid instead of a handful of capsule rings."""
    def f(spec, c):
        m = mat(c['n'] + '_shirtfront', colour, 0.8) if isinstance(colour, str) else colour
        bm = bmesh.new()
        rows = []
        for j in range(nz + 1):
            z = -depth / 2 + depth * j / nz
            row = []
            for i in range(nx + 1):
                x = -width / 2 + width * i / nx
                y = 0.008 * (1.0 - (2.0 * x / width) ** 2)
                row.append(bm.verts.new((x, y, z)))
            rows.append(row)
        for j in range(nz):
            for i in range(nx):
                bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(-math.radians(8), 3, 'X'))
        p = c['chest'] + c['fwd'] * 0.006 - c['up'] * 0.065
        bmesh.ops.translate(bm, vec=p, verts=bm.verts)
        make(c['n'] + '_shirtfront', bm, m, c['root'], organic=True)
    return f


def lapels(colour):
    def f(spec, c):
        m = mat(c['n'] + '_lapel', colour, 0.6) if isinstance(colour, str) else colour
        for s in (-1, 1):
            a = c['neck'] + c['fwd'] * c['tr'] * 0.97 + V((s * 0.045, 0, 0)) - c['up'] * 0.01
            b = a - c['up'] * 0.16 + V((-s * 0.035, 0, 0)) + c['fwd'] * 0.03
            capsule(f"{c['n']}_lapel{s}", a, b, 0.022, 0.012, m, seg=6, rings=2, parent=c['root'], sy=0.5)
    return f


def logo(colour, w=0.045, h=0.035, dx=0.045):
    def f(spec, c):
        p = on_chest(c, dx, 0.02, 0.004)
        rbox(c['n'] + '_logo', (w, 0.006, h), p, mat(c['n'] + '_logo', colour, 0.6), r=0, seg=1, parent=c['root'])
    return f


def print_disc(colour, r=0.07):
    def f(spec, c):
        p = on_chest(c, 0.0, -0.02, 0.004)
        blob(c['n'] + '_print', p, (r, 0.008, r * 0.9), mat(c['n'] + '_print', colour, 0.8), seg=8, rings=4, parent=c['root'])
        blob(c['n'] + '_print2', p + c['fwd'] * 0.006 + c['up'] * 0.01, (r * 0.45, 0.006, r * 0.4), mat(c['n'] + '_print2', '#E9E9EC', 0.8), seg=6, rings=3, parent=c['root'])
    return f


def bananas(spec, c):
    yel = mat('banana', '#FFD43B', 0.5)
    tip = mat('banana_tip', '#5A4A1E', 0.6)
    stem = mat('banana_stem', '#7A8F3A', 0.6)
    for k, (dx, dz, s) in enumerate(((0.03, 0.03, 1.25), (-0.07, -0.05, 0.85))):
        pts = []
        for i in range(7):
            t = i / 6
            pts.append(on_chest(c, dx + (t - 0.5) * 0.13 * s, dz + (0.30 - (t - 0.5) ** 2) * 0.12 * s - 0.03 * s, 0.010))
        tube(f"{c['n']}_banana{k}", pts, [0.010 * s, 0.018 * s, 0.024 * s, 0.025 * s, 0.022 * s, 0.016 * s, 0.009 * s], yel, sides=4, parent=c['root'])
        blob(f"{c['n']}_btip{k}", pts[0], 0.010 * s, tip, seg=6, rings=3, parent=c['root'])
        blob(f"{c['n']}_bstem{k}", pts[-1], (0.008 * s, 0.008 * s, 0.016 * s), stem, seg=6, rings=3, parent=c['root'])


def hood(colour):
    def f(spec, c):
        m = mat(c['n'] + '_hood', colour, 0.8) if isinstance(colour, str) else colour
        head_band(c['n'] + '_hoodring', c['neck'] + V((0, -0.025, 0.0)), 0.085 * c['wk'],
                  0.085 * c['wk'] * 1.1, 0.07, m, c['root'], seg=12)
        blob(c['n'] + '_hoodback', c['neck'] - c['fwd'] * 0.10 - c['up'] * 0.05, (0.12, 0.05, 0.10), m, seg=8, rings=4, parent=c['root'])
        for s in (-1, 1):
            a = c['neck'] + c['fwd'] * c['tr'] * 0.75 + V((s * 0.03, 0, 0)) - c['up'] * 0.02
            capsule(f"{c['n']}_string{s}", a, a - c['up'] * 0.10 + c['fwd'] * 0.02, 0.006, 0.006, PLASTIC_W, seg=4, rings=2, parent=c['root'])
        p = c['belly'] + c['fwd'] * 0.012
        rbox(c['n'] + '_pocket', (0.16, 0.02, 0.07), p, mat(c['n'] + '_hpocket', colour, 0.8) if isinstance(colour, str) else colour, r=0.012, seg=1, parent=c['root'])
    return f


def zipper(spec, c):
    a = c['neck'] + c['fwd'] * c['tr'] * 0.82
    b = c['belly'] + c['fwd'] * 0.006 - c['up'] * 0.05
    capsule(c['n'] + '_zip', a, b, 0.005, 0.005, SILVER, seg=4, rings=2, parent=c['root'])


def waist_bag(spec, c):
    blk = mat('waistbag', '#18181B', 0.5)
    neon = mat('neon', '#C6F23A', 0.5)
    p = c['belly'] + c['fwd'] * 0.03 + V((0.03, 0, -0.02))
    rbox(c['n'] + '_wbag', (0.20, 0.07, 0.09), p, blk, r=0.03, seg=1, parent=c['root'])
    rbox(c['n'] + '_wbag_zip', (0.17, 0.01, 0.012), p + c['fwd'] * 0.036 + V((0, 0, 0.02)), neon, r=0, seg=1, parent=c['root'])
    sh = c['neck'] + V((-0.10, 0, -0.03))
    tube(c['n'] + '_strap', [p + V((0.08, 0, 0.02)), on_chest(c, 0.0, 0.02, 0.01), sh + c['fwd'] * 0.06, sh - c['fwd'] * 0.06,
                             c['pel'] - c['fwd'] * 0.10 + V((0.06, 0, 0.12))], 0.008, blk, sides=4, parent=c['root'])


def earring(spec, c):
    torus(c['n'] + '_earring', U(c, (-1.0, -0.02, -0.38), 1.0), 0.022 * c['rh'] / 0.235 * 1.0, 0.006, GOLD, seg=6, sides=4, axis='X', parent=c['root'])


def piercings(spec, c):
    for s, z in ((-1, -0.30), (1, -0.30), (1, -0.10), (-1, -0.16)):
        blob(f"{c['n']}_pierce{s}{z}", U(c, (s * 1.0, 0.06, z), 1.03), 0.035 * c['rh'], SILVER, seg=5, rings=3, parent=c['root'])
    blob(c['n'] + '_brow_ring', U(c, (0.52, 0.78, 0.30), 1.04), 0.03 * c['rh'], SILVER, seg=5, rings=3, parent=c['root'])
    blob(c['n'] + '_lip_ring', U(c, (0.14, 0.95, -0.52), 1.01), 0.028 * c['rh'], SILVER, seg=5, rings=3, parent=c['root'])


def gorilla(name, parent, loc, s=1.0):
    fur = mat('gorilla', '#26232A', 0.9)
    fc = mat('gorilla_face', '#8C7468', 0.8)
    g = empty(name, loc, 0, parent=parent)
    blob(name + '_b', (0, 0, 0), (0.028 * s, 0.024 * s, 0.032 * s), fur, seg=5, rings=3, parent=g)
    blob(name + '_h', (0, 0.004, 0.036 * s), 0.021 * s, fur, seg=5, rings=3, parent=g)
    blob(name + '_f', (0, 0.017 * s, 0.032 * s), (0.013 * s, 0.008 * s, 0.011 * s), fc, seg=6, rings=3, parent=g)
    for k in (-1, 1):
        blob(f'{name}_e{k}', (k * 0.007 * s, 0.02 * s, 0.043 * s), 0.0035 * s, EYE, seg=4, rings=3, parent=g)
        capsule(f'{name}_a{k}', (k * 0.022 * s, 0, 0.014 * s), (k * 0.032 * s, 0.006 * s, -0.022 * s), 0.008 * s, 0.007 * s, fur, seg=6, rings=2, parent=g)


def denim_bag(parent, loc, ang=0.0):
    denim = mat('denim', '#4F7FC0', 0.85)
    dd = mat('denim_dark', '#3A639E', 0.85)
    bag = empty('francesco_bag', loc, ang, parent=parent)
    rbox('bag_body', (0.28, 0.08, 0.24), (0, 0, -0.15), denim, r=0.03, seg=2, parent=bag)
    rbox('bag_flap', (0.285, 0.085, 0.10), (0, 0.003, -0.08), dd, r=0.025, seg=2, parent=bag)
    for k, (gx, gz) in enumerate(((-0.09, -0.30), (0.0, -0.33), (0.09, -0.29))):
        capsule(f'g_str{k}', (gx, 0.05, -0.22), (gx, 0.05, gz + 0.06), 0.002, 0.002, CABLE, seg=4, rings=2, parent=bag)
        gorilla(f'gorilla{k}', bag, (gx, 0.05, gz), 1.25)
    return bag


def francesco_bag_worn(spec, c):
    if c['seated']:
        return
    sh = c['neck'] + V((0.11, 0, -0.03))
    hip = c['pel'] + V((-0.17, 0.0, 0.0))
    tube('francesco_strap', [sh - c['fwd'] * 0.07, sh + c['fwd'] * 0.07, on_chest(c, 0.0, -0.05, 0.012), hip + c['fwd'] * 0.05], 0.009,
         mat('denim', '#4F7FC0', 0.85), sides=4, parent=c['root'])
    denim_bag(c['root'], hip + V((-0.03, 0.02, 0.10)), -0.3)


def marker_hand(spec, c):
    if c['seated']:
        return
    w = c.get('wrist1')
    capsule(c['n'] + '_marker', w + V((0, 0.02, 0.03)), w + V((0, 0.06, 0.10)), 0.01, 0.01, INK_B, seg=6, rings=2, parent=c['root'])


# ---------------------------------------------------------------- the roster
SKIN = {'a': '#F7CFAE', 'b': '#F3C29C', 'c': '#E3A57D', 'd': '#F1BE96', 'e': '#F5C7A4'}
def hair_mat(name, colour, rough=0.6, coat=0.1, cool=False):
    """Hair: one flat base colour, no procedural streaks.

    The streak/noise albedo used to bake into the vertex colours at the hair's
    vertex density and aliased into big light/dark facets.  All the shading the
    hair needs now comes from the baked light on the smooth normals."""
    if name in MATS:
        return MATS[name]
    m = mat(name, colour, rough, coat=coat)
    if cool:   # a hint of blue in near-black hair, as in the mockup
        base = C(colour)
        _bsdf(m).inputs['Base Color'].default_value = (
            base[0], min(1.0, base[1] * 1.04), min(1.0, base[2] * 1.16), 1)
    return m


HAIR = lambda n, c, r=0.6, coat=0.1: hair_mat('hair_' + n, c, r, coat)
BLACK_HAIR = hair_mat('hair_black', '#1E1A1A', 0.55, 0.08)   # near-black, soft broken sheen
DARK_HAIR = hair_mat('hair_dark', '#231A15', 0.55, 0.1)
SNEAKER = mat('sneaker', '#FAFAF8', 0.5)
SOLE = mat('sole', '#D9D9D6', 0.6)
DARK_SHOE = mat('dark_shoe', '#25221F', 0.45)
FRAME = mat('frame', '#15151A', 0.3)
FRAME_THIN = mat('frame_thin', '#3A3A44', 0.3, 0.5)
FRAME_GOLD = mat('frame_gold', '#C89B4A', 0.25, 0.8)


def tee(c_):
    return lambda ctx: mat('tee_' + ctx['n'], c_, 0.8)


ROSTER = {
    'lorenzo': dict(name='lorenzo', label='Lorenzo', real=1.75, skin=SKIN['a'], hair=hair_curly(14, 0.27, 1.12, 0.03, 11, cap=1.02, tall=0.20, fore=True, target=1300), hair_m=DARK_HAIR,
                    top=lambda c: zsplit_mat('fleece_lorenzo', '#22306A', '#22306A', 99,
                                             band=(c['neck'].z - 0.20, c['neck'].z - 0.06, lin('#1DB5B0'))),
                    upper=mat('fleece_teal', '#1DB5B0', 0.9), forearm=mat('fleece_navy', '#22306A', 0.9),
                    pants=mat('light_trousers', '#E3DCCB', 0.8), shoes=SNEAKER, soles=SOLE,
                    extras=[collar('#22306A', 0.072, 0.024), logo('#F3D34A', 0.03, 0.022, -0.05)]),
    'matteo': dict(name='matteo', label='Matteo', real=1.75, skin=SKIN['b'], hair=hair_curly(18, 0.31, 1.14, 0.04, 22, cap=1.02, tall=1.0, fore=True, temple=True, face_w=0.60, target=1550), hair_m=BLACK_HAIR, hide_ears=True,
                   top=lambda c: zsplit_mat('track_matteo', '#6E9C9F', '#F6F6F3', c['pel'].z + 0.5 * (c['neck'].z - c['pel'].z), pattern=lin('#2B3557')),
                   upper=zsplit_mat('track_sleeve', '#6E9C9F', '#F6F6F3', 0.0, pattern=lin('#2B3557')),
                   forearm=mat('track_teal', '#6E9C9F', 0.7), cuff=mat('track_cuff', '#4C7477', 0.7),
                   pants=mat('green_trousers', '#1E4A36', 0.85), shoes=SNEAKER, soles=SOLE,
                   extras=[collar('#6E9C9F', 0.075, 0.026), zipper]),
    'chiara': dict(name='chiara', label='Chiara', real=1.50, skin=SKIN['e'], hair=hair_bob, hair_m=HAIR('chiara', '#6E4128'), hide_ears=True,
                   glasses=FRAME_GOLD, top=tee('#FFFFFF'), short_sleeve=True, pockets=mat('cargo_pocket', '#2E2E33', 0.85),
                   pants=mat('cargo_black', '#232327', 0.85), shoes=mat('sneaker_sage', '#A9BDB2', 0.6), soles=SOLE,
                   brow_m=HAIR('chiara_brow', '#4A2A18')),
    'francesco': dict(name='francesco', label='Francesco', real=1.88, skin=SKIN['d'], hair=hair_ear, hair_m=BLACK_HAIR, glasses=FRAME, hide_ears=True,
                glasses_shape='rect', torso_rings=13, top=lambda c: stripes_mat('stripes_francesco', '#F7F7F4', '#1E2A5A', 14, 'Z', 0.5),
                pants=mat('black_jeans', '#1E2230', 0.8), shoes=mat('boots', '#141414', 0.4), soles=mat('boot_sole', '#2A2A2A', 0.6),
                extras=[piercings, francesco_bag_worn, collar('#25305C', 0.07, 0.018)]),
    'vladimiro': dict(name='vladimiro', label='Vladimiro', real=1.75, skin=SKIN['b'], hair=hair_curly(14, 0.30, 1.13, 0.05, 33, cap=1.08, tall=0.10, fore=True, temple=True, face_w=0.62, target=1300), hair_m=HAIR('vlad', '#5A3620'), hide_ears=True,
                      beard=beard('stubble'), beard_c='#B98468', mouth_k=1.07, top=tee('#1C1C20'),
                      pants=mat('khaki', '#C9A56C', 0.8), shoes=mat('grey_shoe', '#8C929C', 0.6), soles=SOLE,
                      extras=[collar('#1C1C20', 0.07, 0.022), logo('#FFFFFF', 0.05, 0.04, 0.0)]),
    'elia': dict(name='elia', label='Elia', real=1.75, skin=SKIN['a'], hair=hair_wavy, hair_m=DARK_HAIR, hide_ears=True,
                 top=lambda c: mat('blazer', '#1A1A1F', 0.55), cuff=plaid_mat('check_red', '#5C1220', '#8E2433', '#1A0A10', 9),
                 pants=mat('jeans_elia', '#3E5C8E', 0.8), shoes=SNEAKER, soles=SOLE,
                 extras=[shirt_panel(plaid_mat('check_elia', '#5A1020', '#9C2C40', '#240810', 9), 0.30, 0.26), lapels('#2A2A31')]),
    'marco': dict(name='marco', label='Marco', real=1.75, skin=SKIN['d'], hair=hair_long(bandana=True), hair_m=HAIR('marco', '#5E3B22'), hide_ears=True,
                  glasses=FRAME_THIN, top=tee('#B8BABF'), short_sleeve=True, arm_m=mat('longsleeve', '#18181C', 0.8),
                  pants=mat('grey_cargo', '#6F7074', 0.85), pockets=mat('grey_pocket', '#5F6064', 0.85),
                  shoes=DARK_SHOE, soles=SOLE, extras=[print_disc('#E2E2E7', 0.085), waist_bag, collar('#2A2A2E', 0.068, 0.014)]),
    'andrea': dict(name='andrea', label='Andrea', real=1.75, skin=SKIN['a'], hair=hair_long(wavy=True), hair_m=HAIR('andrea', '#A67A4C', 0.45), hide_ears=True, hairbase_r=1.09,
                   beard=beard('long'), beard_m=HAIR('andrea_beard', '#8B623E', 0.6, 0.2), brow_m=HAIR('andrea_brow', '#6E4A2C'),
                   top=lambda c: mat('hoodie_blue', '#7DB4E6', 0.85), pants=mat('light_jeans', '#B3CBE3', 0.8),
                   shoes=mat('black_sneaker', '#1C1C1F', 0.5), soles=SOLE, stripe_shoe=SNEAKER,
                   extras=[hood('#7DB4E6'), earring, logo('#8CE04A', 0.08, 0.025, 0.0)]),
    'taha': dict(name='taha', label='Taha', real=1.78, skin=SKIN['c'], hair=hair_crop, hair_m=BLACK_HAIR, glasses=FRAME, glasses_shape='rect',
                 beard=beard('short'), beard_m=BLACK_HAIR, top=lambda c: mat('leather', '#141418', 0.25, coat=0.8),
                 pants=mat('dark_jeans', '#1F2740', 0.8), shoes=DARK_SHOE, soles=mat('dark_sole', '#3A3A3A', 0.6),
                 extras=[v_panel('#9A9CA3', 0.15, 0.06), lapels(mat('leather_lapel', '#1E1E24', 0.3, coat=0.8)), zipper]),
    'desensi': dict(name='desensi', label='De Sensi', real=1.98, skin=SKIN['b'], hair=hair_bald, glasses=FRAME, glasses_shape='rect',
                    beard=beard('full'), beard_m=HAIR('ds_beard', '#5A3824', 0.6, 0.2), brow_m=HAIR('ds_brow', '#4A2E1E'),
                    top=lambda c: plaid_mat('flannel_ds', '#8B5A2B', '#E7B83C', '#2C4C8C', 7),
                    pants=mat('jeans_ds', '#3D5F98', 0.8), shoes=mat('brown_shoe', '#7A4A28', 0.5), soles=mat('brown_sole', '#3A2516', 0.6),
                    extras=[collar(plaid_mat('flannel_ds', '#8B5A2B', '#E7B83C', '#2C4C8C', 7), 0.075, 0.022), marker_hand]),
    'saverio': dict(name='saverio', label='Saverio', real=1.75, skin=SKIN['a'], hair=hair_messy, hair_m=DARK_HAIR, glasses=FRAME_THIN,
                    beard=beard('short'), beard_m=DARK_HAIR, top=tee('#8DB7E0'), short_sleeve=True,
                    pants=mat('beige', '#DCCDAE', 0.8), shoes=mat('light_shoe', '#E9E4DA', 0.6), soles=SOLE,
                    extras=[bananas, collar('#7AA3CC', 0.068, 0.014)]),
}
FACES = {'lorenzo': {'es': 0.95, 'ex': 0.23, 'bt': 0.9, 'ba': 0.02, 'fw': 0.95, 'fz': 1.03, 'smile': 'closed', 'w': 1.05, 'nose': 1.2}, 'matteo': {'es': 0.92, 'ex': 0.24, 'bt': 0.9, 'ba': 0.0, 'fw': 0.98, 'smile': 'soft', 'w': 0.95, 'nose': 1.0}, 'chiara': {'es': 1.0, 'ex': 0.23, 'bt': 0.65, 'ba': 0.03, 'fw': 0.97, 'smile': 'gentle', 'nose': 0.8}, 'francesco': {'es': 0.92, 'ex': 0.24, 'bt': 0.85, 'fw': 0.95, 'fz': 1.04, 'smile': 'closed', 'w': 0.85}, 'vladimiro': {'es': 0.90, 'ex': 0.25, 'bt': 0.95, 'ba': 0.04, 'fw': 1.05, 'smile': 'soft', 'w': 1.05, 'eh': 0.95}, 'elia': {'es': 0.88, 'ex': 0.23, 'bt': 0.9, 'ba': -0.03, 'fw': 0.96, 'fz': 1.03, 'smile': 'gentle', 'w': 1.0}, 'marco': {'es': 0.95, 'ex': 0.24, 'bt': 0.85, 'ba': 0.02, 'smile': 'closed', 'w': 1.0}, 'andrea': {'es': 1.0, 'ex': 0.25, 'bt': 0.9, 'ba': 0.02, 'fw': 1.04, 'smile': 'closed', 'w': 1.0}, 'taha': {'es': 0.90, 'ex': 0.24, 'bt': 1.0, 'ba': -0.03, 'fw': 1.02, 'smile': 'closed', 'w': 0.85}, 'desensi': {'es': 0.90, 'ex': 0.24, 'bt': 0.9, 'ba': 0.02, 'fz': 1.05, 'smile': 'closed', 'w': 1.15}, 'saverio': {'es': 0.95, 'ex': 0.24, 'bt': 0.9, 'ba': 0.03, 'smile': 'soft', 'w': 0.95}}
for _n, _f in FACES.items():
    ROSTER[_n]['face'] = _f
ORDER = ['lorenzo', 'matteo', 'chiara', 'francesco', 'vladimiro', 'elia', 'marco', 'andrea', 'taha', 'desensi', 'saverio']

# ================================================================= SCENES
SEATS = {   # seat: (x centre cm, row, person, monitor kind, red chair)
    1: (45, 'top', 'lorenzo', 'ultra', True), 2: (125, 'top', 'andrea', 'ultra', True),
    3: (402, 'top', 'marco', 'ultra', True), 4: (485, 'top', 'francesco', 'ultra', False),
    5: (560, 'top', 'vladimiro', 'ultra', False),
    6: (45, 'bot', 'matteo', 'ultra', True), 7: (125, 'bot', 'elia', 'laptop', True),
    8: (402, 'bot', 'chiara', 'ultra', True),
    9: (485, 'bot', None, 'flat', False), 10: (560, 'bot', 'taha', 'ultra', False),
}
EDGE = {('top', 'L'): 106, ('top', 'C'): 110, ('top', 'R'): 108, ('bot', 'L'): 274, ('bot', 'C'): 270, ('bot', 'R'): 272}


def build_desks_and_people():
    desk('desk_A', 5, 106, 160, 80)
    desk('desk_B', 5, 194, 160, 80)
    desk('desk_C', 362, 110, 79, 160)
    desk('desk_D', 443, 108, 157, 80)
    desk('desk_E', 443, 192, 157, 80)
    for seat, (xc, row, who, kind, red) in SEATS.items():
        block = 'L' if xc < 200 else ('C' if xc < 440 else 'R')
        edge = EDGE[(row, block)]
        if row == 'top':
            root = empty(f'seat_{seat}', L(xc, edge - 25), math.pi)
        else:
            root = empty(f'seat_{seat}', L(xc, edge + 25), 0.0)
        kb_y = 0.36
        turn = 0.0 if who else 0.35
        if who is None:   # the free seat: chair pushed back and turned
            ch_root = empty(f'chair9_root', (0.05, -0.12, 0), 0, parent=root)
            chair(f'chair_{seat}', ch_root, red, turn)
        else:
            chair(f'chair_{seat}', root, red)
        dark = seat in (4, 5, 6, 10)
        keyboard(f'kb_{seat}', root, (0, kb_y, 0.75), dark=dark, mouse_side=-1 if seat == 4 else 1)
        if kind == 'ultra':
            monitor(f'mon_{seat}', empty(f'mon_at_{seat}', (0, 0.25 + 0.60, 0.75), math.pi, parent=root), 'ultra', seat)
        elif kind == 'flat':
            monitor(f'mon_{seat}', empty(f'mon_at_{seat}', (0, 0.25 + 0.58, 0.75), math.pi, parent=root), 'flat', seat)
        else:
            laptop(f'laptop_{seat}', empty(f'lap_at_{seat}', (0.0, 0.25 + 0.46, 0.75), math.pi, parent=root), (0, 0, 0), '#2F3238')
        curve(f'cable_{seat}', [(0.10, 0.83, 0.755), (0.16, 0.80, 0.745), (0.18, 0.82, 0.40), (0.20, 0.80, 0.01)], 0.005, CABLE, parent=root)
        if who:
            hz = 0.75 + 0.035
            person(ROSTER[who], root, True, hands={-1: (-0.09, kb_y - 0.01, hz), 1: (0.10, kb_y, hz)})
    # desk props per seat (seat-local: x right, y towards the monitor)
    props = {
        1: lambda r: (mug('mug_1', r, (0.30, 0.45, 0.75), MUGS[1]), paper('pap_1', r, (-0.25, 0.50, 0.75), 0.3)),
        2: lambda r: (mug('mug_2', r, (-0.30, 0.42, 0.75), MUGS[0]), plant('plant_2', r, (0.30, 0.62, 0.75))),
        3: lambda r: (mug('mug_3', r, (0.27, 0.40, 0.75), MUGS[2]), bottle('bottle_3', r, (-0.27, 0.55, 0.75), mat('bottle_pink', '#FF8FB1', 0.3, coat=0.5))),
        4: lambda r: (headphones('hp_4', r, (0.26, 0.55, 0.75), mat('hp_black', '#1C1C20', 0.4)), mug('mug_4', r, (-0.10, 0.62, 0.75), MUGS[4]),
                      plant('plant_4', r, (-0.30, 0.66, 0.75))),
        5: lambda r: (mug('mug_5', r, (0.28, 0.42, 0.75), MUGS[3]), paper('pap_5', r, (-0.27, 0.50, 0.75), -0.2, 3)),
        6: lambda r: (mug('mug_6', r, (0.27, 0.44, 0.75), MUGS[2]), paper('pap_6', r, (-0.25, 0.52, 0.75), 0.4)),
        7: lambda r: (bottle('bottle_7', r, (0.28, 0.55, 0.75), mat('bottle_steel', '#C9CED6', 0.25, 0.8)), mug('mug_7', r, (-0.30, 0.40, 0.75), MUGS[0])),
        8: lambda r: (mug('mug_8', r, (-0.27, 0.42, 0.75), MUGS[1]), paper('pap_8', r, (0.22, 0.58, 0.75), 0.2)),
        9: lambda r: (paper('pap_9', r, (0.10, 0.40, 0.75), -0.4, 3),),
        10: lambda r: (mug('mug_10', r, (0.28, 0.42, 0.75), MUGS[4]), headphones('hp_10', r, (-0.28, 0.55, 0.75), mat('hp_red', '#E2362C', 0.4))),
    }
    for s, f in props.items():
        f(bpy.data.objects[f'seat_{s}'])
    # Elia's denim? no: Francesco's denim bag hangs on chair 4
    ch4 = bpy.data.objects['seat_4']
    denim_bag(ch4, (0.12, -0.34, 0.80), math.pi)


def build_objects_column():
    # plumjuice cart: x 165-225, ry 85-145, 110 high
    pj = empty('plumjuice', L(195, 115))
    purple = mat('plum', '#7A3FB0', 0.4, coat=0.4)
    plum2 = mat('plum2', '#B067E0', 0.4)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(f'pj_post{sx}{sy}', (sx * 0.27, sy * 0.27, 0.03), 0.012, 1.0, METAL, seg=6, parent=pj)
            blob(f'pj_wheel{sx}{sy}', (sx * 0.25, sy * 0.25, 0.025), 0.025, PLASTIC, seg=6, rings=4, parent=pj)
    for k, z in enumerate((0.12, 0.55, 0.98)):
        rbox(f'pj_shelf{k}', (0.58, 0.58, 0.025), (0, 0, z), mat('pj_shelf', '#E9E6F2', 0.4), r=0.008, parent=pj)
    for i in range(3):   # juice cartons
        for j in range(2):
            rbox(f'pj_carton{i}{j}', (0.10, 0.07, 0.20), (-0.17 + i * 0.13, -0.12 + j * 0.14, 0.235), purple if (i + j) % 2 == 0 else plum2, r=0.008, parent=pj)
    for i in range(0, 5, 2):   # bottles on top
        bottle(f'pj_bottle{i}', pj, (-0.20 + i * 0.10, -0.08 + 0.08 * (i % 2), 0.995), purple)
    rbox('pj_crate', (0.40, 0.30, 0.16), (0, 0.05, 0.645), mat('crate', '#FFB547', 0.6), r=0.01, parent=pj)
    for i in range(4):
        blob(f'pj_plum{i}', (-0.12 + i * 0.08, 0.05, 0.74), 0.04, mat('plum_fruit', '#5B2A86', 0.35, coat=0.6), seg=8, rings=5, parent=pj)
    # sign facing the passage (+x), blank: no object labels in the app
    cyl('pj_signpost', (0, 0, 1.0), 0.012, 0.22, METAL, seg=6, parent=pj)
    rbox('pj_sign', (0.44, 0.44, 0.11), (0, 0, 1.27), mat('pj_signboard', '#6A2FA0', 0.5), r=0.012, parent=pj)
    # tree desk x 165-225, ry 150-200 with the little Christmas tree
    td = desk('tree_desk', 165, 150, 60, 50)
    tr = empty('xmas_tree', (0.0, -0.02, 0.75), 0, parent=td)
    cyl('tree_pot', (0, 0, 0), 0.07, 0.10, mat('tree_pot', '#D63A2F', 0.4, coat=0.5), seg=10, r2=0.08, parent=tr)
    green = mat('tree_green', '#1F8F4E', 0.6)
    for k, (z, r, h) in enumerate(((0.10, 0.20, 0.22), (0.24, 0.16, 0.20), (0.37, 0.11, 0.17))):
        cyl(f'tree_layer{k}', (0, 0, z), r, h, green, seg=10, r2=0.0, parent=tr)
    star = mat('star', '#FFD43B', 0.3, emit=1.5)
    blob('tree_star', (0, 0, 0.56), (0.035, 0.015, 0.035), star, seg=6, rings=4, parent=tr)
    bulbs = [mat('bulb_y', '#FFE38A', 0.3, emit=4.0), mat('bulb_r', '#FF5A5A', 0.3, emit=3.0), mat('bulb_b', '#6FC3FF', 0.3, emit=3.0)]
    rnd = random.Random(5)
    for k in range(22):
        z = rnd.uniform(0.13, 0.48)
        rr = max(0.02, 0.20 * (1 - (z - 0.10) / 0.45)) * 0.92
        a = rnd.uniform(0, 2 * math.pi)
        blob(f'bulb{k}', (rr * math.cos(a), rr * math.sin(a), z), 0.013, bulbs[k % 3], seg=5, rings=3, parent=tr)
    for k in range(5):
        a = k * 1.3
        blob(f'bauble{k}', (0.15 * math.cos(a), 0.15 * math.sin(a), 0.16 + 0.03 * k), 0.022, GOLD if k % 2 else mat('bauble_r', '#E2362C', 0.2, coat=0.8), seg=8, rings=4, parent=tr)
    light = bpy.data.lights.new('tree_glow', 'POINT')
    light.energy = 6
    light.color = (1.0, 0.8, 0.5)
    light.shadow_soft_size = 0.2
    lo = bpy.data.objects.new('tree_glow', light)
    COL.objects.link(lo)
    lo.parent = tr
    lo.location = (0.0, 0.0, 0.32)
    gift = mat('gift', '#E2362C', 0.5)
    rbox('gift', (0.10, 0.10, 0.08), (-0.18, 0.10, 0.79), gift, r=0.01, parent=td)
    rbox('gift_ribbon', (0.105, 0.02, 0.085), (-0.18, 0.10, 0.79), GOLD, r=0.005, parent=td)
    # 3D printer on a low cabinet x 165-225, ry 205-245
    pr = empty('printer', L(195, 225))
    rbox('pr_cab', (0.56, 0.40, 0.40), (0, 0, 0.20), PLASTIC_W, r=0.01, parent=pr)
    rbox('pr_cab_door', (0.012, 0.36, 0.34), (0.285, 0, 0.21), WALL_CAP, r=0.004, parent=pr)
    orange = mat('printer_orange', '#FF7A1A', 0.4)
    for sx in (-1, 1):
        rbox(f'pr_z{sx}', (0.04, 0.04, 0.42), (0.0, sx * 0.17, 0.61), orange, r=0.008, parent=pr)
    rbox('pr_xbar', (0.04, 0.38, 0.05), (0.0, 0, 0.66), PLASTIC, r=0.008, parent=pr)
    rbox('pr_head', (0.07, 0.06, 0.07), (0.02, 0.05, 0.62), orange, r=0.01, parent=pr)
    rbox('pr_base', (0.40, 0.34, 0.05), (0, 0, 0.425), PLASTIC, r=0.01, parent=pr)
    rbox('pr_bed', (0.30, 0.26, 0.012), (0.03, 0, 0.46), mat('pr_bed', '#2B2E35', 0.2, 0.6), r=0.004, parent=pr)
    blob('pr_part', (0.04, 0.0, 0.50), (0.04, 0.04, 0.035), mat('pla_teal', '#22C3B0', 0.4), seg=8, rings=4, parent=pr)
    rbox('pr_screen', (0.012, 0.08, 0.05), (0.21, -0.10, 0.44), screen_mat('screen_pr', '#38E1C4', '#FFB547'), r=0.003, parent=pr)
    cyl('pr_spool', (-0.12, 0.0, 0.78), 0.09, 0.05, mat('spool', '#FF5FA2', 0.5), seg=12, rot=('X', math.pi / 2), parent=pr)
    # small side desk x 165-225, ry 245-275 with filament and a toolbox
    sd = desk('small_desk', 165, 247, 60, 28)
    for k, col in enumerate(('#3E7BFA', '#FFC93C', '#7CFF8A')):
        cyl(f'sd_spool{k}', (-0.18 + k * 0.17, 0, 0.75), 0.07, 0.06, mat(f'spool{k}', col, 0.5), seg=10, parent=sd)
    rbox('toolbox', (0.14, 0.10, 0.08), (0.20, 0.0, 0.83), mat('toolbox', '#E2362C', 0.4), r=0.01, parent=sd)


def build_drawers_column():
    def drawers(name, ry, d):
        dr = empty(name, L(337, ry + d / 2))
        rbox(name + '_body', (0.48, d / 100 - 0.01, 0.65), (0, 0, 0.325), PLASTIC_W, r=0.01, parent=dr)
        for k in range(3):
            z = 0.12 + k * 0.19
            rbox(f'{name}_front{k}', (0.012, d / 100 - 0.05, 0.17), (-0.245, 0, z + 0.03), WALL_CAP, r=0.004, parent=dr)
            rbox(f'{name}_handle{k}', (0.015, 0.12, 0.015), (-0.255, 0, z + 0.09), METAL, r=0.005, parent=dr)
        return dr
    d1 = drawers('drawers_top', 110, 45)
    d2 = drawers('drawers_bot', 225, 45)
    plant('plant_dr', d1, (0.05, 0.0, 0.65), big=True)
    paper('pap_dr', d2, (0.02, 0.0, 0.65), 0.5, 3)
    mug('mug_dr', d2, (-0.12, 0.10, 0.65), MUGS[3])
    # grecale and maestrale: FPGA computers, front towards the passage (-x)
    blue_led = mat('led_blue', '#4FD8FF', 0.3, emit=4.0)
    green_led = mat('led_green', '#7CFF8A', 0.3, emit=4.0)
    case = mat('case', '#3A3F4A', 0.35, 0.3)
    front = mat('case_front', '#262A33', 0.3)
    for name, ry, acc in (('grecale', 155, blue_led), ('maestrale', 190, green_led)):
        g = empty(name, L(337, ry + 17.5))
        rbox(name + '_case', (0.46, 0.32, 0.60), (0.0, 0, 0.30), case, r=0.015, parent=g)
        rbox(name + '_front', (0.012, 0.29, 0.56), (-0.233, 0, 0.30), front, r=0.006, parent=g)
        for k in range(6):
            rbox(f'{name}_vent{k}', (0.004, 0.22, 0.012), (-0.24, 0, 0.12 + k * 0.03), mat('vent', '#4B5160', 0.4), r=0, parent=g)
        rbox(name + '_led', (0.006, 0.20, 0.012), (-0.242, 0, 0.48), acc, r=0.003, parent=g)
        blob(name + '_power', (-0.24, 0.10, 0.40), (0.006, 0.018, 0.018), acc, seg=8, rings=4, parent=g)


def build_corners():
    # cardboard boxes, top-left corner (x 5-35, ry 5-35)
    bx = empty('boxes', L(20, 20), 0.08)
    rbox('box_low', (0.32, 0.30, 0.30), (0, 0, 0.15), CARD, r=0.012, parent=bx)
    rbox('box_low_tape', (0.33, 0.06, 0.305), (0, 0, 0.15), TAPE, r=0.008, seg=1, parent=bx)
    b2 = empty('box_top', (0.01, 0.0, 0.30), -0.18, parent=bx)
    rbox('box_top_body', (0.28, 0.26, 0.26), (0, 0, 0.13), CARD, r=0.012, parent=b2)
    rbox('box_flap1', (0.28, 0.12, 0.008), (0, 0.10, 0.30), CARD, r=0.003, seg=1, rot=('X', 0.9), parent=b2)
    rbox('box_flap2', (0.28, 0.12, 0.008), (0, -0.10, 0.29), CARD, r=0.003, seg=1, rot=('X', -0.7), parent=b2)
    # waste bin beside the coat rack
    bn = empty('bin', L(42, 312))
    bin_m = mat('bin', '#4A4F58', 0.65)
    cyl('bin_body', (0, 0, 0.12), 0.085, 0.24, bin_m, seg=10, r2=0.072, parent=bn)
    cyl('bin_rim', (0, 0, 0.242), 0.090, 0.016, mat('bin_rim', '#31343B', 0.5), seg=10, parent=bn)
    cyl('bin_in', (0, 0, 0.252), 0.078, 0.002, mat('bin_in', '#202329', 0.85), seg=10, parent=bn)
    rbox('bin_pedal', (0.075, 0.03, 0.022), (0.095, 0, 0.035), mat('bin_pedal', '#6B7280', 0.5), r=0.004, seg=1, parent=bn)
    # coat rack, bottom-left corner
    cr = empty('coat_rack', L(16, 340))
    cyl('rack_pole', (0, 0, 0), 0.016, 1.75, DARKMETAL, seg=8, parent=cr)
    for k in range(4):
        a = k * math.pi / 2 + 0.4
        capsule(f'rack_foot{k}', (0, 0, 0.06), (0.15 * math.cos(a), 0.15 * math.sin(a), 0.015), 0.013, 0.013, DARKMETAL, seg=6, rings=2, parent=cr)
        capsule(f'rack_hook{k}', (0, 0, 1.66), (0.11 * math.cos(a), 0.11 * math.sin(a), 1.74), 0.010, 0.012, DARKMETAL, seg=6, rings=2, parent=cr)
    blob('rack_top', (0, 0, 1.76), 0.026, DARKMETAL, seg=8, rings=6, parent=cr)
    coat = mat('coat', '#4F6B3A', 0.8)
    capsule('coat_body', (0.06, -0.03, 1.62), (0.05, -0.05, 1.02), 0.09, 0.13, coat, seg=10, rings=4, parent=cr, sx=1.0, sy=0.6)
    coat2 = mat('coat2', '#3C4C6E', 0.8)
    capsule('coat2_body', (-0.07, -0.02, 1.60), (-0.06, -0.03, 1.10), 0.075, 0.11, coat2, seg=10, rings=4, parent=cr, sx=1.0, sy=0.6)
    scarf = stripes_mat('scarf', '#FFC93C', '#E2362C', 14)
    capsule('scarf', (0.10, 0.08, 1.70), (0.12, 0.09, 1.25), 0.03, 0.03, scarf, seg=8, rings=3, parent=cr, sx=1.0, sy=0.4)
    capsule('umbrella', (-0.10, 0.06, 0.02), (-0.08, 0.04, 0.85), 0.012, 0.03, mat('umbrella', '#2456E8', 0.5), seg=6, rings=3, parent=cr)


DBG_RAYS = None
WALLISH = ('wall_', 'win_', 'blind', 'wb_', 'marker', 'bx', 'arrow', 'loop', 'bar', 'axis', 'sq', 'smiley', 'skirt', 'panel', 'switch', 'slab', 'floor', 'drop', 'cup_', 'recess', 'door')


def clear_hits(x, ry, Hh, deps):
    """Rays from a standing figure at (x, ry) towards each of the four cameras; count the blocked ones."""
    hits = 0
    p0 = L(x, ry)
    for k in range(4):
        az_ = math.radians(45 - 90 * k)
        el_ = math.radians(35)
        d = V((math.sin(az_) * math.cos(el_), -math.cos(az_) * math.cos(el_), math.sin(el_)))
        side = V((math.cos(az_), math.sin(az_), 0))
        for z, off in [(z_, o_) for z_ in (Hh - 0.10, Hh - 0.25, Hh - 0.45, 0.95, 0.75) for o_ in (-0.22, 0.0, 0.22)]:
            o = p0 + V((0, 0, z)) + side * off
            for _ in range(8):   # walls differ per view: ignore them so every view picks the same spot
                ok, loc, _n, _i, ob, _m = scene.ray_cast(deps, o, d, distance=8.0)
                if not ok:
                    break
                nm = ob.original.name if hasattr(ob, 'original') else ob.name
                if nm.startswith(WALLISH):
                    o = loc + d * 0.003
                    continue
                hits += 1
                if DBG_RAYS is not None:
                    DBG_RAYS.append((k, z, off, nm))
                break
    return hits


def floor_free(x, ry, deps, r=0.26):
    for dx, dy in ((0, 0), (r, 0), (-r, 0), (0, r), (0, -r)):
        ok, loc, *_ = scene.ray_cast(deps, L(x + dx * 100, ry + dy * 100, 2.4), V((0, 0, -1)), distance=3.0)
        if ok and loc.z > 0.03:
            return False
    return True


def build_standing():
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    Hds = 1.98 / 1.75 * 1.30
    best = None
    for x in range(30, 320, 8):
        for ry in range(28, 74, 6):
            if not floor_free(x, ry, deps):
                continue
            h = clear_hits(x, ry, Hds, deps)
            score = h * 10 + abs(x - 150) / 100.0 + abs(ry - 40) / 100.0
            if best is None or score < best[0]:
                best = (score, x, ry, h)
    _, dx, dry, dh = best
    print('DE SENSI SPOT', dx, dry, 'blocked rays', dh)
    # body three-quarters to the room, right hand writing on the board
    ds = empty('desensi_root', L(dx, dry), math.pi + 0.45)
    bpy.context.view_layer.update()
    inv = ds.matrix_world.inverted()
    bx = min(max(dx / 100 - 0.30, 0.30), 1.70)
    person(ROSTER['desensi'], ds, False, hands={1: inv @ V((bx, -0.06, 1.42))})
    # Saverio by the door, visiting: turned to the room, waving
    sv = empty('saverio_root', L(285, 330), math.pi - 0.75)
    person(ROSTER['saverio'], sv, False, hands={1: (0.30, 0.10, 1.30)})


def build_lineup(back):
    xs = 0.0
    gap = 0.92
    out = []
    for i, who in enumerate(ORDER):
        x = (i - (len(ORDER) - 1) / 2) * gap
        ang = math.pi + math.radians(28) + (math.pi if back else 0.0)
        root = empty(f'line_{who}', (x, 0, 0), ang)
        hands = None
        person(ROSTER[who], root, False, hands=hands)
        out.append((who, x))
    return out



# =================================================================
#  Export layer: walls inside the contract bounds, baked vertex colours,
#  hand-written glb writer.  Everything above is the approved mockup art.
# =================================================================
WALL_T = 0.05
SEAT_Z = 0.46
WALL_H = 2.55

EXPORT_KEYS = ["lorenzo", "matteo", "chiara", "francesco", "vladimiro", "elia",
               "marco", "andrea", "taha", "desensi", "saverio", "guest"]
SEAT_OF = {"lorenzo": 1, "andrea": 2, "marco": 3, "francesco": 4, "vladimiro": 5,
           "matteo": 6, "elia": 7, "chiara": 8, "taha": 10}

# A neutral grey-blue guest, 1.75 m, eyes only.
GUEST_HAIR = hair_mat("hair_guest", "#66727F", 0.7, 0.05)
ROSTER["guest"] = dict(name="guest", label="Guest", real=1.75, skin=SKIN["b"],
                       hair=hair_crop, hair_m=GUEST_HAIR, top=tee("#8E9BAA"),
                       short_sleeve=True, pants=mat("guest_pants", "#5A6572", 0.85),
                       shoes=mat("guest_shoes", "#39414B", 0.6), soles=SOLE,
                       brow_m=GUEST_HAIR)
FACES["guest"] = dict(es=0.95, ex=0.24, bt=0.9, ba=0.0, fw=1.0, smile="closed", w=0.9)
ROSTER["guest"]["face"] = FACES["guest"]


def dx_drop(name):
    ob = bpy.data.objects.get(name)
    if ob is not None:
        bpy.data.objects.remove(ob, do_unlink=True)


def dx_drop_tree(name):
    ob = bpy.data.objects.get(name)
    if ob is None:
        return
    for child in list(ob.children_recursive):
        bpy.data.objects.remove(child, do_unlink=True)
    bpy.data.objects.remove(ob, do_unlink=True)


def dx_move(name, delta):
    ob = bpy.data.objects.get(name)
    if ob is not None:
        ob.location += V(delta)


def dx_build_shell():
    """Remove the mockup's outer walls/slab/recess (they sit outside the 6 x 3.8
    contract box) and rebuild the four walls with their inner faces just inside
    the box."""
    for name in ("slab", "slab_recess", "floor", "floor_recess", "drop_shadow",
                 "wall_red", "wall_right", "wall_win_l", "wall_win_r",
                 "wall_win_b", "wall_win_t", "wall_door_l", "wall_door_r",
                 "wall_door_top", "recess_side0", "recess_side1"):
        dx_drop(name)
    dx_drop_tree("door")

    # move the wall furniture onto the new inner faces
    for name in ("panel_red", "skirt_red"):
        dx_move(name, (WALL_T, 0, 0))
    for name in ("panel_right", "switch", "skirt_right"):
        dx_move(name, (-WALL_T, 0, 0))
    dx_move("whiteboard", (0, -WALL_T - 0.005, 0))
    for name in ("win_frame0", "win_frame1", "win_frame_m"):
        dx_move(name, (0, -WALL_T - 0.02, 0))
    dx_move("win_glass", (0, -0.09, 0))
    dx_move("win_sill", (0, -0.04, 0))
    dx_move("blind_rail", (0, -0.04, 0))
    for k in range(12):
        dx_move("blind%d" % k, (0, -0.04, 0))
    dx_move("skirt_win", (0, -0.056, 0))
    dx_move("cupboard_l", (0, WALL_T, 0))
    dx_move("cupboard_r", (0, WALL_T, 0))

    # west wall (dark red), north window wall, east wall, south door wall
    rbox("wall_w_body", (WALL_T, 3.80, WALL_H), (WALL_T / 2, -1.90, WALL_H / 2),
         RED_WALL, r=0.004, seg=1)
    wx0, wx1, wz0, wz1 = 2.45, 3.63, 0.80, 2.40
    rbox("wall_n_left", (wx0, WALL_T, WALL_H), (wx0 / 2, -WALL_T / 2, WALL_H / 2),
         WALL, r=0.004, seg=1)
    rbox("wall_n_right", (6.0 - wx1, WALL_T, WALL_H),
         ((wx1 + 6.0) / 2, -WALL_T / 2, WALL_H / 2), WALL, r=0.004, seg=1)
    rbox("wall_n_bot", (wx1 - wx0, WALL_T, wz0),
         ((wx0 + wx1) / 2, -WALL_T / 2, wz0 / 2), WALL, r=0.004, seg=1)
    rbox("wall_n_top", (wx1 - wx0, WALL_T, WALL_H - wz1),
         ((wx0 + wx1) / 2, -WALL_T / 2, (WALL_H + wz1) / 2), WALL, r=0.004, seg=1)
    rbox("wall_e_body", (WALL_T, 3.80, WALL_H), (6.0 - WALL_T / 2, -1.90, WALL_H / 2),
         WALL, r=0.004, seg=1)
    dx0, dx1 = 2.43, 3.58
    rbox("wall_s_left", (dx0, WALL_T, WALL_H), (dx0 / 2, -3.80 + WALL_T / 2, WALL_H / 2),
         WALL, r=0.004, seg=1)
    rbox("wall_s_right", (6.0 - dx1, WALL_T, WALL_H),
         ((dx1 + 6.0) / 2, -3.80 + WALL_T / 2, WALL_H / 2), WALL, r=0.004, seg=1)
    rbox("wall_s_top", (dx1 - dx0, WALL_T, WALL_H - 2.10),
         ((dx0 + dx1) / 2, -3.80 + WALL_T / 2, (WALL_H + 2.10) / 2),
         WALL, r=0.004, seg=1)

    # door recess: 0.80 m deep, outside the 6 x 3.8 box, as in the mockup.
    # These parts live in a separate `door-recess` node under wall-s so the app
    # still hides them with the south wall and check.py can exempt them alone.
    for side, xx in (("l", dx0 - WALL_T / 2), ("r", dx1 + WALL_T / 2)):
        rbox(f"recess_side_{side}", (WALL_T, 0.79, WALL_H),
             (xx, -4.195, WALL_H / 2), WALL, r=0.004, seg=1)
    rbox("recess_floor", (dx1 - dx0, 0.80, 0.02), (3.005, -4.15, -0.006),
         mat("floor_tile_recess", "#E3D0B6", 0.55), r=0.002, seg=1)
    rbox("recess_plinth", (dx1 - dx0 + 0.08, 0.92, 0.14), (3.005, -4.17, -0.11),
         SLAB, r=0.012, seg=1)
    rbox("recess_threshold", (dx1 - dx0, 0.055, 0.018), (3.005, -3.775, 0.009),
         METAL, r=0.004, seg=1)
    # glass door at the end of the recess
    frosted = mat("frosted", "#D3ECF8", 0.15)
    sign = mat("sign", "#2B3A67", 0.4)
    rbox("door_back", (dx1 - dx0, 0.04, WALL_H), (3.005, -4.57, WALL_H / 2),
         WALL, r=0.004, seg=1)
    yface = -4.548
    rbox("door_glass", (0.84, 0.012, 1.98), (3.005, yface, 1.02), frosted, r=0, seg=1)
    for nm, sz, lc in (("l", (0.04, 0.05, 2.05), (dx0 + 0.025, yface + 0.004, 1.025)),
                       ("r", (0.04, 0.05, 2.05), (dx1 - 0.025, yface + 0.004, 1.025)),
                       ("t", (0.92, 0.05, 0.05), (3.005, yface + 0.004, 2.03)),
                       ("b", (0.92, 0.05, 0.10), (3.005, yface + 0.004, 0.05))):
        rbox("door_frame_" + nm, sz, lc, METAL, r=0.006, seg=1)
    rbox("door_bar", (0.03, 0.06, 0.55), (3.36, yface + 0.03, 1.05), SILVER, r=0.01, seg=1)
    rbox("door_lever", (0.16, 0.035, 0.035), (3.43, yface + 0.052, 1.10), SILVER, r=0.01, seg=1)
    rbox("door_sign", (0.22, 0.01, 0.10), (3.005, yface + 0.012, 1.55), sign, r=0.004, seg=1)
    text("door_310", "310", (3.005, yface + 0.018, 1.55), 0.075, WALL_CAP,
         rot=(math.pi / 2, 0, math.pi))

    # wall thickness caps, warm off-white like the mockup
    cap_z = WALL_H + 0.006
    rbox("cap_w", (WALL_T, 3.80, 0.012), (WALL_T / 2, -1.90, cap_z),
         CUT, r=0.003, seg=1)
    rbox("cap_n", (6.0, WALL_T, 0.012), (3.0, -WALL_T / 2, cap_z),
         CUT, r=0.003, seg=1)
    rbox("cap_e", (WALL_T, 3.80, 0.012), (6.0 - WALL_T / 2, -1.90, cap_z),
         CUT, r=0.003, seg=1)
    rbox("cap_s", (6.0, WALL_T, 0.012), (3.0, -3.80 + WALL_T / 2, cap_z),
         CUT, r=0.003, seg=1)
    for side, xx in (("l", dx0 - WALL_T / 2), ("r", dx1 + WALL_T / 2)):
        rbox(f"recess_cap_{side}", (WALL_T, 0.79, 0.012), (xx, -4.195, cap_z),
             CUT, r=0.003, seg=1)
    rbox("recess_cap_back", (dx1 - dx0, 0.05, 0.012), (3.005, -4.575, cap_z),
         CUT, r=0.003, seg=1)

    # radiator under the window
    rad = mat("radiator", "#F1EDE4", 0.4)
    rbox("radiator_back", (1.04, 0.035, 0.54), (3.005, -0.085, 0.40), rad, r=0.008, seg=1)
    for k in range(13):
        rbox(f"radiator_fin{k}", (0.055, 0.05, 0.48), (2.505 + k * 0.083, -0.13, 0.40),
             rad, r=0.006, seg=1)
    for zz in (0.175, 0.645):
        rbox(f"radiator_rail{int(zz * 1000)}", (1.04, 0.06, 0.03), (3.005, -0.13, zz),
             rad, r=0.008, seg=1)
    cyl("radiator_valve", (3.545, -0.10, 0.20), 0.018, 0.06, SILVER, seg=6)

    # floor: one even tile colour over a grout base, aligned square grid.
    # The old brick-bond checker plus per-corner sun visibility read as big
    # blotchy light/dark patches; the floor is now flat-lit (see flat_mats in
    # dx_shade_mesh) so only the grout gives it structure.
    grout = mat("floor_grout", "#C9B295", 0.8)
    tile_a = mat("floor_tile_a", "#E3D0B6", 0.55)
    rbox("floor_plinth", (6.04, 3.84, 0.14), (3.02, -1.92, -0.11), SLAB, r=0.012, seg=1)
    rbox("floor_base", (6.0, 3.80, 0.04), (3.0, -1.90, -0.023), grout, r=0.003, seg=1)
    tile, gap = 0.40, 0.012
    bm = bmesh.new()
    row = 0
    y = -3.80 - tile / 2
    while y < -1e-6:
        y0, y1 = max(y, -3.80), min(y + tile, 0.0)
        x = -tile / 2
        while x < 6.0 - 1e-6:
            x0, x1 = max(x, 0.0), min(x + tile, 6.0)
            if x1 - x0 > 0.02 and y1 - y0 > 0.02:
                gx0 = x0 + (gap / 2 if x0 > 0.001 else 0)
                gx1 = x1 - (gap / 2 if x1 < 5.999 else 0)
                gy0 = y0 + (gap / 2 if y0 > -3.799 else 0)
                gy1 = y1 - (gap / 2 if y1 < -0.001 else 0)
                vs = [bm.verts.new((gx0, gy0, 0.001)), bm.verts.new((gx1, gy0, 0.001)),
                      bm.verts.new((gx1, gy1, 0.001)), bm.verts.new((gx0, gy1, 0.001))]
                bm.faces.new(vs)
                bm.faces.ensure_lookup_table()
            x += tile
        y += tile
        row += 1
    make("floor_tiles", bm, tile_a)


# ---------------------------------------------------------------- export helpers
def dx_lin_hex(h):
    h = h.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def dx_srgb_to_linear(c):
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


_OCIO = None


def dx_ocio():
    global _OCIO
    if _OCIO is None:
        cfg = ocio.GetCurrentConfig()
        lin = cfg.getColorSpace(ocio.ROLE_SCENE_LINEAR).getName()
        look = ocio.LookTransform()
        look.setSrc(lin)
        look.setDst(lin)
        look.setLooks("AgX - Punchy")
        view = ocio.DisplayViewTransform()
        view.setSrc(lin)
        view.setDisplay("sRGB")
        view.setView("AgX")
        _OCIO = cfg.getProcessor(ocio.GroupTransform([look, view])).getDefaultCPUProcessor()
    return _OCIO


_EXPOSURE = 2.0 ** 0.35


def dx_tonemap(rgb):
    cpu = dx_ocio()
    enc = cpu.applyRGB((max(0.0, min(rgb[0] * _EXPOSURE, 60000.0)),
                        max(0.0, min(rgb[1] * _EXPOSURE, 60000.0)),
                        max(0.0, min(rgb[2] * _EXPOSURE, 60000.0))))
    lin = dx_srgb_to_linear((max(0.0, min(1.0, enc[0])),
                             max(0.0, min(1.0, enc[1])),
                             max(0.0, min(1.0, enc[2]))))
    return (lin[0], lin[1], lin[2], 1.0)


def dx_saturate(rgb, k=1.08):
    """A gentle chroma lift before AgX, so warm whites stay warm and the red
    wall does not drift to grey when the ambient fill goes up."""
    lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
    return tuple(max(0.0, lum + (v - lum) * k) for v in rgb)


def dx_mesh_tris(mesh):
    mesh.calc_loop_triangles()
    return len(mesh.loop_triangles)


def dx_decimate(ob, ratio):
    if ratio >= 0.999 or ob.type != "MESH":
        return
    bpy.ops.object.select_all(action="DESELECT")
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    mod = ob.modifiers.new("dec", "DECIMATE")
    mod.ratio = max(0.05, min(1.0, ratio))
    mod.use_collapse_triangulate = True
    try:
        bpy.ops.object.modifier_apply(modifier=mod.name)
    except RuntimeError:
        ob.modifiers.remove(mod)


def dx_ancestors(ob):
    out = [ob.name]
    p = ob.parent
    while p is not None:
        out.append(p.name)
        p = p.parent
    return out


def dx_assign_nodes():
    """object name -> required room node"""
    out = {}
    for ob in bpy.data.objects:
        if ob.type != "MESH":
            continue
        names = dx_ancestors(ob)
        blob = " ".join(names)
        node = None
        for nm in names:
            if nm in ("desk_A", "desk_B", "desk_C", "desk_D", "desk_E"):
                node = "desk-" + nm[-1]
                break
            if nm.startswith("chair_") and nm[6:].isdigit():
                node = "chair-" + str(int(nm[6:]))
                break
            if nm.startswith("mon_at_") and nm[7:].isdigit():
                node = "monitor-" + str(int(nm[7:]))
                break
            if nm.startswith("mon_") and nm[4:].isdigit():
                node = "monitor-" + str(int(nm[4:]))
                break
            if nm.startswith("laptop_") and nm[7:].isdigit():
                node = "laptop-" + str(int(nm[7:]))
                break
        if node is None and any(n.startswith(("recess_", "door_")) for n in names):
            node = "door-recess"
        if node is None:
            if any(n.startswith(("wall_n", "win_", "blind", "wb_", "marker", "bx",
                                 "arrow", "loop", "bar", "axis", "sq", "smiley",
                                 "skirt_win", "cap_n", "radiator")) or n == "whiteboard" for n in names):
                node = "wall-n"
            elif any(n.startswith(("wall_w", "panel_red", "skirt_red", "cap_w")) for n in names):
                node = "wall-w"
            elif any(n.startswith(("wall_e", "panel_right", "switch", "skirt_right", "cap_e"))
                     for n in names):
                node = "wall-e"
            elif any(n.startswith(("wall_s", "cup_", "cupboard", "cap_s"))
                     for n in names):
                node = "wall-s"
            elif any(n.startswith(("floor_base", "floor_tiles", "floor_plinth")) for n in names):
                node = "floor"
            else:
                node = "props"
        out[ob.name] = node
    return out


def dx_apply_transforms():
    for ob in list(bpy.data.objects):
        if ob.type != "MESH":
            continue
        mw = ob.matrix_world.copy()
        ob.data.transform(mw)
        ob.parent = None
        ob.matrix_world = Matrix.Identity(4)


def dx_convert_curves():
    for ob in list(bpy.data.objects):
        if ob.type in ("CURVE", "FONT"):
            bpy.ops.object.select_all(action="DESELECT")
            ob.select_set(True)
            bpy.context.view_layer.objects.active = ob
            bpy.ops.object.convert(target="MESH")


def dx_join_group(node, objs):
    if not objs:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = node
    ob.data.name = node
    return ob


def dx_emission_of(mat_):
    if mat_ is None or not mat_.use_nodes:
        return 0.0
    b = mat_.node_tree.nodes.get("Principled BSDF")
    if b is None:
        return 0.0
    try:
        return float(b.inputs["Emission Strength"].default_value)
    except Exception:
        return 0.0


def dx_add_col(ob):
    me = ob.data
    ca = me.color_attributes.get("Col")
    if ca is None:
        ca = me.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    me.color_attributes.active_color = ca
    return ca


def dx_bake_albedo(objs, label):
    if not objs:
        return
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 16
    sc.cycles.device = "CPU"
    sc.cycles.use_denoising = False
    for ob in objs:
        dx_add_col(ob)
    bpy.ops.object.select_all(action="DESELECT")
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    t0 = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, target="VERTEX_COLORS")
    print("BAKE %s: %d objects, %.1fs" % (label, len(objs), time.time() - t0))


def dx_bvh_for(objs, offset=None):
    verts = []
    polys = []
    for ob in objs:
        me = ob.data
        me.calc_loop_triangles()
        base = len(verts)
        for v in me.vertices:
            p = v.co
            if offset is not None:
                p = p + offset
            verts.append(p.copy())
        for tri in me.loop_triangles:
            a, b, c = tri.vertices
            polys.append((base + a, base + b, base + c))
    if not polys:
        return None
    return BVHTree.FromPolygons(verts, polys, all_triangles=True)


# ---------------------------------------------------------------- lighting bake
WORLD_C = V(dx_lin_hex("#FFF7EC"))
SUN_C = V(dx_lin_hex("#FFF2DE"))
FILL_C = V(dx_lin_hex("#FFF4E6"))
SUN_E, FILL_E, WORLD_E = 2.05, 2.50, 2.10
TREE_P = V((1.95, -1.75, 1.07))
TREE_C = V((1.0, 0.80, 0.50))
TREE_E = 3.0

_AZ = math.radians(45.0)
_EL = math.radians(35.0)
_HDIR = V((math.sin(_AZ), -math.cos(_AZ), 0.0))
_RIGHT = V((math.cos(_AZ), math.sin(_AZ), 0.0))
_LEFT = -_RIGHT
_HD = V((_HDIR.x, _HDIR.y, 0.0)).normalized()
SUN_L = (_HD * 0.75 + _LEFT * 0.55 + V((0, 0, 1.25))).normalized()
FILL_L = (_HD * 0.6 - _LEFT * 0.8 + V((0, 0, 0.6))).normalized()

_RND = random.Random(3101)
_AO_DIRS = []
for _ in range(24):
    u, v = _RND.random(), _RND.random()
    r = math.sqrt(u)
    a = 2 * math.pi * v
    _AO_DIRS.append(V((r * math.cos(a), r * math.sin(a), math.sqrt(max(1 - u, 0.0)))))
_SUN_JIT = []
for _ in range(6):
    a = _RND.random() * 2 * math.pi
    r = math.radians(3.2) * math.sqrt(_RND.random())
    b1 = SUN_L.orthogonal().normalized()
    b2 = SUN_L.cross(b1)
    _SUN_JIT.append((b1 * math.cos(a) + b2 * math.sin(a)) * r)


def dx_ray_hit(bvhs, origin, direction, maxdist):
    best = None
    for bvh in bvhs:
        if bvh is None:
            continue
        hit = bvh.ray_cast(origin, direction, maxdist)
        if hit[0] is not None:
            d = hit[3]
            if best is None or d < best:
                best = d
    return best


def dx_ao(p, n, bvhs, maxdist=0.70):
    t = n.orthogonal().normalized()
    b = n.cross(t)
    origin = p + n * 0.008
    free = 0
    for d in _AO_DIRS:
        v = t * d.x + b * d.y + n * d.z
        hit = dx_ray_hit(bvhs, origin, v, maxdist)
        if hit is None:
            free += 1
    return free / float(len(_AO_DIRS))


def dx_sun_vis(p, n, bvhs):
    origin = p + n * 0.008
    free = 0
    for j in _SUN_JIT:
        if dx_ray_hit(bvhs, origin, (SUN_L + j).normalized(), 12.0) is None:
            free += 1
    return free / float(len(_SUN_JIT))


def dx_light_at(p, n, bvhs):
    """Baked key/fill/ambient light for one shading normal."""
    ao = dx_ao(p, n, bvhs)
    sun_vis = dx_sun_vis(p, n, bvhs)
    amb = WORLD_C * (WORLD_E * (0.62 + 0.38 * ao))
    sun = SUN_C * ((SUN_E / math.pi) * max(0.0, n.dot(SUN_L)) * sun_vis)
    fill = FILL_C * ((FILL_E / math.pi) * max(0.0, n.dot(FILL_L)))
    d = TREE_P - p
    dd = d.length
    point = V((0, 0, 0))
    if dd < 3.0:
        cosv = max(0.0, n.dot(d / dd))
        point = TREE_C * ((TREE_E / (4 * math.pi * dd * dd)) / math.pi * cosv * 0.25)
    bounce = V((0, 0, 0))
    if n.z < -0.15:
        bounce = V(dx_lin_hex("#EFD3A8")) * (0.10 * (-n.z))
    light = amb + sun + fill + point + bounce
    spec = (light.x + light.y + light.z) / 3.0 * 0.022
    return light, spec


def dx_shade_mesh(mesh, bvhs, offset, smooth=False, flat_mats=()):
    """Turn the baked albedo in colour attribute 'Col' into final unlit linear
    vertex colours (AgX bake).  bvhs includes the room and, for people, the
    person; positions are local and shifted by offset for the ray queries.

    smooth=True averages the corner normals per vertex and evaluates the light
    once per vertex.  The albedo stays per corner (stripes, checks), but the
    shading is a soft gradient, so decimated hair and beards no longer show
    flat lighting patches.

    flat_mats names materials that must receive one constant light (the floor
    tiles): their per-corner sun/AO made the floor blotchy."""
    ca = mesh.color_attributes.get("Col")
    if ca is None:
        ca = dx_add_col_from_mesh(mesh)
    mesh.calc_loop_triangles()
    normals = [n.vector.copy() for n in mesh.corner_normals]
    vpos = [v.co.copy() for v in mesh.vertices]
    loops = mesh.loops
    mats = list(mesh.materials)
    emit = [dx_emission_of(m) for m in mats]
    flat_set = set(flat_mats)
    flat_light = dx_light_at(V((3.0, -1.9, 0.02)), V((0, 0, 1)), []) if flat_set else None
    names = [m.name if m is not None else "" for m in mats]
    out = [None] * len(loops)
    vlight = vspec = None
    if smooth:
        vn = []
        for _ in vpos:
            vn.append(V((0.0, 0.0, 0.0)))
        for li in range(len(loops)):
            n = normals[li]
            if n.length_squared > 1e-12:
                vn[loops[li].vertex_index] += n.normalized()
        vlight = [None] * len(vpos)
        vspec = [0.0] * len(vpos)
        for vi, n in enumerate(vn):
            if n.length_squared < 1e-12:
                n = V((0, 0, 1))
            else:
                n = n.normalized()
            vlight[vi], vspec[vi] = dx_light_at(vpos[vi] + offset, n, bvhs)
    for tri in mesh.loop_triangles:
        mi = tri.material_index
        es = emit[mi] if 0 <= mi < len(emit) else 0.0
        flat = flat_set and 0 <= mi < len(names) and names[mi] in flat_set
        for li in tri.loops:
            vi = loops[li].vertex_index
            if flat:
                light, spec = flat_light
            elif smooth:
                light, spec = vlight[vi], vspec[vi]
            else:
                p = vpos[vi] + offset
                n = normals[li]
                if n.length_squared < 1e-12:
                    n = V((0, 0, 1))
                else:
                    n = n.normalized()
                light, spec = dx_light_at(p, n, bvhs)
            alb = ca.data[li].color
            r = alb[0] * light.x + spec + alb[0] * es
            g = alb[1] * light.y + spec + alb[1] * es
            b = alb[2] * light.z + spec + alb[2] * es
            out[li] = dx_tonemap(dx_saturate((r, g, b)))
    return out


def dx_add_col_from_mesh(mesh):
    ca = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="CORNER")
    mesh.color_attributes.active_color = ca
    for d in ca.data:
        d.color = (0.8, 0.8, 0.8, 1.0)
    return ca


# ---------------------------------------------------------------- glb writer
class DXPart(object):
    def __init__(self, name, parent=None, translation=(0.0, 0.0, 0.0)):
        self.name = name
        self.parent = parent
        self.translation = tuple(float(v) for v in translation)
        self.pos = []
        self.col = []
        self.idx = []
        self.children = []


def dx_mesh_part(name, mesh, colors, parent=None, translation=(0, 0, 0)):
    part = DXPart(name, parent, translation)
    mesh.calc_loop_triangles()
    loops = mesh.loops
    vpos = [v.co.copy() for v in mesh.vertices]
    vmap = {}
    for tri in mesh.loop_triangles:
        for li in tri.loops:
            vi = loops[li].vertex_index
            p = vpos[vi]
            c = colors[li]
            key = (round(p.x, 6), round(p.y, 6), round(p.z, 6),
                   int(round(c[0] * 65535)), int(round(c[1] * 65535)),
                   int(round(c[2] * 65535)), int(round(c[3] * 65535)))
            got = vmap.get(key)
            if got is None:
                got = len(part.pos)
                vmap[key] = got
                part.pos.append((p.x, p.z, -p.y))
                part.col.append((c[0], c[1], c[2], c[3]))
            part.idx.append(got)
    return part


def dx_write_glb(path, parts, roots, material_name="baked"):
    nodes = []
    index_of = {}
    for part in parts:
        index_of[id(part)] = len(nodes)
        nodes.append(part)
    for part in parts:
        if part.parent is not None:
            nodes[index_of[id(part.parent)]].children.append(index_of[id(part)])
    bin_data = bytearray()
    buffer_views = []
    accessors = []
    meshes = []
    node_json = []

    def add_view(data):
        while len(bin_data) % 4:
            bin_data.append(0)
        offset = len(bin_data)
        bin_data.extend(data)
        buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(data)})
        return len(buffer_views) - 1

    for part in nodes:
        n = len(part.pos)
        mesh_json = None
        if n and part.idx:
            arr = bytearray()
            for p in part.pos:
                arr.extend(struct.pack("<fff", *p))
            pv = add_view(bytes(arr))
            mins = [min(p[i] for p in part.pos) for i in range(3)]
            maxs = [max(p[i] for p in part.pos) for i in range(3)]
            accessors.append({"bufferView": pv, "componentType": 5126, "count": n,
                              "type": "VEC3", "min": mins, "max": maxs})
            pa = len(accessors) - 1
            arr = bytearray()
            for c in part.col:
                arr.extend(struct.pack("<ffff", *c))
            cv = add_view(bytes(arr))
            accessors.append({"bufferView": cv, "componentType": 5126, "count": n,
                              "type": "VEC4"})
            ca = len(accessors) - 1
            arr = bytearray()
            for i in part.idx:
                arr.extend(struct.pack("<I", i))
            iv = add_view(bytes(arr))
            accessors.append({"bufferView": iv, "componentType": 5125,
                              "count": len(part.idx), "type": "SCALAR"})
            ia = len(accessors) - 1
            mesh_json = {"name": part.name, "primitives": [{
                "attributes": {"POSITION": pa, "COLOR_0": ca},
                "indices": ia, "material": 0, "mode": 4}]}
            meshes.append(mesh_json)
        entry = {"name": part.name}
        if part.translation != (0.0, 0.0, 0.0):
            entry["translation"] = list(part.translation)
        if part.children:
            entry["children"] = part.children
        if mesh_json is not None:
            entry["mesh"] = len(meshes) - 1
        node_json.append(entry)

    doc = {
        "asset": {"version": "2.0", "generator": "room310 diorama export"},
        "extensionsUsed": ["KHR_materials_unlit"],
        "scene": 0,
        "scenes": [{"nodes": [index_of[id(p)] for p in roots]}],
        "nodes": node_json,
        "meshes": meshes,
        "materials": [{
            "name": material_name,
            "pbrMetallicRoughness": {"baseColorFactor": [1.0, 1.0, 1.0, 1.0],
                                     "metallicFactor": 0.0, "roughnessFactor": 1.0},
            "extensions": {"KHR_materials_unlit": {}},
            "doubleSided": True,
        }],
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": len(bin_data)}],
    }
    if not accessors:
        doc.pop("accessors", None)
        doc.pop("bufferViews", None)
        doc.pop("buffers", None)
    js = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    while len(js) % 4:
        js += b" "
    while len(bin_data) % 4:
        bin_data.append(0)
    total = 12 + 8 + len(js) + 8 + len(bin_data)
    with open(path, "wb") as fh:
        fh.write(struct.pack("<4sII", b"glTF", 2, total))
        fh.write(struct.pack("<I4s", len(js), b"JSON"))
        fh.write(js)
        fh.write(struct.pack("<I4s", len(bin_data), b"BIN\x00"))
        fh.write(bin_data)
    print("WROTE %s  %.1f KB  tris %d" % (
        os.path.relpath(path, ROOT), os.path.getsize(path) / 1024.0,
        sum(len(p.idx) // 3 for p in parts)))


# ---------------------------------------------------------------- room export
REQUIRED_ROOM = (["wall-n", "wall-e", "wall-s", "wall-w", "floor"] +
                 ["desk-" + c for c in "ABCDE"] +
                 ["chair-%d" % i for i in range(1, 11)] +
                 ["monitor-%d" % i for i in (1, 2, 3, 4, 5, 6, 8, 9, 10)] +
                 ["laptop-7", "props"])

DX_ROOM_BVH = None


def dx_export_room():
    print("BUILD room")
    global BACK
    BACK = ("red", "window", "right", "door")
    build_room()
    build_desks_and_people()
    dx_drop_tree("francesco_bag")
    build_objects_column()
    build_drawers_column()
    build_corners()

    for ob in list(bpy.data.objects):
        if ob.name.split("_")[0] in ROSTER:
            bpy.data.objects.remove(ob, do_unlink=True)

    dx_build_shell()
    dx_convert_curves()

    anc_of = {ob.name: " ".join(dx_ancestors(ob)) for ob in bpy.data.objects
              if ob.type == "MESH"}
    node_of = dx_assign_nodes()
    heavy = ("plumjuice", "printer", "drawers_", "grecale", "maestrale",
             "cupboard_l", "cupboard_r")
    for ob in list(bpy.data.objects):
        if ob.type != "MESH":
            continue
        anc = anc_of.get(ob.name, "")
        node = node_of.get(ob.name)
        if node == "props" and any(h in anc for h in heavy):
            if dx_mesh_tris(ob.data) > 120:
                dx_decimate(ob, 0.72)

    dx_apply_transforms()
    # keep stray desk props inside the 6 x 3.8 box
    for ob in list(bpy.data.objects):
        if ob.type != "MESH":
            continue
        if node_of.get(ob.name) not in ("props", "desk-A", "desk-B", "desk-C",
                                        "desk-D", "desk-E"):
            continue
        vs = [v.co for v in ob.data.vertices]
        if not vs:
            continue
        lo = [min(v[i] for v in vs) for i in range(3)]
        hi = [max(v[i] for v in vs) for i in range(3)]
        dx = 0.0
        if lo[0] < 0.002:
            dx = 0.002 - lo[0]
        elif hi[0] > 5.998:
            dx = 5.998 - hi[0]
        dy = 0.0
        zlo = -hi[1]
        zhi = -lo[1]
        if zlo < 0.002:
            dy = -(0.002 - zlo)
        elif zhi > 3.798:
            dy = (3.798 - zhi)
        if dx or dy:
            ob.data.transform(Matrix.Translation(V((dx, dy, 0))))
    for ob in list(bpy.data.objects):
        if ob.type in ("LIGHT", "CAMERA"):
            bpy.data.objects.remove(ob, do_unlink=True)

    def room_total():
        return sum(dx_mesh_tris(ob.data) for ob in bpy.data.objects if ob.type == "MESH")
    total = room_total()
    print("ROOM tris before guard:", total)
    guard = 0
    while total > 28000 and guard < 60:
        cand = [ob for ob in bpy.data.objects if ob.type == "MESH"
                and node_of.get(ob.name) in ("props", "wall-n", "wall-e", "wall-w",
                                             "wall-s", "floor", "laptop-7")
                and not ob.name.startswith(("floor_tiles", "floor_base", "floor_plinth"))]
        cand.sort(key=lambda o: dx_mesh_tris(o.data), reverse=True)
        if not cand:
            break
        dx_decimate(cand[0], 0.90)
        total = room_total()
        guard += 1
    print("ROOM tris:", total)

    room_meshes = [ob for ob in bpy.data.objects if ob.type == "MESH" and
                   dx_mesh_tris(ob.data) > 0]
    dx_bake_albedo(room_meshes, "room")

    groups = {}
    for ob in room_meshes:
        groups.setdefault(node_of[ob.name], []).append(ob)
    joined = {}
    for node in REQUIRED_ROOM + sorted(groups):
        if node in joined:
            continue
        objs = groups.get(node, [])
        joined[node] = dx_join_group(node, objs) if objs else None

    room_objs = [ob for ob in joined.values() if ob is not None]
    global DX_ROOM_BVH
    DX_ROOM_BVH = dx_bvh_for(room_objs)
    print("ROOM bvh built from", len(room_objs), "nodes")

    parts = []
    for node in REQUIRED_ROOM + sorted(joined):
        if any(p.name == node for p in parts):
            continue
        ob = joined.get(node)
        part = DXPart(node)
        if ob is not None:
            fm = ("floor_tile_a", "floor_grout", "floor_tile_recess") if node == "floor" else ()
            colors = dx_shade_mesh(ob.data, [DX_ROOM_BVH], V((0, 0, 0)), flat_mats=fm)
            part = dx_mesh_part(node, ob.data, colors)
        parts.append(part)
    wall_s = next((p for p in parts if p.name == "wall-s"), None)
    recess = next((p for p in parts if p.name == "door-recess"), None)
    if wall_s is not None and recess is not None:
        recess.parent = wall_s
    roots = [p for p in parts if p.parent is None]
    dx_write_glb(os.path.join(OUT, "room.glb"), parts, roots)
    tri = sum(len(p.idx) // 3 for p in parts)
    for ob in room_objs:
        bpy.data.objects.remove(ob, do_unlink=True)
    return tri


# ---------------------------------------------------------------- people export
def dx_person_meta(key):
    root, head_local, rh, H = HEADS[key]
    wk = (H / 1.30) ** 0.45
    neck_stand = H - 0.03 - 1.92 * rh
    hip_stand = 0.56 * neck_stand
    torso_len = neck_stand - hip_stand
    lr = 0.058 * wk
    hip_z = SEAT_HIP + lr * 0.6
    pel = V((0, 0, hip_z))
    lean = math.radians(8)
    neck = pel + V((0, math.sin(lean) * torso_len, math.cos(lean) * torso_len))
    tr1 = 0.118 * wk
    shoulders = {s: neck + V((s * (tr1 * 1.12 + 0.005), 0.0, -0.045)) for s in (-1, 1)}
    return pel, neck, shoulders, H


def dx_person_seat(key):
    seat = SEAT_OF.get(key, 9)
    xc, row, who, kind, red = SEATS[seat]
    block = "L" if xc < 200 else ("C" if xc < 440 else "R")
    edge = EDGE[(row, block)]
    ry = edge - 25 if row == "top" else edge + 25
    return V((xc / 100.0, -ry / 100.0, SEAT_Z)), row


def dx_part_of(name):
    if any(t in name for t in ("_head", "_hair", "_bandana", "_knot", "_eye", "_pupil", "_shine",
                               "_ear", "_brow", "_blush", "_nose", "_mouth", "_teeth",
                               "_smile", "_lens", "_glass", "_temple", "_bridge",
                               "_beard", "_pierce", "_earring")):
        return "head"
    for s, tag in ((-1, "arm-l"), (1, "arm-r")):
        if name.endswith("_uarm%d" % s) or name.endswith("_farm%d" % s) or \
           name.endswith("_sleeve%d" % s) or name.endswith("_cuff%d" % s) or \
           name.endswith("_hand%d" % s):
            return tag
    return "torso"


def dx_fill_node(node, mesh, colors):
    got = dx_mesh_part(node.name, mesh, colors)
    node.pos, node.col, node.idx = got.pos, got.col, got.idx


def dx_export_person(key):
    spec = ROSTER[key]
    # Two garment shaders depend on the wearer's height (their split/band sits
    # at the neck/pelvis Z).  Those were first built while the room scene placed
    # people at their seats, i.e. in world space; rebuild them here so the
    # exported person (origin at the hip) gets its band at the right height.
    for nm in ("fleece_lorenzo", "track_matteo"):
        m = bpy.data.materials.get(nm)
        if m is not None:
            bpy.data.materials.remove(m)
        MATS.pop(nm, None)
    root = bpy.data.objects.new("__person_root", None)
    COL.objects.link(root)
    person(spec, root, True, hands={-1: (-0.09, 0.35, 0.785),
                                    1: (0.10, 0.36, 0.785)})
    bpy.context.view_layer.update()

    objs = [ob for ob in bpy.data.objects if ob.parent is root and ob.type == "MESH"]
    if key == "guest":
        for ob in list(objs):
            if any(t in ob.name for t in ("_brow", "_blush", "_nose", "_mouth",
                                          "_teeth", "_smile")):
                bpy.data.objects.remove(ob, do_unlink=True)
                objs.remove(ob)
    if key == "matteo":
        # his mockup curls are the tallest by a few centimetres; keep the seated
        # head top inside the contract without changing the body proportions.
        hair = [ob for ob in objs if "matteo_hair" in ob.name]
        if hair:
            head_z = HEADS[key][1].z
            top = max(ob.data.vertices[i].co.z for ob in hair
                      for i in range(len(ob.data.vertices)))
            target = SEAT_Z + 0.995
            k = (target - head_z) / max(top - head_z, 1e-4)
            if k < 1.0:
                for ob in hair:
                    for v in ob.data.vertices:
                        v.co.z = head_z + (v.co.z - head_z) * k
                    ob.data.update()
    if key == "francesco":
        # crisp navy/white bands: explicit ring geometry, because a procedural
        # stripe on a decimated capsule washed out at vertex-colour resolution.
        torso = bpy.data.objects.get("francesco_torso")
        if torso is not None:
            me = torso.data
            white = mat("francesco_stripe_w", "#F7F7F4", 0.7)
            navy = mat("francesco_stripe_n", "#1E2A5A", 0.7)
            me.materials.clear()
            me.materials.append(white)
            for p in me.polygons:
                p.material_index = 0
            me.update()
            pel, neck, _sh, _H = dx_person_meta(key)
            axis = (neck - pel).normalized()
            quat = axis.to_track_quat("Z", "Y")
            for k, t in enumerate((0.16, 0.34, 0.52, 0.70)):
                p = pel.lerp(neck, t)
                bm = bmesh.new()
                bmesh.ops.create_cone(bm, cap_ends=False, cap_tris=False, segments=10,
                                      radius1=0.131, radius2=0.131, depth=0.030)
                for v in bm.verts:
                    v.co.x *= 1.12
                    v.co.y *= 0.82
                bmesh.ops.rotate(bm, verts=bm.verts, matrix=quat.to_matrix())
                bmesh.ops.translate(bm, vec=p, verts=bm.verts)
                make(f"francesco_band{k}", bm, navy, parent=root, organic=True)
            objs = [ob for ob in bpy.data.objects if ob.parent is root and ob.type == "MESH"]

    def total_tris():
        return sum(dx_mesh_tris(o.data) for o in objs)

    # Spend the 3k budget where it reads: hair and beard sculpts keep their
    # rounds, while flat or hidden parts are decimated first.  The old blind
    # "shrink the largest object" loop ate the hair first and left gem facets.
    caps = (("_shoe", 52), ("_sole", 12), ("_pelvis", 64), ("_hand", 36),
            ("_torso", 84), ("_pocket", 12), ("_stripe", 12), ("_logo", 12),
            ("_wbag", 48), ("_zip", 12))
    for ob in objs:
        n = dx_mesh_tris(ob.data)
        for tag, cap in caps:
            if tag in ob.name and n > cap:
                # Francesco's horizontal stripes need the torso rings, so keep them
                if key == "francesco" and tag == "_torso":
                    continue
                dx_decimate(ob, float(cap) / n)
                break

    def prio(nm):
        if "_hair" in nm or "_beard" in nm:
            return 99                      # never touched
        if "_head" in nm:
            return 4                       # last resort only
        if any(t in nm for t in ("_lens", "_temple", "_bridge")):
            return 2                       # glasses: visible, but thin
        if any(t in nm for t in ("_eye", "_pupil", "_shine", "_brow", "_blush",
                                 "_nose", "_mouth", "_teeth", "_smile", "_ear")):
            return 3                       # pass-1 face details: keep if at all possible
        return 1                           # torso, limbs, clothes, accessories
    total = total_tris()
    print("PERSON %s tris before budget %d" % (key, total))
    guard = 0
    while total > 2980 and guard < 90:
        cand = [o for o in objs if prio(o.name) < 4 and dx_mesh_tris(o.data) > 18]
        if not cand:
            break
        cand.sort(key=lambda o: (prio(o.name), -dx_mesh_tris(o.data)))
        ob = cand[0]
        n = dx_mesh_tris(ob.data)
        need = max(1, total - 2980)
        dx_decimate(ob, max(0.55, 1.0 - float(need) / n))
        total = total_tris()
        print("BUDGET %s %s %d -> %d" % (key, ob.name, n, dx_mesh_tris(ob.data)))
        guard += 1
    print("PERSON %s tris %d" % (key, total))

    base_objs = [o for o in objs if "_hairbase" in o.name]
    for ob in base_objs:
        ca = dx_add_col(ob)
        b = _bsdf(ob.data.materials[0]) if ob.data.materials else None
        col = (0.0, 0.0, 0.0)
        if b is not None:
            col = tuple(b.inputs['Base Color'].default_value)[:3]
            # the smooth backing dome catches more light than the curls; keep it
            # a touch darker so it never reads as a pale blotch in a gap
            col = tuple(v * 0.82 for v in col)
        for d in ca.data:
            d.color = (col[0], col[1], col[2], 1.0)
    dx_bake_albedo([o for o in objs if o not in base_objs], "person " + key)

    pel, neck, shoulders, H = dx_person_meta(key)
    R = Matrix.Rotation(math.pi, 4, "Z")
    shift = Matrix.Translation(V((0, 0, -SEAT_Z)))
    pelvis = R @ pel + V((0, 0, -SEAT_Z))
    neckp = R @ neck + V((0, 0, -SEAT_Z))
    shp = {s: R @ shoulders[s] + V((0, 0, -SEAT_Z)) for s in (-1, 1)}

    by_part = {"torso": [], "head": [], "arm-l": [], "arm-r": []}
    for ob in objs:
        part = dx_part_of(ob.name)
        ob.data.transform(ob.matrix_local)
        ob.parent = None
        ob.matrix_world = Matrix.Identity(4)
        by_part[part].append(ob)

    merged = {}
    for part, obs in by_part.items():
        if not obs:
            continue
        ob = dx_join_group(part, obs)
        ob.data.transform(R)
        ob.data.transform(shift)
        merged[part] = ob

    seat_world, row = dx_person_seat(key)
    self_bvh = dx_bvh_for(list(merged.values()), seat_world)

    rootn = DXPart("person-" + key)
    torson = DXPart("torso", rootn, (pelvis.x, pelvis.z, -pelvis.y))
    headn = DXPart("head", torson, ((neckp - pelvis).x, (neckp - pelvis).z,
                                    -(neckp - pelvis).y))
    arml = DXPart("arm-l", torson)
    armr = DXPart("arm-r", torson)
    p = shp[-1] - pelvis
    arml.translation = (p.x, p.z, -p.y)
    p = shp[1] - pelvis
    armr.translation = (p.x, p.z, -p.y)
    nodes = {"torso": torson, "head": headn, "arm-l": arml, "arm-r": armr}
    pivots = {"torso": pelvis, "head": neckp, "arm-l": shp[-1], "arm-r": shp[1]}

    bvhs = [DX_ROOM_BVH, self_bvh]
    for part in ("torso", "head", "arm-l", "arm-r"):
        ob = merged.get(part)
        if ob is None:
            continue
        ob.data.transform(Matrix.Translation(-pivots[part]))
        colors = dx_shade_mesh(ob.data, bvhs, seat_world, smooth=True)
        dx_fill_node(nodes[part], ob.data, colors)

    parts = [rootn, torson, headn, arml, armr]
    dx_write_glb(os.path.join(PEOPLE_OUT, key + ".glb"), parts, [rootn])
    tris = sum(len(p.idx) // 3 for p in parts)

    for ob in list(merged.values()) + [root]:
        bpy.data.objects.remove(ob, do_unlink=True)
    return tris


# ---------------------------------------------------------------- manifest / run
def dx_run():
    t0 = time.time()
    room_tris = dx_export_room()
    people_tris = 0
    heights = {}
    for key in EXPORT_KEYS:
        heights[key] = ROSTER[key]["real"]
        people_tris += dx_export_person(key)
        txt = "%s: %d tris" % (key, people_tris)
        print("PROGRESS", txt)
    manifest = {
        "theme": "diorama",
        "people": {k: {"heightM": heights[k]} for k in EXPORT_KEYS},
        "tris": {"room": room_tris, "people": people_tris},
    }
    with open(os.path.join(OUT, "manifest.json"), "w") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")
    print("MANIFEST room %d people %d" % (room_tris, people_tris))
    print("DONE %.1fs" % (time.time() - t0))


if __name__ == "__main__":
    dx_run()
