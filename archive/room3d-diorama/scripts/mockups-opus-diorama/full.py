"""Room 310, full room as a bright chibi diorama with all 11 people (Blender Eevee stills).

Run from the repo root (one render at a time):
  nice -n 19 blender -b --threads 2 -P scripts/mockups-opus/diorama/full.py -- MODE SAMPLES OUT.png

MODE: view0..view3 (full room, 1280x800), phone (390x844, view 0 fitted to the width),
      zoomL / zoomR (left block / desks C D E, 1280x800), front / back (people line-up rows).
Blender writes a transparent PNG; post.py adds the background, labels and the composites.

Mapping from src/lib/layout.ts: Blender X = x / 100, Blender Y = -(y - 42) / 100 (42 cm map caption).
Window wall = X axis (Y = 0), dark red wall = Y axis (X = 0), door towards -Y.
Every model is built in a local frame (forward +Y, up +Z) under an empty that places and turns it.
"""
import bpy, bmesh, math, sys, time, random, json, os
from mathutils import Vector, Matrix, Quaternion

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
MODE = argv[0] if argv else 'view0'
SAMPLES = int(argv[1]) if len(argv) > 1 else 8
OUT = argv[2] if len(argv) > 2 else 'out.png'
LINEUP = MODE in ('front', 'back')
VIEW = {'view0': 0, 'view1': 1, 'view2': 2, 'view3': 3}.get(MODE, 0)
random.seed(310)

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
    w = nt.nodes.new('ShaderNodeTexWave')
    w.wave_type = 'BANDS'
    w.bands_direction = axis
    w.wave_profile = 'SAW'
    w.inputs['Scale'].default_value = scale
    nt.links.new(co, w.inputs['Vector'])
    return math_node(nt, 'LESS_THAN', w.outputs['Fac'], width)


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
RED_WALL = mat('red_wall', '#9B1C2A', 0.8)
WALL = mat('wall', '#F8F6F1', 0.85)
WALL_CAP = mat('wall_cap', '#FFFFFF', 0.7)
CUT = mat('cut', '#E9DFCF', 0.8)
RED_CUT = mat('red_cut', '#C9505A', 0.8)
PANEL = mat('panel', '#EEECE6', 0.5)
SKIRT = mat('skirt', '#E6E2DA', 0.5)
SLAB = mat('slab', '#C98A55', 0.6)
SLAB_DARK = mat('slab_dark', '#A86C3E', 0.6)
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
EYE = mat('eye', '#1B1212', 0.25)
SHINE = mat('shine', (1, 1, 1), 0.2, emit=2.0)
LIP = mat('lip', '#9C3B33', 0.6)
LIP_BEARD = mat('lip_beard', '#F08A80', 0.6)
BLUSH = mat('blush', '#FF9E94', 0.6)
SILVER = mat('silver', '#E6E8EE', 0.15, 1.0)
GOLD = mat('gold', '#F2C14E', 0.2, 1.0)
GLASS = mat('glass', '#BFD9EE', 0.05, alpha=0.18)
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


def mball(name, elems, m, parent, res=0.03, thresh=0.6, target=560, rs=1.15):
    """Sculpted shape from metaball elements, converted to a mesh.
    elems: (co, radius, size xyz or None, negative, rotation quaternion or None)."""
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
        for p in me2.polygons:
            p.use_smooth = True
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
            cyl(f'{name}_leg{sx}{sy}', (sx * (W / 2 - 0.05), sy * (D / 2 - 0.06), 0), 0.02, 0.72, METAL, seg=6, parent=de)
    rbox(name + '_apron', (W - 0.12, D - 0.14, 0.04), (0, 0, 0.70), DESK_EDGE, r=0.004, seg=1, parent=de)
    return de


def chair(name, parent, red=True, turn=0.0):
    ch = empty(name, (0, 0, 0), turn, parent=parent)
    cm = CHAIR_RED if red else CHAIR_BLACK
    cyl(name + '_hub', (0, 0, 0.06), 0.035, 0.05, CHAIR_BASE, seg=8, parent=ch)
    for k in range(5):
        a = k * 2 * math.pi / 5 + math.pi / 2
        e = V((0.25 * math.cos(a), 0.25 * math.sin(a), 0.05))
        capsule(f'{name}_leg{k}', (0, 0, 0.075), e, 0.018, 0.015, CHAIR_BASE, seg=6, rings=2, parent=ch, sy=0.7)
        blob(f'{name}_wheel{k}', (e.x, e.y, 0.026), (0.026, 0.018, 0.026), PLASTIC, seg=5, rings=3, parent=ch)
    cyl(name + '_lift', (0, 0, 0.09), 0.02, 0.27, METAL, seg=6, parent=ch)
    rbox(name + '_seat', (0.46, 0.44, 0.075), (0, 0.02, 0.385), cm, r=0.032, seg=1, parent=ch)
    capsule(name + '_spine', (0, -0.15, 0.36), (0, -0.25, 0.58), 0.018, 0.018, CHAIR_BASE, seg=6, rings=2, parent=ch, sx=1.8)
    rbox(name + '_back', (0.42, 0.065, 0.42), (0, -0.27, 0.80), cm, r=0.03, seg=1, rot=('X', -0.10), parent=ch)
    for s in (-1, 1):
        capsule(f'{name}_arm{s}', (s * 0.24, -0.12, 0.42), (s * 0.24, -0.10, 0.58), 0.014, 0.014, CHAIR_BASE, seg=6, rings=2, parent=ch)
        rbox(f'{name}_armpad{s}', (0.06, 0.24, 0.03), (s * 0.24, -0.02, 0.60), PLASTIC, r=0.012, seg=1, parent=ch)
    return ch


SCREEN_ACC = [('#38E1C4', '#FFB547'), ('#8F7BFF', '#5BD3FF'), ('#FF7AA8', '#FFE066'), ('#5BD3FF', '#7CFF8A')]


def monitor(name, parent, kind='ultra'):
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
    ws, hs = w - 0.022, h - 0.026
    rows = []
    for i in range(N + 1):
        th = (i / N - 0.5) * ws / R
        x, y = R * math.sin(th), R * (1 - math.cos(th)) + 0.002
        rows.append((bm.verts.new((x, y, 0.203)), bm.verts.new((x, y, 0.203 + hs))))
    for i in range(N):
        bm.faces.new((rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1]))
    a1, a2 = random.choice(SCREEN_ACC)
    scr = make(name + '_screen', bm, screen_mat('screen_' + name, a1, a2), parent=mo)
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
    rbox(name + '_keys', (0.37, 0.10, 0.008), (0, 0.004, 0.018), caps, r=0.003, seg=1, parent=kb)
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
    for k in range(7):
        a = k * 2 * math.pi / 7
        capsule(f'{name}_leaf{k}', (0, 0, 0.08 * s), (0.06 * s * math.cos(a), 0.06 * s * math.sin(a), (0.17 + 0.04 * (k % 3)) * s),
                0.012 * s, 0.026 * s, LEAF if k % 2 else LEAF2, seg=6, rings=3, parent=pl, sx=1.0, sy=0.45)
    return pl


def laptop(name, parent, loc, colour='#B9BEC6'):
    lp = empty(name, loc, parent=parent)
    alu = mat('alu_' + colour, colour, 0.3, 0.6)
    rbox(name + '_base', (0.34, 0.23, 0.016), (0, 0, 0.008), alu, r=0.006, parent=lp)
    rbox(name + '_keys', (0.29, 0.10, 0.003), (0, 0.03, 0.017), PLASTIC, r=0, parent=lp)
    lid = empty(name + '_hinge', (0, -0.115, 0.016), 0, parent=lp)
    lid.rotation_euler = (-0.28, 0, 0)
    rbox(name + '_lid', (0.34, 0.008, 0.22), (0, 0, 0.11), alu, r=0.005, parent=lid)
    rbox(name + '_disp', (0.31, 0.002, 0.19), (0, 0.005, 0.113), screen_mat('screen_' + name, '#5BD3FF', '#FFB547'), r=0, parent=lid)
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


def person(spec, root, seated=True, hands=None, look=None):
    """Chibi figure in the root's local frame (forward +Y, up +Z)."""
    n = spec['name']
    H = spec['real'] / 1.75 * 1.30
    rh = 0.235 * (H / 1.30) ** 0.35
    wk = (H / 1.30) ** 0.45                    # body girth grows a little with height
    skin = mat('skin_' + n, spec['skin'], 0.5)
    pants, shoe = spec['pants'], spec['shoes']
    neck_stand = H - 0.03 - 1.92 * rh
    hip_stand = 0.56 * neck_stand
    torso_len = neck_stand - hip_stand
    leg = hip_stand - 0.045
    thigh, shin = leg * 0.5, leg * 0.5
    lr = 0.058 * wk
    hip_z = 0.47 + lr * 0.6 if seated else hip_stand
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
        rbox(f'{n}_shoe{s}', (0.085 * wk, 0.15, 0.065), sole, shoe, r=0.03, seg=2, parent=root)
        if spec.get('soles'):
            rbox(f'{n}_sole{s}', (0.088 * wk, 0.155, 0.018), sole - V((0, 0, 0.026)), spec['soles'], r=0.008, seg=1, parent=root)
        if spec.get('pockets'):
            mid = hip.lerp(knee, 0.55) if not seated else hip.lerp(knee, 0.6)
            rbox(f'{n}_pocket{s}', (0.03, 0.07, 0.08) if not seated else (0.03, 0.08, 0.06),
                 mid + V((s * lr * 0.95, 0, 0 if seated else 0)), spec['pockets'], r=0.012, seg=1, parent=root)
        if spec.get('stripe_shoe'):
            rbox(f'{n}_shoestripe{s}', (0.09 * wk, 0.03, 0.02), sole + V((0, 0.0, 0.0)), spec['stripe_shoe'], r=0.006, seg=1, parent=root)
    # pelvis + torso
    blob(n + '_pelvis', pel + V((0, -0.005, 0.02)), (0.135 * wk, 0.105 * wk, 0.095), pants, seg=10, rings=6, parent=root)
    tr0, tr1 = 0.122 * wk, 0.118 * wk
    up0 = (neck - pel).normalized()
    capsule(n + '_torso', pel + up0 * 0.13, neck - V((0, 0, 0.02)), tr0, tr1, top, seg=12, rings=6, parent=root, sx=1.12, sy=0.82)
    ctx['tr'] = tr1
    # front-of-chest anchor (on the torso surface, 35% below the neck)
    up = (neck - pel).normalized()
    fwd = V((0, math.cos(lean), -math.sin(lean)))
    ctx['up'], ctx['fwd'] = up, fwd
    ctx['chest'] = neck - up * torso_len * 0.32 + fwd * tr1 * 0.80
    ctx['belly'] = pel + up * torso_len * 0.25 + fwd * tr0 * 0.80
    # head
    head = neck + V((0, 0.012, 0.035 + 0.92 * rh))
    ctx['head'] = head
    fcw = spec.get('face', {})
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
        blob(f'{n}_hand{s}', wr + (wr - el).normalized() * 0.03, (0.045, 0.05, 0.035), skin, seg=8, rings=5, parent=root)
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
    es, ex, ez = fc.get('es', 1.0), fc.get('ex', 0.33), -0.10
    bt, ba = fc.get('bt', 1.0), fc.get('ba', 0.0)
    for s in (-1, 1):
        e = on((s * ex, 0.93, ez), 0.965)
        blob(f'{n}_eye{s}', e, (0.135 * rh * es, 0.07 * rh, 0.19 * rh * es * fc.get('eh', 1.0)), EYE, seg=8, rings=5, parent=root)
        blob(f'{n}_shine{s}', on((s * ex + 0.05 * es, 0.93, ez + 0.07 * es), 1.03), 0.055 * rh * es, SHINE, seg=6, rings=4, parent=root)
        blob(f'{n}_shine2{s}', on((s * ex - 0.04 * es, 0.93, ez - 0.07 * es), 1.025), 0.022 * rh * es, SHINE, seg=6, rings=3, parent=root)
        blob(f'{n}_ear{s}', head + V((s * rh * 0.97 * HS.x, -0.02 * rh, -0.10 * rh)), (0.10 * rh, 0.15 * rh, 0.21 * rh), skin, seg=8, rings=5, parent=root)
        bz = spec.get('brow_z', 0.17) + (0.06 if fc.get('brow_up') == s else 0.0)
        pts = [on((s * 0.15, 0.95, bz + 0.05 + ba), 1.0), on((s * 0.32, 0.9, bz + 0.09 + ba * 0.4), 1.0), on((s * 0.50, 0.80, bz + 0.02 - ba * 0.5), 0.99)]
        tube(f'{n}_brow{s}', pts, [0.030 * rh * bt, 0.036 * rh * bt, 0.026 * rh * bt], spec.get('brow_m', spec.get('hair_m', EYE)), sides=6, parent=root)
        blob(f'{n}_blush{s}', on((s * 0.55, 0.80, -0.30), 0.975), (0.12 * rh, 0.04 * rh, 0.065 * rh), BLUSH, seg=8, rings=4, parent=root)
    ns = fc.get('nose', 1.0)
    blob(n + '_nose', on((0, 1, -0.24), 0.99 + 0.02 * (ns - 1)), (0.07 * rh * ns, 0.06 * rh * ns, 0.055 * rh * ns), skin, seg=8, rings=5, parent=root)
    k = spec.get('mouth_k', 1.12 if spec.get('beard') and spec.get('beard_m') else 1.0)
    sm, w = fc.get('smile', 'closed'), fc.get('w', 1.0)
    lip = spec.get('lip', LIP_BEARD if spec.get('beard_m') else LIP)
    if sm == 'grin':      # open laughing mouth with teeth
        blob(n + '_mouth', on((0, 0.93, -0.47), k), (0.17 * rh * w, 0.05 * rh, 0.085 * rh), MOUTH_IN, seg=10, rings=5, parent=root)
        blob(n + '_teeth', on((0, 0.95, -0.415), k + 0.012), (0.135 * rh * w, 0.035 * rh, 0.03 * rh), TEETH, seg=8, rings=4, parent=root)
        pts = [on((x, 0.92, -0.415 + 1.2 * x * x), k + 0.015) for x in [(-0.19 + 0.38 * i / 6) * w for i in range(7)]]
        tube(n + '_smile', pts, 0.018 * rh, lip, sides=5, parent=root)
    else:
        span, curve, z0, th = {'closed': (0.15, 2.4, -0.43, 0.026), 'gentle': (0.12, 2.6, -0.43, 0.022),
                               'broad': (0.21, 2.1, -0.44, 0.03), 'smirk': (0.16, 1.8, -0.43, 0.026)}[sm]
        span *= w
        pts = []
        for i in range(7):
            x = -span + 2 * span * i / 6
            z = z0 + curve * x * x
            if sm == 'smirk':
                z += 0.9 * max(x, 0) ** 1.5
            pts.append(on((x, 0.92, z), k))
        tube(n + '_smile', pts, th * rh, lip, sides=6, parent=root)
    if spec.get('glasses'):
        gm, gs = spec['glasses'], spec.get('glasses_shape', 'round')
        R = (0.21 if gs == 'round' else 0.22) * rh * max(es, 0.95)
        for s in (-1, 1):
            torus(f'{n}_lens{s}', on((s * ex, 0.93, ez), 1.11), R, 0.03 * rh, gm, seg=14 if gs == 'round' else 8,
                  sides=4, axis='Y', parent=root, sz=1.0 if gs == 'round' else 0.75)
            blob(f'{n}_glass{s}', on((s * ex, 0.93, ez), 1.10), (R, 0.01 * rh, R * (1.0 if gs == 'round' else 0.75)), GLASS, seg=10, rings=4, parent=root)
            tube(f'{n}_temple{s}', [on((s * (ex + 0.21), 0.85, ez + 0.04), 1.10), head + V((s * rh * 1.02 * HS.x, -0.05 * rh, ez * rh + 0.04 * rh)),
                                     head + V((s * rh * 1.0 * HS.x, -0.35 * rh, ez * rh - 0.02 * rh))], 0.022 * rh, gm, sides=4, parent=root)
        tube(n + '_bridge', [on((-0.13, 0.98, ez + 0.02), 1.11), on((0, 1.0, ez + 0.05), 1.12), on((0.13, 0.98, ez + 0.02), 1.11)],
             0.024 * rh, gm, sides=4, parent=root)
    spec['hair'](spec, c)
    if spec.get('beard'):
        spec['beard'](spec, c)


# ---------------------------------------------------------------- hair (metaball sculpts)
def U(c, u, k=1.0):
    return c['head'] + V(u) * c['rh'] * k


def face_cut(c, hairline=0.30, width=0.80, depth=1.0, sides=False):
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


def hair_curly(n, rad, shell, jitter, seed, cap=0.95, tall=0.0, fore=False):
    """Curly mass from merged lumps. Lorenzo: short tight; Matteo: tall voluminous; Vladimiro: short loose."""
    def f(spec, c):
        rh = c['rh']
        el = [(U(c, (0, -0.06, 0.10 + 0.1 * tall)), rh * cap, (1.03, 1.03, 1.0 + 0.25 * tall), False, None)]
        reg = lambda u: u.z > -0.25 - 0.45 * max(-u.y, 0) and not (u.y > 0.62 and u.z < 0.45)
        el += lumps(c, n, rad, shell, reg, jitter, seed)
        if tall:   # extra height on the crown
            el += lumps(c, n // 2, rad, shell + 0.16 * tall, lambda u: u.z > 0.55 and u.y < 0.6, jitter, seed + 7)
        if fore:   # curls tumbling onto the forehead
            for x, z in ((-0.35, 0.55), (0.05, 0.62), (0.40, 0.50), (-0.12, 0.70), (0.22, 0.72)):
                el.append((U(c, (x, 0.78, z), 1.02), rh * 0.27, None, False, None))
        el += face_cut(c, 0.36 if fore else 0.34)
        el.append((U(c, (0, 0, -1.30)), rh * 1.05, (1.2, 1.2, 0.8), True, None))
        mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.016, thresh=0.95, target=720, rs=1.0)
    return f


def hair_bob(spec, c):
    """Chiara: shoulder-length, side parting, swept fringe."""
    rh = c['rh']
    el = [(U(c, (0, -0.05, 0.10)), rh * 1.03, (1.05, 1.05, 1.0), False, None)]
    for s in (-1, 1):
        for k, z in enumerate((-0.2, -0.65, -1.05, -1.35)):
            el.append((U(c, (s * (0.88 + 0.06 * k), -0.12 - 0.04 * k, z)), rh * (0.48 - 0.03 * k), (0.8, 1.0, 1.1), False, None))
    for k, z in enumerate((-0.3, -0.75, -1.15, -1.4)):
        el.append((U(c, (0, -0.85 - 0.05 * k, z)), rh * 0.62, (1.5, 0.8, 1.0), False, None))
    el.append((U(c, (0.30, 0.62, 0.62), 0.92), rh * 0.40, (1.3, 0.8, 0.7), False, None))
    el += face_cut(c, 0.30, 0.78)
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.022)


def hair_ear(spec, c):
    """Francesco: dark straight-to-wavy hair, ear length, heavy fringe, uneven ends."""
    rh = c['rh']
    rnd = random.Random(7)
    el = [(U(c, (0, -0.04, 0.10)), rh * 1.05, (1.05, 1.05, 1.0), False, None)]
    for s_ in (-1, 1):
        for y in (0.30, 0.0, -0.32, -0.62):
            el.append((U(c, (s_ * (0.92 - 0.1 * abs(y)), y, -0.18 - rnd.uniform(0.02, 0.2))), rh * 0.30, (0.55, 0.75, 1.5), False, None))
    for x in (-0.55, -0.18, 0.18, 0.55):
        el.append((U(c, (x, -0.92 + 0.25 * abs(x), -0.16 - rnd.uniform(0.02, 0.2))), rh * 0.33, (0.75, 0.55, 1.5), False, None))
    for k, x in enumerate((-0.48, -0.17, 0.14, 0.44)):
        tilt = Quaternion((0, 1, 0), 0.25 * x)
        el.append((U(c, (x, 0.86, 0.50 - rnd.uniform(0.0, 0.06)), 0.99), rh * 0.28, (0.6, 0.5, 1.25), False, tilt))
    el += face_cut(c, 0.10, 0.80)
    el.append((U(c, (0, 0.1, -1.45)), rh * 0.9, (1.3, 1.3, 0.7), True, None))
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.02, target=760)


def hair_wavy(spec, c):
    """Elia: short dark wavy hair swept up and back in a few ridges."""
    rh = c['rh']
    el = [(U(c, (0, -0.08, 0.08)), rh * 1.50, (1.0, 1.04, 0.98), False, None)]
    for x in (-0.42, -0.05, 0.36):
        for t in (0.0, 0.33, 0.66, 1.0):
            a_ = math.radians(30 + 110 * t)             # from the forehead over the crown
            y, z = math.cos(a_) * 0.95, math.sin(a_) * 0.95
            q = Quaternion((1, 0, 0), math.atan2(-y, z))
            k = 1.05 + 0.10 * (1 - t)                    # higher at the front: swept up
            el.append((U(c, (x + 0.05 * math.sin(6 * t + x * 4), y, z), k), rh * 0.27, (0.85, 1.7, 0.75), False, q))
    el.append((U(c, (0.0, 0.62, 0.80), 1.10), rh * 0.30, (2.0, 0.9, 0.8), False, None))
    el += face_cut(c, 0.38, sides=True)
    el.append((U(c, (0, 0.0, -1.25)), rh * 1.0, (1.3, 1.3, 0.75), True, None))
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.016, thresh=0.95, target=720, rs=1.0)


def hair_crop(spec, c):
    """Taha: short crop, tight sides, defined hairline."""
    rh = c['rh']
    el = [(U(c, (0, -0.06, 0.14)), rh * 1.12, (0.95, 1.03, 1.0), False, None)]
    el += lumps(c, 10, 0.16, 0.99, lambda u: u.z > 0.45 and u.y < 0.7, 0.02, 66)
    el.append((U(c, (0, 1.12, -0.58)), rh * 1.0, (0.82, 0.55, 1.0), True, None))     # straight hairline
    for s_ in (-1, 1):                                                                # tight sides
        el.append((U(c, (s_ * 1.18, 0.0, -0.20)), rh * 0.55, (0.6, 1.4, 0.9), True, None))
    el.append((U(c, (0, 0.0, -1.2)), rh * 1.0, (1.3, 1.3, 0.8), True, None))
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.018)


def hair_messy(spec, c):
    """Saverio: short, slightly messy dark hair."""
    rh = c['rh']
    rnd = random.Random(91)
    el = [(U(c, (0, -0.06, 0.13)), rh * 1.0, (1.02, 1.04, 1.0), False, None)]
    el += lumps(c, 14, 0.24, 1.04, lambda u: u.z > 0.15 - 0.4 * max(-u.y, 0) and not (u.y > 0.6 and u.z < 0.5), 0.07, 92)
    for k in range(6):
        u = V((rnd.uniform(-0.5, 0.5), rnd.uniform(-0.3, 0.6), 0.85)).normalized()
        q = Quaternion(V((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0)).normalized(), rnd.uniform(0.3, 0.9))
        el.append((U(c, u, 1.10), rh * 0.20, (0.7, 0.7, 1.6), False, q))
    el += face_cut(c, 0.36, sides=True)
    el.append((U(c, (0, 0.0, -1.2)), rh * 1.0, (1.3, 1.3, 0.8), True, None))
    mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.018)


def hair_long(bandana=False, wavy=False):
    """Marco (bandana, long brown) and Andrea (long wavy light brown): hair past the shoulders."""
    def f(spec, c):
        rh = c['rh']
        el = [(U(c, (0, -0.06, 0.10)), rh * 1.04, (1.05, 1.06, 1.0), False, None)]
        for s in (-1, 1):
            for k, z in enumerate((-0.25, -0.75, -1.25, -1.70)):
                wob = (0.08 * (1 if k % 2 else -1)) if wavy else 0
                el.append((U(c, (s * (0.86 + 0.05 * k + wob), -0.25 - 0.05 * k, z)), rh * (0.40 - 0.035 * k), (0.7, 1.0, 1.15), False, None))
        for k, z in enumerate((-0.3, -0.8, -1.3, -1.75)):
            wob = (0.12 * (1 if k % 2 else -1)) if wavy else 0
            el.append((U(c, (wob, -0.86 - 0.06 * k, z)), rh * (0.55 - 0.04 * k), (1.45, 0.7, 1.0), False, None))
        if wavy:   # waves over the crown and a side parting
            for x, y, z in ((-0.45, 0.45, 0.75), (0.45, 0.40, 0.75), (-0.75, 0.0, 0.55), (0.75, 0.0, 0.55), (0, -0.4, 0.95)):
                el.append((U(c, (x, y, z), 0.98), rh * 0.30, None, False, None))
        el += face_cut(c, 0.30 if not bandana else 0.26, 0.78)
        mball(c['n'] + '_hair', el, spec['hair_m'], c['root'], res=0.024)
        if bandana:
            band = mat('bandana', '#16161A', 0.6)
            bel = [(U(c, (0, -0.05, 0.22)), rh * 1.06, (1.08, 1.10, 0.92), False, None),
                   (U(c, (0, -1.0, 0.05)), rh * 0.22, (1.0, 0.8, 1.0), False, None)]
            bel.append((U(c, (0, 0.3, -0.85)), rh * 1.25, (1.4, 1.4, 1.0), True, None))
            mball(c['n'] + '_bandana', bel, band, c['root'], res=0.022)
            for s in (-1, 1):   # knot tails at the back
                capsule(f"{c['n']}_knot{s}", U(c, (0, -1.08, 0.05)), U(c, (s * 0.25, -1.25, -0.35)), rh * 0.06, rh * 0.09, band, parent=c['root'], sy=0.4)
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
        rk = {'short': 0.95, 'stubble': 0.90}.get(kind, 1.0)
        el = [(U(c, (0, 0.10, -0.40 - 0.08 * depth)), rh * (0.93 + 0.05 * depth) * rk, (1.0, 0.98, 0.80 + 0.12 * depth), False, None)]
        if depth > 0.5:   # chin volume
            el.append((U(c, (0, 0.55, -0.95 - 0.12 * depth), 0.9), rh * (0.30 + 0.12 * depth), (1.25, 0.9, 1.0), False, None))
        if kind != 'stubble':
            el.append((U(c, (0, 0.98, -0.30), 1.0), rh * 0.16, (2.0, 0.7, 0.55), False, None))      # moustache
        el.append((U(c, (0, 0.62, 0.30)), rh * 1.0, (1.25, 0.95, 0.80), True, None))            # clear the face above
        el.append((U(c, (0, -0.95, -0.15)), rh * 0.95, (1.4, 0.8, 1.2), True, None))           # and the back of the neck
        el.append((U(c, (0, 1.05, -0.48), 1.0), rh * 0.14, (1.6, 0.8, 0.5), True, None))        # mouth
        mball(n + '_beard', el, bm_, c['root'], res=0.018, rs=1.15, target=340)
    return f


# ---------------------------------------------------------------- clothing extras
def collar(colour, r=0.07, t=0.02):
    def f(spec, c):
        torus(c['n'] + '_collar', c['neck'] + V((0, 0.0, -0.005)), r * c['wk'], t, mat(c['n'] + '_collar', colour, 0.7) if isinstance(colour, str) else colour,
              seg=10, sides=4, axis='Z', parent=c['root'])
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
        top = c['neck'] + c['fwd'] * c['tr'] * 0.55 - c['up'] * 0.01
        bot = top - c['up'] * depth + c['fwd'] * 0.025
        capsule(c['n'] + '_vpanel', top, bot, width, 0.012, m, seg=8, rings=4, parent=c['root'], sy=0.35)
    return f


def lapels(colour):
    def f(spec, c):
        m = mat(c['n'] + '_lapel', colour, 0.6) if isinstance(colour, str) else colour
        for s in (-1, 1):
            a = c['neck'] + c['fwd'] * c['tr'] * 0.62 + V((s * 0.045, 0, 0)) - c['up'] * 0.01
            b = a - c['up'] * 0.16 + V((-s * 0.035, 0, 0)) + c['fwd'] * 0.03
            capsule(f"{c['n']}_lapel{s}", a, b, 0.022, 0.012, m, seg=6, rings=2, parent=c['root'], sy=0.5)
    return f


def logo(colour, w=0.045, h=0.035, dx=0.045):
    def f(spec, c):
        p = on_chest(c, dx, 0.02, 0.004)
        rbox(c['n'] + '_logo', (w, 0.006, h), p, mat(c['n'] + '_logo', colour, 0.6), r=0.004, seg=1, parent=c['root'])
    return f


def print_disc(colour, r=0.07):
    def f(spec, c):
        p = on_chest(c, 0.0, -0.02, 0.004)
        blob(c['n'] + '_print', p, (r, 0.008, r * 0.9), mat(c['n'] + '_print', colour, 0.8), seg=10, rings=4, parent=c['root'])
        blob(c['n'] + '_print2', p + c['fwd'] * 0.006 + c['up'] * 0.01, (r * 0.45, 0.006, r * 0.4), mat(c['n'] + '_print2', '#E9E9EC', 0.8), seg=8, rings=4, parent=c['root'])
    return f


def bananas(spec, c):
    yel = mat('banana', '#FFD43B', 0.5)
    tip = mat('banana_tip', '#5A4A1E', 0.6)
    for k, (dx, dz, s) in enumerate(((0.04, 0.04, 1.0), (-0.06, -0.06, 0.7))):
        pts = []
        for i in range(6):
            t = i / 5
            pts.append(on_chest(c, dx + (t - 0.5) * 0.10 * s, dz + (0.25 - (t - 0.5) ** 2) * 0.10 * s - 0.03 * s, 0.008))
        tube(f"{c['n']}_banana{k}", pts, [0.008 * s, 0.015 * s, 0.02 * s, 0.02 * s, 0.015 * s, 0.008 * s], yel, sides=6, parent=c['root'])
        blob(f"{c['n']}_btip{k}", pts[0], 0.008 * s, tip, seg=6, rings=3, parent=c['root'])


def hood(colour):
    def f(spec, c):
        m = mat(c['n'] + '_hood', colour, 0.8) if isinstance(colour, str) else colour
        torus(c['n'] + '_hoodring', c['neck'] + V((0, -0.025, 0.0)), 0.085 * c['wk'], 0.035, m, seg=12, sides=6, axis='Z', parent=c['root'], sz=1.1)
        blob(c['n'] + '_hoodback', c['neck'] - c['fwd'] * 0.10 - c['up'] * 0.05, (0.12, 0.05, 0.10), m, seg=10, rings=5, parent=c['root'])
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
    rbox(c['n'] + '_wbag', (0.20, 0.07, 0.09), p, blk, r=0.03, seg=2, parent=c['root'])
    rbox(c['n'] + '_wbag_zip', (0.17, 0.01, 0.012), p + c['fwd'] * 0.036 + V((0, 0, 0.02)), neon, r=0.003, seg=1, parent=c['root'])
    sh = c['neck'] + V((-0.10, 0, -0.03))
    tube(c['n'] + '_strap', [p + V((0.08, 0, 0.02)), on_chest(c, 0.0, 0.02, 0.01), sh + c['fwd'] * 0.06, sh - c['fwd'] * 0.06,
                             c['pel'] - c['fwd'] * 0.10 + V((0.06, 0, 0.12))], 0.008, blk, sides=4, parent=c['root'])


def earring(spec, c):
    torus(c['n'] + '_earring', U(c, (-1.0, -0.02, -0.38), 1.0), 0.022 * c['rh'] / 0.235 * 1.0, 0.006, GOLD, seg=8, sides=4, axis='X', parent=c['root'])


def piercings(spec, c):
    for s, z in ((-1, -0.30), (1, -0.30), (1, -0.10), (-1, -0.16)):
        blob(f"{c['n']}_pierce{s}{z}", U(c, (s * 1.0, 0.06, z), 1.03), 0.035 * c['rh'], SILVER, seg=6, rings=4, parent=c['root'])
    blob(c['n'] + '_brow_ring', U(c, (0.52, 0.78, 0.30), 1.04), 0.03 * c['rh'], SILVER, seg=6, rings=4, parent=c['root'])
    blob(c['n'] + '_lip_ring', U(c, (0.14, 0.95, -0.52), 1.01), 0.028 * c['rh'], SILVER, seg=6, rings=4, parent=c['root'])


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
    """Hair: rough, with strand streaks and noise that break the highlight up."""
    if name in MATS:
        return MATS[name]
    m = mat(name, colour, rough, coat=coat)
    nt = m.node_tree
    co = _co(nt)
    wv = nt.nodes.new('ShaderNodeTexWave')
    wv.wave_type = 'BANDS'
    wv.bands_direction = 'Z'
    wv.inputs['Scale'].default_value = 34
    wv.inputs['Distortion'].default_value = 7
    wv.inputs['Detail'].default_value = 2
    nt.links.new(co, wv.inputs['Vector'])
    nz = nt.nodes.new('ShaderNodeTexNoise')
    nz.inputs['Scale'].default_value = 55
    nz.inputs['Detail'].default_value = 3
    nt.links.new(co, nz.inputs['Vector'])
    f = math_node(nt, 'MULTIPLY', math_node(nt, 'ADD', wv.outputs['Fac'], nz.outputs['Fac']), 0.5)
    base = C(colour)
    lo = tuple(v * 0.62 for v in base)
    hi = tuple(min(1.0, v * 1.6 + (0.012 if cool else 0.0)) for v in base)
    if cool:
        hi = (hi[0], hi[1] * 1.03, hi[2] * 1.25)
    col = mix_rgb(nt, f, lo, hi)
    nt.links.new(col, _bsdf(m).inputs['Base Color'])
    rr = nt.nodes.new('ShaderNodeMapRange')
    rr.inputs['To Min'].default_value = rough - 0.18
    rr.inputs['To Max'].default_value = min(1.0, rough + 0.25)
    nt.links.new(nz.outputs['Fac'], rr.inputs['Value'])
    nt.links.new(rr.outputs['Result'], _bsdf(m).inputs['Roughness'])
    return m


HAIR = lambda n, c, r=0.6, coat=0.1: hair_mat('hair_' + n, c, r, coat)
BLACK_HAIR = hair_mat('hair_black', '#17171E', 0.5, 0.15, cool=True)   # near-black, cool broken sheen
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
    'lorenzo': dict(name='lorenzo', label='Lorenzo', real=1.75, skin=SKIN['a'], hair=hair_curly(30, 0.21, 1.00, 0.03, 11, cap=1.45), hair_m=DARK_HAIR,
                    top=lambda c: zsplit_mat('fleece_lorenzo', '#22306A', '#22306A', 99,
                                             band=(c['neck'].z - 0.20, c['neck'].z - 0.07, lin('#1DB5B0'))),
                    upper=mat('fleece_teal', '#1DB5B0', 0.9), forearm=mat('fleece_navy', '#22306A', 0.9),
                    pants=mat('light_trousers', '#E3DCCB', 0.8), shoes=SNEAKER, soles=SOLE,
                    extras=[collar('#1DB5B0', 0.072, 0.024), logo('#F3D34A', 0.03, 0.022, -0.05)]),
    'matteo': dict(name='matteo', label='Matteo', real=1.75, skin=SKIN['b'], hair=hair_curly(26, 0.36, 1.20, 0.05, 22, tall=1.0, fore=True), hair_m=DARK_HAIR,
                   top=lambda c: zsplit_mat('track_matteo', '#6E9C9F', '#F6F6F3', c['pel'].z + 0.5 * (c['neck'].z - c['pel'].z), pattern=lin('#2B3557')),
                   upper=zsplit_mat('track_sleeve', '#6E9C9F', '#F6F6F3', 0.0, pattern=lin('#2B3557')),
                   forearm=mat('track_teal', '#6E9C9F', 0.7), cuff=mat('track_cuff', '#4C7477', 0.7),
                   pants=mat('green_trousers', '#1E4A36', 0.85), shoes=SNEAKER, soles=SOLE,
                   extras=[collar('#6E9C9F', 0.075, 0.026), zipper]),
    'chiara': dict(name='chiara', label='Chiara', real=1.50, skin=SKIN['e'], hair=hair_bob, hair_m=HAIR('chiara', '#6E4128'),
                   glasses=FRAME_GOLD, top=tee('#FFFFFF'), short_sleeve=True, pockets=mat('cargo_pocket', '#2E2E33', 0.85),
                   pants=mat('cargo_black', '#232327', 0.85), shoes=mat('sneaker_sage', '#A9BDB2', 0.6), soles=SOLE,
                   brow_m=HAIR('chiara_brow', '#4A2A18')),
    'francesco': dict(name='francesco', label='Francesco', real=1.88, skin=SKIN['d'], hair=hair_ear, hair_m=BLACK_HAIR, glasses=FRAME,
                glasses_shape='rect', top=lambda c: stripes_mat('stripes_francesco', '#F2F2F0', '#25305C', 16, 'Z', 0.45),
                pants=mat('black_jeans', '#1E2230', 0.8), shoes=mat('boots', '#141414', 0.4), soles=mat('boot_sole', '#2A2A2A', 0.6),
                extras=[piercings, francesco_bag_worn, collar('#25305C', 0.07, 0.018)]),
    'vladimiro': dict(name='vladimiro', label='Vladimiro', real=1.75, skin=SKIN['b'], hair=hair_curly(13, 0.38, 1.06, 0.10, 33, cap=1.15), hair_m=HAIR('vlad', '#5A3620'),
                      beard=beard('stubble'), beard_c='#B98468', mouth_k=1.07, top=tee('#1C1C20'),
                      pants=mat('khaki', '#C9A56C', 0.8), shoes=mat('grey_shoe', '#8C929C', 0.6), soles=SOLE,
                      extras=[collar('#1C1C20', 0.07, 0.022), logo('#FFFFFF', 0.05, 0.04, 0.0)]),
    'elia': dict(name='elia', label='Elia', real=1.75, skin=SKIN['a'], hair=hair_wavy, hair_m=DARK_HAIR,
                 top=lambda c: mat('blazer', '#1A1A1F', 0.55), cuff=plaid_mat('check_red', '#5C1220', '#8E2433', '#1A0A10', 9),
                 pants=mat('jeans_elia', '#3E5C8E', 0.8), shoes=SNEAKER, soles=SOLE,
                 extras=[v_panel(plaid_mat('check_red', '#6A1424', '#A02A3C', '#1A0A10', 11), 0.26, 0.095), lapels('#2A2A31')]),
    'marco': dict(name='marco', label='Marco', real=1.75, skin=SKIN['d'], hair=hair_long(bandana=True), hair_m=HAIR('marco', '#5E3B22'),
                  glasses=FRAME_THIN, top=tee('#B8BABF'), short_sleeve=True, arm_m=mat('longsleeve', '#18181C', 0.8),
                  pants=mat('grey_cargo', '#6F7074', 0.85), pockets=mat('grey_pocket', '#5F6064', 0.85),
                  shoes=DARK_SHOE, soles=SOLE, extras=[print_disc('#3A3B42', 0.075), waist_bag, collar('#2A2A2E', 0.068, 0.014)]),
    'andrea': dict(name='andrea', label='Andrea', real=1.75, skin=SKIN['a'], hair=hair_long(wavy=True), hair_m=HAIR('andrea', '#A67A4C', 0.45),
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
FACES = {'lorenzo': {'es': 1.0, 'ex': 0.31, 'bt': 1.25, 'ba': 0.03, 'fw': 0.95, 'fz': 1.03, 'smile': 'grin', 'w': 1.15, 'nose': 1.45}, 'matteo': {'es': 0.95, 'ex': 0.32, 'bt': 1.1, 'ba': -0.01, 'brow_up': 1, 'fw': 0.98, 'smile': 'smirk', 'w': 1.1, 'nose': 1.15}, 'chiara': {'es': 1.14, 'ex': 0.34, 'bt': 0.7, 'ba': 0.04, 'fw': 0.97, 'smile': 'gentle', 'nose': 0.85}, 'francesco': {'es': 0.95, 'ex': 0.33, 'bt': 1.0, 'fw': 0.95, 'fz': 1.04, 'smile': 'closed', 'w': 0.9}, 'vladimiro': {'es': 0.92, 'ex': 0.35, 'bt': 1.2, 'ba': 0.05, 'fw': 1.05, 'smile': 'grin', 'w': 1.35, 'eh': 0.85}, 'elia': {'es': 0.86, 'ex': 0.32, 'bt': 1.1, 'ba': -0.045, 'fw': 0.96, 'fz': 1.03, 'smile': 'gentle', 'w': 1.1}, 'marco': {'es': 1.0, 'ex': 0.33, 'bt': 1.0, 'ba': 0.03, 'smile': 'grin', 'w': 1.2}, 'andrea': {'es': 1.05, 'ex': 0.34, 'bt': 1.1, 'ba': 0.03, 'fw': 1.04, 'smile': 'grin', 'w': 1.2}, 'taha': {'es': 0.9, 'ex': 0.33, 'bt': 1.35, 'ba': -0.05, 'fw': 1.02, 'smile': 'closed', 'w': 0.95}, 'desensi': {'es': 0.92, 'ex': 0.33, 'bt': 1.25, 'ba': 0.02, 'fz': 1.05, 'smile': 'closed', 'w': 1.35}, 'saverio': {'es': 1.0, 'ex': 0.33, 'bt': 1.1, 'ba': 0.04, 'smile': 'broad', 'w': 1.0}}
for _n, _f in FACES.items():
    ROSTER[_n]['face'] = _f
ORDER = ['lorenzo', 'matteo', 'chiara', 'francesco', 'vladimiro', 'elia', 'marco', 'andrea', 'taha', 'desensi', 'saverio']

# ================================================================= SCENES
SEATS = {   # seat: (x centre cm, row, person, monitor kind, red chair)
    1: (45, 'top', 'lorenzo', 'ultra', True), 2: (125, 'top', 'matteo', 'ultra', True), 3: (402, 'top', 'chiara', 'ultra', True),
    4: (485, 'top', 'francesco', 'ultra', False), 5: (560, 'top', 'vladimiro', 'ultra', False),
    6: (45, 'bot', 'elia', 'ultra', True), 7: (125, 'bot', 'marco', 'laptop', True), 8: (402, 'bot', 'andrea', 'ultra', True),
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
            monitor(f'mon_{seat}', empty(f'mon_at_{seat}', (0, 0.25 + 0.60, 0.75), math.pi, parent=root), 'ultra')
        elif kind == 'flat':
            monitor(f'mon_{seat}', empty(f'mon_at_{seat}', (0, 0.25 + 0.58, 0.75), math.pi, parent=root), 'flat')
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
    # sign facing the passage (+x)
    cyl('pj_signpost', (0, 0, 1.0), 0.012, 0.22, METAL, seg=6, parent=pj)
    rbox('pj_sign', (0.44, 0.44, 0.11), (0, 0, 1.27), mat('pj_signboard', '#6A2FA0', 0.5), r=0.012, parent=pj)
    for k in range(4):   # readable from every side
        a_ = k * math.pi / 2
        d_ = V((math.cos(a_), math.sin(a_), 0)) * 0.223
        text(f'pj_text{k}', 'plumjuice', (d_.x, d_.y, 1.27), 0.088, WALL_CAP, rot=(math.pi / 2, 0, a_ + math.pi / 2), parent=pj)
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
        ink = mat('label_ink', '#1F2A4D', 0.5)
        rbox(name + '_plate', (0.008, 0.30, 0.09), (-0.243, 0, 0.31), WALL_CAP, r=0.004, parent=g)
        text(name + '_label', name, (-0.249, 0, 0.31), 0.062, ink, rot=(math.pi / 2, 0, -math.pi / 2), parent=g)
        rbox(name + '_topplate', (0.44, 0.13, 0.006), (0, 0, 0.603), WALL_CAP, r=0.004, parent=g)
        text(name + '_toplabel', name, (0, 0, 0.607), 0.085, ink, rot=(0, 0, 0), parent=g)


def build_corners():
    # cardboard boxes, top-left corner (x 5-35, ry 5-35)
    bx = empty('boxes', L(20, 20), 0.08)
    rbox('box_low', (0.32, 0.30, 0.30), (0, 0, 0.15), CARD, r=0.012, parent=bx)
    rbox('box_low_tape', (0.33, 0.06, 0.305), (0, 0, 0.15), TAPE, r=0.008, seg=1, parent=bx)
    b2 = empty('box_top', (0.01, 0.0, 0.30), -0.18, parent=bx)
    rbox('box_top_body', (0.28, 0.26, 0.26), (0, 0, 0.13), CARD, r=0.012, parent=b2)
    rbox('box_flap1', (0.28, 0.12, 0.008), (0, 0.10, 0.30), CARD, r=0.003, seg=1, rot=('X', 0.9), parent=b2)
    rbox('box_flap2', (0.28, 0.12, 0.008), (0, -0.10, 0.29), CARD, r=0.003, seg=1, rot=('X', -0.7), parent=b2)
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


# ================================================================= build
if LINEUP:
    LINE = build_lineup(MODE == 'back')
    floor_m = mat('line_shadow', '#5C5470', 1.0, alpha=0.25)
    for who, x in LINE:
        blob('shadow_' + who, (x, 0.02, 0.001), (0.26, 0.20, 0.002), floor_m, seg=16, rings=3)
else:
    build_room()
    build_desks_and_people()
    build_objects_column()
    build_drawers_column()
    build_corners()
    build_standing()
bpy.context.view_layer.update()

# ================================================================= camera
cam_d = bpy.data.cameras.new('cam')
cam_d.type = 'ORTHO'
cam = bpy.data.objects.new('cam', cam_d)
COL.objects.link(cam)
scene.camera = cam
r = scene.render
r.resolution_percentage = 100
if MODE == 'phone':
    r.resolution_x, r.resolution_y = 780, 1688
elif LINEUP:
    r.resolution_x, r.resolution_y = 2600, 640
else:
    r.resolution_x, r.resolution_y = 1280, 800
aspect = r.resolution_x / r.resolution_y

if LINEUP:
    el = math.radians(8)
    az = 0.0
else:
    el = math.radians(35)
    az = math.radians(45 - 90 * VIEW)
    if MODE == 'phone':
        az = math.radians(68)
        el = math.radians(40)
hdir = V((math.sin(az), -math.cos(az), 0))
fwd = -V((hdir.x * math.cos(el), hdir.y * math.cos(el), math.sin(el)))
if LINEUP:
    target = V((0, 0, 0.7))
elif MODE == 'zoomL':
    target = V((1.15, -1.9, 0.6))
elif MODE == 'zoomR':
    target = V((4.6, -1.9, 0.6))
else:
    target = V((RW / 2, -RD / 2, 0.6))
cam.rotation_euler = fwd.to_track_quat('-Z', 'Y').to_euler()
cam.location = target - fwd * 20
cam_d.clip_end = 60
bpy.context.view_layer.update()
right = cam.matrix_world.to_3x3() @ V((1, 0, 0))
up = cam.matrix_world.to_3x3() @ V((0, 1, 0))


def fit(pts, margin=1.04, horizontal=False):
    pr = [((p - target).dot(right), (p - target).dot(up)) for p in pts]
    xs_, ys_ = [a for a, _ in pr], [b for _, b in pr]
    wx, wy = max(xs_) - min(xs_), max(ys_) - min(ys_)
    cx, cy = (max(xs_) + min(xs_)) / 2, (max(ys_) + min(ys_)) / 2
    cam.location += right * cx + up * cy
    if horizontal:
        cam_d.sensor_fit = 'HORIZONTAL'
        cam_d.ortho_scale = wx * margin
    else:
        cam_d.sensor_fit = 'AUTO'
        # ortho_scale spans the larger render side
        if aspect >= 1:
            cam_d.ortho_scale = max(wx, wy * aspect) * margin
        else:
            cam_d.ortho_scale = max(wx / aspect, wy) * margin


if LINEUP:
    pts = []
    for n_, root_, h_, rh_ in PEOPLE:
        pts += [h_ + V((0, 0, rh_ * 1.5)), V((h_.x, 0, -0.05)), h_ + V((0.45, 0, 0)), h_ - V((0.45, 0, 0))]
    fit(pts, 1.02)
elif MODE in ('zoomL', 'zoomR'):
    x0, x1 = (-0.05, 2.35) if MODE == 'zoomL' else (3.15, 6.08)
    pts = [V((x, y, z)) for x in (x0, x1) for y in (0.0, -RD) for z in (0.0, 1.75)]
    fit(pts, 0.98)
else:
    base_pts = [V((x, y, -0.18)) for x in (-T, RW + T) for y in (T, -RD - T)] + [V((3.0, -RD - 0.85, -0.18))]
    wall_pts = []
    for w, pts_ in (('red', [V((-T, T, WALL_H)), V((-T, -RD - T, WALL_H))]), ('window', [V((-T, T, WALL_H)), V((RW + T, T, WALL_H))]),
                    ('right', [V((RW + T, T, WALL_H)), V((RW + T, -RD - T, WALL_H))]), ('door', [V((-T, -RD - T, WALL_H)), V((RW + T, -RD - T, WALL_H))])):
        if FULL(w):
            wall_pts += pts_
    head_pts = [h_ + V((0, 0, rh_ * 1.4)) for _, _, h_, rh_ in PEOPLE]
    fit(base_pts + wall_pts + head_pts, 0.90 if MODE == 'phone' else 1.03, horizontal=(MODE == 'phone'))

# ================================================================= lights
sun_d = bpy.data.lights.new('sun', 'SUN')
sun_d.energy = 5.0
sun_d.color = lin('#FFF1DC')
sun_d.angle = math.radians(4)
sun = bpy.data.objects.new('sun', sun_d)
COL.objects.link(sun)
left = -right
hd = V((hdir.x, hdir.y, 0)).normalized()
ldir = (hd * 0.75 + left * 0.55 + V((0, 0, 1.25))).normalized()
if LINEUP:
    ldir = (V((0, -1, 0)) * 0.8 + V((-0.6, 0, 0)) + V((0, 0, 1.0))).normalized()
sun.rotation_euler = (-ldir).to_track_quat('-Z', 'Y').to_euler()
fill_d = bpy.data.lights.new('fill', 'SUN')
fill_d.energy = 0.9
fill_d.color = lin('#CFE0FF')
fill_d.angle = math.radians(30)
fill_d.use_shadow = False
fill = bpy.data.objects.new('fill', fill_d)
COL.objects.link(fill)
fdir = (hd * 0.6 - left * 0.8 + V((0, 0, 0.6))).normalized()
fill.rotation_euler = (-fdir).to_track_quat('-Z', 'Y').to_euler()

world = bpy.data.worlds.new('w')
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (*lin('#F4EEFF'), 1)
bg.inputs['Strength'].default_value = 0.85

# ================================================================= see-through monitors
deps = bpy.context.evaluated_depsgraph_get()
glassed = set()
if not LINEUP:
    for name, root, head, rh in PEOPLE:
        for dx, dy in ((0, 0), (0, -0.4), (0, -0.75), (0.55, -0.3), (-0.55, -0.3), (0, 0.6), (0.6, 0.3), (-0.6, 0.3)):
            o = head + right * dx * rh + up * dy * rh - fwd * rh * 1.1
            for _ in range(16):
                ok, loc, nrm, idx, ob, _m = scene.ray_cast(deps, o, -fwd)
                if not ok:
                    break
                src = ob.original if hasattr(ob, 'original') else ob
                if src.get('mon'):
                    glassed.add(src['mon'])
                    break
                o = loc - fwd * 0.002
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob.get('mon') in glassed:
            is_screen = 'screen' in ob.name or 'disp' in ob.name
            ob.data.materials.clear()
            ob.data.materials.append(GLASS_SCREEN if is_screen else GLASS)
print('GLASS MONITORS:', sorted(glassed))

# ================================================================= render settings
r.engine = 'BLENDER_EEVEE'
r.film_transparent = True
r.image_settings.file_format = 'PNG'
r.image_settings.color_mode = 'RGBA'
e = scene.eevee
e.taa_render_samples = SAMPLES
e.use_shadows = True
e.shadow_ray_count = 2
e.shadow_step_count = 8
e.use_fast_gi = True
e.fast_gi_method = 'GLOBAL_ILLUMINATION'
e.fast_gi_distance = 0.5
e.use_raytracing = False
VT = os.environ.get('VT', 'agx')
if VT == 'std':
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0.0
else:
    scene.view_settings.view_transform = 'AgX'
    for look in ('AgX - Punchy', 'Punchy', 'AgX - Medium High Contrast'):
        try:
            scene.view_settings.look = look
            break
        except TypeError:
            pass
    scene.view_settings.exposure = 0.35

# ================================================================= triangle count
tris = 0
groups = {}
DBG = {}
deps = bpy.context.evaluated_depsgraph_get()
for ob in scene.objects:
    if ob.type in ('MESH', 'CURVE', 'FONT') and ob.name != 'drop_shadow':
        ev = ob.evaluated_get(deps)
        me = ev.to_mesh()
        if me is None:
            continue
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        tris += nt
        ev.to_mesh_clear()
        topo = ob
        while topo.parent:
            topo = topo.parent
        key = topo.name
        pname = ob.name.split('_')[0]
        if pname in ROSTER:
            key = 'person:' + pname
        groups[key] = groups.get(key, 0) + nt
        if pname == 'matteo':
            DBG[ob.name] = nt
print('TRIANGLES:', tris)
print('MATTEO PARTS', sorted([(k, v) for k, v in DBG.items()], key=lambda kv: -kv[1])[:15])
ppl = sum(v for k, v in groups.items() if k.startswith('person:'))
print('PEOPLE TRIANGLES:', ppl)
print(sorted(groups.items(), key=lambda kv: -kv[1])[:30])

# screen positions of the people (for labels and crops)
from bpy_extras.object_utils import world_to_camera_view
meta = {'mode': MODE, 'w': r.resolution_x, 'h': r.resolution_y, 'people': {}}
for n_, root_, h_, rh_ in PEOPLE:
    H_ = HEADS[n_][3]
    foot = root_.matrix_world @ V((0, 0, 0))
    top_ = h_ + V((0, 0, rh_ * 1.25))
    pts2 = []
    for p in (foot, top_, h_ + right * rh_ * 1.9, h_ - right * rh_ * 1.9):
        q = world_to_camera_view(scene, cam, p)
        pts2.append((q.x * r.resolution_x, (1 - q.y) * r.resolution_y))
    meta['people'][n_] = {'label': ROSTER[n_]['label'], 'pts': pts2,
                          'head': [(world_to_camera_view(scene, cam, h_).x) * r.resolution_x,
                                   (1 - world_to_camera_view(scene, cam, h_).y) * r.resolution_y]}
meta['tris'] = tris
meta['people_tris'] = ppl
with open(OUT + '.json', 'w') as fh:
    json.dump(meta, fh)

t0 = time.time()
r.filepath = OUT
bpy.ops.render.render(write_still=True)
print('RENDER SECONDS: %.1f' % (time.time() - t0))
print('WROTE', OUT)
