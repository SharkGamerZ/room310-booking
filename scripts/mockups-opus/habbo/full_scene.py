"""Room 310, the full room, Habbo-like pixel art. Blender half.

Builds the whole room (walls, window, door recess, cupboards, 5 desks, 10
chairs, the passage objects) and the 11 avatars as low-poly boxes, then
renders ID passes with Workbench (no AA): part id, material code (group x
tone), depth, plus the same three passes for the people alone (see-through
heads behind monitors). full_post.py paints the passes into pixel art.

Run:
  nice -n 19 blender -b --threads 2 --factory-startup -P full_scene.py -- \
      <room|people> <view 0..3> <outdir> <W> <H> <cmpx|0 = fit width>

Room coords: cm, x along the window wall, y towards the door, z up, origin at
the inside top-left corner (layout.ts minus the 42 cm caption offset).
Blender coords: X = x, Y = -y.
"""
import bpy
import bmesh
import json
import math
import os
import sys
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
MODE = argv[0]
VIEW = int(argv[1])
OUT = argv[2]
W, H = int(argv[3]), int(argv[4])
CMPX = float(argv[5])
os.makedirs(OUT, exist_ok=True)

ELEV = math.radians(30.0)  # exact 2:1 ground lines
AZ = math.radians(45 + 90 * VIEW)

# ---------------------------------------------------------------- colours
# group: (light, mid, dark, outline)
G = {
    'floor': ('#E3D7B8', '#CDBF9C', '#A89A7C', '#7E735C'),
    'grout': ('#D3C5A3', '#D3C5A3', '#D3C5A3', '#D3C5A3'),
    'shadow': ('#C9BB98', '#C9BB98', '#C9BB98', '#C9BB98'),
    'pshadow': ('#B4B7AE', '#B4B7AE', '#B4B7AE', '#B4B7AE'),
    'wall': ('#F3F1E8', '#E2E0D6', '#C9C8BE', '#8B8D89'),
    'red': ('#A24E5C', '#86404B', '#6B2F3B', '#3C2029'),
    'panel': ('#EDEBE2', '#D8D6CC', '#BDBCB3', '#8B8D89'),
    'cupb': ('#F7F6F0', '#E6E5DD', '#CFCEC6', '#8E908B'),
    'cupdk': ('#DAD8CE', '#C4C2B8', '#AAA89F', '#7C7B74'),
    'glass': ('#A8D4E8', '#93C3DB', '#7DAFC9', '#4F7F98'),
    'sky': ('#CFE6EE', '#BCD9E4', '#A8CAD7', '#7896A3'),
    'blind': ('#F1EFE6', '#DDDBD1', '#C4C2B8', '#8D8B83'),
    'alu': ('#D5DADB', '#B3BBBE', '#939DA2', '#5E676C'),
    'desk': ('#F6F6F0', '#DADDD8', '#BCC0BC', '#7F8586'),
    'chair': ('#C9716B', '#A85652', '#874341', '#552829'),
    'chairk': ('#55595E', '#3E4247', '#2E3135', '#141618'),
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
    'mug-b': ('#5C8FC9', '#4776AE', '#385E8C', '#203858'),
    'coat': ('#6F8A5A', '#5A7449', '#475D3A', '#2B3A23'),
    'scarf': ('#D9A24A', '#BD8536', '#9A6A2A', '#5E3F17'),
    'plum': ('#8E4F9E', '#743E82', '#5B3066', '#33173A'),
    'plumcap': ('#E8E0EE', '#CFC4D8', '#B3A6BF', '#6E6278'),
    'crate': ('#6C8C6A', '#577456', '#455D44', '#26352A'),
    'tree': ('#4F8C4B', '#3D733C', '#2E5A2F', '#173319'),
    'pot': ('#C4523E', '#A44133', '#833428', '#4D1C15'),
    'star': ('#F7D45A', '#E9BB3A', '#C99A26', '#7A5A10'),
    'pc': ('#3A3F45', '#2A2E33', '#1F2226', '#0B0C0E'),
    'pcfront': ('#2F343A', '#24282D', '#1A1D21', '#0B0C0E'),
    'label': ('#F4F1E4', '#E2DFD2', '#CAC7BA', '#8C8A80'),
    'orange': ('#E8893A', '#CC7029', '#A8581E', '#64320F'),
    'plant': ('#6BAF5C', '#56954A', '#437A3A', '#244722'),
    'bag-k': ('#4A4E55', '#363A40', '#282B30', '#111214'),
    'bag-b': ('#5F7EA6', '#4C698E', '#3D5574', '#213248'),
    'radiator': ('#F4F3EE', '#E1E0DA', '#C8C7C1', '#8F8E89'),
    # people: skin
    'skin': ('#F6D2B4', '#E8B592', '#CE9472', '#9A5F45'),
    'skin-o': ('#EFC4A0', '#DDA882', '#C18A66', '#8C5940'),
    'skin-t': ('#D9A47C', '#C08A63', '#A0704E', '#6E4632'),
    'lip': ('#C07563', '#C07563', '#C07563', '#C07563'),
    # hair
    'h-lor': ('#4A362C', '#3A2A23', '#2C201B', '#140E0B'),
    'h-mat': ('#4E372C', '#3D2B23', '#2E201A', '#150E0B'),
    'h-chi': ('#8A5E40', '#724C33', '#5C3C28', '#321F13'),
    'h-francesco': ('#3B2F33', '#2C2326', '#211A1C', '#0D0A0B'),
    'h-vla': ('#6E4C34', '#5A3D2A', '#483021', '#271910'),
    'h-eli': ('#3A2B24', '#2C201B', '#211814', '#0E0A08'),
    'h-mar': ('#6E5038', '#5A412D', '#483323', '#271A10'),
    'h-and': ('#B48E5E', '#9A774B', '#7E603B', '#4A361E'),
    'b-and': ('#8E6C44', '#7A5B38', '#654A2D', '#3A2915'),
    'h-tah': ('#2E2729', '#221C1E', '#191416', '#080607'),
    'h-des': ('#5A4636', '#4A392C', '#3B2D23', '#1F1711'),
    'h-des2': ('#8A7564', '#7A6656', '#6A5848', '#3E3128'),
    'h-sav': ('#3E2E26', '#30231D', '#241A16', '#100B09'),
    'stubble': ('#EFC4A0', '#DDA882', '#C18A66', '#8C5940'),
    'bandana': ('#2E2E33', '#232327', '#1A1A1E', '#08080A'),
    # clothes
    'l-navy': ('#3C4D73', '#2E3D5E', '#24304A', '#111829'),
    'l-teal': ('#3FB5BE', '#2E9AA3', '#247C84', '#11434A'),
    'l-sky': ('#9FDCE6', '#86C6D2', '#6CAAB6', '#3A6E78'),
    'l-pants': ('#DCD8CA', '#C7C3B4', '#ADA999', '#77746A'),
    'm-teal': ('#93ABAC', '#7A9395', '#627A7D', '#3E4F52'),
    'm-white': ('#F5F5EF', '#DEDFD8', '#C5C8C1', '#8E918C'),
    'm-pants': ('#4A6E55', '#3A5A45', '#2D4737', '#172A20'),
    'sneak': ('#FBFBF6', '#E3E3DB', '#C9CAC2', '#8E918C'),
    'sole': ('#C9CAC2', '#B0B1A9', '#97988F', '#6A6B65'),
    'c-tee': ('#FAFAF5', '#E6E6DF', '#CDCEC7', '#93968F'),
    'c-pants': ('#3D3D42', '#2F2F34', '#242428', '#0F0F11'),
    'vans': ('#8FA095', '#76877C', '#606F66', '#3A453E'),
    'z-white': ('#F2F1EA', '#DCDBD3', '#C3C3BB', '#8A8C86'),
    'z-navy': ('#2F3D57', '#263249', '#1D263A', '#0C1220'),
    'z-pants': ('#35353A', '#29292E', '#1F1F23', '#0D0D0F'),
    'boot': ('#2E2B2B', '#211F1F', '#181616', '#060505'),
    'boot-y': ('#E2C24E', '#E2C24E', '#E2C24E', '#E2C24E'),
    'denim': ('#6F93B8', '#5A7EA3', '#486887', '#2A3F57'),
    'gorilla': ('#4A4548', '#363134', '#262224', '#0E0C0D'),
    'gface': ('#9C8A7C', '#857466', '#6E5F53', '#3E342D'),
    'v-black': ('#3A3A3F', '#2B2B30', '#212125', '#0B0B0D'),
    'v-khaki': ('#D2AE7C', '#BB9665', '#9D7B4F', '#634B2C'),
    'grey-shoe': ('#9EA2A5', '#868A8D', '#6F7376', '#3F4244'),
    'e-blazer': ('#34343A', '#28282D', '#1E1E22', '#09090B'),
    'e-shirt': ('#7A2F38', '#64262E', '#4F1E24', '#2A0F13'),
    'jeans': ('#4F6A8E', '#415A7A', '#344963', '#1C2839'),
    'k-tee': ('#A9A9A6', '#929290', '#7B7B79', '#4A4A48'),
    'k-long': ('#303034', '#252528', '#1C1C1F', '#09090A'),
    'k-cargo': ('#77756F', '#64625D', '#52504C', '#2D2C29'),
    'k-bag': ('#2A2A2E', '#1F1F22', '#17171A', '#060607'),
    'neon': ('#CFE84E', '#BCD43E', '#A3B932', '#5E6C18'),
    'a-hood': ('#9CC3E2', '#84ACCD', '#6E95B5', '#3E5F7A'),
    'a-jeans': ('#BCCBDA', '#A5B6C8', '#8DA0B3', '#5A6C7E'),
    'a-print': ('#7ED36A', '#7ED36A', '#7ED36A', '#7ED36A'),
    'shoe-kw': ('#2E2E30', '#222224', '#19191B', '#070708'),
    't-leather': ('#4B4548', '#2F2B2D', '#232022', '#0A090A'),
    't-tee': ('#9EA3A6', '#868B8E', '#6F7477', '#3E4244'),
    'd-flan': ('#B9864A', '#9E6E39', '#7F582C', '#4A3017'),
    'd-jeans': ('#5677A0', '#46658A', '#385272', '#1F2F45'),
    'd-shoe': ('#7A5638', '#62442C', '#4E3623', '#2A1C11'),
    's-tee': ('#8DB3D3', '#779DBE', '#6386A5', '#36546E'),
    's-pants': ('#DDD0B2', '#C8BA9B', '#AE9F80', '#766A50'),
    'banana': ('#F2D33C', '#E2BE2A', '#C49F1E', '#6E5810'),
}
GROUPS = list(G.keys())
# screen-space fabric patterns painted by full_post.py
PATTERNS = {
    'm-white': ['speckle', '#3E5C88', '#2A2E33', '#7A9395'],
    'd-flan': ['check', 4, '#3B4A6B', '#E2C36A', '#2A2F3C'],
    'e-shirt': ['check', 3, '#3A1A1E', '#9A4048', '#2A1214'],
    'k-tee': ['print'],
    'bandana': ['paisley'],
    'h-mat': ['curly'], 'h-lor': ['curly'], 'h-vla': ['curly'], 'h-sav': ['curly'], 'h-eli': ['curly'],
    'h-and': ['strands'], 'h-chi': ['strands'], 'h-mar': ['strands'], 'h-francesco': ['strands'],
    'stubble': ['stubble', '#CDA083'],
}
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

# camera first: its axes decide which walls are cut and how people face
cam_data = bpy.data.cameras.new('cam')
cam_data.type = 'ORTHO'
cam = bpy.data.objects.new('cam', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.rotation_euler = (math.pi / 2 - ELEV, 0, AZ)
bpy.context.view_layer.update()
rot = cam.rotation_euler.to_matrix()
right, up, back = rot.col[0].copy(), rot.col[1].copy(), rot.col[2].copy()
fwd = -back
right_h = Vector((right.x, right.y, 0)).normalized()
to_cam_h = Vector((back.x, back.y, 0)).normalized()
TO_CAM_ROOM = (to_cam_h.x, -to_cam_h.y)
RIGHT_ROOM = (right_h.x, -right_h.y)

PARTS = []
OBJS = []
DECALS = []
TAGS = []
PEOPLE = []
WHO = [None]


def new_part(name, **flags):
    PARTS.append(dict(name=name, who=WHO[0], **flags))
    return len(PARTS)


def B(x, y, z):
    return Vector((x, -y, z))


def _finish(bm, name, group, part, facing=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    for t in range(3):
        me.materials.append(mat_for(group, t))
    ob.color = ((part % 256) / 255.0, (part // 256) / 255.0, 0.0, 1.0)
    ob['part'] = part
    if facing is not None:
        ob['facing'] = list(facing)
    OBJS.append((ob, group))
    return ob


def _bevel(bm, edges, off, seg):
    if edges and off > 0:
        bmesh.ops.bevel(bm, geom=edges, offset=off, segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)


def box(name, lo, hi, group, part, M=None, bevel=0.0, bevel_top=False, rv=0.0, rt=0.0, rb=0.0, seg=1,
        cuts=None, facing=None):
    """Box lo..hi in frame M. bevel/bevel_top: old one-step chamfer. rv, rt, rb:
    rounded vertical / top / bottom edges with seg segments. cuts: local boxes
    whose faces are removed (hair shells)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    lo, hi = Vector(lo), Vector(hi)
    for v in bm.verts:
        v.co = Vector((lo.x if v.co.x < 0 else hi.x, lo.y if v.co.y < 0 else hi.y, lo.z if v.co.z < 0 else hi.z))
    if bevel > 0:
        rv, seg = bevel, 1
        if bevel_top:
            rt = bevel
    if rv > 0:
        es = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) > 1e-6]
        _bevel(bm, es, min(rv, (hi.x - lo.x) / 2 - 0.01, (hi.y - lo.y) / 2 - 0.01), seg)
    if rt > 0:
        es = [e for e in bm.edges if abs(e.verts[0].co.z - hi.z) < 1e-4 and abs(e.verts[1].co.z - hi.z) < 1e-4]
        _bevel(bm, es, rt, seg)
    if rb > 0:
        es = [e for e in bm.edges if abs(e.verts[0].co.z - lo.z) < 1e-4 and abs(e.verts[1].co.z - lo.z) < 1e-4]
        _bevel(bm, es, rb, seg)
    if cuts:
        for clo, chi in cuts:
            for axis in range(3):
                for val in (clo[axis], chi[axis]):
                    no = Vector((0, 0, 0))
                    no[axis] = 1
                    co = Vector((0, 0, 0))
                    co[axis] = val
                    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
                    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
            dead = []
            for f in bm.faces:
                c = f.calc_center_median()
                if all(clo[a] - 1e-3 < c[a] < chi[a] + 1e-3 for a in range(3)):
                    dead.append(f)
            bmesh.ops.delete(bm, geom=dead, context='FACES')
    if M is not None:
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    return _finish(bm, name, group, part, facing)


def rbox(name, x0, y0, z0, x1, y1, z1, group, part, **kw):
    return box(name, (x0, -y1, z0), (x1, -y0, z1), group, part, **kw)


def cyl(name, c, r, h, group, part, M=None, seg=8, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h,
                          matrix=Matrix.Translation(Vector(c) + Vector((0, 0, h / 2))) @ Matrix.Rotation(math.pi / seg, 4, 'Z'))
    if M is not None:
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts)
    return _finish(bm, name, group, part)


def frame(x, y, facing_deg):
    """Local frame at room (x, y): local +y = facing (room degrees, 0 = +x, 90 = +y)."""
    a = math.radians(facing_deg)
    f = Vector((math.cos(a), -math.sin(a), 0))
    r = f.cross(Vector((0, 0, 1)))
    M = Matrix(((r.x, f.x, 0, 0), (r.y, f.y, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
    return Matrix.Translation(B(x, y, 0)) @ M


def decal_line(M, p0, p1, color, part, normal_local=None):
    DECALS.append(dict(kind='line', a=list(M @ Vector(p0)), b=list(M @ Vector(p1)), color=color, part=part,
                       n=list(M.to_3x3() @ Vector(normal_local)) if normal_local else None))


def decal_pt(M, p, stamp, color, part, normal_local=None):
    DECALS.append(dict(kind='pt', a=list(M @ Vector(p)), stamp=stamp, color=color, part=part,
                       n=list(M.to_3x3() @ Vector(normal_local)) if normal_local else None))


def tag(text, p):
    TAGS.append(dict(text=text, a=list(p)))


I = Matrix.Identity(4)

# ---------------------------------------------------------------- room
RW, RD = 600, 380
WALL_H = 250
CUT_H = 12
WT = 10
DOOR_X0, DOOR_X1, REC_D = 243, 358, 80


def is_back(nx, ny):
    """A wall whose inward normal points at the camera is a back wall."""
    return nx * TO_CAM_ROOM[0] + ny * TO_CAM_ROOM[1] > 0


if MODE == 'room':
    back_left, back_top = is_back(1, 0), is_back(0, 1)
    back_right, back_bot = is_back(-1, 0), is_back(0, -1)
    hl = WALL_H if back_left else CUT_H
    ht = WALL_H if back_top else CUT_H
    hr = WALL_H if back_right else CUT_H
    hb = WALL_H if back_bot else CUT_H

    p_floor = new_part('floor')
    rbox('floor', 0, 0, -10, RW, RD, 0, 'floor', p_floor)
    rbox('floor-rec', DOOR_X0, RD, -10, DOOR_X1, RD + REC_D, 0, 'floor', p_floor)
    TILE, gw = 40, 3.0
    for i in range(1, RW // TILE + 1):
        x = i * TILE
        if x < RW:
            rbox(f'grx{i}', x - gw / 2, 0, 0, x + gw / 2, RD, 0.05, 'grout', p_floor)
        if DOOR_X0 < x < DOOR_X1:
            rbox(f'grxr{i}', x - gw / 2, RD, 0, x + gw / 2, RD + REC_D, 0.05, 'grout', p_floor)
    for j in range(1, (RD + REC_D) // TILE + 1):
        y = j * TILE
        if y < RD:
            rbox(f'gry{j}', 0, y - gw / 2, 0, RW, y + gw / 2, 0.06, 'grout', p_floor)
        elif y < RD + REC_D:
            rbox(f'gryr{j}', DOOR_X0, y - gw / 2, 0, DOOR_X1, y + gw / 2, 0.06, 'grout', p_floor)

    def shadow(name, x0, y0, x1, y1):
        rbox(name, x0, y0, 0, x1, y1, 0.12, 'shadow', p_floor)

    # left wall (dark red) and right wall
    p_red = new_part('redwall')
    rbox('redwall', -WT, -WT, -10, 0, RD + WT, hl, 'red', p_red)
    p_rw = new_part('rightwall')
    rbox('rightwall', RW, -WT, -10, RW + WT, RD + WT, hr, 'wall', p_rw)
    # protection panels on both side walls
    p_pan = new_part('panels')
    if back_left:
        rbox('panelL', 0, 0, 75, 1.8, 345 if back_bot else RD, 110, 'panel', p_pan)
    if back_right:
        rbox('panelR', RW - 1.8, 0, 75, RW, 345 if back_bot else RD, 110, 'panel', p_pan)

    # top wall with the window
    WX0, WX1, WZ0, WZ1 = 245, 363, 80, 240
    p_tw = new_part('topwall')
    if back_top:
        rbox('tw-a', -WT, -WT, -10, WX0, 0, ht, 'wall', p_tw)
        rbox('tw-b', WX1, -WT, -10, RW + WT, 0, ht, 'wall', p_tw)
        rbox('tw-c', WX0, -WT, -10, WX1, 0, WZ0, 'wall', p_tw)
        rbox('tw-d', WX0, -WT, WZ1, WX1, 0, ht, 'wall', p_tw)
        p_win = new_part('window', nooutline_inner=True)
        rbox('win-sky', WX0, -WT, WZ0, WX1, -WT + 1, WZ1, 'sky', p_win)
        rbox('win-frame-l', WX0, -6, WZ0, WX0 + 5, -2, WZ1, 'alu', p_win)
        rbox('win-frame-r', WX1 - 5, -6, WZ0, WX1, -2, WZ1, 'alu', p_win)
        rbox('win-frame-m', (WX0 + WX1) / 2 - 2, -6, WZ0, (WX0 + WX1) / 2 + 2, -2, WZ1, 'alu', p_win)
        rbox('win-frame-t', WX0, -6, WZ1 - 5, WX1, -2, WZ1, 'alu', p_win)
        rbox('win-frame-b', WX0, -6, WZ0, WX1, -2, WZ0 + 5, 'alu', p_win)
        rbox('win-glass', WX0 + 5, -4.5, WZ0 + 5, WX1 - 5, -4, WZ1 - 5, 'glass', p_win)
        rbox('win-sill', WX0 - 4, 0, WZ0 - 3, WX1 + 4, 6, WZ0, 'wall', p_tw)
        # vertical blinds: slats turned 35 deg, a gap in the middle shows the sky
        p_bl = new_part('blinds')
        rbox('blind-rail', WX0 - 2, 1, WZ1 - 4, WX1 + 2, 6, WZ1, 'alu', p_bl)
        k = 0
        x = WX0 + 4
        while x < WX1 - 3:
            if not ((WX0 + WX1) / 2 - 16 < x < (WX0 + WX1) / 2 + 6):
                R = Matrix.Translation(B(x, 4, 0)) @ Matrix.Rotation(math.radians(70), 4, 'Z')
                box(f'slat{k}', (-4.6, -0.4, WZ0 + 6), (4.6, 0.4, WZ1 - 4), 'blind', p_bl, R)
                k += 1
            x += 9.5
        # radiator under the window
        p_rad = new_part('radiator')
        rbox('rad', 262, 1, 14, 346, 9, 64, 'radiator', p_rad)
        for i in range(10):
            xx = 266 + i * 8
            decal_line(I, B(xx, 9.05, 18), B(xx, 9.05, 60), '#C8C7C1', p_rad, normal_local=(0, -1, 0))
        rbox('rad-pipe', 340, 2, 0, 343, 5, 14, 'radiator', p_rad)
    else:
        rbox('topwall', -WT, -WT, -10, RW + WT, 0, ht, 'wall', p_tw)

    # bottom wall, door recess, glass door
    p_bw = new_part('bottomwall')
    rbox('bw-a', -WT, RD, -10, DOOR_X0, RD + WT, hb, 'wall', p_bw)
    rbox('bw-b', DOOR_X1, RD, -10, RW + WT, RD + WT, hb, 'wall', p_bw)
    p_rec = new_part('recess')
    hrl = hb if (not back_bot or is_back(1, 0)) else CUT_H
    hrr = hb if (not back_bot or is_back(-1, 0)) else CUT_H
    rbox('rec-l', DOOR_X0 - WT, RD + WT, -10, DOOR_X0, RD + REC_D + WT, hrl, 'wall', p_rec)
    rbox('rec-r', DOOR_X1, RD + WT, -10, DOOR_X1 + WT, RD + REC_D + WT, hrr, 'wall', p_rec)
    DX0, DX1 = 255.5, 345.5
    if back_bot:
        rbox('rec-end-a', DOOR_X0, RD + REC_D, -10, DX0, RD + REC_D + WT, hb, 'wall', p_rec)
        rbox('rec-end-b', DX1, RD + REC_D, -10, DOOR_X1, RD + REC_D + WT, hb, 'wall', p_rec)
        rbox('rec-end-c', DX0, RD + REC_D, 205, DX1, RD + REC_D + WT, hb, 'wall', p_rec)
        p_door = new_part('door')
        yd = RD + REC_D + 2
        rbox('door-frame-l', DX0, yd, 0, DX0 + 5, yd + 5, 205, 'alu', p_door)
        rbox('door-frame-r', DX1 - 5, yd, 0, DX1, yd + 5, 205, 'alu', p_door)
        rbox('door-frame-t', DX0, yd, 199, DX1, yd + 5, 205, 'alu', p_door)
        rbox('door-frame-b', DX0, yd, 0, DX1, yd + 5, 12, 'alu', p_door)
        rbox('door-frame-m', DX0, yd, 98, DX1, yd + 5, 104, 'alu', p_door)
        rbox('door-glass', DX0 + 5, yd + 2, 12, DX1 - 5, yd + 3, 199, 'glass', p_door)
        rbox('door-handle', DX1 - 14, yd - 4, 95, DX1 - 11, yd, 110, 'metal', p_door)
        rbox('door-handle-b', DX1 - 14, yd - 4, 106, DX1 - 2, yd - 1, 109, 'metal', p_door)
        for k in range(3):
            decal_line(I, B(DX0 + 14 + k * 9, yd - 0.1, 185 - k * 6), B(DX0 + 30 + k * 9, yd - 0.1, 160 - k * 6),
                       '#E6F2F6', p_door, normal_local=(0, 1, 0))
        # light switch
        rbox('switch', DOOR_X1 + 2, RD - 1.5, 100, DOOR_X1 + 10, RD, 112, 'cupb', p_bw)
    else:
        rbox('rec-end', DOOR_X0, RD + REC_D, -10, DOOR_X1, RD + REC_D + WT, hb, 'wall', p_rec)

    # built-in white cupboards both sides of the door
    p_cup = new_part('cupboards')
    CUP_D = 36
    ch = 240 if back_bot else CUT_H + 2
    for name, x0, x1 in (('cupL', 40, DOOR_X0), ('cupR', DOOR_X1, RW)):
        rbox(name, x0, RD - CUP_D, 0, x1, RD, ch, 'cupb', p_cup)
        if back_bot:
            n = max(2, round((x1 - x0) / 60))
            dw = (x1 - x0) / n
            for k in range(1, n):
                xx = x0 + k * dw
                decal_line(I, B(xx, RD - CUP_D - 0.1, 4), B(xx, RD - CUP_D - 0.1, 236), '#8E908B', p_cup, normal_local=(0, 1, 0))
            decal_line(I, B(x0 + 1, RD - CUP_D - 0.1, 200), B(x1 - 1, RD - CUP_D - 0.1, 200), '#8E908B', p_cup, normal_local=(0, 1, 0))
            for k in range(n):
                xx = x0 + k * dw + (dw - 4 if k % 2 == 0 else 4)
                rbox(f'{name}-h{k}', xx - 1.5, RD - CUP_D - 2.5, 108, xx + 1.5, RD - CUP_D, 130, 'plastic', p_cup)
                rbox(f'{name}-ht{k}', xx - 1.5, RD - CUP_D - 2.5, 205, xx + 1.5, RD - CUP_D, 216, 'plastic', p_cup)
            rbox(f'{name}-plinth', x0, RD - CUP_D - 0.3, 0, x1, RD - CUP_D + 2, 6, 'plastic', p_cup)
            rbox(f'{name}-top', x0 - 1, RD - CUP_D - 2, ch - 6, x1 + 1, RD, ch, 'cupdk', p_cup)

    # whiteboard with a drawing
    if back_top:
        p_wb = new_part('whiteboard')
        rbox('wb-frame', 20, 0, 95, 177, 2.5, 195, 'metal', p_wb)
        rbox('wb-face', 22, 2.5, 97, 175, 3.0, 193, 'board', p_wb)
        rbox('wb-tray', 30, 0, 92, 167, 7, 95, 'metal', p_wb)
        for k, (mx, col) in enumerate([(40, 'mug-r'), (52, 'plastic'), (64, 'z-navy')]):
            rbox(f'marker{k}', mx, 3, 95, mx + 9, 5.5, 97.2, col, p_wb)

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
        wl(140, 182, 168, 182, blk); wl(140, 176, 162, 176, blk); wl(140, 170, 166, 170, blk)
        wl(140, 150, 140, 120, blk); wl(140, 120, 170, 120, blk)
        wl(140, 124, 148, 132, red); wl(148, 132, 156, 128, red); wl(156, 128, 168, 146, red)

    # cardboard box, top-left corner
    p_box = new_part('cardbox')
    rbox('box', 5, 5, 0, 35, 35, 52, 'card', p_box)
    rbox('box-tape', 18.5, 5, 51.9, 21.5, 35, 52.4, 'tape', p_box)
    rbox('box-flap', 5, 5, 52, 35, 9, 60, 'card', p_box)
    shadow('box-sh', 3, 3, 40, 40)

    # coat rack, bottom-left corner
    p_rack = new_part('coatrack')
    RX, RY = 17, 360
    cyl('rack-pole', B(RX, RY, 0), 2.2, 175, 'wood', p_rack)
    for k, (dx, dy) in enumerate([(1, 0), (0, 1), (-1, 0), (0, -1)]):
        rbox(f'rack-foot{k}', RX + min(0, dx) * 15 - 1.5, RY + min(0, dy) * 15 - 1.5, 0, RX + max(0, dx) * 15 + 1.5,
             RY + max(0, dy) * 15 + 1.5, 3, 'wood', p_rack)
    for k, (dx, dy) in enumerate([(1, 0), (0, -1), (-1, 0), (0, 1)]):
        rbox(f'rack-hook{k}', RX + min(0, dx) * 9 - 1, RY + min(0, dy) * 9 - 1, 160, RX + max(0, dx) * 9 + 1,
             RY + max(0, dy) * 9 + 1, 163, 'wood', p_rack)
    cyl('rack-top', B(RX, RY, 175), 3.2, 3, 'wood', p_rack)
    p_coat = new_part('coat')
    rbox('coat', 21, 349, 92, 33, 372, 160, 'coat', p_coat, bevel=2)
    rbox('coat-coll', 20, 352, 152, 34, 369, 162, 'coat', p_coat)
    p_scarf = new_part('scarf')
    rbox('scarf', 4, 353, 112, 11, 367, 160, 'scarf', p_scarf)

    # backpacks along the window wall (as in the scan)
    for k, (bx, col) in enumerate([(205, 'bag-k'), (395, 'bag-k'), (560, 'bag-b')]):
        if bx < WX0 - 15 or bx > WX1 + 15:
            p = new_part(f'backpack{k}')
            rbox(f'bp{k}', bx - 15, 2, 0, bx + 15, 20, 38, col, p, rv=4, rt=4, seg=2)
            rbox(f'bpp{k}', bx - 10, 20, 4, bx + 10, 25, 24, col, p, rv=2, seg=1)
            rbox(f'bps{k}', bx - 13, 1, 30, bx + 13, 3, 42, col, p)

    # ------------------------------------------------------------ desks
    DESKS = {'A': (5, 110, 165, 188), 'B': (5, 192, 165, 270), 'C': (362, 110, 442, 270),
             'D': (442, 110, 600, 188), 'E': (442, 192, 600, 270)}
    for d, (x0, y0, x1, y1) in DESKS.items():
        p = new_part(f'desk-{d}')
        rbox(f'desk{d}-top', x0, y0, 71, x1, y1, 75, 'desk', p)
        if d == 'C':
            for k, (lx, ly) in enumerate([(x0 + 3, y0 + 3), (x1 - 7, y0 + 3), (x0 + 3, y1 - 7), (x1 - 7, y1 - 7)]):
                rbox(f'deskC-leg{k}', lx, ly, 0, lx + 4, ly + 4, 71, 'metal', p)
            rbox('deskC-bar', x0 + 4, y0 + 40, 60, x0 + 6, y1 - 40, 70, 'metal', p)
        else:
            rbox(f'desk{d}-l', x0 + 1, y0 + 4, 0, x0 + 4, y1 - 4, 71, 'desk', p)
            rbox(f'desk{d}-r', x1 - 4, y0 + 4, 0, x1 - 1, y1 - 4, 71, 'desk', p)
            ym = y1 - 10 if d in 'AD' else y0 + 7
            rbox(f'desk{d}-modesty', x0 + 4, ym, 30, x1 - 4, ym + 3, 69, 'desk', p)
            rbox(f'desk{d}-foot-l', x0 + 0.5, y0 + 2, 0, x0 + 4.5, y1 - 2, 3, 'metal', p)
            rbox(f'desk{d}-foot-r', x1 - 4.5, y0 + 2, 0, x1 - 0.5, y1 - 2, 3, 'metal', p)
        shadow(f'desk{d}-sh', x0 + 3, y0 + 3, x1 - 3, y1 - 3)
    # power strip and cable bundles under the blocks
    p_pw = new_part('powerstrip')
    rbox('pstrip', 60, 186, 0, 100, 194, 4, 'mug-w', p_pw)
    rbox('pstrip2', 470, 186, 0, 510, 194, 4, 'mug-w', p_pw)


# ---------------------------------------------------------------- chair
def chair(name, M, col='chair', bag=False):
    p = new_part(name)
    pb = new_part(name + '-base')
    box(name + 'cush', (-23, -22, 42), (23, 20, 48), col, p, M, rv=4, rt=2, seg=2)
    box(name + 'back', (-21, -27, 54), (21, -21, 92), col, p, M, rv=3, rt=3, seg=2)
    box(name + 'spine', (-3, -26, 40), (3, -21, 56), 'plastic', p, M)
    for s in (-1, 1):
        box(name + f'arm{s}', (s * 24 - 2.5, -14, 63), (s * 24 + 2.5, 10, 66), 'plastic', p, M)
        box(name + f'armp{s}', (s * 24 - 1.5, -6, 46), (s * 24 + 1.5, -2, 63), 'plastic', p, M)
    cyl(name + 'lift', (0, 0, 9), 2.6, 33, 'metal', pb, M)
    for k in range(5):
        R = M @ Matrix.Rotation(math.radians(90 + 72 * k), 4, 'Z')
        box(name + f'leg{k}', (0, -2, 5), (27, 2, 9), 'plastic', pb, R)
        box(name + f'wheel{k}', (24, -2.5, 0), (29, 2.5, 5), 'plastic', pb, R)
    if MODE == 'room':
        c = M @ Vector((0, 0, 0))
        cyl(name + 'sh', (c.x, c.y, 0), 26, 0.13, 'shadow', 1, seg=8)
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
            box(name + f'gbody{k}', (gx - 3, -36, gz), (gx + 3, -31, gz + 6), 'gorilla', pgo, M, rv=1, seg=1)
            box(name + f'ghead{k}', (gx - 2.5, -35.5, gz + 6), (gx + 2.5, -31.5, gz + 10), 'gorilla', pgo, M, rv=1, seg=1)
            box(name + f'gface{k}', (gx - 1.6, -36.6, gz + 6.5), (gx + 1.6, -35.4, gz + 8.8), 'gface', pgo, M)
            box(name + f'gface2{k}', (gx - 1.6, -32.2, gz + 6.5), (gx + 1.6, -30.9, gz + 8.8), 'gface', pgo, M)
    return p


# ---------------------------------------------------------------- desk props
CODE_COLS = ['#7FC4D6', '#E3B35A', '#9AD08A', '#D77A8A', '#C9CFD6']


def ultrawide(name, M, y=62, x=0, half=17, side=16):
    p = new_part(name, occluder=True)
    box(name + 'base', (x - 13, y - 6, 75), (x + 13, y + 10, 76.6), 'metal', p, M)
    box(name + 'neck', (x - 3.5, y + 4, 76), (x + 3.5, y + 7, 94), 'metal', p, M)
    box(name + 'hump', (x - 9, y + 2.4, 92), (x + 9, y + 5, 110), 'bezel', p, M)
    box(name + 'mid', (x - half, y - 1, 86), (x + half, y + 2.4, 118), 'bezel', p, M)
    box(name + 'scr', (x - half + 1, y - 1.4, 87.5), (x + half - 1, y - 1, 116.5), 'screen', p, M)
    for s in (-1, 1):
        R = M @ Matrix.Translation((x + s * half, y, 0)) @ Matrix.Rotation(math.radians(-s * 16), 4, 'Z')
        lo, hi = ((0, -1, 86), (side, 2.4, 118)) if s > 0 else ((-side, -1, 86), (0, 2.4, 118))
        box(name + f'side{s}', lo, hi, 'bezel', p, R)
        slo, shi = ((0, -1.4, 87.5), (side - 1, -1, 116.5)) if s > 0 else ((-side + 1, -1.4, 87.5), (0, -1, 116.5))
        box(name + f'scrs{s}', slo, shi, 'screen', p, R)
        for k, zz in enumerate((112, 108.5, 105, 98, 94.5, 91)):
            a, b = (2, 2 + 6 + (k * 5) % 6) if s > 0 else (-side + 2, -side + 2 + 7 + (k * 3) % 4)
            decal_line(R, (a, -1.5, zz), (b, -1.5, zz), CODE_COLS[(k + (s > 0)) % 5], p, normal_local=(0, -1, 0))
    decal_pt(M, (x, y + 5.1, 104), 'dot', '#8A949B', p, (0, 1, 0))
    for k in range(4):
        decal_line(M, (x - 6, y + 5.1, 96 + k * 3), (x + 6, y + 5.1, 96 + k * 3), '#20252A', p, normal_local=(0, 1, 0))
    rows = [(112, 3, 20, 0), (108.5, 6, 24, 1), (105, 6, 14, 2), (101.5, 9, 20, 4), (98, 9, 12, 3),
            (94.5, 6, 20, 0), (91, 3, 16, 4)]
    for zz, indent, ln, ci in rows:
        x0 = x - half + 1 + indent * 0.7
        decal_line(M, (x0, y - 1.5, zz), (min(x0 + ln, x + half - 2), y - 1.5, zz), CODE_COLS[ci], p, normal_local=(0, -1, 0))
    return p


def monitor(name, M, y=60, x=0):
    p = new_part(name, occluder=True)
    box(name + 'base', (x - 10, y - 5, 75), (x + 10, y + 8, 76.4), 'plastic', p, M)
    box(name + 'neck', (x - 2.5, y + 3, 76), (x + 2.5, y + 5.5, 92), 'plastic', p, M)
    box(name + 'body', (x - 27, y - 1, 88), (x + 27, y + 2.5, 120), 'bezel', p, M)
    box(name + 'scr', (x - 26, y - 1.4, 89.5), (x + 26, y - 1, 119), 'screen', p, M)
    box(name + 'wall', (x - 24, y - 1.5, 91), (x + 24, y - 1.45, 117), 'l-teal', p, M)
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


def papers(name, M, x, y, ang=8, n=2, z=75):
    p = new_part(name)
    for k in range(n):
        R = M @ Matrix.Translation((x + k * 3, y + k * 2, 0)) @ Matrix.Rotation(math.radians(ang - k * 14), 4, 'Z')
        box(name + str(k), (-10.5, -14.8, z + k * 0.3), (10.5, 14.8, z + 0.25 + k * 0.3), 'paper', p, R)
    R = M @ Matrix.Translation((x + (n - 1) * 3, y + (n - 1) * 2, 0)) @ Matrix.Rotation(math.radians(ang - (n - 1) * 14), 4, 'Z')
    zt = z + 0.3 + (n - 1) * 0.3
    for r in range(6):
        decal_line(R, (-8, 11 - r * 4, zt), (6 - (r % 3) * 3, 11 - r * 4, zt), '#9AA0A8', p, normal_local=(0, 0, 1))
    return p


def cable(name, M, x, y0, y1):
    p = new_part(name, nooutline=True)
    box(name + 'a', (x - 0.7, y0, 75), (x + 0.7, y1, 75.9), 'plastic', p, M)
    box(name + 'b', (x - 0.7, y1, 2), (x + 0.7, y1 + 1.4, 75.9), 'plastic', p, M)
    return p


def laptop(name, M, y=36, x=0):
    p = new_part(name, occluder=True)
    box(name + 'base', (x - 16, y - 11, 75), (x + 16, y + 11, 76.8), 'metal', p, M)
    box(name + 'keys', (x - 13.5, y - 5, 76.8), (x + 13.5, y + 7, 77.0), 'kbd', p, M)
    box(name + 'pad', (x - 4.5, y - 9.8, 76.8), (x + 4.5, y - 6.2, 76.95), 'metal', p, M)
    R = M @ Matrix.Translation((x, y + 11, 76.8)) @ Matrix.Rotation(math.radians(-14), 4, 'X')
    box(name + 'lid', (-16, 0, 0), (16, 1.6, 22), 'metal', p, R)
    box(name + 'lcd', (-14.5, -0.3, 1.5), (14.5, 0.01, 20.5), 'screen', p, R)
    for k in range(6):
        zz = 18 - k * 2.8
        a = -12 + (k % 3) * 2
        decal_line(R, (a, -0.4, zz), (a + 10 + (k * 7) % 9, -0.4, zz), CODE_COLS[k % 4], p, normal_local=(0, -1, 0))
    decal_pt(R, (0, 1.7, 11), 'dot', '#F3F1E8', p, (0, 1, 0))
    for r in range(4):
        yy = y - 3.5 + r * 3
        decal_line(M, (x - 12.5, yy, 77.05), (x + 12.5, yy, 77.05), '#8A949B', p, normal_local=(0, 0, 1))
    return p


def plant(name, M, x, y, z):
    p = new_part(name)
    cyl(name + 'pot', M @ Vector((x, y, z)), 5, 9, 'pot', p)
    for k, (dx, dy, h) in enumerate([(0, 0, 10), (3, 2, 7), (-3, 1, 8), (1, -3, 7)]):
        box(name + f'leaf{k}', (x + dx - 2.4, y + dy - 2.4, z + 9), (x + dx + 2.4, y + dy + 2.4, z + 9 + h), 'plant', p, M,
            rv=1, rt=1, seg=1)
    return p


# ---------------------------------------------------------------- passage objects
def passage_objects():
    Mi = I
    # plumjuice cart x 165-225, y 85-145
    p = new_part('plumjuice')
    x0, y0, x1, y1 = 167, 87, 223, 143
    for k, (lx, ly) in enumerate([(x0, y0), (x1 - 3, y0), (x0, y1 - 3), (x1 - 3, y1 - 3)]):
        rbox(f'pj-post{k}', lx, ly, 6, lx + 3, ly + 3, 108, 'metal', p)
        cyl(f'pj-wheel{k}', B(lx + 1.5, ly + 1.5, 0), 2.6, 6, 'plastic', p)
    for k, z in enumerate((14, 52, 90)):
        rbox(f'pj-shelf{k}', x0, y0, z, x1, y1, z + 2, 'metal', p)
    rbox('pj-handle', x0 - 1, y0 + 10, 100, x0 + 1, y1 - 10, 103, 'metal', p)
    # plum juice bottles and crates
    pb = new_part('plum-bottles')
    for c, (cx0, cx1) in enumerate(((x0 + 3, x0 + 27), (x0 + 29, x1 - 3))):
        rbox(f'pj-crateT{c}', cx0, y0 + 6, 92, cx1, y1 - 6, 101, 'crate', pb)
        for i in range(2):
            for j in range(4):
                bx, by = cx0 + 6 + i * 12, y0 + 12 + j * 11
                rbox(f'pjb{c}{i}{j}', bx - 3.4, by - 3.4, 99, bx + 3.4, by + 3.4, 108, 'plum', pb, rv=1.2, seg=1)
                rbox(f'pjc{c}{i}{j}', bx - 1.6, by - 1.6, 108, bx + 1.6, by + 1.6, 110.5, 'plumcap', pb)
    rbox('pj-crate1', x0 + 3, y0 + 4, 54, x1 - 3, y1 - 26, 68, 'crate', pb)
    for i in range(4):
        bx, by = x0 + 9 + i * 12, y0 + 16
        rbox(f'pjb2{i}', bx - 3.4, by - 3.4, 66, bx + 3.4, by + 3.4, 75, 'plum', pb, rv=1.2, seg=1)
        rbox(f'pjc2{i}', bx - 1.6, by - 1.6, 75, bx + 1.6, by + 1.6, 77.5, 'plumcap', pb)
    rbox('pj-crate2', x0 + 3, y1 - 24, 54, x1 - 25, y1 - 4, 68, 'card', pb)
    rbox('pj-box', x0 + 4, y0 + 5, 16, x1 - 4, y1 - 5, 36, 'card', pb)
    rbox('pj-boxtape', (x0 + x1) / 2 - 1.5, y0 + 5, 35.9, (x0 + x1) / 2 + 1.5, y1 - 5, 36.3, 'tape', pb)
    decal_line(I, B(x0 + 8, y1 - 4.9, 30), B(x1 - 8, y1 - 4.9, 30), '#743E82', pb, normal_local=(0, -1, 0))
    tag('plumjuice', B((x0 + x1) / 2, (y0 + y1) / 2, 62))
    rbox('pj-sh', x0 - 2, y0 - 2, 0, x1 + 2, y1 + 2, 0.12, 'shadow', 1)

    # side desk with the Christmas tree, x 165-225, y 150-200
    p = new_part('treedesk')
    rbox('td-top', 166, 150, 71, 224, 200, 75, 'desk', p)
    rbox('td-l', 167, 152, 0, 170, 198, 71, 'desk', p)
    rbox('td-r', 220, 152, 0, 223, 198, 71, 'desk', p)
    rbox('td-sh', 166, 150, 0, 224, 200, 0.12, 'shadow', 1)
    pt = new_part('tree')
    TX, TY = 200, 180
    cyl('tree-pot', B(TX, TY, 75), 6, 10, 'pot', pt)
    cyl('tree-trunk', B(TX, TY, 84), 1.6, 6, 'wood', pt)
    for k, (r0, r1, z0, h) in enumerate([(15, 4, 88, 16), (12, 3, 99, 14), (9, 1.5, 109, 13)]):
        cyl(f'tree-tier{k}', B(TX, TY, z0), r0, h, 'tree', pt, seg=8, r2=r1)
    rbox('tree-star', TX - 2, TY - 2, 121, TX + 2, TY + 2, 126, 'star', pt)
    lights = ['#FF5A5A', '#FFE15A', '#5AC8FF', '#FF8AE0', '#8AFF7A', '#FFFFFF']
    k = 0
    for z0, r in ((90, 13.5), (95, 10.5), (101, 10.5), (105, 7.6), (111, 7.6), (115, 4.6)):
        for a in range(0, 360, 40):
            ang = math.radians(a + z0 * 7)
            pos = B(TX + r * math.cos(ang), TY + r * math.sin(ang), z0)
            DECALS.append(dict(kind='pt', a=list(pos), stamp='dot', color=lights[k % len(lights)], part=pt, n=None, glow=True))
            k += 1
    # small gift box under the tree
    rbox('gift', 172, 154, 75, 184, 166, 83, 'mug-r', pt)
    rbox('gift-rib', 177, 154, 75, 179, 166, 83.4, 'star', pt)

    # 3D printer x 165-225, y 205-245 on a small table
    p = new_part('printer')
    rbox('pr-table', 166, 205, 50, 224, 245, 54, 'desk', p)
    for k, (lx, ly) in enumerate([(167, 206), (220, 206), (167, 241), (220, 241)]):
        rbox(f'pr-leg{k}', lx, ly, 0, lx + 3, ly + 3, 50, 'metal', p)
    rbox('pr-shelf', 167, 206, 12, 223, 244, 14, 'desk', p)
    rbox('pr-spoolbox', 172, 210, 14, 200, 236, 30, 'card', p)
    pp = new_part('printer-body')
    rbox('pr-base', 172, 208, 54, 218, 242, 62, 'pc', pp)
    rbox('pr-bed', 176, 212, 66, 214, 238, 68, 'metal', pp)
    rbox('pr-col', 172, 213, 62, 177, 218, 106, 'pc', pp)
    rbox('pr-col2', 172, 232, 62, 177, 237, 106, 'pc', pp)
    rbox('pr-top', 172, 213, 102, 177, 237, 107, 'pc', pp)
    rbox('pr-gantry', 177, 214, 84, 216, 236, 88, 'pc', pp)
    rbox('pr-head', 192, 221, 78, 202, 229, 90, 'orange', pp)
    rbox('pr-print', 190, 222, 68, 200, 230, 76, 'l-teal', pp)
    cyl('pr-spool', B(174, 225, 107), 7, 6, 'orange', pp, seg=8)
    rbox('pr-screen', 205, 241, 56, 215, 242.5, 61, 'screen', pp)
    rbox('pr-sh', 166, 205, 0, 224, 245, 0.12, 'shadow', 1)

    # small side desk x 165-225, y 245-275
    p = new_part('sidedesk')
    rbox('sd-top', 166, 248, 71, 224, 276, 75, 'desk', p)
    rbox('sd-l', 167, 249, 0, 170, 275, 71, 'desk', p)
    rbox('sd-r', 220, 249, 0, 223, 275, 71, 'desk', p)
    papers('sd-pap', I, 182, -262, ang=70, n=3)
    p2 = new_part('sidedesk-items')
    cyl('sd-mug', B(212, 258, 75), 4, 10, 'mug-b', p2)
    rbox('sd-sh', 166, 248, 0, 224, 276, 0.12, 'shadow', 1)

    # drawers column x 312-362: drawers, grecale, maestrale, drawers (fronts face -x, the passage)
    for name, y0, y1 in (('drawers-top', 111, 154), ('drawers-bot', 226, 269)):
        p = new_part(name)
        rbox(name, 314, y0, 0, 361, y1, 66, 'cupb', p)
        for k, z in enumerate((22, 44)):
            decal_line(I, B(313.9, y0 + 1, z), B(313.9, y1 - 1, z), '#BDBCB3', p, normal_local=(-1, 0, 0))
        for k, z in enumerate((14, 36, 58)):
            rbox(f'{name}-h{k}', 312.5, (y0 + y1) / 2 - 6, z - 1, 314, (y0 + y1) / 2 + 6, z + 1, 'metal', p)
        rbox(f'{name}-sh', 312, y0 - 1, 0, 362, y1 + 1, 0.12, 'shadow', 1)
    plant('dr-plant', I, 338, -132, 66)
    pc2 = new_part('drawers-items')
    rbox('dr-box', 322, 232, 66, 352, 262, 76, 'card', pc2)
    rbox('dr-cables', 326, 236, 76, 348, 258, 79, 'plastic', pc2)
    for name, y0, y1 in (('grecale', 156, 189), ('maestrale', 191, 224)):
        p = new_part(name)
        rbox(name, 314, y0, 2, 361, y1, 64, 'pc', p, rv=1.5, seg=1)
        for fx in (316, 357):
            for fy in (y0 + 3, y1 - 6):
                rbox(f'{name}-foot{fx}{fy}', fx, fy, 0, fx + 3, fy + 3, 2, 'plastic', p)
        rbox(f'{name}-front', 312.6, y0 + 2, 6, 314, y1 - 2, 60, 'pcfront', p)
        for k in range(10):
            z = 12 + k * 4
            decal_line(I, B(312.5, y0 + 4, z), B(312.5, y1 - 4, z), '#3E444B', p, normal_local=(-1, 0, 0))
        rbox(f'{name}-label', 312.3, y0 + 5, 48, 313, y1 - 5, 55, 'label', p)
        decal_line(I, B(312.2, y0 + 8, 51.5), B(312.2, y1 - 9, 51.5), '#2A2E33', p, normal_local=(-1, 0, 0))
        for k, c in enumerate(('#5AE07A', '#5AC8FF', '#FFB84A')):
            DECALS.append(dict(kind='pt', a=list(B(312.2, y0 + 6 + k * 3, 42)), stamp='dot', color=c, part=p,
                               n=list(Vector((-1, 0, 0))), glow=True))
        # led strip on the top edge, visible from every side
        rbox(f'{name}-led', 313, y0 + 1, 63.5, 361, y0 + 2.5, 64.6, 'l-teal', p)
        tag(name, B(337, (y0 + y1) / 2, 80 if name == 'grecale' else 40))
        rbox(f'{name}-sh', 312, y0 - 1, 0, 362, y1 + 1, 0.12, 'shadow', 1)


if MODE == 'room':
    passage_objects()


# ---------------------------------------------------------------- avatars
def rbx(key, M, lo, hi, g, p, r=2.0, seg=2, rt=None, rb=0.0, **kw):
    return box(key, lo, hi, g, p, M, rv=r, rt=r if rt is None else rt, rb=rb, seg=seg, **kw)


HEAD_SCALE = 1.24  # Habbo identity: the head is ~37% of the standing height


def person(key, M, Hm, look, seated=True):
    """Habbo-like avatar in frame M (local +y forward). Hm = real height in m.
    Height differences go mostly into legs and torso; the head grows slowly."""
    WHO[0] = key
    s = Hm / 1.75
    shh = s ** 0.35 * HEAD_SCALE
    T = 130 * s
    hh, hw, hd = 40 * shh, 34 * shh, 31 * shh
    R = T - hh - 1
    legl, th = R * 0.56, R * 0.44
    if seated:
        th = max(th, 31.0)
    sw = s ** 0.5
    tw, td = 31 * sw * look.get('wide', 1.0), 18 * sw
    p_body = new_part(key + '-body', person=True)
    p_head = new_part(key + '-head', person=True, head=True)
    p_hair = new_part(key + '-hair', person=True, head=True)
    p_arm = new_part(key + '-arms', person=True)
    p_legs = new_part(key + '-legs', person=True)
    skin = look.get('skin', 'skin')
    t0 = 48 if seated else legl
    t1 = t0 + th
    h0 = t1 + 2.5 * s
    h1 = h0 + hh
    facing = M.to_3x3() @ Vector((0, 1, 0))
    geo = dict(s=s, shh=shh, hh=hh, hw=hw, hd=hd, h0=h0, h1=h1, t0=t0, t1=t1, tw=tw, td=td, seated=seated)
    # neck
    box(key + 'neck', (-5 * sw, -4 * sw, t1 - 2), (5 * sw, 4 * sw, h0 + 3), skin, p_body, M)
    # torso
    look['torso'](key, M, (-tw / 2, -td / 2, t0), (tw / 2, td / 2, t1), p_body, geo)
    # legs
    pants, shoe = look['pants'], look['shoe']
    lw = tw / 2 - 1.5
    for sx in (-1, 1):
        xa, xb = (sx * 0.8, sx * (0.8 + lw)) if sx > 0 else (sx * (0.8 + lw), sx * 0.8)
        if seated:
            rbx(key + f'thigh{sx}', M, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50), pants, p_legs, r=1.5, seg=1)
            rbx(key + f'shin{sx}', M, (xa + 0.3, td / 2 + 13 * s, 10), (xb - 0.3, td / 2 + 22 * s, 42), pants, p_legs, r=1.5, seg=1)
            rbx(key + f'shoe{sx}', M, (xa - 0.5, td / 2 + 11 * s, 2), (xb + 0.5, td / 2 + 29 * s, 10), shoe, p_legs, r=2.5, rt=2.5, seg=1)
            box(key + f'sole{sx}', (xa - 0.5, td / 2 + 11 * s, 0.5), (xb + 0.5, td / 2 + 29 * s, 2.5), look.get('sole', shoe), p_legs, M)
        else:
            rbx(key + f'leg{sx}', M, (xa, -td / 2 + 1.5, 7), (xb, td / 2 - 1.5, t0 + 2), pants, p_legs, r=1.5, seg=1)
            rbx(key + f'shoe{sx}', M, (xa - 0.6, -td / 2 + 0.5, 1.2), (xb + 0.6, td / 2 + 7 * s, 8), shoe, p_legs, r=2.5, rt=2.5, seg=1)
            box(key + f'sole{sx}', (xa - 0.6, -td / 2 + 0.5, 0), (xb + 0.6, td / 2 + 7 * s, 1.4), look.get('sole', shoe), p_legs, M)
        if look.get('cargo'):
            yy = td / 2 + 23 * s - 9 if seated else td / 2 - 1.5
            if seated:
                box(key + f'pocket{sx}', (min(xa, xb) - 0.8 if sx < 0 else max(xa, xb) - 0.2, 4, 41),
                    (min(xa, xb) + 0.2 if sx < 0 else max(xa, xb) + 0.8, 16, 48), look['cargo'], p_legs, M)
            else:
                xo = min(xa, xb) - 0.9 if sx < 0 else max(xa, xb) - 0.1
                box(key + f'pocket{sx}', (xo, -4, t0 * 0.45), (xo + 1, 4, t0 * 0.7), look['cargo'], p_legs, M)
    # arms
    aw = 7.5 * sw
    sleeve, cuff = look['sleeve'], look.get('cuff', look['sleeve'])
    pose = look.get('pose', 'stand')
    for sx in (-1, 1):
        xo = sx * (tw / 2 + aw / 2 + 0.2)
        if seated:
            rbx(key + f'ua{sx}', M, (xo - aw / 2, -aw / 2, min(77, t1 - 6)), (xo + aw / 2, aw / 2 + 2, t1 - 0.5), sleeve, p_arm, r=2, rt=3)
            xh = sx * 10.5
            rbx(key + f'fa{sx}', M, (xo - aw / 2, 0, 76.5), (xo + aw / 2, 18, 76.5 + aw), cuff, p_arm, r=1.5, seg=1)
            rbx(key + f'fa2{sx}', M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77), (max(xo, xh * 1.25) + aw / 2 - 1, 27, 77 + aw - 1),
                cuff, p_arm, r=1.5, seg=1)
            rbx(key + f'hand{sx}', M, (xh - 3.2, 26, 77.3), (xh + 3.2, 33, 81), skin, p_arm, r=1.2, seg=1)
        elif sx > 0 and pose in ('point', 'wave'):
            x0 = sx * tw / 2
            ux0, ux1 = sorted((x0 - sx * 2, x0 + sx * 15 * s))
            rbx(key + f'ua{sx}', M, (ux0, -aw / 2, t1 - aw - 1), (ux1, aw / 2, t1 - 1), sleeve, p_arm, r=2)
            fx0, fx1 = sorted((x0 + sx * 12 * s, x0 + sx * (12 * s + aw)))
            rbx(key + f'fa{sx}', M, (fx0, -aw / 2, t1 - 2), (fx1, aw / 2, t1 + 13 * s), sleeve, p_arm, r=2)
            rbx(key + f'hand{sx}', M, (fx0 + 0.5, -3.2, t1 + 13 * s), (fx1 - 0.5, 3.2, t1 + 19.5 * s), skin, p_arm, r=1.5, seg=1)
            if pose == 'point':
                box(key + 'marker', (fx0 + 2, -1, t1 + 18 * s), (fx0 + 4.5, 1, t1 + 25 * s), 'mug-r', p_arm, M)
        elif sx > 0 and pose == 'mug':
            ze = t1 - th * 0.55
            rbx(key + f'ua{sx}', M, (xo - aw / 2, -aw / 2, ze - aw / 2), (xo + aw / 2, aw / 2, t1 - 0.5), sleeve, p_arm, r=2, rt=3)
            rbx(key + f'fa{sx}', M, (xo - aw / 2, 0, ze - aw / 2), (xo + aw / 2, 15, ze + aw / 2 - 1), skin, p_arm, r=1.5, seg=1)
            rbx(key + f'hand{sx}', M, (xo - 3.2, 14, ze - 3.5), (xo + 3.2, 20, ze + 2.5), skin, p_arm, r=1.5, seg=1)
            cyl(key + 'mug', M @ Vector((xo - 1, 19, ze - 1)), 4, 10, 'mug-r', p_arm)
            box(key + 'mugc', (xo - 3.5, 16.5, ze + 8.6), (xo + 1.5, 21.5, ze + 9.1), 'wood', p_arm, M)
        else:
            rbx(key + f'ua{sx}', M, (xo - aw / 2, -aw / 2, t1 - th * 0.85), (xo + aw / 2, aw / 2, t1 - 0.5), sleeve, p_arm, r=2, rt=3)
            if cuff != sleeve:
                rbx(key + f'cuff{sx}', M, (xo - aw / 2 - 0.2, -aw / 2 - 0.2, t1 - th * 0.85), (xo + aw / 2 + 0.2, aw / 2 + 0.2, t1 - th * 0.6),
                    cuff, p_arm, r=2)
            rbx(key + f'hand{sx}', M, (xo - 3, -3, t1 - th * 0.85 - 6.5 * s), (xo + 3, 3, t1 - th * 0.85 + 0.5), skin, p_arm, r=1.5, seg=1)
    # head: rounded block, two-step rounded edges, face side light
    box(key + 'head', (-hw / 2, -hd / 2, h0), (hw / 2, hd / 2, h1), skin, p_head, M, rv=9.5 * shh, rt=7 * shh, rb=5 * shh, seg=2,
        facing=facing)
    for sx in (-1, 1):
        rbx(key + f'ear{sx}', M, (sx * hw / 2 - 1.8, -3.5 * shh, h0 + hh * 0.36), (sx * hw / 2 + 1.8, 3 * shh, h0 + hh * 0.58), skin, p_head,
            r=1, seg=1, facing=facing)
    if look.get('hairfn'):
        look['hairfn'](key, M, p_hair, look['hair'], geo)
    if look.get('beard'):
        bc = look['beard']
        full = look.get('beardfull', True)
        bo = 1.4 if full else 0.15
        cutz = h0 + hh * (0.36 if full else 0.30)
        box(key + 'beard', (-hw / 2 - bo, -hd * 0.05, h0 - (5 if full else 1.5) * shh), (hw / 2 + bo, hd / 2 + bo, cutz), bc, p_head, M,
            rv=9.5 * shh, rt=0, rb=6 * shh, seg=2, facing=facing,
            cuts=[((-hw * 0.24, hd / 2 - 2, h0 + hh * 0.17), (hw * 0.24, hd / 2 + 4, cutz + 1))] if full else
            [((-hw * 0.26, hd / 2 - 2, h0 + hh * 0.12), (hw * 0.26, hd / 2 + 4, cutz + 1))])
        if look.get('stache', True):
            box(key + 'stache', (-hw * 0.24, hd / 2 - 1, h0 + hh * 0.23), (hw * 0.24, hd / 2 + bo + 0.4, h0 + hh * 0.30), bc, p_head, M,
                facing=facing)
    for fn in look.get('extras', []):
        fn(key, M, p_head, p_hair, p_body, geo)
    # face: features are painted by full_post.py as pixel stamps at projected anchors
    fy = hd / 2
    ez = h0 + hh * 0.47
    ex = hw * 0.22
    f = dict(kind='face', part=p_head, part2=p_hair, facing=list(facing), hw=hw,
             eyes=[list(M @ Vector((sx * ex, fy, ez))) for sx in (-1, 1)],
             nose=list(M @ Vector((0, fy, h0 + hh * 0.34))),
             mouth=list(M @ Vector((0, fy + (1.6 if look.get('beard') else 0), h0 + hh * 0.22))),
             brow=look.get('brow', '#2A1E1B'), glasses=look.get('glasses'), gcol=look.get('gcol', '#1B191C'),
             mouthcol=look.get('mouth', '#9A4B3C'), nosecol=G[skin][2], beard=bool(look.get('beard')),
             blush=look.get('blush', False), lash=look.get('lash', False), browthick=look.get('browthick', 1),
             earring=[list(M @ Vector(p)) for p in look.get('earring', [])], ecol=look.get('ecol', '#E9C25A'),
             piercings=look.get('piercings', False), shine=list(M @ Vector((-hw * 0.15, -hd * 0.05, h1))) if look.get('bald') else None)
    DECALS.append(f)
    feet = M @ Vector((0, 0, 0))
    top = M @ Vector((0, 0, h1 + 8))
    PEOPLE.append(dict(key=key, name=look['name'], feet=list(feet), top=list(top)))
    WHO[0] = None


# ---------------------------------------------------------------- hair styles
def hair_shell(key, M, p, c, geo, o=1.6, top=2.5, back_z=0.30, front_z=0.80, side_y=-0.05, side_z=None, fringe=None, crown=8):
    """Continuous rounded hair shell around the head; the face window is cut out.
    back_z / front_z / side_z: fractions of the head height where the hair ends
    at the back, above the face, and at the sides in front of side_y."""
    hw, hd, h0, hh, h1, shh = geo['hw'], geo['hd'], geo['h0'], geo['hh'], geo['h1'], geo['shh']
    lo = (-hw / 2 - o, -hd / 2 - o, h0 + hh * back_z)
    hi = (hw / 2 + o, hd / 2 + o, h1 + top)
    sz = front_z if side_z is None else side_z
    cuts = [((-hw, hd * side_y, h0 - 10), (hw, hd, h0 + hh * sz)),
            ((-hw / 2 + 4 * shh, hd * 0.25, h0 - 10), (hw / 2 - 4 * shh, hd, h0 + hh * front_z))]
    box(key + 'hshell', lo, hi, c, p, M, rv=10.5 * shh, rt=crown * shh, rb=0, seg=3, cuts=cuts)


def bumps(key, M, p, c, geo, pts, r=5.0, h=5.0, z_off=0.0):
    shh, h1 = geo['shh'], geo['h1']
    for k, (bx, by, bz) in enumerate(pts):
        rr = r * shh
        box(key + f'curl{k}', (bx * shh - rr, by * shh - rr, h1 + z_off + bz * shh - h * 0.4),
            (bx * shh + rr, by * shh + rr, h1 + z_off + bz * shh + h * shh), c, p, M, rv=rr * 0.55, rt=rr * 0.5, seg=1)


def fringe_row(key, M, p, c, geo, xs, z_lo, depth=3.0, w=4.6):
    hd, shh, h0, hh, h1 = geo['hd'], geo['shh'], geo['h0'], geo['hh'], geo['h1']
    for k, (fx, zl) in enumerate(zip(xs, z_lo)):
        box(key + f'fr{k}', ((fx - w) * shh, hd / 2 - depth, h0 + hh * zl), ((fx + w) * shh, hd / 2 + 2.2 * shh, h1 - 2),
            c, p, M, rv=1.6 * shh, rb=1.6 * shh, seg=1)


def locks(key, M, p, c, geo, pts, w=4.2, d=4.0, z_top=None):
    """Narrow hanging locks with uneven ends: pts = (x, y, z_bottom) in cm
    relative to the head centre / head base (h0)."""
    h0, shh = geo['h0'], geo['shh']
    zt = h0 + geo['hh'] * 0.55 if z_top is None else z_top
    for k, (x, y, zb) in enumerate(pts):
        box(key + f'lock{k}', (x - w / 2, y - d / 2, h0 + zb * shh), (x + w / 2, y + d / 2, zt), c, p, M,
            rv=min(w, d) * 0.4, rb=min(w, d) * 0.45, seg=1)


def parting(key, M, p, geo, col, top, x=0.0):
    hd, h1 = geo['hd'], geo['h1']
    decal_line(M, (x, -hd * 0.15, h1 + top + 0.1), (x, hd / 2 + 1, h1 + top + 0.1), col, p, normal_local=(0, 0, 1))
    decal_line(M, (x, hd / 2 + 1.5, h1 + top - 1), (x, hd / 2 + 1.5, h1 - 4), col, p, normal_local=(0, 1, 0))


def hair_lorenzo(key, M, p, c, geo):
    hair_shell(key, M, p, c, geo, o=1.4, top=2, back_z=0.12, front_z=0.80, side_z=0.62)
    bumps(key, M, p, c, geo, [(-10, -6, 0), (0, -9, 1), (10, -4, 0), (-6, 4, 1), (6, 6, 0), (0, 0, 2), (-11, 6, 0), (11, 7, 1)],
          r=4.8, h=4.0, z_off=-1)
    fringe_row(key, M, p, c, geo, [-10, -3, 4, 11], [0.74, 0.70, 0.73, 0.76], w=4.0)


def hair_matteo(key, M, p, c, geo):
    # big curly volume, sitting high and wide
    hair_shell(key, M, p, c, geo, o=2.6, top=6, back_z=0.10, front_z=0.78, side_z=0.60)
    bumps(key, M, p, c, geo, [(-13, -9, 3), (0, -13, 4), (13, -8, 3), (-14, 4, 4), (14, 5, 3), (-6, 10, 5), (7, 11, 5),
                              (0, 0, 8), (-7, -4, 7), (8, -3, 7), (0, 8, 7)], r=6.2, h=6.0, z_off=0)
    fringe_row(key, M, p, c, geo, [-12, -4, 5, 13], [0.66, 0.72, 0.64, 0.70], w=4.6, depth=3.5)
    for sx in (-1, 1):
        box(key + f'side-curl{sx}', (sx * (geo['hw'] / 2 + 3.5) - 3.2, -6, geo['h0'] + geo['hh'] * 0.50),
            (sx * (geo['hw'] / 2 + 3.5) + 3.2, 8, geo['h1'] - 2), c, p, M, rv=2.5, rt=2.5, rb=2.5, seg=1)


def hair_chiara(key, M, p, c, geo):
    # shoulder-length, centre part, rounded crown, uneven tapered ends
    hw, hd, h0, hh, h1, shh = geo['hw'], geo['hd'], geo['h0'], geo['hh'], geo['h1'], geo['shh']
    hair_shell(key, M, p, c, geo, o=1.8, top=2.5, back_z=0.15, front_z=0.84, side_z=0.84, side_y=0.3, crown=12)
    for sx in (-1, 1):
        # side curtains framing the face, ending in locks at the shoulders
        x0, x1 = sorted((sx * (hw / 2 - 2.5 * shh), sx * (hw / 2 + 3.0)))
        box(key + f'curtain{sx}', (x0, -hd / 2 + 2, h0 + hh * 0.05), (x1, hd / 2 + 1.2, h1 - 3), c, p, M, rv=2.5, seg=1)
        xc = sx * (hw / 2 + 0.6)
        locks(key + f's{sx}', M, p, c, geo, [(xc, hd * 0.30, -9), (xc, hd * 0.02, -14), (xc, -hd * 0.28, -11)], w=4.8, d=9.5,
              z_top=h0 + hh * 0.25)
    locks(key + 'b', M, p, c, geo, [(-hw * 0.42, -hd / 2 + 1, -13), (-hw * 0.14, -hd / 2 - 0.5, -17), (hw * 0.14, -hd / 2 - 0.5, -15),
                                    (hw * 0.42, -hd / 2 + 1, -12)], w=hw * 0.3, d=6.5, z_top=h0 + hh * 0.5)
    parting(key, M, p, geo, '#4A3020', 2.5)


def hair_francesco(key, M, p, c, geo):
    # messy ear-length mop, middle fringe, uneven bottom edge
    hw, hd, h0, hh, h1, shh = geo['hw'], geo['hd'], geo['h0'], geo['hh'], geo['h1'], geo['shh']
    hair_shell(key, M, p, c, geo, o=2.2, top=4, back_z=0.30, front_z=0.80, side_z=0.70, side_y=0.25, crown=12)
    xs = [-0.5, -0.25, 0.0, 0.25, 0.5]
    zb = [0.18, 0.08, 0.14, 0.04, 0.16]
    locks(key + 'b', M, p, c, geo, [(hw * x, -hd / 2 - 0.4, z * hh / shh) for x, z in zip(xs, zb)], w=hw * 0.27, d=6,
          z_top=h0 + hh * 0.55)
    for sx in (-1, 1):
        xc = sx * (hw / 2 + 1.0)
        locks(key + f's{sx}', M, p, c, geo, [(xc, hd * 0.28, 0.30 * hh / shh), (xc, hd * 0.0, 0.16 * hh / shh),
                                             (xc, -hd * 0.28, 0.10 * hh / shh)], w=4.6, d=9.5, z_top=h1 - 3)
    fringe_row(key, M, p, c, geo, [-11, -4, 3, 10], [0.62, 0.74, 0.66, 0.70], w=4.0)
    bumps(key, M, p, c, geo, [(-8, -6, 1), (7, -8, 2), (0, 4, 2), (-10, 6, 1), (10, 3, 1)], r=4.5, h=3.5, z_off=0)


def hair_vladimiro(key, M, p, c, geo):
    hair_shell(key, M, p, c, geo, o=1.6, top=2, back_z=0.12, front_z=0.82, side_z=0.62)
    bumps(key, M, p, c, geo, [(-10, -7, 0), (0, -10, 1), (10, -5, 0), (-7, 3, 1), (7, 5, 1), (0, 1, 2), (-11, 8, 0), (11, 9, 0),
                              (0, 10, 1)], r=4.3, h=3.6, z_off=-1)


def hair_elia(key, M, p, c, geo):
    # short sides, wavy volume swept up at the front (quiff)
    hair_shell(key, M, p, c, geo, o=1.2, top=2, back_z=0.12, front_z=0.84, side_z=0.60)
    hw, hd, h0, hh, h1, shh = geo['hw'], geo['hd'], geo['h0'], geo['hh'], geo['h1'], geo['shh']
    box(key + 'quiff', (-hw / 2 + 1, hd * 0.05, h1 - 3), (hw / 2 - 1, hd / 2 + 2.5, h1 + 7 * shh), c, p, M, rv=5, rt=4, seg=2)
    bumps(key, M, p, c, geo, [(-8, 9, 4), (2, 11, 5), (10, 8, 3), (-3, -4, 1)], r=4.4, h=3.4, z_off=0)


def hair_marco(key, M, p, c, geo):
    # long straight brown hair under a black bandana
    hw, hd, h0, hh, h1, shh = geo['hw'], geo['hd'], geo['h0'], geo['hh'], geo['h1'], geo['shh']
    hair_shell(key, M, p, c, geo, o=1.6, top=2.5, back_z=0.0, front_z=0.80, side_z=0.78, side_y=0.25, crown=12)
    parting(key, M, p, geo, '#3E2C1E', 2.5)
    box(key + 'hback', (-hw / 2 - 2.2, -hd / 2 - 2.2, h0 - 26 * shh), (hw / 2 + 2.2, -hd / 2 + 9, h0 + hh * 0.5), c, p, M,
        rv=5, rb=3, seg=2)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 - 2.5 * shh), sx * (hw / 2 + 3)))
        box(key + f'curtain{sx}', (x0, -hd / 2 + 2, h0 - 24 * shh), (x1, hd / 2 - 2, h0 + hh * 0.8), c, p, M, rv=2.5, rb=3, seg=1)
    # bandana: a narrow tied band around the head, hair crown above it, knot and two tails at the back
    box(key + 'band', (-hw / 2 - 2.8, -hd / 2 - 2.8, h0 + hh * 0.70), (hw / 2 + 2.8, hd / 2 + 2.8, h0 + hh * 0.90), 'bandana', p, M,
        rv=10.5 * shh, seg=3)
    box(key + 'knot', (-3, -hd / 2 - 6.5, h0 + hh * 0.70), (3, -hd / 2 - 1, h0 + hh * 0.90), 'bandana', p, M, rv=1.5, rt=1.5, rb=1.5, seg=1)
    R1 = M @ Matrix.Translation((-2.5, -hd / 2 - 5, h0 + hh * 0.70)) @ Matrix.Rotation(math.radians(-25), 4, 'Y')
    R2 = M @ Matrix.Translation((2.5, -hd / 2 - 5, h0 + hh * 0.70)) @ Matrix.Rotation(math.radians(20), 4, 'Y')
    box(key + 'tail1', (-2, -1.2, -12 * shh), (2, 1.2, 0), 'bandana', p, R1)
    box(key + 'tail2', (-2, -1.2, -10 * shh), (2, 1.2, 0), 'bandana', p, R2)


def hair_andrea(key, M, p, c, geo):
    # long wavy light-brown hair past the shoulders, side part, bushy, uneven wavy ends
    hw, hd, h0, hh, h1, shh = geo['hw'], geo['hd'], geo['h0'], geo['hh'], geo['h1'], geo['shh']
    hair_shell(key, M, p, c, geo, o=2.8, top=4.5, back_z=0.10, front_z=0.82, side_z=0.82, side_y=0.25, crown=13)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 - 0.5), sx * (hw / 2 + 4.5)))
        box(key + f'curtain{sx}', (x0, -hd / 2 + 1, h0 + hh * 0.1), (x1, hd / 2 - 3, h1 - 3), c, p, M, rv=3, seg=1)
        xc = sx * (hw / 2 + 2.5)
        locks(key + f's{sx}', M, p, c, geo, [(xc, hd * 0.22, -16), (xc - sx * 1.5, -hd * 0.05, -24), (xc, -hd * 0.32, -20)],
              w=6.5, d=10, z_top=h0 + hh * 0.35)
        # waves: little bulges on the hanging locks
        for k, zz in enumerate((-4, -13)):
            box(key + f'wave{sx}{k}', (xc - 4.2, -hd * 0.2 - 4, h0 + zz * shh), (xc + 4.2, hd * 0.12, h0 + (zz + 5) * shh), c, p, M,
                rv=2, rt=2, rb=2, seg=1)
    locks(key + 'b', M, p, c, geo, [(-hw * 0.4, -hd / 2 - 1, -22), (-hw * 0.13, -hd / 2 - 2, -27), (hw * 0.13, -hd / 2 - 2, -25),
                                    (hw * 0.4, -hd / 2 - 1, -21)], w=hw * 0.3, d=8, z_top=h0 + hh * 0.55)
    bumps(key, M, p, c, geo, [(-9, -5, 1), (8, -7, 2), (3, 6, 2)], r=7, h=3.5, z_off=0)
    parting(key, M, p, geo, '#6E5232', 4.5, x=-hw * 0.18)


def hair_taha(key, M, p, c, geo):
    hair_shell(key, M, p, c, geo, o=1.0, top=2.5, back_z=0.14, front_z=0.84, side_z=0.62)
    fringe_row(key, M, p, c, geo, [-8, 0, 8], [0.84, 0.86, 0.84], w=5.0, depth=2.5)


def hair_desensi(key, M, p, c, geo):
    # bald: only a short band low at the back and sides
    hw, hd, h0, hh, h1, shh = geo['hw'], geo['hd'], geo['h0'], geo['hh'], geo['h1'], geo['shh']
    box(key + 'ring', (-hw / 2 - 0.4, -hd / 2 - 0.4, h0 + hh * 0.30), (hw / 2 + 0.4, -hd * 0.05, h0 + hh * 0.50), 'h-des2', p, M,
        rv=10.5 * shh, seg=2)


def hair_saverio(key, M, p, c, geo):
    hair_shell(key, M, p, c, geo, o=1.6, top=3.5, back_z=0.12, front_z=0.82, side_z=0.62)
    bumps(key, M, p, c, geo, [(-9, 2, 2), (1, 5, 3), (10, 3, 2), (-4, -7, 1), (7, -6, 1)], r=5.0, h=3.6, z_off=0)
    fringe_row(key, M, p, c, geo, [-9, 0, 9], [0.80, 0.76, 0.82], w=4.4)


# ---------------------------------------------------------------- torsos
def T_plain(group, collar=None):
    def fn(key, M, lo, hi, p, geo):
        rbx(key + 'torso', M, lo, hi, group, p, r=3, rt=3)
        if collar:
            box(key + 'coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5), (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5), collar, p, M)
    return fn


def torso_lorenzo(key, M, lo, hi, p, geo):
    # retro fleece: navy top and bottom, teal band with a sky stripe across the chest
    z = lambda f: lo[2] + (hi[2] - lo[2]) * f
    rbx(key + 't1', M, lo, (hi[0], hi[1], z(0.22)), 'l-navy', p, r=3, rt=0)
    box(key + 't2', (lo[0], lo[1], z(0.22)), (hi[0], hi[1], z(0.62)), 'l-teal', p, M, rv=3, seg=2)
    box(key + 't3', (lo[0] - 0.1, lo[1] - 0.1, z(0.62)), (hi[0] + 0.1, hi[1] + 0.1, z(0.69)), 'l-sky', p, M, rv=3, seg=2)
    rbx(key + 't4', M, (lo[0], lo[1], z(0.69)), hi, 'l-navy', p, r=3, rt=3)
    box(key + 'coll', (lo[0] + 6, lo[1] + 3, hi[2] - 1), (hi[0] - 6, hi[1] + 0.6, hi[2] + 3), 'l-navy', p, M, rv=1.5, seg=1)
    box(key + 'zip', (-0.7, hi[1], z(0.78)), (0.7, hi[1] + 0.6, hi[2] + 2), 'l-sky', p, M)
    box(key + 'pocket', (lo[0] * 0.7, hi[1], z(0.40)), (lo[0] * 0.15, hi[1] + 0.5, z(0.56)), 'l-navy', p, M)


def torso_matteo(key, M, lo, hi, p, geo):
    zc = lo[2] + (hi[2] - lo[2]) * 0.50
    rbx(key + 't1', M, lo, (hi[0], hi[1], zc), 'm-teal', p, r=3, rt=0)
    rbx(key + 't2', M, (lo[0], lo[1], zc), hi, 'm-white', p, r=3, rt=3)
    # the grey-teal V dipping into the white panel
    box(key + 'v', (-hi[0] * 0.45, hi[1] - 1, zc), (hi[0] * 0.45, hi[1] + 0.4, zc + 4), 'm-teal', p, M)
    box(key + 'zip', (-0.6, hi[1], lo[2] + 2), (0.6, hi[1] + 0.6, hi[2] - 3), 'plastic', p, M)
    box(key + 'coll', (lo[0] + 6, lo[1] + 2, hi[2] - 1), (hi[0] - 6, hi[1] + 0.6, hi[2] + 3.5), 'm-teal', p, M, rv=1.5, seg=1)
    box(key + 'band', (lo[0] - 0.3, lo[1] - 0.3, lo[2]), (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3.5), 'm-teal', p, M, rv=3, seg=2)


def torso_chiara(key, M, lo, hi, p, geo):
    rbx(key + 't', M, lo, hi, 'c-tee', p, r=3, rt=3)
    box(key + 'neck2', (-4.5, hi[1] - 1, hi[2] - 4.5), (4.5, hi[1] + 0.3, hi[2] + 0.1), 'skin', p, M)
    decal_pt(M, (0, hi[1] + 0.35, hi[2] - 4.6), 'dot', '#D8B24A', p, (0, 1, 0))
    box(key + 'belt', (lo[0] - 0.2, lo[1] - 0.2, lo[2]), (hi[0] + 0.2, hi[1] + 0.2, lo[2] + 2.5), 'c-pants', p, M, rv=3, seg=2)


def torso_francesco(key, M, lo, hi, p, geo):
    n = 8
    hz = (hi[2] - lo[2]) / n
    for k in range(n):
        g = 'z-navy' if k % 2 else 'z-white'
        box(key + f't{k}', (lo[0], lo[1], lo[2] + k * hz), (hi[0], hi[1], lo[2] + (k + 1) * hz), g, p, M, rv=3, seg=2,
            rt=3 if k == n - 1 else 0)
    box(key + 'coll', (lo[0] + 6, hi[1] - 3, hi[2] - 3), (hi[0] - 6, hi[1] + 0.6, hi[2] + 1.5), 'z-navy', p, M)
    box(key + 'placket', (-1.2, hi[1], lo[2] + 2), (1.2, hi[1] + 0.5, hi[2] - 2), 'z-white', p, M)
    # chain hanging from the belt loop (alt style)
    box(key + 'belt', (lo[0] - 0.2, lo[1] - 0.2, lo[2]), (hi[0] + 0.2, hi[1] + 0.2, lo[2] + 3), 'boot', p, M, rv=3, seg=2)
    decal_line(M, (lo[0] * 0.8, hi[1] + 0.3, lo[2] + 1.5), (lo[0] * 0.2, hi[1] + 0.3, lo[2] - 3), '#D7DADB', p, normal_local=(0, 1, 0))


def torso_vladimiro(key, M, lo, hi, p, geo):
    rbx(key + 't', M, lo, hi, 'v-black', p, r=3, rt=3)
    box(key + 'rib', (lo[0] - 0.3, lo[1] - 0.3, lo[2]), (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3), 'v-black', p, M, rv=3, seg=2)
    box(key + 'coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5), (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5), 'v-black', p, M)
    zc = lo[2] + (hi[2] - lo[2]) * 0.66
    box(key + 'logo', (hi[0] * 0.25, hi[1], zc - 2.5), (hi[0] * 0.25 + 4.5, hi[1] + 0.5, zc + 2.5), 'c-tee', p, M)
    decal_line(M, (hi[0] * 0.25 + 1, hi[1] + 0.55, zc), (hi[0] * 0.25 + 3.5, hi[1] + 0.55, zc), '#2B2B30', p, normal_local=(0, 1, 0))


def torso_elia(key, M, lo, hi, p, geo):
    # dark red check shirt in the middle, black blazer around it with lapels
    rbx(key + 'shirt', M, (lo[0] + 3, lo[1] + 2, lo[2]), (hi[0] - 3, hi[1] - 0.2, hi[2]), 'e-shirt', p, r=2, rt=2)
    for sx in (-1, 1):
        a, b = (lo[0], -3.5) if sx < 0 else (3.5, hi[0])
        rbx(key + f'bl{sx}', M, (a, lo[1], lo[2] - 2), (b, hi[1] + 0.6, hi[2]), 'e-blazer', p, r=2.5, rt=2.5)
        box(key + f'lap{sx}', (sx * 3.5 - 2, hi[1] + 0.5, hi[2] - 13), (sx * 3.5 + 2, hi[1] + 1.2, hi[2]), 'e-blazer', p, M)
        box(key + f'shc{sx}', (sx * 2.5 - 1.6, hi[1] - 0.5, hi[2] - 3), (sx * 2.5 + 1.6, hi[1] + 0.9, hi[2] + 1.5), 'e-shirt', p, M)
    rbx(key + 'blb', M, (lo[0], lo[1], lo[2] - 2), (hi[0], hi[1] - 2, hi[2]), 'e-blazer', p, r=2.5, rt=2.5)
    box(key + 'button', (2.6, hi[1] + 0.6, lo[2] + 7), (4.2, hi[1] + 1.1, lo[2] + 8.6), 'plastic', p, M)


def torso_marco(key, M, lo, hi, p, geo):
    rbx(key + 't', M, lo, hi, 'k-tee', p, r=3, rt=3)
    box(key + 'coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5), (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5), 'k-long', p, M)
    # waist bag worn across the chest: strap from the right shoulder to the left hip, bag at the left front
    zt, zb = hi[2] - 2, lo[2] + 6
    R = M @ Matrix.Translation((0, 0, (zt + zb) / 2)) @ Matrix.Rotation(math.atan2(zt - zb, hi[0] - lo[0]) * -1, 4, 'Y')
    L = math.hypot(zt - zb, hi[0] - lo[0]) / 2
    box(key + 'strap', (-L, hi[1] - 0.5, -1.4), (L, hi[1] + 1.0, 1.4), 'k-bag', p, R)
    box(key + 'strapb', (-L, lo[1] - 1.0, -1.4), (L, lo[1] + 0.5, 1.4), 'k-bag', p, R)
    box(key + 'bag', (lo[0] + 1, hi[1] - 1, lo[2] + 1), (lo[0] + 15, hi[1] + 5, lo[2] + 10), 'k-bag', p, M, rv=2, rt=2, rb=2, seg=1)
    box(key + 'neon', (lo[0] + 1.5, hi[1] + 4.8, lo[2] + 6.5), (lo[0] + 14.5, hi[1] + 5.3, lo[2] + 8), 'neon', p, M)


def torso_andrea(key, M, lo, hi, p, geo):
    rbx(key + 't', M, lo, hi, 'a-hood', p, r=3.5, rt=3.5)
    box(key + 'rib', (lo[0] - 0.3, lo[1] - 0.3, lo[2]), (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3), 'a-hood', p, M, rv=3.5, seg=2)
    box(key + 'pocket', (lo[0] + 5, hi[1], lo[2] + 3), (hi[0] - 5, hi[1] + 0.8, lo[2] + 12), 'a-hood', p, M, rv=1, seg=1)
    zc = lo[2] + (hi[2] - lo[2]) * 0.66
    for k, (x0, x1, dz) in enumerate([(-9, -4, 0), (-3, 2, 1), (3, 9, 0)]):
        box(key + f'print{k}', (x0, hi[1], zc + dz - 1.2), (x1, hi[1] + 0.5, zc + dz + 1.2), 'a-print', p, M)
    # hood behind the neck
    box(key + 'hood', (lo[0] + 3, lo[1] - 4, hi[2] - 8), (hi[0] - 3, lo[1] + 6, hi[2] + 4), 'a-hood', p, M, rv=4, rt=3, seg=2)
    for sx in (-1, 1):
        box(key + f'cord{sx}', (sx * 3 - 0.5, hi[1], hi[2] - 10), (sx * 3 + 0.5, hi[1] + 0.6, hi[2] - 1), 'mug-w', p, M)


def torso_taha(key, M, lo, hi, p, geo):
    box(key + 'tee', (-5, hi[1] - 2, lo[2] + 3), (5, hi[1] + 0.3, hi[2]), 't-tee', p, M)
    for sx in (-1, 1):
        a, b = (lo[0], -5) if sx < 0 else (5, hi[0])
        rbx(key + f'j{sx}', M, (a, lo[1], lo[2] - 1.5), (b, hi[1] + 0.8, hi[2]), 't-leather', p, r=2.5, rt=2.5)
        box(key + f'lap{sx}', (sx * 5 - 2.5, hi[1] + 0.6, hi[2] - 12), (sx * 5 + 2.5, hi[1] + 1.5, hi[2] + 1), 't-leather', p, M)
    rbx(key + 'jb', M, (lo[0], lo[1], lo[2] - 1.5), (hi[0], hi[1] - 2, hi[2]), 't-leather', p, r=2.5, rt=2.5)
    box(key + 'coll', (lo[0] + 3, lo[1] - 0.5, hi[2] - 2), (hi[0] - 3, lo[1] + 6, hi[2] + 4), 't-leather', p, M, rv=1.5, seg=1)
    box(key + 'zip', (-6.2, hi[1] + 0.8, lo[2]), (-5.2, hi[1] + 1.2, hi[2] - 10), 'metal', p, M)


def torso_desensi(key, M, lo, hi, p, geo):
    rbx(key + 't', M, lo, hi, 'd-flan', p, r=3, rt=3)
    box(key + 'coll', (lo[0] + 5, hi[1] - 3, hi[2] - 4), (hi[0] - 5, hi[1] + 0.8, hi[2] + 1.5), 'd-flan', p, M)
    for k in range(4):
        box(key + f'btn{k}', (-0.8, hi[1] + 0.3, lo[2] + 5 + k * 10), (0.8, hi[1] + 0.9, lo[2] + 6.6 + k * 10), 'mug-w', p, M)
    for sx in (-1, 1):
        box(key + f'pk{sx}', (sx * 7 - 3.5, hi[1], hi[2] - 16), (sx * 7 + 3.5, hi[1] + 0.7, hi[2] - 9), 'd-flan', p, M)


def torso_saverio(key, M, lo, hi, p, geo):
    rbx(key + 't', M, lo, hi, 's-tee', p, r=3, rt=3)
    box(key + 'coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5), (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5), 's-tee', p, M)
    # banana print: a yellow crescent on the chest with a dark tip
    zc = lo[2] + (hi[2] - lo[2]) * 0.55
    pts = [(1, 10), (3.5, 7), (5, 3.5), (5.5, 0), (4.5, -3.5), (2, -6), (-1, -7.5)]
    for k, (bx, bz) in enumerate(pts):
        box(key + f'ban{k}', (bx - 2.3, hi[1], zc + bz - 2.3), (bx + 2.3, hi[1] + 0.6, zc + bz + 2.3), 'banana', p, M)
    box(key + 'bantip', (0, hi[1], zc + 11.5), (2, hi[1] + 0.7, zc + 14), 'boot', p, M)


# extras -------------------------------------------------------------
def francesco_extras(key, M, ph, phair, pb, geo):
    pass


LOOKS = {
    'lorenzo': dict(name='Lorenzo', torso=torso_lorenzo, pants='l-pants', shoe='sneak', sole='sole', sleeve='l-navy',
                    hair='h-lor', hairfn=hair_lorenzo, brow='#2C201B', browthick=2, mouth='#9A4B3C'),
    'matteo': dict(name='Matteo', torso=torso_matteo, pants='m-pants', shoe='sneak', sole='sole', sleeve='m-white', cuff='m-teal',
                   hair='h-mat', hairfn=hair_matteo, brow='#2E201A', mouth='#9A4B3C'),
    'chiara': dict(name='Chiara', torso=torso_chiara, pants='c-pants', shoe='vans', sole='sneak', sleeve='c-tee', cuff='skin',
                   hair='h-chi', hairfn=hair_chiara, glasses='round', gcol='#A0763A', brow='#5C3C28', blush=True,
                   mouth='#B5605A', lash=True, cargo='c-pants', earring=[]),
    'francesco': dict(name='Francesco', torso=torso_francesco, pants='z-pants', shoe='boot', sole='boot-y', sleeve='z-white', cuff='z-navy',
                hair='h-francesco', hairfn=hair_francesco, glasses='square', brow='#211A1C', piercings=True, mouth='#8A4A40', ecol='#E8E6DE'),
    'vladimiro': dict(name='Vladimiro', torso=torso_vladimiro, pants='v-khaki', shoe='grey-shoe', sole='sneak', sleeve='v-black',
                      hair='h-vla', hairfn=hair_vladimiro, beard='stubble', beardfull=False, stache=False, brow='#483021',
                      skin='skin-o', mouth='#8F4A3A'),
    'elia': dict(name='Elia', torso=torso_elia, pants='jeans', shoe='sneak', sole='sole', sleeve='e-blazer', hair='h-eli',
                 hairfn=hair_elia, brow='#211814', browthick=2, mouth='#9A4B3C'),
    'marco': dict(name='Marco', torso=torso_marco, pants='k-cargo', shoe='shoe-kw', sole='boot', sleeve='k-long', cargo='k-cargo',
                  hair='h-mar', hairfn=hair_marco, glasses='square', brow='#483323', mouth='#8F4A3A'),
    'andrea': dict(name='Andrea', torso=torso_andrea, pants='a-jeans', shoe='shoe-kw', sole='sneak', sleeve='a-hood', hair='h-and',
                   hairfn=hair_andrea, beard='b-and', brow='#7E603B', skin='skin-o', mouth='#8F4A3A', earring=[]),
    'taha': dict(name='Taha', torso=torso_taha, pants='jeans', shoe='boot', sleeve='t-leather', skin='skin-t', hair='h-tah',
                 hairfn=hair_taha, glasses='square', beard='h-tah', brow='#191416', mouth='#6E3A2E'),
    'desensi': dict(name='De Sensi', torso=torso_desensi, pants='d-jeans', shoe='d-shoe', sleeve='d-flan', hair='h-des',
                    hairfn=hair_desensi, glasses='square', gcol='#3A3A3A', beard='h-des', brow='#3B2D23', mouth='#7C4D39', bald=True),
    'saverio': dict(name='Saverio', torso=torso_saverio, pants='s-pants', shoe='sneak', sole='sole', sleeve='s-tee', hair='h-sav',
                    hairfn=hair_saverio, glasses='round', beard='h-sav', brow='#241A16', mouth='#7C4D39'),
}
HEIGHTS = {'lorenzo': 1.75, 'matteo': 1.75, 'chiara': 1.50, 'francesco': 1.88, 'vladimiro': 1.75, 'elia': 1.75, 'marco': 1.75,
           'andrea': 1.75, 'taha': 1.78, 'desensi': 1.98, 'saverio': 1.75}
ORDER = ['lorenzo', 'matteo', 'chiara', 'francesco', 'vladimiro', 'elia', 'marco', 'andrea', 'taha', 'desensi', 'saverio']


def look_for(key, seated):
    lk = dict(LOOKS[key])
    s = HEIGHTS[key] / 1.75
    shh = s ** 0.35 * HEAD_SCALE
    hw, hh = 34 * shh, 40 * shh
    if key == 'andrea':
        lk['earring'] = [(-hw / 2 - 0.5, 0.5, 0)]  # z filled below
    if key == 'chiara':
        lk['earring'] = [(-hw / 2 - 0.5, 0.5, 0), (hw / 2 + 0.5, 0.5, 0)]
    if key == 'francesco':
        lk['earring'] = [(-hw / 2 - 0.5, 0.5, 0), (hw / 2 + 0.5, 0.5, 0)]
    # earring z: lobe height, relative to the head base
    if lk.get('earring'):
        T = 130 * s
        R = T - hh - 1
        t0 = 48 if seated else R * 0.56
        h0 = t0 + (max(R * 0.44, 31.0) if seated else R * 0.44) + 2.5 * s
        lk['earring'] = [(x, y, h0 + hh * 0.36) for x, y, _ in lk['earring']]
    return lk


# ---------------------------------------------------------------- place
DY = 25  # chair centre to desk edge when someone sits at it
if MODE == 'room':
    SEATS = {
        1: (45, 110 - DY, 90, 'lorenzo'), 2: (125, 110 - DY, 90, 'matteo'), 3: (402, 110 - DY, 90, 'chiara'),
        4: (482, 110 - DY, 90, 'francesco'), 5: (560, 110 - DY, 90, 'vladimiro'),
        6: (45, 270 + DY, 270, 'elia'), 7: (125, 270 + DY, 270, 'marco'), 8: (402, 270 + DY, 270, 'andrea'),
        9: (485, 270 + 44, 255, None), 10: (560, 270 + DY, 270, 'taha'),
    }
    RED = {1, 2, 3, 6, 7, 8}
    for n, (x, y, f, key) in SEATS.items():
        M = frame(x, y, f)
        chair(f'chair{n}', M, col='chair' if n in RED else 'chairk', bag=(n == 4))
        if key:
            person(key, M, HEIGHTS[key], look_for(key, True))
        Md = frame(x, y if n != 9 else 270 + DY, 90 if n <= 5 else 270)
        if n == 7:
            laptop('lap7', Md, y=38)
            mug('mug7', Md, -30, 40, 'mug-w')
            papers('pap7', Md, 30, 55, ang=-10, n=2)
            mouse('mouse7', Md, 28, 34)
        elif n == 9:
            monitor('mon9', Md, y=62)
            keyboard('kbd9', Md, y=38)
            mouse('mouse9', Md, 31, 38)
            papers('pap9', Md, -28, 52, ang=8, n=1)
        else:
            half, side = (16, 14) if n in (4, 5, 9, 10) else (17, 16)
            ultrawide(f'mon{n}', Md, y=64, half=half, side=side)
            keyboard(f'kbd{n}', Md, y=36)
            mouse(f'mouse{n}', Md, 29, 36)
            cable(f'cab{n}', Md, 6, 74, 101)
        extras = {1: [('mug', -29, 46, 'mug-r'), ('pap', -22, 70, 12, 3)],
                  2: [('mug', 30, 52, 'mug-y')],
                  3: [('mug', -28, 44, 'mug-w'), ('plant', 30, 60)],
                  4: [('mug', 30, 54, 'mug-b'), ('pap', -27, 62, -8, 2)],
                  5: [('mug', -27, 46, 'mug-w')],
                  6: [('mug', -29, 45, 'mug-w'), ('pap', 28, 62, -6, 2)],
                  8: [('mug', 29, 50, 'mug-y'), ('pap', -26, 66, 10, 2)],
                  10: [('mug', -28, 46, 'mug-r')]}.get(n, [])
        for e in extras:
            if e[0] == 'mug':
                mug(f'mugx{n}', Md, e[1], e[2], e[3])
            elif e[0] == 'pap':
                papers(f'papx{n}', Md, e[1], e[2], ang=e[3], n=e[4])
            elif e[0] == 'plant':
                plant(f'plantx{n}', Md, e[1], e[2], 75)
    # standing: De Sensi at the right end of the whiteboard, Saverio near the door
    person('desensi', frame(195, 42, 90), 1.98, dict(look_for('desensi', False), pose='point'), seated=False)
    person('saverio', frame(272, 332, 0), 1.75, dict(look_for('saverio', False), pose='mug'), seated=False)
    for key, (x, y) in (('desensi', (195, 42)), ('saverio', (272, 332))):
        rbox(key + '-sh', x - 18, y - 12, 0, x + 18, y + 12, 0.13, 'shadow', 1)

elif MODE == 'people':
    # three rows: 3/4 front facing screen-left, 3/4 front facing screen-right, back
    import itertools
    to_cam_deg = math.degrees(math.atan2(TO_CAM_ROOM[1], TO_CAM_ROOM[0]))
    rows = [to_cam_deg + 45, to_cam_deg - 45, to_cam_deg + 180 + 45]
    SP = 62
    ROWGAP = 360
    for r, fdeg in enumerate(rows):
        for i, key in enumerate(ORDER):
            off = (i - (len(ORDER) - 1) / 2) * SP
            dist = (1 - r) * ROWGAP
            x = RIGHT_ROOM[0] * off - TO_CAM_ROOM[0] * dist
            y = RIGHT_ROOM[1] * off - TO_CAM_ROOM[1] * dist
            M = frame(x, y, fdeg)
            person(f'{key}{r}', M, HEIGHTS[key], dict(look_for(key, False)), seated=False)
            PEOPLE[-1]['row'] = r
            PEOPLE[-1]['base'] = key
            c = M @ Vector((0, 0, 0))
            cyl(f'{key}{r}-sh', (c.x, c.y, 0), 17, 0.1, 'pshadow', new_part('pshadow', nooutline=True), seg=8)

# ---------------------------------------------------------------- camera framing
if MODE == 'room':
    pts = []
    for (x, y) in ((0, 0), (RW, 0), (RW, RD), (0, RD), (DOOR_X0, RD + REC_D + WT), (DOOR_X1, RD + REC_D + WT)):
        pts.append(B(x, y, -10))
    for (x, y, nx, ny) in ((0, 0, 1, 0), (0, RD, 1, 0), (0, 0, 0, 1), (RW, 0, 0, 1), (RW, 0, -1, 0), (RW, RD, -1, 0),
                           (0, RD, 0, -1), (RW, RD, 0, -1), (DOOR_X0, RD + REC_D, 0, -1), (DOOR_X1, RD + REC_D, 0, -1)):
        if is_back(nx, ny):
            pts.append(B(x, y, WALL_H))
    for (x, y) in ((-WT, -WT), (RW + WT, -WT), (RW + WT, RD + WT), (-WT, RD + WT)):
        pts.append(B(x, y, CUT_H))
else:
    pts = []
    for pp in PEOPLE:
        pts.append(Vector(pp['feet']) + Vector((0, 0, -12)))
        pts.append(Vector(pp['top']) + Vector((0, 0, 6)))
        for d in (-30, 30):
            pts.append(Vector(pp['feet']) + right * d)
us = [p.dot(right) for p in pts]
vs = [p.dot(up) for p in pts]
umin, umax, vmin, vmax = min(us), max(us), min(vs), max(vs)
cmpx = CMPX
if cmpx <= 0:
    cmpx = (umax - umin) / (W - 8)
cam_data.ortho_scale = cmpx * W if W >= H else cmpx * H
centre = right * ((umin + umax) / 2) + up * ((vmin + vmax) / 2)
if MODE == 'people':
    centre = right * ((umin + umax) / 2) + up * ((vmin + vmax) / 2 - 2 * cmpx)
cam.location = centre + back * 3000
cam_data.clip_start = 1
cam_data.clip_end = 8000
bpy.context.view_layer.update()
print('cm per art pixel', round(cmpx, 3), 'extent px', round((umax - umin) / cmpx), round((vmax - vmin) / cmpx))

# ---------------------------------------------------------------- tones
cam_loc = cam.location.copy()
dmin, dmax = 1e9, -1e9
for ob, g in OBJS:
    me = ob.data
    fac = ob.get('facing')
    fac = Vector(fac) if fac is not None else None
    for poly in me.polygons:
        n = poly.normal
        if fac is not None and n.z < 0.6 and Vector((n.x, n.y, 0)).dot(fac) > 0.62:
            t = 0  # the face plane is always the light tone
        elif n.z > 0.45:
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
if MODE == 'room':
    for ob, g in OBJS:
        ob.hide_render = not PARTS[ob['part'] - 1].get('person')
    render('ppart', 'OBJECT')
    render('pcode', 'MATERIAL')
    render('pdepth', 'VERTEX', depth16=True)


def proj(p):
    p = Vector(p)
    u = (p.dot(right) - centre.dot(right)) / cmpx + W / 2
    v = H / 2 - (p.dot(up) - centre.dot(up)) / cmpx
    d = ((p - cam_loc).dot(fwd) - dmin) / (dmax - dmin)
    return [u, v, d]


dec = []
for d in DECALS:
    if d['kind'] == 'face':
        fac = Vector(d['facing'])
        if fac.dot(back) <= 0.05:
            continue  # turned away: the back of the head is hair only
        e = dict(d)
        for k in ('nose', 'mouth'):
            e[k] = proj(d[k])
        e['eyes'] = [proj(p) for p in d['eyes']]
        e['earring'] = [proj(p) for p in d['earring']]
        e['shine'] = proj(d['shine']) if d['shine'] else None
        e['dir'] = 1 if fac.dot(right) > 0 else -1
        dec.append(e)
        continue
    if d['n'] is not None and Vector(d['n']).dot(back) <= 0.05:
        continue
    e = dict(d)
    e['a'] = proj(d['a'])
    if 'b' in d:
        e['b'] = proj(d['b'])
    dec.append(e)

regions = {}
if MODE == 'room':
    def region(x0, y0, x1, y1, z1):
        ps = [proj(B(x, y, z)) for x in (x0, x1) for y in (y0, y1) for z in (0, z1)]
        return [min(p[0] for p in ps), min(p[1] for p in ps), max(p[0] for p in ps), max(p[1] for p in ps)]
    regions['left'] = region(0, 60, 226, 300, 100)
    regions['right'] = region(350, 60, 600, 300, 100)

meta = dict(W=W, H=H, mode=MODE, view=VIEW, cmpx=cmpx, depth_range=[dmin, dmax],
            groups={g: G[g] for g in GROUPS}, group_order=GROUPS, patterns=PATTERNS, parts=PARTS, decals=dec,
            tags=[dict(text=t['text'], a=proj(t['a'])) for t in TAGS],
            people=[dict(p, feet=proj(p['feet']), top=proj(p['top'])) for p in PEOPLE], regions=regions)
with open(os.path.join(OUT, 'meta.json'), 'w') as f:
    json.dump(meta, f)
print('parts', len(PARTS), 'objects', len(OBJS), 'decals', len(dec))
