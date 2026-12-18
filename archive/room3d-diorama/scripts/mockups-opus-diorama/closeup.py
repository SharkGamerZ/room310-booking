"""Room 310 corner close-up as a chibi diorama (Blender Eevee stills).

Run (from the repo root):
  nice -n 19 blender -b --threads 2 -P scripts/mockups-opus/diorama/closeup.py -- VIEW SAMPLES OUT.png

VIEW is 0 (azimuth 45, door side, red wall on the left) or 2 (azimuth 225).

Mapping from src/lib/layout.ts: Blender X = x / 100, Blender Y = -(y - 42) / 100
(map y has a 42 cm caption margin; floor y 0 is the window wall). So the window
wall is the X axis at Y = 0, the dark red wall is the Y axis at X = 0 and the
door is towards -Y. Every model is built in a local frame (forward +Y, up +Z)
and parented to an empty that places and turns it.
"""
import bpy, bmesh, math, sys, time, random
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
VIEW = int(argv[0]) if argv else 0
SAMPLES = int(argv[1]) if len(argv) > 1 else 8
OUT = argv[2] if len(argv) > 2 else '/tmp/closeup.png'
random.seed(310)

# ---------------------------------------------------------------- scene reset
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob, do_unlink=True)
for m in list(bpy.data.meshes):
    bpy.data.meshes.remove(m)
scene = bpy.context.scene
COL = scene.collection
V = Vector


def L(x, y_map):
    """layout.ts map coordinates (cm) to Blender metres."""
    return V((x / 100.0, -(y_map - 42) / 100.0, 0))


# ---------------------------------------------------------------- materials
MATS = {}


def _bsdf(m):
    return m.node_tree.nodes.get('Principled BSDF')


def mat(name, color, rough=0.6, metal=0.0, emit=0.0, alpha=1.0, coat=0.0):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = _bsdf(m)
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*color, 1)
        b.inputs['Emission Strength'].default_value = emit
    if coat:
        b.inputs['Coat Weight'].default_value = coat
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    m.diffuse_color = (*color, 1)
    MATS[name] = m
    return m


def _coords(nt, kind='Object'):
    tc = nt.nodes.new('ShaderNodeTexCoord')
    return tc.outputs[kind]


def mix_rgb(nt, fac, a, b):
    mx = nt.nodes.new('ShaderNodeMix')
    mx.data_type = 'RGBA'
    nt.links.new(fac, mx.inputs[0])
    for i, c in ((6, a), (7, b)):
        if isinstance(c, tuple):
            mx.inputs[i].default_value = (*c, 1)
        else:
            nt.links.new(c, mx.inputs[i])
    return mx.outputs[2]


def stripes_mat(name, c1, c2, scale, axis='Z', rough=0.7, check=False, warp=0.0):
    """Bands along one local axis (stripes) or two (check)."""
    if name in MATS:
        return MATS[name]
    m = mat(name, c1, rough)
    nt = m.node_tree
    co = _coords(nt)

    def band(ax):
        w = nt.nodes.new('ShaderNodeTexWave')
        w.wave_type = 'BANDS'
        w.bands_direction = ax
        w.inputs['Scale'].default_value = scale
        w.inputs['Distortion'].default_value = warp
        nt.links.new(co, w.inputs['Vector'])
        r = nt.nodes.new('ShaderNodeMath')
        r.operation = 'GREATER_THAN'
        r.inputs[1].default_value = 0.55
        nt.links.new(w.outputs['Fac'], r.inputs[0])
        return r.outputs[0]

    f = band(axis)
    if check:
        g = band('X')
        mx = nt.nodes.new('ShaderNodeMath')
        mx.operation = 'MAXIMUM'
        nt.links.new(f, mx.inputs[0])
        nt.links.new(g, mx.inputs[1])
        both = nt.nodes.new('ShaderNodeMath')
        both.operation = 'MULTIPLY'
        nt.links.new(f, both.inputs[0])
        nt.links.new(g, both.inputs[1])
        c_mid = tuple(0.5 * (a + b) for a, b in zip(c1, c2))
        col = mix_rgb(nt, mx.outputs[0], c1, c_mid)
        col = mix_rgb(nt, both.outputs[0], col, c2)
    else:
        col = mix_rgb(nt, f, c1, c2)
    nt.links.new(col, _bsdf(m).inputs['Base Color'])
    return m


def jacket_mat(name, z_split):
    """Matteo: grey-teal below z_split (local), white with dark graphic specks above."""
    m = mat(name, (0.40, 0.52, 0.52), 0.65)
    nt = m.node_tree
    co = _coords(nt)
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(co, sep.inputs[0])
    gt = nt.nodes.new('ShaderNodeMath')
    gt.operation = 'GREATER_THAN'
    gt.inputs[1].default_value = z_split
    nt.links.new(sep.outputs['Z'], gt.inputs[0])
    vor = nt.nodes.new('ShaderNodeTexVoronoi')
    vor.feature = 'DISTANCE_TO_EDGE'
    vor.inputs['Scale'].default_value = 26
    nt.links.new(co, vor.inputs['Vector'])
    lt = nt.nodes.new('ShaderNodeMath')
    lt.operation = 'LESS_THAN'
    lt.inputs[1].default_value = 0.05
    nt.links.new(vor.outputs['Distance'], lt.inputs[0])
    white = mix_rgb(nt, lt.outputs[0], (0.90, 0.90, 0.88), (0.16, 0.19, 0.24))
    col = mix_rgb(nt, gt.outputs[0], (0.40, 0.52, 0.52), white)
    nt.links.new(col, _bsdf(m).inputs['Base Color'])
    return m


def tiles_mat(name, c1, c2, grout, scale):
    m = mat(name, c1, 0.55)
    nt = m.node_tree
    br = nt.nodes.new('ShaderNodeTexBrick')
    br.offset = 0.0
    br.inputs['Color1'].default_value = (*c1, 1)
    br.inputs['Color2'].default_value = (*c2, 1)
    br.inputs['Mortar'].default_value = (*grout, 1)
    br.inputs['Scale'].default_value = scale
    br.inputs['Mortar Size'].default_value = 0.012
    br.inputs['Brick Width'].default_value = 1.0
    br.inputs['Row Height'].default_value = 1.0
    nt.links.new(_coords(nt), br.inputs['Vector'])
    nt.links.new(br.outputs['Color'], _bsdf(m).inputs['Base Color'])
    return m


def screen_mat(name, accent):
    m = mat(name, (0.05, 0.07, 0.12), 0.25)
    nt = m.node_tree
    br = nt.nodes.new('ShaderNodeTexBrick')
    br.inputs['Color1'].default_value = (0, 0, 0, 1)
    br.inputs['Color2'].default_value = (1, 1, 1, 1)
    br.inputs['Mortar'].default_value = (0, 0, 0, 1)
    br.inputs['Scale'].default_value = 1
    br.inputs['Mortar Size'].default_value = 0.022
    br.inputs['Brick Width'].default_value = 0.11
    br.inputs['Row Height'].default_value = 0.075
    br.offset = 0.37
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    nt.links.new(_coords(nt, 'Generated'), sep.inputs[0])
    cmb = nt.nodes.new('ShaderNodeCombineXYZ')
    nt.links.new(sep.outputs['X'], cmb.inputs['X'])
    nt.links.new(sep.outputs['Z'], cmb.inputs['Y'])
    nt.links.new(cmb.outputs[0], br.inputs['Vector'])
    b = _bsdf(m)
    gt = nt.nodes.new('ShaderNodeMath')
    gt.operation = 'GREATER_THAN'
    gt.inputs[1].default_value = 0.62
    nt.links.new(br.outputs['Color'], gt.inputs[0])
    lo = mix_rgb(nt, gt.outputs[0], (0.05, 0.07, 0.13), accent)
    nt.links.new(lo, b.inputs['Base Color'])
    nt.links.new(lo, b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = 0.9
    return m


# palette: warm whites, muted coral chairs, no pure black
WHITE_DESK = mat('desk_top', (0.86, 0.84, 0.80), 0.45, coat=0.3)
METAL = mat('metal', (0.62, 0.64, 0.66), 0.35, 0.6)
DARKMETAL = mat('dark_metal', (0.12, 0.13, 0.15), 0.4, 0.3)
CHAIR = mat('chair', (0.78, 0.34, 0.27), 0.7)
CHAIR_DARK = mat('chair_dark', (0.16, 0.16, 0.18), 0.55)
PLASTIC = mat('plastic_dark', (0.10, 0.11, 0.13), 0.4)
PLASTIC_W = mat('plastic_white', (0.88, 0.88, 0.86), 0.4)
RED_WALL = mat('red_wall', (0.36, 0.08, 0.10), 0.85)
WALL = mat('wall', (0.86, 0.84, 0.80), 0.9)
WALL_CAP = mat('wall_cap', (0.95, 0.93, 0.90), 0.8)
RED_CAP = mat('red_cap', (0.55, 0.20, 0.20), 0.8)
PANEL = mat('panel', (0.80, 0.80, 0.80), 0.6)
SLAB = mat('slab', (0.36, 0.27, 0.21), 0.7)
FLOOR = tiles_mat('floor', (0.76, 0.67, 0.52), (0.72, 0.63, 0.49), (0.62, 0.58, 0.52), 2.2)
CARD = mat('cardboard', (0.62, 0.42, 0.24), 0.85)
TAPE = mat('tape', (0.74, 0.60, 0.40), 0.4)
PAPER = mat('paper', (0.95, 0.95, 0.93), 0.9)
BOARD = mat('board', (0.96, 0.96, 0.95), 0.15)
MUG1 = mat('mug1', (0.30, 0.48, 0.62), 0.35, coat=0.6)
MUG2 = mat('mug2', (0.92, 0.80, 0.45), 0.35, coat=0.6)
COFFEE = mat('coffee', (0.20, 0.10, 0.05), 0.1)
LEAF = mat('leaf', (0.25, 0.48, 0.30), 0.6)
POT = mat('pot', (0.74, 0.42, 0.30), 0.7)
INK_B = mat('ink_blue', (0.15, 0.30, 0.70), 0.5)
INK_R = mat('ink_red', (0.75, 0.18, 0.15), 0.5)
INK_G = mat('ink_green', (0.15, 0.50, 0.30), 0.5)
EYE = mat('eye', (0.06, 0.05, 0.06), 0.2)
SHINE = mat('shine', (1, 1, 1), 0.2, emit=1.0)
MOUTH = mat('mouth', (0.50, 0.18, 0.17), 0.6)
SILVER = mat('silver', (0.85, 0.85, 0.88), 0.2, 0.9)
GLASS = mat('glass', (0.70, 0.80, 0.88), 0.05, alpha=0.22)
CABLE = mat('cable', (0.12, 0.12, 0.14), 0.5)

# ---------------------------------------------------------------- mesh helpers
SMOOTH_ANGLE = math.radians(48)


def make(name, bm, m, parent=None, smooth=True, mats=None, organic=False):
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


def blob(name, loc, scale, m, seg=10, rings=6, parent=None, ico=False):
    bm = bmesh.new()
    if ico:
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1)
    else:
        bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1)
    s = scale if hasattr(scale, '__len__') else (scale, scale, scale)
    bmesh.ops.scale(bm, vec=V(s), verts=bm.verts)
    bmesh.ops.translate(bm, vec=V(loc), verts=bm.verts)
    return make(name, bm, m, parent, organic=True)


def capsule(name, p0, p1, r0, r1, m, seg=8, rings=6, parent=None, sx=1.0, sy=1.0):
    """Capsule from p0 to p1 with radii r0, r1; round ends so joints stay smooth."""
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


def cyl(name, loc, r, h, m, seg=10, r2=None, parent=None, caps=True, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=seg, radius1=r,
                          radius2=r if r2 is None else r2, depth=h)
    bmesh.ops.translate(bm, vec=V((0, 0, h / 2)), verts=bm.verts)
    if rot:
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(rot[1], 3, rot[0]))
    bmesh.ops.translate(bm, vec=V(loc), verts=bm.verts)
    return make(name, bm, m, parent)


def torus(name, loc, R, r, m, seg=14, sides=5, axis='Y', parent=None, sz=1.0):
    bm = bmesh.new()
    rows = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        row = []
        for j in range(sides):
            b = 2 * math.pi * j / sides
            rr = R + r * math.cos(b)
            co = V((rr * math.cos(a), rr * math.sin(a) * sz, r * math.sin(b)))
            row.append(bm.verts.new(co))
        rows.append(row)
    for i in range(seg):
        for j in range(sides):
            a, b = rows[i][j], rows[i][(j + 1) % sides]
            c, d = rows[(i + 1) % seg][(j + 1) % sides], rows[(i + 1) % seg][j]
            bm.faces.new((a, b, c, d))
    if axis == 'Y':  # ring faces +Y (lies in XZ)
        bmesh.ops.rotate(bm, verts=bm.verts, matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    bmesh.ops.translate(bm, vec=V(loc), verts=bm.verts)
    return make(name, bm, m, parent)


def shell(name, c, r, keep, m, deform=None, seg=18, rings=12, thick=0.012, parent=None):
    """Hair or beard: a sphere around the head, cut by keep(u) on unit coords."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=rings, radius=1)
    kill = [v for v in bm.verts if not keep(v.co.copy())]
    bmesh.ops.delete(bm, geom=kill, context='VERTS')
    for v in bm.verts:
        u = v.co.copy()
        if deform:
            u = deform(u)
        v.co = V(c) + u * r
    # thickness so cut edges read as a clean rounded lip
    ret = bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=thick)
    return make(name, bm, m, parent)


def curve(name, pts, r, m, parent=None):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = 1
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


# ---------------------------------------------------------------- room shell
FLOOR_X, FLOOR_Y = 2.18, 3.85   # visible floor: x 0..2.18 m, floor y 0..3.85 m
WALL_H = 2.08 if VIEW == 0 else 0.22
T = 0.10

rbox('slab', (FLOOR_X + T + 0.04, FLOOR_Y + T + 0.04, 0.14),
     (FLOOR_X / 2 - T / 2 + 0.0, -FLOOR_Y / 2 + T / 2, -0.09), SLAB, r=0.012)
rbox('floor', (FLOOR_X, FLOOR_Y, 0.02), (FLOOR_X / 2, -FLOOR_Y / 2, -0.01), FLOOR, r=0.002, seg=1)
# soft drop shadow under the slab
sh = mat('drop', (0.20, 0.20, 0.24), 1.0, alpha=0.35)
rbox('drop_shadow', (FLOOR_X + 0.5, FLOOR_Y + 0.5, 0.002), (FLOOR_X / 2 - 0.05, -FLOOR_Y / 2 - 0.05, -0.17), sh, r=0.2, seg=4)

rbox('wall_red', (T, FLOOR_Y + T, WALL_H), (-T / 2, -FLOOR_Y / 2 + T / 2, WALL_H / 2), RED_WALL, r=0.004, seg=1)
rbox('wall_red_cap', (T + 0.004, FLOOR_Y + T + 0.004, 0.012), (-T / 2, -FLOOR_Y / 2 + T / 2, WALL_H), RED_CAP, r=0.003, seg=1)
rbox('wall_window', (FLOOR_X, T, WALL_H), (FLOOR_X / 2, T / 2, WALL_H / 2), WALL, r=0.004, seg=1)
rbox('wall_window_cap', (FLOOR_X + 0.004, T + 0.004, 0.012), (FLOOR_X / 2, T / 2, WALL_H), WALL_CAP, r=0.003, seg=1)
# skirting boards
rbox('skirt_red', (0.012, FLOOR_Y, 0.07), (0.006, -FLOOR_Y / 2, 0.035), PANEL, r=0.003, seg=1)
rbox('skirt_win', (FLOOR_X, 0.012, 0.07), (FLOOR_X / 2, -0.006, 0.035), PANEL, r=0.003, seg=1)
WB_ALPHA = None if VIEW == 0 else 0.35
if True:
    # protection panel 75-110 cm on the red side wall
    if VIEW == 0: rbox('panel_red', (0.014, FLOOR_Y - 0.05, 0.35), (0.007, -FLOOR_Y / 2 - 0.02, 0.925), PANEL, r=0.004, seg=1)
    # whiteboard x 20-177, z 95-195
    wb = empty('whiteboard', (0.985, 0, 0))
    rbox('wb_frame', (1.57, 0.03, 1.0), (0, -0.015, 1.45), METAL, r=0.01, parent=wb)
    rbox('wb_face', (1.53, 0.01, 0.96), (0, -0.031, 1.45), BOARD, r=0.002, seg=1, parent=wb)
    rbox('wb_tray', (1.2, 0.06, 0.02), (0, -0.05, 0.95), METAL, r=0.006, parent=wb)
    for i, mm in enumerate((INK_B, INK_R, INK_G)):
        capsule(f'marker{i}', (-0.40 + i * 0.09, -0.05, 0.97), (-0.30 + i * 0.09, -0.05, 0.97),
                0.009, 0.009, mm, seg=8, rings=4, parent=wb)
    # a small diagram: two boxes, an arrow, a bar chart
    def line(n, a, b, mm, r=0.005):
        capsule(n, (a[0], -0.037, a[1]), (b[0], -0.037, b[1]), r, r, mm, seg=6, rings=2, parent=wb)
    for k, (x0, z0, w, h, mm) in enumerate(((-0.62, 1.62, 0.30, 0.18, INK_B), (-0.12, 1.62, 0.30, 0.18, INK_B))):
        line(f'bx{k}a', (x0, z0), (x0 + w, z0), mm); line(f'bx{k}b', (x0, z0 + h), (x0 + w, z0 + h), mm)
        line(f'bx{k}c', (x0, z0), (x0, z0 + h), mm); line(f'bx{k}d', (x0 + w, z0), (x0 + w, z0 + h), mm)
    line('arrow', (-0.31, 1.71), (-0.14, 1.71), INK_R)
    line('arrow_h1', (-0.17, 1.74), (-0.14, 1.71), INK_R); line('arrow_h2', (-0.17, 1.68), (-0.14, 1.71), INK_R)
    for k, h in enumerate((0.10, 0.18, 0.13, 0.25)):
        line(f'bar{k}', (0.34 + k * 0.07, 1.10), (0.34 + k * 0.07, 1.10 + h), INK_G, r=0.016)
    line('axis', (0.30, 1.09), (0.62, 1.09), INK_B, r=0.004)
    line('squiggle1', (-0.62, 1.30), (-0.45, 1.36), INK_B, r=0.004)
    line('squiggle2', (-0.45, 1.36), (-0.30, 1.29), INK_B, r=0.004)
    line('squiggle3', (-0.30, 1.29), (-0.10, 1.38), INK_B, r=0.004)

if VIEW == 2:   # walls are cut away: the board stays as a ghost so the gesture reads
    ghost = mat('ghost_board', (0.85, 0.88, 0.92), 0.3, alpha=0.4)
    for ob in list(wb.children):
        bpy.data.objects.remove(ob, do_unlink=True)
    for k, (a0, a1) in enumerate((((-0.785, 0.95), (0.785, 0.95)), ((-0.785, 1.95), (0.785, 1.95)),
                                  ((-0.785, 0.95), (-0.785, 1.95)), ((0.785, 0.95), (0.785, 1.95)))):
        capsule(f'wb_ghost{k}', (a0[0], -0.02, a0[1]), (a1[0], -0.02, a1[1]), 0.008, 0.008, ghost, seg=6, rings=2, parent=wb)

# cardboard boxes, top-left corner (x 5-35, y 5-35, 60 high)
bx = empty('boxes', (0.20, -0.20, 0), 0.08)
rbox('box_low', (0.32, 0.30, 0.30), (0, 0, 0.15), CARD, r=0.012, parent=bx)
rbox('box_low_tape', (0.33, 0.06, 0.305), (0, 0, 0.15), TAPE, r=0.008, seg=1, parent=bx)
b2 = empty('box_top', (0.01, 0.0, 0.30), -0.18, parent=bx)
rbox('box_top_body', (0.28, 0.26, 0.26), (0, 0, 0.13), CARD, r=0.012, parent=b2)
rbox('box_flap1', (0.28, 0.12, 0.008), (0, 0.10, 0.30), CARD, r=0.003, seg=1, rot=('X', 0.9), parent=b2)
rbox('box_flap2', (0.28, 0.12, 0.008), (0, -0.10, 0.29), CARD, r=0.003, seg=1, rot=('X', -0.7), parent=b2)

# coat rack, bottom-left corner (x 4-24, y 348-368)
cr = empty('coat_rack', (0.14, -3.58, 0))
cyl('rack_pole', (0, 0, 0), 0.018, 1.75, DARKMETAL, seg=8, parent=cr)
for k in range(4):
    a = k * math.pi / 2 + 0.4
    capsule(f'rack_foot{k}', (0, 0, 0.06), (0.2 * math.cos(a), 0.2 * math.sin(a), 0.015), 0.014, 0.014, DARKMETAL, seg=6, rings=2, parent=cr)
    capsule(f'rack_hook{k}', (0, 0, 1.66), (0.11 * math.cos(a), 0.11 * math.sin(a), 1.74), 0.010, 0.012, DARKMETAL, seg=6, rings=2, parent=cr)
blob('rack_top', (0, 0, 1.76), 0.028, DARKMETAL, seg=8, rings=6, parent=cr)
coat = mat('coat', (0.30, 0.33, 0.22), 0.8)
capsule('coat_body', (0.06, -0.02, 1.62), (0.05, -0.04, 1.02), 0.09, 0.13, coat, seg=12, rings=6, parent=cr, sx=1.0, sy=0.6)
scarf = stripes_mat('scarf', (0.82, 0.62, 0.20), (0.70, 0.20, 0.20), 14)
capsule('scarf', (0.10, 0.08, 1.70), (0.12, 0.09, 1.25), 0.03, 0.03, scarf, seg=8, rings=4, parent=cr, sx=1.0, sy=0.4)

# ---------------------------------------------------------------- furniture
DESK_GAP = 0.04  # each desk pulled 4 cm away from the A/B line


def desk(name, x_map, y_map, dy):
    c = L(x_map + 80, y_map + 40) + V((0, dy, 0))
    d = empty(name, c)
    rbox(name + '_top', (1.60, 0.80, 0.03), (0, 0, 0.735), WHITE_DESK, r=0.012)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(f'{name}_leg{sx}{sy}', (sx * 0.74, sy * 0.33, 0), 0.022, 0.72, METAL, seg=8, parent=d)
        rbox(f'{name}_rail{sx}', (0.04, 0.66, 0.03), (sx * 0.74, 0, 0.70), METAL, r=0.006, parent=d)
    rbox(name + '_beam', (1.48, 0.03, 0.05), (0, 0, 0.69), METAL, r=0.006, parent=d)
    # the top was made in world space at origin; move it under the empty
    bpy.data.objects[name + '_top'].parent = d
    return d


desk('desk_A', 5, 152, +DESK_GAP)
desk('desk_B', 5, 232, -DESK_GAP)
DESK_A_FRONT = -(152 - 42) / 100 + DESK_GAP     # window-side edge, Blender Y
DESK_B_FRONT = -(312 - 42) / 100 - DESK_GAP     # door-side edge


def chair(name, parent):
    ch = empty(name, (0, 0, 0), parent=parent)
    cyl(name + '_hub', (0, 0, 0.07), 0.04, 0.05, CHAIR_DARK, seg=10, parent=ch)
    for k in range(5):
        a = k * 2 * math.pi / 5 + math.pi / 2
        e = V((0.27 * math.cos(a), 0.27 * math.sin(a), 0.055))
        capsule(f'{name}_leg{k}', (0, 0, 0.085), e, 0.02, 0.016, CHAIR_DARK, seg=6, rings=2, parent=ch, sy=0.7)
        cyl(f'{name}_wheel{k}', (e.x, e.y - 0.015, 0.028), 0.028, 0.03, PLASTIC, seg=6, rot=('Y', math.pi / 2), parent=ch)
    cyl(name + '_lift', (0, 0, 0.09), 0.022, 0.30, METAL, seg=8, parent=ch)
    rbox(name + '_seat', (0.46, 0.44, 0.07), (0, 0.02, 0.405), CHAIR, r=0.03, seg=2, parent=ch)
    rbox(name + '_seatpan', (0.36, 0.34, 0.03), (0, 0.0, 0.36), CHAIR_DARK, r=0.01, parent=ch)
    capsule(name + '_spine', (0, -0.16, 0.38), (0, -0.25, 0.60), 0.018, 0.018, CHAIR_DARK, seg=6, rings=2, parent=ch)
    rbox(name + '_back', (0.42, 0.06, 0.40), (0, -0.27, 0.80), CHAIR, r=0.028, seg=2, rot=('X', -0.12), parent=ch)
    return ch


def monitor(name, parent, curved=True, glass_id=None):
    mo = empty(name, (0, 0, 0), parent=parent)
    mo['mon'] = name
    w, h, t, R, N = (0.80, 0.34, 0.025, 1.1, 12) if curved else (0.54, 0.31, 0.02, 99.0, 1)
    bm = bmesh.new()
    front, back = [], []
    for i in range(N + 1):
        th = (i / N - 0.5) * w / R
        x, y = R * math.sin(th), R * (1 - math.cos(th))
        front.append((bm.verts.new((x, y, 0)), bm.verts.new((x, y, h))))
        back.append((bm.verts.new((x, y - t, 0)), bm.verts.new((x, y - t, h))))
    for i in range(N):
        f0, f1, b0, b1 = front[i], front[i + 1], back[i], back[i + 1]
        bm.faces.new((f0[0], f1[0], f1[1], f0[1]))          # front (bezel)
        bm.faces.new((b1[0], b0[0], b0[1], b1[1]))          # back
        bm.faces.new((f0[1], f1[1], b1[1], b0[1]))          # top
        bm.faces.new((b0[0], b1[0], f1[0], f0[0]))          # bottom
    bm.faces.new((back[0][0], front[0][0], front[0][1], back[0][1]))
    bm.faces.new((front[N][0], back[N][0], back[N][1], front[N][1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.translate(bm, vec=V((0, 0.0, 0.20)), verts=bm.verts)
    body = make(name + '_body', bm, PLASTIC, parent=mo)
    # screen: inset strip just in front of the bezel
    bm = bmesh.new()
    ws, hs, M = w - 0.025, h - 0.03, max(N, 1)
    rows = []
    for i in range(M + 1):
        th = (i / M - 0.5) * ws / R
        x, y = R * math.sin(th), R * (1 - math.cos(th)) + 0.002
        rows.append((bm.verts.new((x, y, 0.215)), bm.verts.new((x, y, 0.215 + hs))))
    for i in range(M):
        bm.faces.new((rows[i][0], rows[i + 1][0], rows[i + 1][1], rows[i][1]))
    accent = random.choice([(0.35, 0.75, 0.65), (0.95, 0.65, 0.30), (0.60, 0.55, 0.95)])
    scr = make(name + '_screen', bm, screen_mat('screen_' + name, accent), parent=mo, smooth=True)
    capsule(name + '_neck', (0, -0.05, 0.02), (0, -0.04, 0.30), 0.02, 0.02, DARKMETAL, seg=8, rings=2, parent=mo, sx=1.6)
    rbox(name + '_foot', (0.24, 0.17, 0.016), (0, -0.03, 0.008), DARKMETAL, r=0.008, parent=mo)
    for ob in (body, scr):
        ob['mon'] = name
    for ob in mo.children:
        ob['mon'] = name
    return mo


def keyboard(name, parent, loc, dark=False):
    kb = empty(name, loc, parent=parent)
    keys = mat('keys_d' if dark else 'keys_w', (0.16, 0.17, 0.19) if dark else (0.90, 0.90, 0.88), 0.5)
    rbox(name + '_base', (0.40, 0.13, 0.018), (0, 0, 0.009), keys, r=0.006, seg=1, parent=kb)
    rbox(name + '_keys', (0.36, 0.10, 0.01), (0, 0.003, 0.02), mat('keycaps', (0.70, 0.71, 0.72), 0.5) if not dark else PLASTIC, r=0.003, seg=1, parent=kb)
    blob(name + '_mouse', (0.29, 0.0, 0.012), (0.03, 0.05, 0.018), keys, seg=8, rings=5, parent=kb)
    return kb


def mug(name, parent, loc, m):
    mg = empty(name, loc, parent=parent)
    cyl(name + '_cup', (0, 0, 0), 0.04, 0.095, m, seg=12, parent=mg)
    cyl(name + '_coffee', (0, 0, 0.0951), 0.034, 0.001, COFFEE, seg=12, parent=mg)
    torus(name + '_handle', (0.045, 0, 0.05), 0.025, 0.008, m, seg=8, sides=4, axis='Y', parent=mg)
    return mg


def paper(name, parent, loc, ang):
    p = empty(name, loc, ang, parent=parent)
    rbox(name + '_a', (0.21, 0.297, 0.002), (0, 0, 0.001), PAPER, r=0, parent=p)
    rbox(name + '_b', (0.21, 0.297, 0.002), (0.02, 0.015, 0.003), PAPER, r=0, rot=('Z', 0.12), parent=p)
    for k in range(5):
        rbox(f'{name}_l{k}', (0.14 - (k % 2) * 0.04, 0.006, 0.001), (0.0, 0.09 - k * 0.025, 0.0045), mat('print', (0.45, 0.47, 0.52), 0.8), r=0, parent=p)
    return p


def plant(name, parent, loc):
    pl = empty(name, loc, parent=parent)
    cyl(name + '_pot', (0, 0, 0), 0.045, 0.08, POT, seg=10, r2=0.055, parent=pl)
    for k in range(6):
        a = k * 2 * math.pi / 6
        capsule(f'{name}_leaf{k}', (0, 0, 0.08), (0.05 * math.cos(a), 0.05 * math.sin(a), 0.16 + 0.03 * (k % 2)), 0.012, 0.022, LEAF, seg=6, rings=4, parent=pl, sx=1.0, sy=0.45)
    return pl


def laptop(name, parent, loc):
    lp = empty(name, loc, parent=parent)
    alu = mat('alu', (0.70, 0.72, 0.75), 0.3, 0.7)
    rbox(name + '_base', (0.32, 0.22, 0.015), (0, 0, 0.0075), alu, r=0.006, parent=lp)
    rbox(name + '_keys', (0.27, 0.10, 0.003), (0, 0.025, 0.016), PLASTIC, r=0, parent=lp)
    lid = empty(name + '_hinge', (0, -0.11, 0.015), 0, parent=lp)
    lid.rotation_euler = (-0.30, 0, 0)
    rbox(name + '_lid', (0.32, 0.008, 0.21), (0, 0, 0.105), alu, r=0.005, parent=lid)
    rbox(name + '_disp', (0.29, 0.002, 0.18), (0, 0.005, 0.108), screen_mat('screen_laptop', (0.40, 0.70, 0.95)), r=0, parent=lid)
    lid['mon'] = name
    for ob in lid.children:
        ob['mon'] = name
    return lp


# ---------------------------------------------------------------- people
SKIN = [(0.88, 0.68, 0.54), (0.90, 0.72, 0.60), (0.80, 0.58, 0.44), (0.86, 0.64, 0.50)]
PEOPLE = []   # (name, head centre world, head radius)


def person(spec, root, seated=True, hands=None):
    """Chibi body in the root's local frame (forward +Y). spec: see PEOPLE_SPEC."""
    n, H = spec['name'], spec['H']
    skin = mat('skin_' + n, spec['skin'], 0.55)
    top, sleeve_lo = spec['top'], spec.get('forearm', spec['top'])
    pants, shoe = spec['pants'], spec['shoes']
    hair = spec.get('hair_m')
    rh = 0.165 * H
    lr = 0.052 * H
    hip_z = 0.445 + lr if seated else 0.47 * H
    pel = V((0, 0, hip_z))
    # pelvis
    blob(n + '_pelvis', pel + V((0, -0.01, 0.01)), (0.11 * H, 0.085 * H, 0.07 * H), pants, parent=root)
    # legs
    for s in (-1, 1):
        hip = pel + V((s * 0.058 * H, 0.0, 0))
        if seated:
            knee = hip + V((s * 0.01, 0.19 * H, 0.01))
            ln = 0.21 * H
            drop = knee.z - 0.07
            fwd = math.sqrt(max(ln * ln - drop * drop, 0)) if drop < ln else 0.02
            ank = knee + V((0, fwd, -min(drop, ln)))
        else:
            knee = hip + V((s * 0.005, 0.01, -0.2 * H))
            ank = knee + V((0, -0.01, -0.21 * H))
        capsule(f'{n}_thigh{s}', hip, knee, lr, lr * 0.95, pants, parent=root)
        capsule(f'{n}_shin{s}', knee, ank, lr * 0.95, lr * 0.85, pants, parent=root)
        sole = ank + V((0, 0.035 * H, -0.025 * H))
        rbox(f'{n}_shoe{s}', (0.075 * H, 0.15 * H, 0.05 * H), sole, shoe, r=0.02 * H, seg=2, parent=root)
        if spec.get('soles'):
            rbox(f'{n}_sole{s}', (0.078 * H, 0.153 * H, 0.014 * H), sole - V((0, 0, 0.02 * H)), spec['soles'], r=0.006, seg=1, parent=root)
    # torso (leans forward when typing)
    lean = math.radians(10 if seated else 0)
    tl = 0.20 * H
    neck = pel + V((0, math.sin(lean) * tl, math.cos(lean) * tl))
    capsule(n + '_torso', pel + V((0, 0, 0.02 * H)), neck, 0.105 * H, 0.10 * H, top, seg=14, rings=8, parent=root, sx=1.12, sy=0.85)
    if spec.get('collar'):
        torus(n + '_collar', neck + V((0, 0, 0.055 * H)), 0.06 * H, 0.016 * H, spec['collar'], seg=12, sides=5, axis='Z', parent=root)
    head = neck + V((0, 0.01 * H, rh * 0.95))
    blob(n + '_head', head, rh, skin, seg=18, rings=12, parent=root)
    blob(n + '_neck', neck + V((0, 0, 0.04 * H)), (0.045 * H, 0.045 * H, 0.04 * H), skin, seg=8, rings=4, parent=root)
    # arms
    ua, fa = 0.15 * H, 0.15 * H
    for s in (-1, 1):
        sh = neck + V((s * 0.115 * H, -0.005, -0.035 * H))
        if hands and s in hands:
            tgt = V(hands[s])
        else:
            tgt = sh + V((s * 0.04, 0.05, -0.27 * H))
        el, wr = ik(sh, tgt, ua, fa, V((s * 0.8, -0.4, -1.0)))
        ar = 0.042 * H
        if spec.get('short_sleeve'):
            capsule(f'{n}_sleeve{s}', sh, sh.lerp(el, 0.55), ar * 1.15, ar * 1.12, top, parent=root, seg=10, rings=6)
            capsule(f'{n}_uarm{s}', sh, el, ar * 0.9, ar * 0.85, skin, parent=root, seg=10, rings=6)
            capsule(f'{n}_farm{s}', el, wr, ar * 0.85, ar * 0.75, skin, parent=root, seg=10, rings=6)
        else:
            capsule(f'{n}_uarm{s}', sh, el, ar, ar * 0.95, spec.get('upper', top), parent=root, seg=10, rings=6)
            capsule(f'{n}_farm{s}', el, wr, ar * 0.95, ar * 0.9, sleeve_lo, parent=root, seg=10, rings=6)
        blob(f'{n}_hand{s}', wr + (wr - el).normalized() * 0.02 * H, (0.042 * H, 0.05 * H, 0.03 * H), skin, seg=8, rings=5, parent=root)
    # face
    def on(d, k=1.0):
        return head + V(d).normalized() * rh * k
    for s in (-1, 1):
        blob(f'{n}_eye{s}', on((s * 0.36, 0.92, -0.16), 0.97), (0.11 * rh, 0.05 * rh, 0.15 * rh), EYE, seg=8, rings=5, parent=root)
        blob(f'{n}_shine{s}', on((s * 0.36 + 0.05, 0.92, -0.07), 1.01), 0.035 * rh, SHINE, seg=6, rings=4, parent=root)
        blob(f'{n}_ear{s}', head + V((s * rh * 0.96, -0.02 * rh, -0.08 * rh)), (0.10 * rh, 0.16 * rh, 0.20 * rh), skin, seg=6, rings=4, parent=root)
        if spec.get('brows', True):
            b0, b1 = on((s * 0.18, 0.9, 0.17), 1.0), on((s * 0.48, 0.8, 0.17), 0.99)
            capsule(f'{n}_brow{s}', b0, b1, 0.022 * rh, 0.02 * rh, spec.get('brow_m', hair or EYE), seg=6, rings=2, parent=root)
        blob(f'{n}_blush{s}', on((s * 0.55, 0.78, -0.33), 0.985), (0.11 * rh, 0.04 * rh, 0.06 * rh), mat('blush', (0.92, 0.55, 0.52), 0.6), seg=8, rings=4, parent=root)
    blob(n + '_nose', on((0, 1, -0.22), 0.99), (0.06 * rh, 0.05 * rh, 0.05 * rh), skin, seg=8, rings=4, parent=root)
    blob(n + '_mouth', on((0, 0.94, -0.42), 0.985), (0.11 * rh, 0.025 * rh, 0.022 * rh), MOUTH, seg=8, rings=4, parent=root)
    if spec.get('glasses'):
        gm = spec['glasses']
        for s in (-1, 1):
            torus(f'{n}_lens{s}', on((s * 0.36, 0.92, -0.16), 1.07), 0.19 * rh, 0.022 * rh, gm, seg=10, sides=4, axis='Y', parent=root)
            capsule(f'{n}_temple{s}', on((s * 0.62, 0.70, -0.06), 1.08), head + V((s * rh * 1.02, -0.25 * rh, 0.0)), 0.018 * rh, 0.018 * rh, gm, seg=6, rings=2, parent=root)
        capsule(n + '_bridge', on((-0.15, 0.98, -0.06), 1.07), on((0.15, 0.98, -0.06), 1.07), 0.02 * rh, 0.02 * rh, gm, seg=6, rings=2, parent=root)
    spec['hair'](spec, head, rh, root)
    if spec.get('beard'):
        spec['beard'](spec, head, rh, root)
    if spec.get('extra'):
        spec['extra'](spec, head, rh, root)
    bpy.context.view_layer.update()
    PEOPLE.append((n, root, root.matrix_world @ head, rh))


# hair styles (unit sphere coords u: x right, y forward, z up)
def hair_curls(spec, c, r, root):
    m = spec['hair_m']
    shell(spec['name'] + '_cap', c, r * 1.02,
          lambda u: u.z > -0.15 - 0.35 * max(-u.y, 0) and not (u.y > 0.35 and u.z < 0.55), m, seg=16, rings=10, parent=root)
    pts, N = [], 46
    for i in range(N):
        z = 1 - 2 * (i + 0.5) / N
        rr = math.sqrt(1 - z * z)
        a = i * math.pi * (3 - math.sqrt(5))
        u = V((rr * math.cos(a), rr * math.sin(a), z))
        if u.z > 0.15 - 0.45 * max(-u.y, 0) and not (u.y > 0.55 and u.z < 0.62):
            pts.append(u)
    for k, u in enumerate(pts):
        s = random.uniform(0.24, 0.31)
        blob(f"{spec['name']}_curl{k}", c + u * r * 1.07, s * r, m, seg=7, rings=5, parent=root)


def hair_bob(spec, c, r, root):
    """Shoulder-length, side parting, soft fringe (Chiara)."""
    def keep(u):
        face = u.y > 0.2 and u.z < 0.38 + 0.12 * u.x and u.z > -0.95
        return not face and u.z > -0.75
    def deform(u):
        if u.z < 0.1:
            k = (0.1 - u.z)
            u = V((u.x * (1 + 0.22 * k), u.y * (1 + 0.1 * k) - 0.18 * k, 0.1 - k * 1.75))
        return u
    shell(spec['name'] + '_hair', c, r * 1.07, keep, spec['hair_m'], deform, seg=16, rings=12, thick=0.014, parent=root)


def hair_straight(spec, c, r, root):
    """Ear-length straight hair with a full straight fringe (Francesco)."""
    def keep(u):
        face = u.y > 0.15 and u.z < 0.30
        return not face and u.z > -0.45
    def deform(u):
        if u.z < 0.2:
            k = 0.2 - u.z
            u = V((u.x * (1 + 0.12 * k), u.y - 0.05 * k, 0.2 - k * 1.25))
        return u
    shell(spec['name'] + '_hair', c, r * 1.08, keep, spec['hair_m'], deform, seg=16, rings=12, thick=0.014, parent=root)


def hair_short(spec, c, r, root):
    """Short crop (Taha)."""
    keep = lambda u: u.z > 0.12 - 0.42 * max(-u.y, 0) + 0.25 * max(u.y, 0) * (1 - abs(u.x))
    shell(spec['name'] + '_hair', c, r * 1.035, keep, spec['hair_m'], seg=16, rings=12, thick=0.012, parent=root)


def hair_bald(spec, c, r, root):
    # a faint fringe of short hair at the back and sides
    return


def beard(full):
    def make_beard(spec, c, r, root):
        def keep(u):
            jaw = u.z < (-0.12 if full else -0.22) and u.y > -0.40
            side = u.z < 0.12 and abs(u.x) > 0.78 and -0.25 < u.y < 0.45
            return jaw or side
        def deform(u):
            if u.z < -0.3:
                k = -0.3 - u.z
                u = V((u.x * (1 - 0.15 * k), u.y + (0.22 if full else 0.08) * k, u.z - (0.55 if full else 0.18) * k))
            return u
        shell(spec['name'] + '_beard', c, r * 1.04, keep, spec['beard_m'], deform, seg=16, rings=12, thick=0.012, parent=root)
        # moustache band and a mouth that stays visible
        mo = c + V((0, 0.93, -0.33)).normalized() * r * 1.03
        capsule(spec['name'] + '_mous', mo + V((-0.22 * r, -0.04 * r, -0.03 * r)), mo + V((0.22 * r, -0.04 * r, -0.03 * r)),
                0.07 * r, 0.07 * r, spec['beard_m'], seg=8, rings=4, parent=root)
        blob(spec['name'] + '_mouth2', c + V((0, 0.93, -0.47)).normalized() * r * 1.07, (0.09 * r, 0.03 * r, 0.03 * r), MOUTH, seg=8, rings=4, parent=root)
    return make_beard


def piercings(spec, c, r, root):
    for s, dz in ((-1, -0.22), (1, -0.22), (1, -0.05)):
        blob(f"{spec['name']}_pierce{s}{dz}", c + V((s * r * 1.03, 0.04 * r, dz * r)), 0.03 * r, SILVER, seg=6, rings=4, parent=root)
    blob(spec['name'] + '_brow_ring', c + V((0.50, 0.78, 0.30)).normalized() * r * 1.03, 0.028 * r, SILVER, seg=6, rings=4, parent=root)


HAIR_DARK = mat('hair_dark', (0.09, 0.07, 0.06), 0.55)
HAIR_BROWN = mat('hair_brown', (0.30, 0.18, 0.11), 0.5)
HAIR_BLACK = mat('hair_black', (0.07, 0.065, 0.07), 0.45)
BEARD_DS = mat('beard_ds', (0.20, 0.13, 0.09), 0.7)
GLASS_FRAME = mat('frame', (0.14, 0.12, 0.12), 0.35)
GOLD_FRAME = mat('frame_gold', (0.72, 0.58, 0.34), 0.3, 0.8)
JEANS = mat('jeans', (0.22, 0.32, 0.50), 0.8)
DARK_JEANS = mat('dark_jeans', (0.13, 0.16, 0.24), 0.8)
SNEAKER = mat('sneaker', (0.93, 0.93, 0.92), 0.5)
SOLE_G = mat('sole', (0.70, 0.70, 0.70), 0.6)
DARK_SHOE = mat('dark_shoe', (0.16, 0.13, 0.12), 0.5)
LEATHER = mat('leather', (0.07, 0.07, 0.08), 0.28, coat=0.5)

H = lambda real: real / 1.75 * 1.30
SPECS = {
    'matteo': dict(name='matteo', H=H(1.75), skin=SKIN[0], hair=hair_curls, hair_m=HAIR_DARK,
                   top=jacket_mat('jacket_matteo', 0.0), upper=jacket_mat('jacket_matteo', 0.0),
                   forearm=mat('teal', (0.40, 0.52, 0.52), 0.65), collar=mat('teal', (0.40, 0.52, 0.52)),
                   pants=mat('green_trousers', (0.13, 0.22, 0.16), 0.85), shoes=SNEAKER, soles=SOLE_G),
    'chiara': dict(name='chiara', H=H(1.50), skin=SKIN[1], hair=hair_bob, hair_m=HAIR_BROWN, glasses=GOLD_FRAME,
                   top=mat('tee', (0.94, 0.93, 0.91), 0.8), short_sleeve=True,
                   pants=mat('cargo', (0.10, 0.10, 0.11), 0.85), shoes=SNEAKER, soles=SOLE_G),
    'francesco': dict(name='francesco', H=H(1.88), skin=SKIN[3], hair=hair_straight, hair_m=HAIR_BLACK, glasses=GLASS_FRAME,
                top=stripes_mat('stripes', (0.92, 0.90, 0.86), (0.16, 0.20, 0.36), 9, 'Z'),
                pants=JEANS, shoes=DARK_SHOE, extra=piercings),
    'taha': dict(name='taha', H=H(1.78), skin=SKIN[2], hair=hair_short, hair_m=HAIR_BLACK, glasses=GLASS_FRAME,
                 beard=beard(False), beard_m=HAIR_BLACK, top=LEATHER, collar=LEATHER,
                 pants=DARK_JEANS, shoes=DARK_SHOE),
    'desensi': dict(name='desensi', H=H(1.98), skin=SKIN[0], hair=hair_bald, hair_m=BEARD_DS, glasses=GLASS_FRAME,
                    beard=beard(True), beard_m=BEARD_DS, brow_m=BEARD_DS,
                    top=stripes_mat('flannel', (0.70, 0.40, 0.18), (0.13, 0.16, 0.24), 7, 'Z', check=True),
                    pants=JEANS, shoes=DARK_SHOE),
}

# ---------------------------------------------------------------- seats
# seat centres from layout.ts (tile x + 34.5, tile y + 40); chairs tucked 15 cm towards the desk.
SEATS = [  # (seat, person, map x centre, facing, monitor kind, extras)
    (1, 'matteo', 45, 'A', 'ultra'),
    (2, 'chiara', 125, 'A', 'ultra'),
    (6, 'francesco', 45, 'B', 'ultra'),
    (7, 'taha', 125, 'B', 'laptop'),
]
for seat, who, mx, dk, kind in SEATS:
    if dk == 'A':   # window side of desk A, facing the door (-Y)
        edge, ang = DESK_A_FRONT, math.pi
        y0 = edge + 0.25
    else:           # door side of desk B, facing the window (+Y)
        edge, ang = DESK_B_FRONT, 0.0
        y0 = edge - 0.25
    root = empty(f'seat_{seat}', (mx / 100, y0, 0), ang)
    chair(f'chair_{seat}', root)
    kb_y = 0.25 + 0.11
    keyboard(f'kb_{seat}', root, (0, kb_y, 0.75), dark=(seat in (6, 7)))
    sp = SPECS[who]
    hz = 0.75 + 0.03
    person(sp, root, True, hands={-1: (-0.08, kb_y + 0.0, hz), 1: (0.10, kb_y + 0.01, hz)})
    if kind == 'ultra':
        monitor(f'mon_{seat}', empty(f'mon_at_{seat}', (0, 0.25 + 0.62, 0.75), math.pi, parent=root))
    else:
        laptop(f'laptop_{seat}', empty(f'lap_at_{seat}', (-0.02, 0.25 + 0.43, 0.75), math.pi, parent=root), (0, 0, 0))
    # cable from the screen down the desk gap
    curve(f'cable_{seat}', [(0.05, 0.84, 0.76), (0.10, 0.80, 0.745), (0.12, 0.81, 0.40), (0.14, 0.80, 0.02)], 0.005, CABLE, parent=root)

# desk props (world coords)
mug('mug_1', None, (0.78, -1.42, 0.75), MUG1)
mug('mug_6', None, (0.68, -2.57, 0.75), MUG2)
paper('papers_2', None, (1.48, -1.45, 0.75), 0.4)
paper('papers_7', None, (1.48, -2.45, 0.75), -0.3)
plant('plant', None, (0.10, -1.72, 0.75))
# Francesco's denim bag on the back of chair 6, with tiny gorilla plushes
root6 = bpy.data.objects['seat_6']
denim = mat('denim', (0.30, 0.44, 0.62), 0.85)
bag = empty('bag', (0.06, -0.33, 0.78), 0, parent=root6)
rbox('bag_body', (0.26, 0.08, 0.22), (0, 0, -0.15), denim, r=0.03, seg=2, parent=bag)
rbox('bag_flap', (0.265, 0.085, 0.09), (0, -0.004, -0.085), mat('denim_dark', (0.22, 0.33, 0.50), 0.85), r=0.025, seg=2, parent=bag)
capsule('bag_strap', (-0.11, 0.0, -0.06), (-0.06, 0.10, 0.20), 0.008, 0.008, denim, seg=6, rings=2, parent=bag, sx=2.5)
capsule('bag_strap2', (0.11, 0.0, -0.06), (0.06, 0.10, 0.20), 0.008, 0.008, denim, seg=6, rings=2, parent=bag, sx=2.5)
fur = mat('gorilla', (0.18, 0.17, 0.18), 0.9)
face_g = mat('gorilla_face', (0.45, 0.38, 0.36), 0.8)
for k, (gx, gz) in enumerate(((-0.08, -0.33), (0.01, -0.36), (0.09, -0.31))):
    g = empty(f'gorilla{k}', (gx, -0.05, gz), 0.3 * (k - 1), parent=bag)
    capsule(f'g_str{k}', (0, 0, 0.04), (0, 0, 0.09 + (gz + 0.33)), 0.002, 0.002, CABLE, seg=4, rings=2, parent=g)
    blob(f'g_body{k}', (0, 0, 0), (0.026, 0.022, 0.03), fur, seg=6, rings=4, parent=g)
    blob(f'g_head{k}', (0, 0, 0.035), 0.019, fur, seg=6, rings=4, parent=g)
    blob(f'g_face{k}', (0, -0.012, 0.031), (0.012, 0.008, 0.01), face_g, seg=6, rings=4, parent=g)
    for s in (-1, 1):
        blob(f'g_eye{k}{s}', (s * 0.007, -0.017, 0.041), 0.003, EYE, seg=4, rings=3, parent=g)
        capsule(f'g_arm{k}{s}', (s * 0.02, 0, 0.012), (s * 0.03, -0.005, -0.02), 0.007, 0.006, fur, seg=6, rings=2, parent=g)

# De Sensi at the whiteboard, turned towards the room, right hand writing on the board
ds_ang = math.pi + 0.45
ds = empty('desensi_root', (1.52, -0.36, 0), ds_ang)
inv = ds.matrix_world.inverted() if False else None
bpy.context.view_layer.update()
inv = ds.matrix_world.inverted()
board_pt = inv @ V((1.74, -0.06, 1.30))
marker_pt = inv @ V((1.42, -0.55, 0.80))
person(SPECS['desensi'], ds, False, hands={-1: board_pt, 1: marker_pt})
capsule('ds_marker', inv @ V((1.745, -0.07, 1.29)), inv @ V((1.72, -0.15, 1.27)), 0.008, 0.008, INK_B, seg=6, rings=2, parent=ds)

bpy.context.view_layer.update()

# ---------------------------------------------------------------- camera, lights
az = math.radians(45 if VIEW == 0 else 225)
el = math.radians(35)
# azimuth 45 = camera on the door side and towards +x (layout), i.e. Blender direction (+1, -1)
hdir = V((math.sin(az), -math.cos(az), 0))
fwd = -(V((hdir.x * math.cos(el), hdir.y * math.cos(el), math.sin(el))))
target = V((1.0, -1.85, 0.55))
cam_d = bpy.data.cameras.new('cam')
cam_d.type = 'ORTHO'
cam = bpy.data.objects.new('cam', cam_d)
COL.objects.link(cam)
scene.camera = cam
cam.rotation_euler = fwd.to_track_quat('-Z', 'Y').to_euler()
cam.location = target - fwd * 12
cam_d.clip_end = 40
bpy.context.view_layer.update()
right = cam.matrix_world.to_3x3() @ V((1, 0, 0))
up = cam.matrix_world.to_3x3() @ V((0, 1, 0))
# fit: slab corners, wall tops and the people
pts = []
SKIP = ('slab', 'floor', 'drop_shadow', 'wall_red', 'wall_window', 'skirt_red', 'skirt_win', 'panel_red', 'wall_red_cap', 'wall_window_cap')
for ob in scene.objects:
    if ob.type == 'MESH' and ob.name not in SKIP:
        pts += [ob.matrix_world @ V(c) for c in ob.bound_box]
pts += [V((0, 0, WALL_H)), V((-0.1, -1.2, -0.17)), V((FLOOR_X, -1.0, -0.17)), V((FLOOR_X, -FLOOR_Y, -0.17)), V((0, -FLOOR_Y, -0.17)), V((FLOOR_X, 0, -0.17)), V((-0.1, 0.1, -0.17)), V((-0.1, -FLOOR_Y, -0.17)), V((FLOOR_X, 0.1, -0.17))]
if VIEW == 2:
    pts += [p for (_, _, h, r) in PEOPLE for p in (h + V((0, 0, r * 1.4)),)]
    pts.append(V((0.14, -3.58, 1.78)))
pr = [((p - target).dot(right), (p - target).dot(up)) for p in pts]
xs, ys = [a for a, _ in pr], [b for _, b in pr]
wx, wy = max(xs) - min(xs), max(ys) - min(ys)
cx, cy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
cam.location += right * cx + up * cy
cam_d.ortho_scale = max(wx, wy * 1.6) * 1.05

# key light from the upper left of the frame, cool sky fill
sun_d = bpy.data.lights.new('sun', 'SUN')
sun_d.energy = 6.0
sun_d.color = (1.0, 0.92, 0.80)
sun_d.angle = math.radians(7)
sun = bpy.data.objects.new('sun', sun_d)
COL.objects.link(sun)
left_screen = -right
ldir = (left_screen * 0.9 + V((0, 0, 1.3)) - fwd * 0.5).normalized()
if VIEW == 0:   # keep the red wall from shadowing the floor: come in over the door side
    ldir = (V((-0.25, -1.0, 0)) * 0.9 + V((0, 0, 1.4))).normalized()
sun.rotation_euler = (-ldir).to_track_quat('-Z', 'Y').to_euler()
fill_d = bpy.data.lights.new('fill', 'SUN')
fill_d.energy = 0.6
fill_d.color = (0.75, 0.85, 1.0)
fill_d.angle = math.radians(40)
fill = bpy.data.objects.new('fill', fill_d)
COL.objects.link(fill)
fdir = (-ldir * V((1, 1, 0)) + V((0, 0, 0.8))).normalized()
fill.rotation_euler = (-fdir).to_track_quat('-Z', 'Y').to_euler()

world = bpy.data.worlds.new('w')
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.58, 0.64, 0.74, 1)
bg.inputs['Strength'].default_value = 0.34

# ---------------------------------------------------------------- see-through monitors
deps = bpy.context.evaluated_depsgraph_get()
glassed = set()
for name, root, head, rh in PEOPLE:
    hits = {}
    for dx, dy in ((0, 0), (0, -0.35), (0, -0.7), (0.5, -0.4), (-0.5, -0.4), (0, 0.5)):
        o = head + right * dx * rh + up * dy * rh - fwd * rh * 1.9
        for _ in range(12):
            ok, loc, nrm, idx, ob, _m = scene.ray_cast(deps, o, -fwd)
            if not ok:
                break
            if ob.get('mon') or ob.original.get('mon'):
                ob = ob.original
                hits[ob['mon']] = hits.get(ob['mon'], 0) + 1
                break
            o = loc - fwd * 0.002
    for mon, cnt in hits.items():
        if cnt >= 1:
            glassed.add(mon)
for ob in bpy.data.objects:
    if ob.type == 'MESH' and ob.get('mon') in glassed:
        is_screen = 'screen' in ob.name or 'disp' in ob.name
        ob.data.materials.clear()
        ob.data.materials.append(mat('glass_screen', (0.30, 0.45, 0.60), 0.05, alpha=0.30) if is_screen else GLASS)
print('GLASS MONITORS:', sorted(glassed))

# ---------------------------------------------------------------- render settings
r = scene.render
r.engine = 'BLENDER_EEVEE'
r.resolution_x, r.resolution_y, r.resolution_percentage = 1280, 800, 100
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
e.fast_gi_distance = 0.6
e.use_raytracing = False
scene.view_settings.view_transform = 'AgX'
for look in ('AgX - Medium High Contrast', 'Medium High Contrast'):
    try:
        scene.view_settings.look = look
        break
    except TypeError:
        pass
scene.view_settings.exposure = 0.15

# triangle count of everything drawn
tris = 0
groups = {}
for ob in scene.objects:
    if ob.type in ('MESH', 'CURVE') and ob.name != 'drop_shadow':
        me = ob.evaluated_get(deps).to_mesh()
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        top = ob
        while top.parent: top = top.parent
        key = ob.name.split('_')[0] if top.name.startswith('seat') else top.name
        groups[key] = groups.get(key, 0) + len(me.loop_triangles)
        ob.evaluated_get(deps).to_mesh_clear()
print('TRIANGLES:', tris)
print(sorted(groups.items(), key=lambda kv: -kv[1])[:14])

t0 = time.time()
tmp = OUT + '.raw.png'
r.filepath = tmp
bpy.ops.render.render(write_still=True)
print('RENDER SECONDS: %.1f' % (time.time() - t0))

# composite over a soft vertical gradient
import numpy as np
img = bpy.data.images.load(tmp)
w, h = img.size
px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)
t = np.linspace(0, 1, h, dtype=np.float32)[:, None]   # 0 = bottom row
top_c = np.array([0.93, 0.92, 0.89], np.float32)
bot_c = np.array([0.80, 0.83, 0.86], np.float32)
bgc = bot_c * (1 - t[..., None]) + top_c * t[..., None]
bgc = np.broadcast_to(bgc, (h, w, 3))
a = px[..., 3:4]
out = px[..., :3] * a + bgc * (1 - a)   # PNG from Blender is straight alpha
res = np.concatenate([out, np.ones((h, w, 1), np.float32)], axis=2)
o = bpy.data.images.new('out', w, h, alpha=False)
o.pixels[:] = res.ravel()
o.filepath_raw = OUT
o.file_format = 'PNG'
o.save()
import os
os.remove(tmp)
print('WROTE', OUT)
