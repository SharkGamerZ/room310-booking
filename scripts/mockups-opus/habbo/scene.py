"""Room 310 left-block close-up, Habbo-like pixel art. Blender half.

Builds the corner of the room as low-poly boxes and renders ID passes with
Workbench (no AA): part id, material code (group x tone), depth. The faces get
their tone (top light / left mid / right dark) from the normal and the view.
post.py turns the passes into the final pixel art.

Run:  nice -n 19 blender -b --threads 2 --factory-startup -P scene.py -- <view 0|2> <outdir>
Room coords: cm, x along the window wall, y towards the door, z up.
Blender coords: X = x, Y = -y (so the red wall lands on the left in view 0).
"""
import bpy
import bmesh
import json
import math
import os
import sys
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
VIEW = int(argv[0])
OUT = argv[1]
os.makedirs(OUT, exist_ok=True)

W, H = 427, 267
ELEV = math.radians(30.0)  # 30 deg gives exact 2:1 ground lines in pixels
AZ = math.radians(45 + 90 * VIEW)

# ---------------------------------------------------------------- colours
# group: (light, mid, dark, outline)
G = {
    'floor': ('#E3D7B8', '#CDBF9C', '#A89A7C', '#7E735C'),
    'grout': ('#D3C5A3', '#D3C5A3', '#D3C5A3', '#D3C5A3'),
    'wall': ('#F3F1E8', '#E2E0D6', '#C9C8BE', '#8B8D89'),
    'red': ('#A24E5C', '#86404B', '#6B2F3B', '#3C2029'),
    'panel': ('#EDEBE2', '#D8D6CC', '#BDBCB3', '#8B8D89'),
    'desk': ('#F6F6F0', '#DADDD8', '#BCC0BC', '#7F8586'),
    'chair': ('#C9716B', '#A85652', '#874341', '#552829'),
    'plastic': ('#4E565B', '#363E43', '#262D31', '#121619'),
    'metal': ('#C8CFCF', '#9EA8AC', '#78838A', '#4B545B'),
    'bezel': ('#3E464D', '#2C3238', '#20252A', '#0E1114'),
    'screen': ('#22374A', '#22374A', '#22374A', '#0E1114'),
    'kbd': ('#59626A', '#3E464D', '#2E353A', '#15191C'),
    'paper': ('#FBFBF6', '#E9E9E1', '#D2D2C8', '#9FA09A'),
    'board': ('#FBFBF8', '#EEEFEA', '#DCDDD7', '#9CA3A6'),
    'card': ('#D2A773', '#B4885A', '#93694A', '#5C412C'),
    'tape': ('#E6D2A6', '#D1BC8E', '#B9A476', '#7E6C4A'),
    'wood': ('#B2875A', '#946B45', '#765338', '#4A3222'),
    'mug-w': ('#FAFAF4', '#E2E2DA', '#C6C7BF', '#8E918C'),
    'mug-r': ('#D45A4E', '#B4463D', '#923832', '#5E2220'),
    'mug-y': ('#E9C25A', '#CDA344', '#A88234', '#6B511F'),
    'coat': ('#6F8A5A', '#5A7449', '#475D3A', '#2B3A23'),
    'scarf': ('#D9A24A', '#BD8536', '#9A6A2A', '#5E3F17'),
    # people
    'skin': ('#F4CDAD', '#E3AE89', '#C98D6A', '#9A5F45'),
    'skin2': ('#E6B48E', '#CF9772', '#B07A58', '#7C4D39'),
    'hair-m': ('#4A3630', '#382824', '#2A1E1B', '#140D0C'),
    'hair-c': ('#7A5238', '#62412D', '#4E3324', '#2E1E15'),
    'hair-z': ('#3D3033', '#2E2427', '#221B1D', '#0F0B0C'),
    'hair-t': ('#3A3236', '#2A2427', '#1F1A1C', '#0C0A0B'),
    'beard-d': ('#6A5240', '#574334', '#45352A', '#261B15'),
    'm-teal': ('#93ABAC', '#7A9395', '#627A7D', '#3E4F52'),
    'm-white': ('#F5F5EF', '#DEDFD8', '#C5C8C1', '#8E918C'),
    'm-pants': ('#4A6E55', '#3A5A45', '#2D4737', '#172A20'),
    'sneak': ('#FBFBF6', '#E3E3DB', '#C9CAC2', '#8E918C'),
    'sole': ('#C9CAC2', '#B0B1A9', '#97988F', '#6A6B65'),
    'c-tee': ('#FAFAF5', '#E6E6DF', '#CDCEC7', '#93968F'),
    'c-pants': ('#3D3D42', '#2F2F34', '#242428', '#0F0F11'),
    'vans': ('#8FA095', '#76877C', '#606F66', '#3A453E'),
    'z-white': ('#F2F1EA', '#DCDBD3', '#C3C3BB', '#8A8C86'),
    'z-navy': ('#3F5B7C', '#334D6A', '#283E57', '#16233A'),
    'z-pants': ('#35353A', '#29292E', '#1F1F23', '#0D0D0F'),
    'shoe-d': ('#3E3A3A', '#2D2A2A', '#211F1F', '#0D0C0C'),
    'denim': ('#6F93B8', '#5A7EA3', '#486887', '#2A3F57'),
    'gorilla': ('#4A4548', '#363134', '#262224', '#0E0C0D'),
    'gface': ('#9C8A7C', '#857466', '#6E5F53', '#3E342D'),
    't-leather': ('#4B4548', '#2F2B2D', '#232022', '#0A090A'),
    't-tee': ('#9EA3A6', '#868B8E', '#6F7477', '#3E4244'),
    't-jeans': ('#5D6F86', '#4C5D73', '#3D4C5F', '#222B37'),
    'd-flan': ('#C98A45', '#AD7036', '#8C5729', '#563317'),
    'd-check': ('#3B4A6B', '#2F3C58', '#253047', '#111827'),
    'd-jeans': ('#5677A0', '#46658A', '#385272', '#1F2F45'),
    'd-shoe': ('#7A5638', '#62442C', '#4E3623', '#2A1C11'),
    'beard-s': ('#6B5646', '#5A4739', '#49392E', '#271D17'),
}
GROUPS = list(G.keys())

MATS = {}


def mat_for(group, tone):
    key = (group, tone)
    if key not in MATS:
        code = GROUPS.index(group) * 3 + tone + 1
        m = bpy.data.materials.new(f'{group}.{tone}')
        m.diffuse_color = ((code % 256) / 255.0, (code // 256) / 255.0, 0.0, 1.0)
        MATS[key] = m
    return MATS[key]


# ---------------------------------------------------------------- scene setup
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.render.resolution_x = W
scene.render.resolution_y = H
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.dither_intensity = 0.0
scene.display.render_aa = 'OFF'
sh = scene.display.shading
sh.light = 'FLAT'
sh.show_shadows = False
sh.show_cavity = False
sh.show_specular_highlight = False
sh.show_object_outline = False
sh.show_xray = False
scene.view_settings.view_transform = 'Raw'
scene.view_settings.look = 'None'
scene.view_settings.exposure = 0
scene.view_settings.gamma = 1

PARTS = []   # part index -> dict(name, flags)
OBJS = []    # (obj, group)
DECALS = []  # world-space decals for post.py


def new_part(name, **flags):
    PARTS.append(dict(name=name, **flags))
    return len(PARTS)  # 0 = background


def B(x, y, z):
    """Room cm -> Blender."""
    return Vector((x, -y, z))


def _finish(bm, name, group, part):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    for t in range(3):
        me.materials.append(mat_for(group, t))
    p = part
    ob.color = ((p % 256) / 255.0, (p // 256) / 255.0, 0.0, 1.0)
    ob['part'] = part
    OBJS.append((ob, group))
    return ob


def box(name, lo, hi, group, part, M=None, bevel=0.0, bevel_top=False):
    """Axis-aligned box lo..hi in the frame M (Blender space). bevel chamfers
    the vertical edges (and the top edges with bevel_top)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    lo, hi = Vector(lo), Vector(hi)
    for v in bm.verts:
        v.co = Vector((lo.x if v.co.x < 0 else hi.x,
                       lo.y if v.co.y < 0 else hi.y,
                       lo.z if v.co.z < 0 else hi.z))
    if bevel > 0:
        edges = []
        for e in bm.edges:
            a, b = e.verts
            d = (a.co - b.co)
            vertical = abs(d.z) > 1e-6 and abs(d.x) < 1e-6 and abs(d.y) < 1e-6
            top = abs(d.z) < 1e-6 and a.co.z > (lo.z + hi.z) / 2
            if vertical or (bevel_top and top):
                edges.append(e)
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
    if M is not None:
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    return _finish(bm, name, group, part)


def rbox(name, x0, y0, z0, x1, y1, z1, group, part, **kw):
    """Box in room coords."""
    return box(name, (x0, -y1, z0), (x1, -y0, z1), group, part, **kw)


def cyl(name, c, r, h, group, part, M=None, seg=8):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=h,
                          matrix=Matrix.Translation(Vector(c) + Vector((0, 0, h / 2))) @ Matrix.Rotation(math.pi / seg, 4, 'Z'))
    if M is not None:
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    return _finish(bm, name, group, part)


def frame(x, y, facing_deg):
    """Local frame at room (x, y): local +y = facing direction (room degrees,
    0 = +x room, 90 = +y room i.e. towards the door)."""
    a = math.radians(facing_deg)
    f = Vector((math.cos(a), -math.sin(a), 0))  # forward in Blender
    r = f.cross(Vector((0, 0, 1)))
    M = Matrix(((r.x, f.x, 0, 0), (r.y, f.y, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
    return Matrix.Translation(B(x, y, 0)) @ M


def decal_line(M, p0, p1, color, part, normal_local=None):
    DECALS.append(dict(kind='line', a=list(M @ Vector(p0)), b=list(M @ Vector(p1)), color=color, part=part,
                       n=list(M.to_3x3() @ Vector(normal_local)) if normal_local else None))


def decal_pt(M, p, stamp, color, part, normal_local=None, **kw):
    DECALS.append(dict(kind='pt', a=list(M @ Vector(p)), stamp=stamp, color=color, part=part,
                       n=list(M.to_3x3() @ Vector(normal_local)) if normal_local else None, **kw))


I = Matrix.Identity(4)

# ---------------------------------------------------------------- room
X1, Y1 = 232, 380      # floor crop
WALL_H = 212 if VIEW == 0 else 10
WT = 10

p_floor = new_part('floor')
rbox('floor', 0, 0, -10, X1, Y1, 0, 'floor', p_floor)
TILE = 40
gw = 3.6
for i in range(1, int(X1 / TILE) + 1):
    x = i * TILE
    if x < X1:
        rbox(f'grx{i}', x - gw / 2, 0, 0, x + gw / 2, Y1, 0.05, 'grout', p_floor)
for j in range(1, int(Y1 / TILE) + 1):
    y = j * TILE
    if y < Y1:
        rbox(f'gry{j}', 0, y - gw / 2, 0, X1, y + gw / 2, 0.06, 'grout', p_floor)

p_red = new_part('redwall')
rbox('redwall', -WT, 0, -10, 0, Y1, WALL_H, 'red', p_red)
p_win = new_part('winwall')
rbox('winwall', -WT, -WT, -10, X1, 0, WALL_H, 'wall', p_win)
if VIEW == 0:
    p_panel = new_part('panel')
    rbox('panel', 0, 0, 75, 1.8, Y1, 110, 'panel', p_panel)
    # whiteboard
    p_wb = new_part('whiteboard')
    rbox('wb-frame', 20, 0, 95, 177, 2.5, 195, 'metal', p_wb)
    rbox('wb-face', 22, 2.5, 97, 175, 3.0, 193, 'board', p_wb)
    rbox('wb-tray', 30, 0, 92, 167, 7, 95, 'metal', p_wb)
    for k, (mx, col) in enumerate([(40, 'mug-r'), (52, 'plastic'), (64, 'z-navy')]):
        rbox(f'marker{k}', mx, 3, 95, mx + 9, 5.5, 97.2, col, p_wb)
    # whiteboard drawing: a little system diagram (decals on the face y=3.0)
    def wl(x0, z0, x1, z1, c):
        decal_line(I, B(x0, 3.05, z0), B(x1, 3.05, z1), c, p_wb, normal_local=(0, -1, 0))

    def wrect(x0, z0, x1, z1, c):
        wl(x0, z0, x1, z0, c); wl(x1, z0, x1, z1, c); wl(x1, z1, x0, z1, c); wl(x0, z1, x0, z0, c)
    blue, red, blk = '#2F5FA8', '#C2413B', '#2A2E33'
    wrect(32, 160, 62, 182, blue)
    wrect(96, 160, 126, 182, blue)
    wrect(64, 115, 94, 137, red)
    wl(62, 171, 96, 171, blk)
    wl(47, 160, 72, 137, blk)
    wl(111, 160, 86, 137, blk)
    for k in range(4):
        wl(36, 176 - k * 4, 56 - (k % 2) * 6, 176 - k * 4, blue)
        wl(100, 176 - k * 4, 120 - (k % 3) * 5, 176 - k * 4, blue)
    wl(140, 182, 168, 182, blk)
    wl(140, 176, 162, 176, blk)
    wl(140, 170, 166, 170, blk)
    wl(140, 150, 140, 120, blk); wl(140, 120, 170, 120, blk)
    wl(140, 124, 148, 132, red); wl(148, 132, 156, 128, red); wl(156, 128, 168, 146, red)

# cardboard box, top-left corner
p_box = new_part('cardbox')
rbox('box', 5, 5, 0, 35, 35, 52, 'card', p_box)
rbox('box-tape', 18.5, 5, 51.9, 21.5, 35, 52.4, 'tape', p_box)
rbox('box-flap', 5, 5, 52, 35, 9, 60, 'card', p_box)

# coat rack, bottom-left corner
p_rack = new_part('coatrack')
cyl('rack-pole', B(14, 358, 0), 2.2, 175, 'wood', p_rack)
for k, (dx, dy) in enumerate([(1, 0), (0, 1), (-1, 0), (0, -1)]):
    rbox(f'rack-foot{k}', 14 + min(0, dx) * 18 - 1.5, 358 + min(0, dy) * 18 - 1.5, 0, 14 + max(0, dx) * 18 + 1.5,
         358 + max(0, dy) * 18 + 1.5, 3, 'wood', p_rack)
for k, (dx, dy) in enumerate([(1, 0), (0, -1), (-1, 0), (0, 1)]):
    rbox(f'rack-hook{k}', 14 + min(0, dx) * 9 - 1, 358 + min(0, dy) * 9 - 1, 160, 14 + max(0, dx) * 9 + 1,
         358 + max(0, dy) * 9 + 1, 163, 'wood', p_rack)
cyl('rack-top', B(14, 358, 175), 3.2, 3, 'wood', p_rack)
p_coat = new_part('coat')
rbox('coat', 18, 346, 92, 30, 370, 160, 'coat', p_coat, bevel=2)
rbox('coat-coll', 17, 349, 152, 31, 367, 162, 'coat', p_coat)
p_scarf = new_part('scarf')
rbox('scarf', 2, 351, 110, 10, 365, 160, 'scarf', p_scarf)

# ---------------------------------------------------------------- desks
DESKS = {'A': (5, 110, 165, 188), 'B': (5, 192, 165, 270)}
for d, (x0, y0, x1, y1) in DESKS.items():
    p = new_part(f'desk-{d}')
    rbox(f'desk{d}-top', x0, y0, 71, x1, y1, 75, 'desk', p)
    rbox(f'desk{d}-l', x0 + 1, y0 + 4, 0, x0 + 4, y1 - 4, 71, 'desk', p)
    rbox(f'desk{d}-r', x1 - 4, y0 + 4, 0, x1 - 1, y1 - 4, 71, 'desk', p)
    ym = y1 - 10 if d == 'A' else y0 + 7
    rbox(f'desk{d}-modesty', x0 + 4, ym, 30, x1 - 4, ym + 3, 69, 'desk', p)
    rbox(f'desk{d}-foot-l', x0 + 0.5, y0 + 2, 0, x0 + 4.5, y1 - 2, 3, 'metal', p)
    rbox(f'desk{d}-foot-r', x1 - 4.5, y0 + 2, 0, x1 - 0.5, y1 - 2, 3, 'metal', p)


# ---------------------------------------------------------------- chair
def chair(name, M, bag=False):
    p = new_part(name)
    pb = new_part(name + '-base')
    box(name + 'cush', (-23, -22, 42), (23, 20, 48), 'chair', p, M, bevel=3)
    box(name + 'back', (-21, -27, 54), (21, -21, 92), 'chair', p, M, bevel=3)
    box(name + 'spine', (-3, -26, 40), (3, -21, 56), 'plastic', p, M)
    for s in (-1, 1):
        box(name + f'arm{s}', (s * 24 - 2.5, -14, 63), (s * 24 + 2.5, 10, 66), 'plastic', p, M)
        box(name + f'armp{s}', (s * 24 - 1.5, -6, 46), (s * 24 + 1.5, -2, 63), 'plastic', p, M)
    cyl(name + 'lift', (0, 0, 9), 2.6, 33, 'metal', pb, M)
    for k in range(5):
        R = M @ Matrix.Rotation(math.radians(90 + 72 * k), 4, 'Z')
        box(name + f'leg{k}', (0, -2, 5), (27, 2, 9), 'plastic', pb, R)
        box(name + f'wheel{k}', (24, -2.5, 0), (29, 2.5, 5), 'plastic', pb, R)
    if bag:
        pg = new_part(name + '-bag')
        box(name + 'bag', (-12, -33, 58), (10, -27, 84), 'denim', pg, M, bevel=1.5)
        box(name + 'bagflap', (-12, -34, 72), (10, -32.6, 84), 'denim', pg, M)
        box(name + 'strap', (-10, -28, 84), (-7, -21, 93), 'denim', pg, M)
        box(name + 'strap2', (5, -28, 84), (8, -21, 93), 'denim', pg, M)
        for k, gx in enumerate((-8, 0, 7)):
            pgo = new_part(name + f'-gor{k}')
            gz = 50 - (k % 2) * 4
            box(name + f'gstr{k}', (gx - 0.4, -33, gz + 9), (gx + 0.4, -32.4, 60), 'plastic', pg, M)
            box(name + f'gbody{k}', (gx - 3, -36, gz), (gx + 3, -31, gz + 6), 'gorilla', pgo, M)
            box(name + f'ghead{k}', (gx - 2.5, -35.5, gz + 6), (gx + 2.5, -31.5, gz + 10), 'gorilla', pgo, M)
            box(name + f'gface{k}', (gx - 1.6, -36.6, gz + 6.5), (gx + 1.6, -35.4, gz + 8.8), 'gface', pgo, M)
            box(name + f'gface2{k}', (gx - 1.6, -32.2, gz + 6.5), (gx + 1.6, -30.9, gz + 8.8), 'gface', pgo, M)
    return p


# ---------------------------------------------------------------- desk props
def ultrawide(name, M, y=62, x=0):
    p = new_part(name, occluder=True)
    box(name + 'base', (x - 13, y - 6, 75), (x + 13, y + 10, 76.6), 'metal', p, M)
    box(name + 'neck', (x - 3.5, y + 4, 76), (x + 3.5, y + 7, 94), 'metal', p, M)
    box(name + 'hump', (x - 9, y + 2.4, 92), (x + 9, y + 5, 110), 'bezel', p, M)
    # three segments: slight curve towards the user
    segs = [(-19, 19, 0.0)]
    for s in (-1, 1):
        segs.append((s, s, 1))
    box(name + 'mid', (x - 20, y - 1, 86), (x + 20, y + 2.4, 120), 'bezel', p, M)
    box(name + 'scr', (x - 19, y - 1.4, 87.5), (x + 19, y - 1, 118.5), 'screen', p, M)
    for s in (-1, 1):
        R = M @ Matrix.Translation((x + s * 20, y, 0)) @ Matrix.Rotation(math.radians(-s * 14), 4, 'Z')
        lo, hi = (0, -1, 86), (19, 2.4, 120)
        if s < 0:
            lo, hi = (-19, -1, 86), (0, 2.4, 120)
        box(name + f'side{s}', lo, hi, 'bezel', p, R)
        slo, shi = ((0, -1.4, 87.5), (18, -1, 118.5)) if s > 0 else ((-18, -1.4, 87.5), (0, -1, 118.5))
        box(name + f'scrs{s}', slo, shi, 'screen', p, R)
    decal_pt(M, (x, y + 5.1, 104), 'dot', '#8A949B', p, (0, 1, 0))
    for k in range(4):
        decal_line(M, (x - 6, y + 5.1, 96 + k * 3), (x + 6, y + 5.1, 96 + k * 3), '#20252A', p, normal_local=(0, 1, 0))
    # code lines on the screen (decals), on the middle and side panels
    cols = ['#7FC4D6', '#E3B35A', '#9AD08A', '#D77A8A', '#C9CFD6']
    rows = [(114, 3, 22, 0), (110.5, 6, 30, 1), (107, 6, 18, 2), (103.5, 9, 26, 4), (100, 9, 14, 3),
            (96.5, 6, 24, 0), (93, 3, 20, 4), (89.5, 6, 12, 2)]
    for zz, indent, ln, ci in rows:
        x0 = x - 17 + indent
        decal_line(M, (x0, y - 1.5, zz), (min(x0 + ln, x + 17), y - 1.5, zz), cols[ci], p, normal_local=(0, -1, 0))
    for s in (-1, 1):
        R = M @ Matrix.Translation((x + s * 20, y, 0)) @ Matrix.Rotation(math.radians(-s * 14), 4, 'Z')
        for k, zz in enumerate((114, 110.5, 107, 100, 96.5, 93)):
            a, b = (2, 2 + 8 + (k * 5) % 7) if s > 0 else (-16, -16 + 9 + (k * 3) % 5)
            decal_line(R, (a, -1.5, zz), (b, -1.5, zz), cols[(k + (s > 0)) % 5], p, normal_local=(0, -1, 0))
    return p


def keyboard(name, M, y=34, x=0):
    p = new_part(name)
    box(name, (x - 21, y - 6.5, 75), (x + 21, y + 6.5, 77.2), 'kbd', p, M)
    for r in range(4):
        yy = y - 4.5 + r * 3
        decal_line(M, (x - 19, yy, 77.25), (x + 19 - (r == 3) * 8, yy, 77.25), '#8A949B', p, normal_local=(0, 0, 1))
    return p


def mouse(name, M, x, y):
    p = new_part(name)
    box(name, (x - 3, y - 5, 75), (x + 3, y + 5, 78), 'plastic', p, M, bevel=1.2, bevel_top=True)
    box(name + 'pad', (x - 11, y - 10, 75), (x + 11, y + 10, 75.4), 'plastic', p, M)
    return p


def mug(name, M, x, y, col):
    p = new_part(name)
    cyl(name, M @ Vector((x, y, 75)), 4.2, 10, col, p)
    box(name + 'h', (x + 3.5, y - 1, 77.5), (x + 7, y + 1, 83), col, p, M)
    box(name + 'c', (x - 3, y - 3, 84.6), (x + 3, y + 3, 85.05), 'wood', p, M)
    return p


def papers(name, M, x, y, ang=8, n=2):
    p = new_part(name)
    for k in range(n):
        R = M @ Matrix.Translation((x + k * 3, y + k * 2, 0)) @ Matrix.Rotation(math.radians(ang - k * 14), 4, 'Z')
        box(name + str(k), (-10.5, -14.8, 75 + k * 0.3), (10.5, 14.8, 75.25 + k * 0.3), 'paper', p, R)
    R = M @ Matrix.Translation((x + (n - 1) * 3, y + (n - 1) * 2, 0)) @ Matrix.Rotation(math.radians(ang - (n - 1) * 14), 4, 'Z')
    zt = 75.3 + (n - 1) * 0.3
    for r in range(6):
        decal_line(R, (-8, 11 - r * 4, zt), (6 - (r % 3) * 3, 11 - r * 4, zt), '#9AA0A8', p, normal_local=(0, 0, 1))
    return p


def cable(name, M, x, y0, y1, drop_y):
    p = new_part(name, nooutline=True)
    box(name + 'a', (x - 0.7, y0, 75), (x + 0.7, y1, 75.9), 'plastic', p, M)
    box(name + 'b', (x - 0.7, y1, 30), (x + 0.7, y1 + 1.4, 75.9), 'plastic', p, M)
    return p


def laptop(name, M, y=36, x=0):
    p = new_part(name, occluder=True)
    box(name + 'base', (x - 16, y - 11, 75), (x + 16, y + 11, 76.8), 'metal', p, M)
    box(name + 'keys', (x - 13.5, y - 5, 76.8), (x + 13.5, y + 7, 77.0), 'kbd', p, M)
    box(name + 'pad', (x - 4.5, y - 9.8, 76.8), (x + 4.5, y - 6.2, 76.95), 'metal', p, M)
    R = M @ Matrix.Translation((x, y + 11, 76.8)) @ Matrix.Rotation(math.radians(-14), 4, 'X')
    box(name + 'lid', (-16, 0, 0), (16, 1.6, 22), 'metal', p, R)
    box(name + 'lcd', (-14.5, -0.3, 1.5), (14.5, 0.01, 20.5), 'screen', p, R)
    cols = ['#7FC4D6', '#E3B35A', '#9AD08A', '#D77A8A']
    for k in range(6):
        zz = 18 - k * 2.8
        a = -12 + (k % 3) * 2
        decal_line(R, (a, -0.4, zz), (a + 10 + (k * 7) % 9, -0.4, zz), cols[k % 4], p, normal_local=(0, -1, 0))
    for r in range(4):
        yy = y - 3.5 + r * 3
        decal_line(M, (x - 12.5, yy, 77.05), (x + 12.5, yy, 77.05), '#8A949B', p, normal_local=(0, 0, 1))
    return p


# ---------------------------------------------------------------- avatars
PEOPLE = []


def person(key, M, Hm, look, seated=True):
    """Habbo-like avatar in frame M (local +y forward). Hm = real height in m."""
    s = (Hm / 1.75 * 130) / 130.0
    hh, hw, hd = 42 * s, 35 * s, 32 * s
    tw, td, th = 30 * s, 17 * s, 37 * s
    p_body = new_part(key + '-body', person=True)
    p_head = new_part(key + '-head', person=True, head=True)
    p_hair = new_part(key + '-hair', person=True, head=True)
    p_armL = new_part(key + '-armL', person=True)
    p_armR = new_part(key + '-armR', person=True)
    p_legs = new_part(key + '-legs', person=True)
    skin = look.get('skin', 'skin')
    if seated:
        hip = 48
        t0 = hip
    else:
        legl = 50 * s
        t0 = legl
    t1 = t0 + th
    h0 = t1 + 0.5
    h1 = h0 + hh
    # torso
    look['torso'](M, (-tw / 2, -td / 2, t0), (tw / 2, td / 2, t1), p_body, s)
    # legs
    pants, shoe = look['pants'], look['shoe']
    lw = tw / 2 - 1.2
    for sx in (-1, 1):
        xa, xb = (sx * 0.8, sx * (0.8 + lw)) if sx > 0 else (sx * (0.8 + lw), sx * 0.8)
        if seated:
            box(key + f'thigh{sx}', (xa, -td / 2, hip - 8 * s), (xb, td / 2 + 21 * s, hip + 1), pants, p_legs, M, bevel=1.2)
            box(key + f'shin{sx}', (xa, td / 2 + 11 * s, 12), (xb, td / 2 + 20 * s, hip - 7 * s), pants, p_legs, M, bevel=1.2)
            box(key + f'shoe{sx}', (xa - 0.5, td / 2 + 9 * s, 7.5), (xb + 0.5, td / 2 + 26 * s, 13), shoe, p_legs, M, bevel=2, bevel_top=True)
            box(key + f'sole{sx}', (xa - 0.5, td / 2 + 9 * s, 6.5), (xb + 0.5, td / 2 + 26 * s, 8), look.get('sole', shoe), p_legs, M)
        else:
            box(key + f'leg{sx}', (xa, -td / 2 + 1, 6), (xb, td / 2 - 1, t0 + 1), pants, p_legs, M, bevel=1.2)
            box(key + f'shoe{sx}', (xa - 0.5, -td / 2, 0.8), (xb + 0.5, td / 2 + 7 * s, 7), shoe, p_legs, M, bevel=2, bevel_top=True)
            box(key + f'sole{sx}', (xa - 0.5, -td / 2, 0), (xb + 0.5, td / 2 + 7 * s, 1.2), look.get('sole', shoe), p_legs, M)
    # arms
    aw = 7.5 * s
    sleeve = look['sleeve']
    for sx, pa in ((-1, p_armL), (1, p_armR)):
        xo = sx * (tw / 2 + aw / 2 + 0.3)
        pose = look.get('pose', 'type')
        if seated:
            # upper arm down/forward to the elbow, forearm forward to the keyboard
            box(key + f'ua{sx}', (xo - aw / 2, -aw / 2, t1 - 20 * s), (xo + aw / 2, aw / 2 + 2, t1 - 1), sleeve, pa, M, bevel=1.2)
            xh = sx * 10.5
            x0, x1 = min(xo, xh) - aw / 2, max(xo, xh) + aw / 2
            box(key + f'fa{sx}', (xo - aw / 2, 0, 76.5), (xo + aw / 2, 18, 76.5 + aw), look.get('cuff', sleeve), pa, M, bevel=1.2)
            box(key + f'fa2{sx}', (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77), (max(xo, xh * 1.25) + aw / 2 - 1, 27, 77 + aw - 1),
                look.get('cuff', sleeve), pa, M, bevel=1.2)
            box(key + f'hand{sx}', (xh - 3.2, 26, 77.3), (xh + 3.2, 33, 81), skin, pa, M, bevel=1)
        else:
            if sx > 0 and pose == 'point':
                # arm raised towards the board with a marker
                # arm raised sideways towards the board, marker in hand
                x0 = tw / 2
                box(key + f'ua{sx}', (x0 - 2, -aw / 2, t1 - aw - 1), (x0 + 15 * s, aw / 2, t1 - 1), sleeve, pa, M, bevel=1.2)
                box(key + f'fa{sx}', (x0 + 12 * s, -aw / 2, t1 - 2), (x0 + 12 * s + aw, aw / 2, t1 + 13 * s), sleeve, pa, M, bevel=1.2)
                box(key + f'hand{sx}', (x0 + 12 * s + 0.5, -3.2, t1 + 13 * s), (x0 + 12 * s + aw - 0.5, 3.2, t1 + 19 * s), skin, pa, M, bevel=1)
                box(key + f'mark{sx}', (x0 + 12 * s + 2, -1, t1 + 18 * s), (x0 + 12 * s + 4.5, 1, t1 + 24 * s), 'mug-r', pa, M)
            else:
                box(key + f'ua{sx}', (xo - aw / 2, -aw / 2, t1 - 33 * s), (xo + aw / 2, aw / 2, t1 - 1), sleeve, pa, M, bevel=1.2)
                box(key + f'hand{sx}', (xo - 3, -3, t1 - 39 * s), (xo + 3, 3, t1 - 33 * s), skin, pa, M, bevel=1)
    # head: chamfered block
    box(key + 'head', (-hw / 2, -hd / 2, h0), (hw / 2, hd / 2, h1), skin, p_head, M, bevel=6.5 * s, bevel_top=True)
    for sx in (-1, 1):
        box(key + f'ear{sx}', (sx * hw / 2 - 1.6, -3 * s, h0 + hh * 0.32), (sx * hw / 2 + 1.6, 3 * s, h0 + hh * 0.55), skin, p_head, M)
    fy = hd / 2
    ez = h0 + hh * 0.43
    ex = hw * 0.21
    hair = look.get('hair')
    if hair:
        look['hairfn'](key, M, p_hair, hair, hw, hd, h0, h1, s)
        sc = look.get('strand', G[hair][0])
        by = -hd / 2 - look.get('hair_o', 1.8) * s - 0.05
        for k, (sx_, z0, z1) in enumerate([(-0.25, 0.55, 0.85), (0.05, 0.62, 0.92), (0.3, 0.5, 0.78)]):
            decal_line(M, (hw * sx_, by, h0 + hh * z1), (hw * sx_ + 2 * s, by, h0 + hh * z0), sc, p_hair, normal_local=(0, -1, 0))
    if look.get('beard'):
        bc = look['beard']
        box(key + 'beard', (-hw / 2 - 0.8, fy - 6 * s, h0 - 2.5 * s), (hw / 2 + 0.8, fy + 1.6, h0 + hh * 0.30), bc, p_head, M, bevel=2.5 * s)
        for sx in (-1, 1):
            lo = (hw / 2 - 1.2) * sx
            box(key + f'jaw{sx}', (min(lo, sx * (hw / 2 + 0.9)), -hd * 0.05, h0 + 1), (max(lo, sx * (hw / 2 + 0.9)), fy - 3, h0 + hh * 0.40), bc, p_head, M)
        box(key + 'stache', (-hw * 0.24, fy + 1.0, h0 + hh * 0.25), (hw * 0.24, fy + 2.2, h0 + hh * 0.31), bc, p_head, M)
    # face decals
    nf = (0, 1, 0)
    for sx in (-1, 1):
        decal_pt(M, (sx * ex, fy + (2.3 if look.get('beard') else 0.2), ez), 'eye', '#1B191C', p_head, nf)
        decal_pt(M, (sx * ex, fy + 0.2, ez + hh * 0.13), 'brow', look.get('brow', '#2A1E1B'), p_head, nf)
        if look.get('glasses'):
            decal_pt(M, (sx * ex, fy + 0.6, ez), 'lens-round' if look['glasses'] == 'round' else 'lens', '#1B191C', p_head, nf)
    if look.get('glasses'):
        decal_line(M, (-ex * 0.45, fy + 0.6, ez + 0.6), (ex * 0.45, fy + 0.6, ez + 0.6), '#1B191C', p_head, normal_local=nf)
    mz = h0 + hh * 0.2
    decal_pt(M, (0, fy + (2.3 if look.get('beard') else 0.2), mz), 'mouth', look.get('mouth', '#A65845'), p_head, nf)
    if look.get('blush'):
        for sx in (-1, 1):
            decal_pt(M, (sx * hw * 0.34, fy + 0.2, h0 + hh * 0.3), 'blush', '#EBA08E', p_head, nf)
    for pt in look.get('piercings', []):
        decal_pt(M, pt, 'dot', '#E8E6DE', p_head, None)
    PEOPLE.append(dict(key=key, M=[list(r) for r in M], parts=[p_body, p_head, p_hair]))


# hair styles ------------------------------------------------------
def hair_curly(key, M, p, c, hw, hd, h0, h1, s):
    o = 1.8 * s
    box(key + 'hcap', (-hw / 2 - o, -hd / 2 - o, h1 - 9 * s), (hw / 2 + o, hd / 2 + o, h1 + 4 * s), c, p, M, bevel=6 * s, bevel_top=True)
    box(key + 'hback', (-hw / 2 - o, -hd / 2 - o, h0 + 9 * s), (hw / 2 + o, -hd / 2 + 8 * s, h1), c, p, M, bevel=3 * s)
    for sx in (-1, 1):
        lo = sx * (hw / 2 + o)
        box(key + f'hside{sx}', (min(lo, sx * (hw / 2 - 3)), -hd / 2, h0 + hh_frac(h0, h1, 0.5)), (max(lo, sx * (hw / 2 - 3)), hd / 2 - 7 * s, h1), c, p, M)
    # curls: bumps over the top and fringe
    bumps = [(-12, -6, 0), (2, -10, 1), (12, 2, 0), (-5, 8, 1), (8, 11, 0), (-13, 12, 1), (0, 0, 2), (14, -11, 1)]
    for k, (bx, by, bz) in enumerate(bumps):
        box(key + f'curl{k}', ((bx - 4.5) * s, (by - 4.5) * s, h1 + (1 + bz * 1.5) * s), ((bx + 4.5) * s, (by + 4.5) * s, h1 + (6.5 + bz * 1.5) * s),
            c, p, M, bevel=1.8 * s)
    for k, fx in enumerate((-11, -3, 6, 13)):
        box(key + f'fringe{k}', ((fx - 4.5) * s, hd / 2 - 2 * s, h1 - (12 + (k % 2) * 3) * s), ((fx + 4.5) * s, hd / 2 + o + 0.6, h1 - 2), c, p, M, bevel=1.5 * s)


def hh_frac(h0, h1, f):
    return (h1 - h0) * f


def hair_shoulder(key, M, p, c, hw, hd, h0, h1, s):
    o = 1.6 * s
    box(key + 'hcap', (-hw / 2 - o, -hd / 2 - o, h1 - 8 * s), (hw / 2 + o, hd / 2 + o, h1 + 2.5 * s), c, p, M, bevel=6 * s, bevel_top=True)
    box(key + 'hback', (-hw / 2 - o - 1, -hd / 2 - o - 1, h0 - 13 * s), (hw / 2 + o + 1, -hd / 2 + 9 * s, h1 - 2), c, p, M, bevel=3 * s)
    for sx in (-1, 1):
        lo = sx * (hw / 2 + o + 1)
        box(key + f'hside{sx}', (min(lo, sx * (hw / 2 - 2.5)), -hd / 2, h0 - 11 * s), (max(lo, sx * (hw / 2 - 2.5)), hd / 2 + o, h1 - 3),
            c, p, M, bevel=1.5 * s)
    # side part fringe
    box(key + 'fringe', (-hw / 2 - o, hd / 2 - 3 * s, h1 - 9 * s), (hw * 0.12, hd / 2 + o + 0.6, h1 - 1), c, p, M, bevel=1.5 * s)
    box(key + 'fringe2', (hw * 0.12, hd / 2 - 3 * s, h1 - 7 * s), (hw / 2 + o, hd / 2 + o + 0.6, h1 - 1), c, p, M)


def hair_ear(key, M, p, c, hw, hd, h0, h1, s):
    o = 1.3 * s
    for k, (bx, by, bz) in enumerate([(-9, -8, 0), (6, -12, 1), (12, 3, 0), (-12, 6, 1), (0, 10, 0)]):
        box(key + f'tuft{k}', ((bx - 5) * s, (by - 5) * s, h1 + 1 * s), ((bx + 5) * s, (by + 5) * s, h1 + (4.5 + bz * 1.5) * s),
            c, p, M, bevel=2 * s, bevel_top=True)
    box(key + 'nape', (-hw / 2 + 3, -hd / 2 - o - 1, h0 + 1 * s), (hw / 2 - 3, -hd / 2 + 6 * s, h0 + 9 * s), c, p, M, bevel=2.5 * s)
    box(key + 'hcap', (-hw / 2 - o, -hd / 2 - o, h1 - 8 * s), (hw / 2 + o, hd / 2 + o, h1 + 3.5 * s), c, p, M, bevel=6 * s, bevel_top=True)
    box(key + 'hback', (-hw / 2 - o, -hd / 2 - o, h0 + 4 * s), (hw / 2 + o, -hd / 2 + 10 * s, h1 - 2), c, p, M, bevel=3 * s)
    for sx in (-1, 1):
        lo = sx * (hw / 2 + o)
        box(key + f'hside{sx}', (min(lo, sx * (hw / 2 - 2.5)), -hd / 2, h0 + 6 * s), (max(lo, sx * (hw / 2 - 2.5)), hd / 2 - 3 * s, h1 - 2),
            c, p, M, bevel=1.5 * s)
    for k, fx in enumerate((-12, -4, 4, 12)):
        box(key + f'fringe{k}', ((fx - 4.6) * s, hd / 2 - 3 * s, h1 - (10.5 - k * 1.5) * s), ((fx + 4.6) * s, hd / 2 + o + 0.6, h1 - 1), c, p, M,
            bevel=1.2 * s)


def hair_short(key, M, p, c, hw, hd, h0, h1, s):
    o = 0.8 * s
    box(key + 'hcap', (-hw / 2 - o, -hd / 2 - o, h1 - 6 * s), (hw / 2 + o, hd / 2 + o, h1 + 1.8 * s), c, p, M, bevel=7 * s, bevel_top=True)
    box(key + 'hback', (-hw / 2 - o, -hd / 2 - o, h0 + 17 * s), (hw / 2 + o, -hd / 2 + 8 * s, h1 - 2), c, p, M, bevel=4 * s)
    for sx in (-1, 1):
        lo = sx * (hw / 2 + o)
        box(key + f'hside{sx}', (min(lo, sx * (hw / 2 - 2)), -hd / 2 + 3, h0 + 22 * s), (max(lo, sx * (hw / 2 - 2)), hd / 2 - 8 * s, h1 - 2), c, p, M)
    box(key + 'fringe', (-hw / 2 - o, hd / 2 - 3 * s, h1 - 9 * s), (hw / 2 + o, hd / 2 + o + 0.4, h1 - 1), c, p, M)


# torsos ------------------------------------------------------------
def torso_matteo(M, lo, hi, p, s):
    zc = lo[2] + (hi[2] - lo[2]) * 0.52
    box('m-t1', lo, (hi[0], hi[1], zc), 'm-teal', p, M, bevel=2)
    box('m-t2', (lo[0], lo[1], zc), hi, 'm-white', p, M, bevel=2)
    # zip and collar
    box('m-zip', (-0.6, hi[1], lo[2] + 2), (0.6, hi[1] + 0.5, hi[2] - 3), 'plastic', p, M)
    box('m-coll', (lo[0] + 6, lo[1] + 2, hi[2] - 1), (hi[0] - 6, hi[1] + 0.6, hi[2] + 3), 'm-teal', p, M, bevel=1.5)
    box('m-band', (lo[0] - 0.3, lo[1] - 0.3, lo[2]), (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3.5), 'm-teal', p, M, bevel=2)


def torso_chiara(M, lo, hi, p, s):
    box('c-t', lo, hi, 'c-tee', p, M, bevel=2)
    box('c-neck', (-5 * s, hi[1] - 1, hi[2] - 5 * s), (5 * s, hi[1] + 0.3, hi[2]), 'skin', p, M)


def torso_francesco(M, lo, hi, p, s):
    n = 9
    hz = (hi[2] - lo[2]) / n
    for k in range(n):
        g = 'z-navy' if k % 2 else 'z-white'
        box(f'z-t{k}', (lo[0], lo[1], lo[2] + k * hz), (hi[0], hi[1], lo[2] + (k + 1) * hz), g, p, M, bevel=2)
    box('z-coll', (lo[0] + 6, hi[1] - 3, hi[2] - 4), (hi[0] - 6, hi[1] + 0.6, hi[2] + 1.5), 'z-white', p, M)
    for k in range(4):
        box(f'z-btn{k}', (-0.6, hi[1], lo[2] + 4 + k * 8), (0.6, hi[1] + 0.6, lo[2] + 5.4 + k * 8), 'z-navy', p, M)


def torso_taha(M, lo, hi, p, s):
    box('t-tee', (-6 * s, hi[1] - 2, lo[2] + 4), (6 * s, hi[1] + 0.4, hi[2]), 't-tee', p, M)
    for sx in (-1, 1):
        a, b = (lo[0], -6 * s) if sx < 0 else (6 * s, hi[0])
        box(f't-j{sx}', (a, lo[1], lo[2]), (b, hi[1] + 0.8, hi[2]), 't-leather', p, M, bevel=2)
    box('t-jb', (lo[0], lo[1], lo[2]), (hi[0], hi[1] - 2, hi[2]), 't-leather', p, M, bevel=2)
    for sx in (-1, 1):
        box(f't-lap{sx}', (sx * 6 * s - 2.5, hi[1] + 0.5, hi[2] - 13 * s), (sx * 6 * s + 2.5, hi[1] + 1.4, hi[2]), 't-leather', p, M)
    box('t-coll', (lo[0] + 3, lo[1] - 0.5, hi[2] - 2), (hi[0] - 3, lo[1] + 6, hi[2] + 4), 't-leather', p, M, bevel=1.5)


def torso_desensi(M, lo, hi, p, s):
    n = 8
    hz = (hi[2] - lo[2]) / n
    for k in range(n):
        g = 'd-check' if k % 3 == 1 else 'd-flan'
        box(f'd-t{k}', (lo[0], lo[1], lo[2] + k * hz), (hi[0], hi[1], lo[2] + (k + 1) * hz), g, p, M, bevel=2)
    # vertical check bands (slightly proud)
    for k, fx in enumerate((-0.32, 0.05, 0.38)):
        x = (hi[0] - lo[0]) * fx
        box(f'd-v{k}', (x - 1.6, hi[1], lo[2]), (x + 1.6, hi[1] + 0.5, hi[2]), 'd-check', p, M)
        box(f'd-vb{k}', (x - 1.6, lo[1] - 0.5, lo[2]), (x + 1.6, lo[1], hi[2]), 'd-check', p, M)
    for k, fy in enumerate((-0.2, 0.25)):
        y = (hi[1] - lo[1]) * fy
        for sx in (-1, 1):
            xx = hi[0] if sx > 0 else lo[0]
            box(f'd-s{k}{sx}', (min(xx, xx + sx * 0.5), y - 1.6, lo[2]), (max(xx, xx + sx * 0.5), y + 1.6, hi[2]), 'd-check', p, M)
    box('d-coll', (lo[0] + 5, hi[1] - 3, hi[2] - 4), (hi[0] - 5, hi[1] + 0.8, hi[2] + 1.5), 'd-flan', p, M)
    for k in range(4):
        box(f'd-btn{k}', (-0.7, hi[1] + 0.3, lo[2] + 5 + k * 10), (0.7, hi[1] + 0.9, lo[2] + 6.4 + k * 10), 'mug-w', p, M)


LOOKS = {
    'matteo': dict(torso=torso_matteo, pants='m-pants', shoe='sneak', sole='sole', sleeve='m-white', cuff='m-teal',
                   hair='hair-m', hairfn=hair_curly, brow='#2A1E1B'),
    'chiara': dict(torso=torso_chiara, pants='c-pants', shoe='vans', sole='sneak', sleeve='c-tee', cuff='skin',
                   hair='hair-c', hairfn=hair_shoulder, hair_o=2.6, glasses='round', brow='#4E3324', blush=True, mouth='#B5605A'),
    'francesco': dict(torso=torso_francesco, pants='z-pants', shoe='shoe-d', sleeve='z-white', cuff='z-navy',
                hair='hair-z', hairfn=hair_ear, hair_o=1.3, strand='#4F4246', glasses='square', brow='#221B1D'),
    'taha': dict(torso=torso_taha, pants='t-jeans', shoe='shoe-d', sleeve='t-leather', skin='skin2',
                 hair='hair-t', hairfn=hair_short, hair_o=0.8, strand='#4A4146', glasses='square', beard='hair-t', brow='#1F1A1C', mouth='#7C4D39'),
    'desensi': dict(torso=torso_desensi, pants='d-jeans', shoe='d-shoe', sleeve='d-flan', glasses='square',
                    beard='beard-s', brow='#49392E', mouth='#7C4D39', pose='point'),
}

# ---------------------------------------------------------------- place
CY_TOP, CY_BOT = 85, 295
seats = {1: (45, CY_TOP, 90), 2: (125, CY_TOP, 90), 6: (45, CY_BOT, 270), 7: (125, CY_BOT, 270)}
who = {1: ('matteo', 1.75), 2: ('chiara', 1.50), 6: ('francesco', 1.88), 7: ('taha', 1.78)}
for n, (x, y, f) in seats.items():
    M = frame(x, y, f)
    chair(f'chair{n}', M, bag=(n == 6))
    key, hm = who[n]
    look = dict(LOOKS[key])
    if key == 'francesco':
        s = (hm / 1.75 * 130) / 130.0
        hw, hd = 35 * s, 32 * s
        h0 = 48 + 37 * s + 0.5
        look['piercings'] = [(hw / 2 + 1.7, 0, h0 + 42 * s * 0.38), (-hw / 2 - 1.7, 0, h0 + 42 * s * 0.38),
                             (hw * 0.21 + 3.2, hd / 2 + 0.3, h0 + 42 * s * 0.58)]
    person(key, M, hm, look)
    # desk props, local y = distance from the chair centre towards the desk
    if n == 7:
        laptop(f'lap{n}', M, y=37)
        mug(f'mug{n}', M, -30, 40, 'mug-w')
        papers(f'pap{n}', M, 30, 52, ang=-10, n=2)
    else:
        ultrawide(f'mon{n}', M, y=64)
        keyboard(f'kbd{n}', M, y=36)
        mouse(f'mouse{n}', M, 31, 36)
        cable(f'cab{n}', M, 6, 74, 101 if n in (1, 2) else 101, 0)
    if n == 1:
        mug('mug1', M, -30, 48, 'mug-r')
        papers('pap1', M, -26, 70, ang=12, n=3)
    if n == 2:
        mug('mug2', M, 30, 52, 'mug-y')
    if n == 6:
        mug('mug6', M, -31, 45, 'mug-w')
        papers('pap6', M, 30, 62, ang=-6, n=2)

# De Sensi at the right end of the whiteboard, presenting to the room
M = frame(186, 34, 68)
person('desensi', M, 1.98, dict(LOOKS['desensi']), seated=False)

# ---------------------------------------------------------------- camera
cam_data = bpy.data.cameras.new('cam')
cam_data.type = 'ORTHO'
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.rotation_euler = (math.pi / 2 - ELEV, 0, AZ)
bpy.context.view_layer.update()
rot = cam.rotation_euler.to_matrix()
right, up, back = rot.col[0], rot.col[1], rot.col[2]
fwd = -back

# framing points (room coords)
pts = [B(0, 0, 214), B(4, 372, -2), B(222, 30, 160), B(175, 338, 0), B(0, 330, 150), B(222, 30, 0)]
if VIEW == 2:
    pts = [B(-10, -10, -10), B(14, 362, 182), B(190, 30, 165), B(175, 340, 0), B(232, 0, -10), B(0, 380, -10)]
us = [p.dot(right) for p in pts]
vs = [p.dot(up) for p in pts]
umin, umax, vmin, vmax = min(us), max(us), min(vs), max(vs)
cmpx = 1.32  # same scale in both views
cam_data.ortho_scale = cmpx * W
centre = right * ((umin + umax) / 2) + up * ((vmin + vmax) / 2)
cam.location = centre + back * 3000
cam_data.clip_start = 1
cam_data.clip_end = 8000
bpy.context.view_layer.update()
print('cm per art pixel', round(cmpx, 3))

# ---------------------------------------------------------------- per-view tones
cam_loc = cam.location.copy()
right_h = Vector((right.x, right.y, 0)).normalized()
to_cam_h = Vector((back.x, back.y, 0)).normalized()
dmin, dmax = 1e9, -1e9
for ob, g in OBJS:
    me = ob.data
    for poly in me.polygons:
        n = poly.normal
        if n.z > 0.45:
            t = 0
        else:
            sr = Vector((n.x, n.y, 0)).dot(right_h)
            if sr < -0.3:
                t = 1
            elif sr > 0.3:
                t = 2
            else:
                t = 0 if n.dot(to_cam_h) > 0 else 1
        poly.material_index = t
    for v in me.vertices:
        d = (v.co - cam_loc).dot(fwd)
        dmin, dmax = min(dmin, d), max(dmax, d)
dmin -= 1
dmax += 1
for ob, g in OBJS:
    me = ob.data
    attr = me.color_attributes.new('depth', 'FLOAT_COLOR', 'POINT')
    for i, v in enumerate(me.vertices):
        d = ((v.co - cam_loc).dot(fwd) - dmin) / (dmax - dmin)
        attr.data[i].color = (d, d, d, 1.0)
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = me.color_attributes.active_color_index


# ---------------------------------------------------------------- render passes
def render(name, color_type, depth16=False):
    sh.color_type = color_type
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'BW' if depth16 else 'RGBA'
    scene.render.image_settings.color_depth = '16' if depth16 else '8'
    scene.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)


render('part', 'OBJECT')
render('code', 'MATERIAL')
render('depth', 'VERTEX', depth16=True)
for ob, g in OBJS:
    ob.hide_render = not PARTS[ob['part'] - 1].get('person')
render('ppart', 'OBJECT')
render('pcode', 'MATERIAL')
render('pdepth', 'VERTEX', depth16=True)


# ---------------------------------------------------------------- meta
def proj(p):
    p = Vector(p)
    u = (p.dot(right) - centre.dot(right)) / cmpx + W / 2
    v = H / 2 - (p.dot(up) - centre.dot(up)) / cmpx
    d = ((p - cam_loc).dot(fwd) - dmin) / (dmax - dmin)
    return [u, v, d]


dec = []
for d in DECALS:
    if d['n'] is not None and Vector(d['n']).dot(back) <= 0.05:
        continue
    e = dict(d)
    e['a'] = proj(d['a'])
    if 'b' in d:
        e['b'] = proj(d['b'])
    dec.append(e)

meta = dict(W=W, H=H, view=VIEW, cmpx=cmpx, depth_range=[dmin, dmax],
            groups={g: G[g] for g in GROUPS}, group_order=GROUPS, parts=PARTS, decals=dec)
with open(os.path.join(OUT, 'meta.json'), 'w') as f:
    json.dump(meta, f)
print('parts', len(PARTS), 'objects', len(OBJS), 'decals', len(dec))
