#!/usr/bin/env python3
"""Build the habbo room and people glbs from the Opus mockup.

Run from the project root:

  flock scan/.blender.lock nice -n 19 blender -b --threads 2 \
      --factory-startup -P scripts/room3d/habbo/export.py

Writes:
  public/room3d/habbo/room.glb
  archive/legacy-people/people/<key>.glb   (11 people + guest; T20: archived, the app assembles people from parts)
  archive/legacy-people/standing/<key>.glb (same people, standing, origin at the feet)
  archive/legacy-people/standing/<key>-mug.glb (six people holding a mug)
  archive/legacy-people/standing/desensi-point.glb (De Sensi pointing at the board)
  archive/legacy-people/manifest.json      (heights and triangle counts of the baked people)
  public/room3d/habbo/props/<person>/<name>.glb + props/manifest.json (person desk items)
  public/room3d/habbo/manifest.json        (theme, people heights, room and props triangles)

HABBO_ROOM_ONLY=1 rebuilds only room.glb and the props (people glbs untouched).

The geometry, colours, LOOKS and avatar builder are ported from
scripts/mockups-opus/habbo/full_scene.py. Units in the source are centimetres;
everything is exported in metres, glTF +Y up, so three.js x = room x,
z = room y, y = up. Room nodes sit at the world origin; every person sits at
the seat point with the hips at the node origin and faces -Y in Blender
(+Z in three.js).

Materials are flat base colours, plus one small embedded 128 px base-colour
atlas per person: the painted face decal and, for Matteo, the jacket print.
No lights, no cameras, no animation; the atlas is nearest filtered.
"""

import json
import math
import os
import shutil
import struct
import sys
import tempfile
import zlib

import bpy
import bmesh
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT_DIR = os.path.join(ROOT, "public", "room3d", "habbo")
LEGACY_DIR = os.path.join(ROOT, "archive", "legacy-people")  # T20: the baked people live here now
PEOPLE_DIR = os.path.join(LEGACY_DIR, "people")
STANDING_DIR = os.path.join(LEGACY_DIR, "standing")
ROOM_PATH = os.path.join(OUT_DIR, "room.glb")

# ---------------------------------------------------------------- shared people library
# The palette, the Part mesh builder, the atlas painters, the glasses, arm and
# hair helpers live in scripts/characters/lib (task T2), shared with the part
# build (scripts/characters/build_parts.py). The names are re-exported here so
# the room code and the per-person builders below read as before.
sys.path.insert(0, os.path.join(ROOT, "scripts", "characters"))

from lib.arm import short_arm  # noqa: E402
from lib.face import face_grid  # noqa: E402,F401
from lib.glasses import glasses_wire_mesh  # noqa: E402
from lib.hair import (fringe_row, hair_bumps, hair_dome, hair_lock, hair_shell,  # noqa: E402
                      jaw_shell, locks, parting, rrect_azimuth)
from lib.legacy_atlas import cleanup as cleanup_textures, texture_for  # noqa: E402
from lib.materials import MATS  # noqa: E402,F401
from lib.mesh import Part, rbx  # noqa: E402
from lib.palette import G, GLASSES_DETAIL_GROUPS, HAIR_GROUPS  # noqa: E402,F401
from lib.tex import (ANDREA_PRINT_SUB, ELBOW_V, TEX_CELLS, TEX_IMAGES, TEX_SIZE,  # noqa: E402,F401
                     TexCanvas, tex_rgb)

# ---------------------------------------------------------------- mesh builder state
# The room code draws into the current Part (CUR); NODES collects the parts of
# one export. The Part class itself is lib.mesh.Part.
CUR = None
NODES = []




class part_context:
    def __init__(self, name):
        self.part = Part(name)

    def __enter__(self):
        global CUR
        self.previous = CUR
        CUR = self.part
        NODES.append(self.part)
        return self.part

    def __exit__(self, *args):
        global CUR
        CUR = self.previous


def part(name):
    return part_context(name)


def box(name, lo, hi, group, part_id=None, M=None, **kw):
    CUR.box(name, lo, hi, group, M=M, **kw)


def rbox(name, x0, y0, z0, x1, y1, z1, group, part_id=None, **kw):
    return CUR.box(name, (x0, -y1, z0), (x1, -y0, z1), group, **kw)


def cyl(name, c, r, h, group, part_id=None, M=None, seg=8, r2=None):
    CUR.cyl(name, c, r, h, group, M=M, seg=seg, r2=r2)


def B(x, y, z):
    return Vector((x, -y, z))


def frame(x, y, facing_deg):
    a = math.radians(facing_deg)
    f = Vector((math.cos(a), -math.sin(a), 0))
    r = f.cross(Vector((0, 0, 1)))
    M = Matrix(((r.x, f.x, 0, 0), (r.y, f.y, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
    return Matrix.Translation(B(x, y, 0)) @ M


I = Matrix.Identity(4)

# ---------------------------------------------------------------- room
# Rebuilt 2026-12-09 from the office photo survey
# (design-shots/office-photos/2026-12-09/pass2/master.json, photos
# scan/office/2026-12-09/photo-1..19) and the owner's binding answers
# (scan/office/owner-notes-2026-12-09.md). Room centimetres: x east from the
# red wall, y south from the window wall, z up. rbox() takes room coordinates;
# frame(x, y, facing) gives a local frame whose +y is `facing` (90 = south).
# Colours are sampled from the photos. Every room group is prefixed `r-` so
# the people palette above stays untouched.

def _flat(hexmid):
    return (hexmid, hexmid, hexmid, hexmid)


ROOM_COLOURS = {
    # shell
    'r-floor': '#D9D0C0', 'r-grout': '#BFB5A4', 'r-skirt': '#CDC3B1', 'r-shadow': '#C6BCAB',
    'r-wall': '#E8E5DF', 'r-red': '#7F2F2D', 'r-cap': '#D2CFC8', 'r-cap-red': '#5E2220',
    'r-ceil': '#EEECE7', 'r-grid': '#C8C5BF', 'r-led': '#FFFFF4', 'r-soffit': '#E3E0DA',
    'r-grille': '#55595C', 'r-grille-f': '#D0D0CC', 'r-smoke': '#F4F3EF',
    'r-cup': '#EFEDE8', 'r-cupline': '#B4B1AA', 'r-handle': '#A3A7A9', 'r-lock': '#4E5154',
    'r-plinth': '#D3D0C9',
    'r-alu': '#B6BCBF', 'r-glass': '#BFD6DF', 'r-corridor': '#F3F2EE',
    'r-board': '#F7F6F3', 'r-screw': '#8E9193', 'r-socket': '#F1EEE9', 'r-socket-d': '#6E6E6E',
    'r-pic': '#6B4A3C', 'r-pic2': '#C9A23C',
    'r-winframe': '#F4F2ED', 'r-sky': '#C6D8DE', 'r-sill': '#D2BF9C', 'r-shutter': '#ECEAE4',
    'r-bin': '#D98A2B', 'r-bin-d': '#A9661C', 'r-pink': '#D98C86',
    'r-wb': '#FAFAF8', 'r-wbframe': '#B5BBBE', 'r-ink-k': '#2A2E33', 'r-ink-b': '#2F5FA8',
    'r-ink-r': '#C2413B', 'r-ink-g': '#3E9A5A',
    # furniture
    'r-desk': '#F2EFEB', 'r-leg': '#A6A5A1', 'r-grommet': '#D9D6D1', 'r-hole': '#3A3A3C',
    'r-chair-red': '#8F3E34', 'r-chair-k': '#262729', 'r-mesh': '#3B3C40', 'r-tube': '#2A2B2D',
    'r-castor': '#18191B', 'r-lift': '#6E7175',
    'r-ped': '#ADACA9', 'r-ped-d': '#8A8986', 'r-ped-top': '#B9B8B5',
    # screens
    'r-mon': '#1E1F22', 'r-mon-back': '#2B2C30', 'r-screen': '#22303B', 'r-silver': '#C4C5C3',
    'r-led-blue': '#5CA8E8', 'r-code-a': '#86C6D2', 'r-code-b': '#E9BB3A', 'r-code-c': '#7FB55E',
    'r-code-d': '#D9D9D4',
    # kit
    'r-kbd': '#2A2A2D', 'r-kbd-key': '#46474B', 'r-kbd-grey': '#8D8D90', 'r-kbd-cream': '#E4DAC6',
    'r-key-orange': '#E8742A', 'r-kbd-purple': '#7C76A6', 'r-key-yellow': '#E8C64A',
    'r-key-red': '#C8423A', 'r-mouse': '#232326',
    'r-steel': '#ABACA9', 'r-bottle-k': '#19181B', 'r-bottle-purple': '#A890D0',
    'r-bottle-pl': '#C3DCCF', 'r-cap-green': '#3A9A4A', 'r-mug': '#EDE6D6', 'r-white': '#F3F2EE',
    'r-cork': '#B98D5A', 'r-paper': '#F5F4EF', 'r-paper-l': '#BDBDB6', 'r-bag': '#EDEDE6',
    'r-nzxt': '#4F3C7A', 'r-riser': '#C9B48E', 'r-label-w': '#F4F2EC', 'r-label-k': '#202022',
    'r-label-r': '#C8423A',
    'r-lamp-w': '#F2F0EC', 'r-lamp-k': '#1F1F21', 'r-strip': '#ECEBE7', 'r-hub': '#E06A20',
    'r-cal': '#D23A3A', 'r-book': '#3A3A40', 'r-book2': '#2D4F7A', 'r-gear': '#2E8A50',
    'r-apple': '#C8302A', 'r-brown3d': '#6A3A20', 'r-crab': '#9A5A36', 'r-giotto': '#2E6FC0',
    'r-yellow': '#F2D23A', 'r-wood': '#9A7458', 'r-wood-l': '#B8946A',
    # passage
    'r-pine': '#DABC8C', 'r-pine-d': '#C39F6C', 'r-rail': '#18181A', 'r-rail-hole': '#6A6A6C',
    'r-green3d': '#2E9A5E', 'r-pi-w': '#EEEDEA', 'r-pi-g': '#55585D', 'r-poe': '#2D5FAA',
    'r-fan': '#141518', 'r-port': '#C9CBCD', 'r-pcb-g': '#2F7A45', 'r-cable': '#3A72CC',
    'r-cable-p': '#9060C4', 'r-cable-k': '#151517', 'r-brick': '#202022',
    'r-st-w': '#F5F3EF', 'r-st-k': '#1B1B1D', 'r-st-blue': '#3D7FD0', 'r-st-green': '#2E9E6A',
    'r-st-orange': '#E8742A', 'r-st-purple': '#6A3FA0', 'r-st-yellow': '#E9C43A',
    'r-tree': '#3E5C33', 'r-tree-d': '#2F4A28', 'r-bauble-b': '#2F62C4', 'r-bauble-s': '#C9CDD1',
    'r-star': '#F2D23A', 'r-pot': '#EDE4D1',
    'r-printer': '#252427', 'r-printer-gl': '#383D44', 'r-printer-lg': '#7C8086',
    'r-orange': '#E34802',
    'r-card': '#C8A77C', 'r-card-d': '#A9875D', 'r-kraft': '#D8C09A', 'r-ribbon': '#2E6B3A',
    'r-pole': '#9D9D9B', 'r-hook': '#F3F2EE', 'r-teal': '#23B49B', 'r-purple': '#6C40A8',
    'r-scarf': '#9E9E9A', 'r-umbrella': '#232326',
    # drawers column
    'r-tower': '#242426', 'r-tower-top': '#141416', 'r-tower-led': '#EEF4FA', 'r-tower-logo': '#7D8085',
    'r-dell-front': '#1A1A1C', 'r-dell-silver': '#B8BBBE', 'r-benq': '#C9CAC8',
    'r-planter-b': '#6B4A36', 'r-planter-g': '#2E8A50', 'r-succ': '#6E8F4A', 'r-soil': '#4A3528',
    'r-jar': '#C8D8C2', 'r-leaf': '#5E9A3A', 'r-drive': '#D8D6D2', 'r-hippo': '#7A7A80',
    'r-figure-y': '#F0D040', 'r-cup-paper': '#EFEBE3',
    # person props
    'r-mat': '#1C1C1E', 'r-flame-o': '#E8642A', 'r-flame-b': '#3F7FD8', 'r-flame-y': '#F2C640',
    'r-laptop-k': '#2E2C30', 'r-laptop-g': '#3E3B40', 'r-rgb-g': '#4CE07A', 'r-rgb-p': '#C858E8',
    'r-pad': '#3F4247', 'r-loq': '#45413E', 'r-bottle-blue': '#2E5C82', 'r-rubber': '#1F1F21',
    'r-plastic-bag': '#E9E9E2',
    'r-backpack': '#2B2D32', 'r-backpack-l': '#3E4148', 'r-strip-w': '#EFEEEA', 'r-strip-led': '#3CCB6A',
    'r-cable-w': '#E4E3DE', 'r-bauble-g': '#8E949A',
}
G.update({name: _flat(value) for name, value in ROOM_COLOURS.items()})

RW, RD = 600, 380
WALL_H = 290
CAP_H = 3
WT = 4
SOFFIT_Z = 248
SOFFIT_Y = 305
DOOR_X0, DOOR_X1 = 243, 358
DX0, DX1 = 255.5, 345.5
RECESS_D = 80
DESK_Z = 75

# Desks: A/B as measured; C/D/E 10 cm towards the door (owner, 2026-12-09).
DESKS = {
    'A': (5, 110, 165, 188),
    'B': (5, 192, 165, 270),
    'C': (362, 120, 442, 280),
    'D': (442, 120, 596, 198),
    'E': (442, 202, 596, 280),
}

# Seat point (chair centre) and the way the sitter faces (90 = south).
SEATS = {
    1: (45, 85, 90), 2: (125, 85, 90), 3: (402, 95, 90), 4: (482, 95, 90), 5: (560, 95, 90),
    6: (45, 295, 270), 7: (125, 295, 270), 8: (402, 305, 270), 9: (487, 318, 255),
    10: (560, 305, 270),
}
CHAIR_TYPE = {1: 'sled', 7: 'sled', 9: 'sled', 2: 'red', 3: 'red', 6: 'red', 8: 'red',
              4: 'mesh', 5: 'mesh', 10: 'mesh'}

# Desk anchor per seat: the desk front edge in front of the sitter, at desk-top
# height; local +y points into the desk, local +x is the sitter's right. The
# person props use the same anchors (src/lib/room3d/person-props.ts).
DESK_ANCHORS = {
    1: (45, 110, 90), 2: (125, 110, 90), 3: (402, 120, 90), 4: (482, 120, 90),
    5: (560, 120, 90), 6: (45, 270, 270), 7: (125, 270, 270), 8: (402, 280, 270),
    9: (485, 280, 270), 10: (560, 280, 270),
}

CODE_GROUPS = ['r-code-a', 'r-code-b', 'r-code-c', 'r-code-d']

# Child nodes: name -> parent node name (hidden together with the parent).
PARENTS = {}


def quad(pts, normal, group):
    """One flat quad from four room-cm points, wound to face `normal`."""
    vs = [Vector((x, -y, z)) for x, y, z in pts]
    n = Vector((normal[0], -normal[1], normal[2]))
    if (vs[1] - vs[0]).cross(vs[2] - vs[1]).dot(n) < 0:
        vs.reverse()
    CUR.mesh('q', [tuple(v) for v in vs], [(0, 1, 2, 3)], group)


def floor_quad(x0, y0, x1, y1, z, group):
    quad([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], (0, 0, 1), group)


def ceil_quad(x0, y0, x1, y1, z, group):
    quad([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], (0, 0, -1), group)


def wall_quad_y(x0, x1, z0, z1, y, facing, group):
    """Quad on a plane y = const facing +y (facing=1) or -y (facing=-1)."""
    quad([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], (0, facing, 0), group)


def wall_quad_x(y0, y1, z0, z1, x, facing, group):
    quad([(x, y0, z0), (x, y1, z0), (x, y1, z1), (x, y0, z1)], (facing, 0, 0), group)


def rot_box(name, cx, cy, z0, w, d, h, ang, group, **kw):
    """A box of w (local x) by d (local y) by h, centred on room (cx, cy), turned ang deg."""
    M = Matrix.Translation(B(cx, cy, 0)) @ Matrix.Rotation(math.radians(ang), 4, 'Z')
    box(name, (-w / 2, -d / 2, z0), (w / 2, d / 2, z0 + h), group, M=M, **kw)


def rcyl(name, x, y, z, r, h, group, seg=8, r2=None):
    cyl(name, B(x, y, z), r, h, group, seg=seg, r2=r2)


def hcyl(name, x, y, z, r, length, axis, group, seg=8):
    """A lying cylinder centred on room (x, y, z), axis 'x' or 'y'."""
    if axis == 'x':
        R = Matrix.Rotation(math.radians(90), 4, 'Y')
    else:
        R = Matrix.Rotation(math.radians(90), 4, 'X')
    M = Matrix.Translation(B(x, y, z)) @ R
    cyl(name, (0, 0, -length / 2), r, length, group, M=M, seg=seg)


def cable(name, pts, r, group, sides=4):
    """A thin swept cable through room-cm points."""
    ps = [Vector((x, -y, z)) for x, y, z in pts]
    rings = []
    for i, p in enumerate(ps):
        a = ps[max(0, i - 1)]
        b = ps[min(len(ps) - 1, i + 1)]
        t = (b - a)
        if t.length < 1e-6:
            t = Vector((1, 0, 0))
        t.normalize()
        up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
        u = t.cross(up).normalized()
        v = t.cross(u).normalized()
        ring = []
        for k in range(sides):
            ang = 2 * math.pi * (k + 0.5) / sides
            ring.append(tuple(p + r * (math.cos(ang) * u + math.sin(ang) * v)))
        rings.append(ring)
    CUR.tube(name, rings, group, closed=False, caps=False)


def lump(name, x, y, z, r, group, scale=(1.0, 1.0, 1.0)):
    CUR.lump(name, B(x, y, z), r, group, scale=scale)


# ---------------------------------------------------------------- floor
def floor_tiles(x0, y0, x1, y1, tile_w=30, tile_l=60, gap=1.4, zz=0.15):
    """Rectangular tiles, long side north-south, every other column offset."""
    x = x0 + tile_w
    while x < x1 - 1:
        floor_quad(x - gap / 2, y0, x + gap / 2, y1, zz, 'r-grout')
        x += tile_w
    col = 0
    x = x0
    while x < x1 - 1:
        xe = min(x1, x + tile_w)
        y = y0 + (tile_l / 2 if col % 2 else tile_l)
        while y < y1 - 1:
            floor_quad(x + gap / 2, y - gap / 2, xe - gap / 2, y + gap / 2, zz, 'r-grout')
            y += tile_l
        x += tile_w
        col += 1


def build_floor():
    with part('floor'):
        rbox('floor', 0, 0, -6, RW, RD, 0, 'r-floor')
        floor_tiles(0, 0, RW, RD)
        # white slab edges on the near sides, like the mockup's floor slab
        rbox('plinth-s-l', 0, RD, -6, DOOR_X0, RD + 1, 0, 'r-cup')
        rbox('plinth-s-r', DOOR_X1, RD, -6, RW, RD + 1, 0, 'r-cup')
        rbox('plinth-e', RW, 0, -6, RW + 1, RD, 0, 'r-cup')

    # The door recess floor (1.15 x 0.8 m) and its low curbs. The curbs keep
    # the cut-wall look when wall-s is hidden; with wall-s shown, the full
    # recess walls (wall-s-recess) stand over them.
    with part('floor-recess'):
        rbox('recess-floor', DOOR_X0, RD, -6, DOOR_X1, RD + RECESS_D, 0, 'r-floor')
        floor_tiles(DOOR_X0, RD, DOOR_X1, RD + RECESS_D)
        cw = 8
        rbox('recess-curb-l', DOOR_X0 - cw, RD, -6, DOOR_X0, RD + RECESS_D + cw, 12, 'r-wall')
        rbox('recess-curb-r', DOOR_X1, RD, -6, DOOR_X1 + cw, RD + RECESS_D + cw, 12, 'r-wall')
        rbox('recess-end-l', DOOR_X0 - cw, RD + RECESS_D, -6, DX0, RD + RECESS_D + cw, 12, 'r-wall')
        rbox('recess-end-r', DX1, RD + RECESS_D, -6, DOOR_X1 + cw, RD + RECESS_D + cw, 12, 'r-wall')
        cap, cap_h = 1.0, 2.4
        rbox('recess-cap-l', DOOR_X0 - cw, RD - cap, 12, DOOR_X0 + cap, RD + RECESS_D + cw + cap,
             12 + cap_h, 'r-cap')
        rbox('recess-cap-r', DOOR_X1 - cap, RD - cap, 12, DOOR_X1 + cw, RD + RECESS_D + cw + cap,
             12 + cap_h, 'r-cap')
        rbox('recess-cap-end-l', DOOR_X0 - cw, RD + RECESS_D - cap, 12, DX0 + cap,
             RD + RECESS_D + cw + cap, 12 + cap_h, 'r-cap')
        rbox('recess-cap-end-r', DX1 - cap, RD + RECESS_D - cap, 12, DOOR_X1 + cw,
             RD + RECESS_D + cw + cap, 12 + cap_h, 'r-cap')
        rbox('recess-plinth', DOOR_X0, RD + RECESS_D, -6, DOOR_X1, RD + RECESS_D + 1, 0, 'r-cup')


# ---------------------------------------------------------------- walls
def glass_board_y(x0, x1, z0, z1, y, facing, name):
    """White glass board on the north wall (facing +y), screws in the corners."""
    yy = y + facing * 1.0
    rbox(name, x0, min(y, yy), z0, x1, max(y, yy), z1, 'r-board')
    for sx in (x0 + 3, x1 - 4.2):
        for sz in (z0 + 3, z1 - 4.2):
            wall_quad_y(sx, sx + 1.2, sz, sz + 1.2, yy + facing * 0.05, facing, 'r-screw')


def glass_board_x(y0, y1, z0, z1, x, facing, name):
    xx = x + facing * 1.0
    rbox(name, min(x, xx), y0, z0, max(x, xx), y1, z1, 'r-board')
    for sy in (y0 + 3, y1 - 4.2):
        for sz in (z0 + 3, z1 - 4.2):
            wall_quad_x(sy, sy + 1.2, sz, sz + 1.2, xx + facing * 0.05, facing, 'r-screw')


def socket_x(y, z, x, facing, name):
    """A white wall socket on an x-plane wall (two pin holes)."""
    xx = x + facing * 1.2
    rbox(name, min(x, xx), y, z, max(x, xx), y + 8, z + 8, 'r-socket')
    wall_quad_x(y + 2.5, y + 5.5, z + 3.2, z + 4.8, xx + facing * 0.05, facing, 'r-socket-d')


def window_sash(name, x0, x1, z0, z1, M, handle=None):
    """A white casement sash in a local frame (x along the sash, -y = room side)."""
    fw = 5.0
    box(name + '-l', (x0, -3, z0), (x0 + fw, 0, z1), 'r-winframe', M=M)
    box(name + '-r', (x1 - fw, -3, z0), (x1, 0, z1), 'r-winframe', M=M)
    box(name + '-b', (x0 + fw, -3, z0), (x1 - fw, 0, z0 + fw + 1), 'r-winframe', M=M)
    box(name + '-t', (x0 + fw, -3, z1 - fw), (x1 - fw, 0, z1), 'r-winframe', M=M)
    box(name + '-gl', (x0 + fw, -1.8, z0 + fw + 1), (x1 - fw, -1.2, z1 - fw), 'r-sky', M=M)
    if handle is not None:
        hx = handle
        box(name + '-hb', (hx - 1.2, -4.2, 146), (hx + 1.2, -3, 152), 'r-alu', M=M)
        box(name + '-hl', (hx - 1.0, -6.2, 140), (hx + 1.0, -4.2, 151), 'r-alu', M=M)


def build_walls():
    wx0, wx1, wz0, wz1 = 243, 358, 82, 240
    with part('wall-n'):
        rbox('tw-l', 0, 0, -6, wx0, WT, WALL_H, 'r-wall')
        rbox('tw-r', wx1, 0, -6, RW, WT, WALL_H, 'r-wall')
        rbox('tw-b', wx0, 0, -6, wx1, WT, wz0, 'r-wall')
        rbox('tw-t', wx0, 0, wz1, wx1, WT, WALL_H, 'r-wall')
        rbox('cap-n', 0, 0, WALL_H, RW, WT + 0.8, WALL_H + CAP_H, 'r-cap')
        rbox('skirt-n', 0, WT, 0, RW, WT + 1.0, 8, 'r-skirt')
        # window: white outer frame, two closed sashes (lever handle on the
        # east one's meeting stile), inner shutters folded in the reveal,
        # light-wood sill (photos 11, 17)
        rbox('win-sky', wx0, 0.5, wz0, wx1, 1.0, wz1, 'r-sky')
        rbox('win-fl', wx0, 0.5, wz0, wx0 + 5, 4.5, wz1, 'r-winframe')
        rbox('win-fr', wx1 - 5, 0.5, wz0, wx1, 4.5, wz1, 'r-winframe')
        rbox('win-ft', wx0, 0.5, wz1 - 5, wx1, 4.5, wz1, 'r-winframe')
        rbox('win-fb', wx0, 0.5, wz0, wx1, 4.5, wz0 + 4, 'r-winframe')
        mid = (wx0 + wx1) / 2
        M = Matrix.Translation(B(0, 4.5, 0))
        window_sash('sash-w', wx0 + 5, mid, wz0 + 4, wz1 - 5, M)
        Mh = Matrix.Translation(B(wx1 - 5, 4.5, 0))
        window_sash('sash-e', -(wx1 - 5 - mid), 0, wz0 + 4, wz1 - 5, Mh,
                    handle=-(wx1 - 5 - mid) + 2.5)
        for k, (sx, sgn) in enumerate(((wx0 + 1, 1), (wx1 - 1, -1))):
            # two folded shutter leaves standing out of the reveal
            for leaf in range(2):
                xx = sx + sgn * leaf * 2.6
                rbox('shutter%d%d' % (k, leaf), min(xx, xx + sgn * 2.2), WT, wz0 + 2,
                     max(xx, xx + sgn * 2.2), WT + 20, wz1 - 3, 'r-shutter')
            rbox('shutter-knob%d' % k, min(sx, sx + sgn * 5.5), WT + 16, 150,
                 max(sx, sx + sgn * 5.5), WT + 17.5, 154, 'r-alu')
        rbox('win-sill', wx0 - 6, 0, wz0 - 3, wx1 + 6, 16, wz0, 'r-sill')
        rcyl('sill-pot', 291, 9, wz0, 4.5, 5, 'r-pink')
        # whiteboard x 0.45..2.01, 0.90..1.92 m: aluminium frame, tray,
        # magnets, two photo cards and a round sticker top right (photo 17)
        glass_board_y(30, 240, 72, 117, WT, 1, 'gb-n1')
        glass_board_y(368, 478, 72, 117, WT, 1, 'gb-n2')
        glass_board_y(480, 592, 72, 117, WT, 1, 'gb-n3')
        rbox('wb-frame', 45, WT, 90, 201, WT + 3.0, 192, 'r-wbframe')
        rbox('wb-face', 47, WT + 3.0, 92, 199, WT + 3.4, 190, 'r-wb')
        rbox('wb-tray', 55, WT, 87, 191, WT + 7, 90, 'r-wbframe')
        rbox('wb-marker1', 70, WT + 3.5, 90, 82, WT + 5.5, 91.6, 'r-ink-k')
        rbox('wb-marker2', 86, WT + 3.5, 90, 98, WT + 5.5, 91.6, 'r-ink-b')
        rbox('wb-eraser', 150, WT + 3.5, 90, 164, WT + 6.5, 93, 'r-ink-k')
        fy = WT + 3.45

        def ink(x0, z0, x1, z1, group, thick=1.4):
            dx, dz = x1 - x0, z1 - z0
            length = math.hypot(dx, dz)
            if length < 1e-6:
                return
            angle = -math.atan2(dz, dx)
            R = (Matrix.Translation((x0 + dx / 2, -(fy + 0.04), z0 + dz / 2))
                 @ Matrix.Rotation(angle, 4, 'Y'))
            box('wb-ink', (-length / 2, -0.04, -thick / 2), (length / 2, 0.04, thick / 2), group, M=R)

        # formulas top left, coloured notes top right, the 0/1 row and a cube
        for k, (x1, z) in enumerate(((112, 182), (96, 176), (104, 170), (88, 164), (110, 158),
                                     (92, 152), (100, 146))):
            ink(54 + (k % 2) * 3, z, x1, z, 'r-ink-k')
        for k, (x0, x1, z, group) in enumerate(((122, 170, 178, 'r-ink-g'), (126, 186, 171, 'r-ink-r'),
                                                (124, 160, 164, 'r-ink-r'))):
            ink(x0, z, x1, z, group)
        for k in range(8):
            cx = 104 + k * 9
            ink(cx - 2.5, 134, cx + 2.5, 134, 'r-ink-k')
            ink(cx - 2.5, 128, cx + 2.5, 128, 'r-ink-k')
            if k in (4, 5):
                ink(cx, 127, cx, 135, 'r-ink-k')
        ink(110, 112, 122, 112, 'r-ink-k')
        ink(110, 112, 110, 100, 'r-ink-k')
        ink(110, 100, 122, 100, 'r-ink-k')
        ink(122, 100, 122, 112, 'r-ink-k')
        ink(110, 112, 116, 118, 'r-ink-k')
        ink(122, 112, 128, 118, 'r-ink-k')
        ink(116, 118, 128, 118, 'r-ink-k')
        ink(128, 118, 128, 106, 'r-ink-k')
        ink(122, 100, 128, 106, 'r-ink-k')
        R = Matrix.Translation(B(186, fy, 172)) @ Matrix.Rotation(math.radians(-12), 4, 'Y')
        box('wb-card1', (-4.5, -0.5, -6), (4.5, 0, 6), 'r-white', M=R)
        box('wb-card1i', (-3.5, -0.6, -4.5), (3.5, -0.5, 3.5), 'r-st-purple', M=R)
        R = Matrix.Translation(B(193, fy, 160)) @ Matrix.Rotation(math.radians(8), 4, 'Y')
        box('wb-card2', (-3.5, -0.5, -4.5), (3.5, 0, 4.5), 'r-white', M=R)
        box('wb-card2i', (-2.6, -0.6, -3.2), (2.6, -0.5, 2.6), 'r-st-blue', M=R)
        rbox('wb-sticker', 186, fy, 145, 192, fy + 0.6, 151, 'r-st-blue')
        rbox('wb-sticker-i', 187.5, fy + 0.6, 146.5, 190.5, fy + 0.7, 149.5, 'r-st-w')
        for k, (mx, mz) in enumerate(((52, 186), (60, 186), (180, 186), (140, 120))):
            rbox('wb-magnet%d' % k, mx, fy, mz, mx + 2.2, fy + 1.4, mz + 2.2, 'r-ink-k')
        # orange bin on the floor under the window, slightly right of centre
        rcyl('bin', 305, 16, 0, 10.0, 30, 'r-bin', seg=10, r2=12.5)
        rcyl('bin-rim', 305, 16, 29, 12.8, 2.2, 'r-bin-d', seg=10)
        rcyl('bin-bag', 305, 16, 30.5, 11.6, 0.8, 'r-plastic-bag', seg=10)

    with part('wall-w'):
        rbox('redwall', 0, 0, -6, WT, RD, WALL_H, 'r-red')
        rbox('cap-w', 0, 0, WALL_H, WT + 0.8, RD, WALL_H + CAP_H, 'r-cap-red')
        rbox('skirt-w', WT, 0, 0, WT + 1.0, RD, 8, 'r-skirt')
        glass_board_x(75, 210, 72, 116, WT, 1, 'gb-w1')
        glass_board_x(212, 345, 72, 116, WT, 1, 'gb-w2')
        socket_x(103, 42, WT, 1, 'sock-w1')
        socket_x(112, 42, WT, 1, 'sock-w2')
        rbox('pic-w', WT, 128, 117, WT + 0.6, 134, 125, 'r-pic')
        rbox('pic-w-i', WT + 0.6, 129, 118.5, WT + 0.7, 133, 123.5, 'r-pic2')

    with part('wall-e'):
        rbox('whitewall', RW - WT, 0, -6, RW, RD, WALL_H, 'r-wall')
        rbox('cap-e', RW - WT - 0.8, 0, WALL_H, RW, RD, WALL_H + CAP_H, 'r-cap')
        rbox('skirt-e', RW - WT - 1.0, 0, 0, RW - WT, RD, 8, 'r-skirt')
        glass_board_x(60, 180, 72, 120, RW - WT, -1, 'gb-e1')
        glass_board_x(182, 340, 72, 120, RW - WT, -1, 'gb-e2')
        socket_x(140, 40, RW - WT, -1, 'sock-e1')
        socket_x(149, 40, RW - WT, -1, 'sock-e2')
        rbox('pic-e', RW - WT - 0.6, 172, 121, RW - WT, 178, 128, 'r-pic')
        rbox('pic-e-i', RW - WT - 0.7, 173, 122.5, RW - WT - 0.6, 177, 126.5, 'r-pic2')

    # Door wall: the built-in cupboard fronts are the wall plane (z 3.80 in
    # the scan), the ceiling step runs along it, the door recess goes out of
    # the room (child node wall-s-recess, hidden with wall-s).
    with part('wall-s'):
        rbox('soffit', 0, SOFFIT_Y, SOFFIT_Z, RW, RD, WALL_H, 'r-soffit')
        rbox('cap-s', 0, RD - 0.8, WALL_H, RW, RD + 0.4, WALL_H + CAP_H, 'r-cap')
        rbox('soffit-top', 0, SOFFIT_Y, WALL_H - 0.1, RW, RD - 0.8, WALL_H + 0.5, 'r-cap')
        # long AC grille in the step's front face, centred over the recess
        gx0, gx1 = 246, 355
        rbox('ac-frame', gx0, SOFFIT_Y - 1.2, 256, gx1, SOFFIT_Y, 277, 'r-grille-f')
        wall_quad_y(gx0 + 2, gx1 - 2, 258, 275, SOFFIT_Y - 1.25, -1, 'r-grille')
        for k in range(5):
            z = 259.5 + k * 3.2
            rbox('ac-slat%d' % k, gx0 + 2, SOFFIT_Y - 1.6, z, gx1 - 2, SOFFIT_Y - 1.25, z + 1.2,
                 'r-grille-f')
        # thin second slot grille on the underside of the step (photo 18)
        ceil_quad(258, SOFFIT_Y + 3, 342, SOFFIT_Y + 8, SOFFIT_Z - 0.05, 'r-grille')
        for name, x0, x1, pairs in (('cup-w', 0, DOOR_X0, (68, 175)), ('cup-e', DOOR_X1, RW, (426, 533))):
            # carcass face, plinth, top fascia under the step
            rbox(name, x0, RD - 1.5, 0, x1, RD, SOFFIT_Z, 'r-cup')
            rbox(name + '-plinth', x0, RD - 2.0, 0, x1, RD - 1.5, 7, 'r-plinth')
            rbox(name + '-fascia', x0, RD - 2.2, 236, x1, RD - 1.5, 237, 'r-cupline')
            edges = sorted({e for xc in pairs for e in (xc - 53.5, xc, xc + 53.5)})
            for k, xx in enumerate(edges):
                rbox('%s-seam%d' % (name, k), xx - 0.6, RD - 2.2, 7, xx + 0.6, RD - 1.5, 236,
                     'r-cupline')
            for k, xc in enumerate(pairs):
                # bar handles side by side at the meeting edge, lock below
                rbox('%s-hl%d' % (name, k), xc - 14, RD - 4.5, 122, xc - 3, RD - 1.5, 125, 'r-handle')
                rbox('%s-hr%d' % (name, k), xc + 3, RD - 4.5, 122, xc + 14, RD - 1.5, 125, 'r-handle')
                rbox('%s-lock%d' % (name, k), xc + 4.5, RD - 2.6, 111.5, xc + 7.5, RD - 1.5, 114.5,
                     'r-lock')
        rbox('rec-lintel', DOOR_X0, RD - 1.5, SOFFIT_Z - 4, DOOR_X1, RD, SOFFIT_Z, 'r-wall')

    with part('wall-s-recess'):
        PARENTS['wall-s-recess'] = 'wall-s'
        ry0, ry1 = RD, RD + RECESS_D
        rbox('rec-side-w', DOOR_X0 - 5, ry0, 0, DOOR_X0, ry1, SOFFIT_Z, 'r-wall')
        rbox('rec-side-e', DOOR_X1, ry0, 0, DOOR_X1 + 5, ry1, SOFFIT_Z, 'r-wall')
        rbox('rec-ceil', DOOR_X0, ry0, SOFFIT_Z, DOOR_X1, ry1, SOFFIT_Z + 4, 'r-soffit')
        rbox('rec-end-w', DOOR_X0, ry1, 0, DX0, ry1 + 4, SOFFIT_Z, 'r-wall')
        rbox('rec-end-e', DX1, ry1, 0, DOOR_X1, ry1 + 4, SOFFIT_Z, 'r-wall')
        rbox('rec-end-t', DX0, ry1, 205, DX1, ry1 + 4, SOFFIT_Z, 'r-wall')
        rbox('rec-skirt-w', DOOR_X0, ry0, 0, DOOR_X0 + 1, ry1, 8, 'r-skirt')
        rbox('rec-skirt-e', DOOR_X1 - 1, ry0, 0, DOOR_X1, ry1, 8, 'r-skirt')
        rbox('corridor', DOOR_X0, ry1 + 6, 0, DOOR_X1, ry1 + 7, SOFFIT_Z, 'r-corridor')
        # aluminium frame and the glass leaf with three panes
        rbox('door-jamb-w', DX0, ry1 - 1, 0, DX0 + 3, ry1 + 4, 205, 'r-alu')
        rbox('door-jamb-e', DX1 - 3, ry1 - 1, 0, DX1, ry1 + 4, 205, 'r-alu')
        rbox('door-head', DX0, ry1 - 1, 202, DX1, ry1 + 4, 205, 'r-alu')
        lx0, lx1 = DX0 + 3, DX1 - 3
        rbox('leaf-w', lx0, ry1, 0, lx0 + 6, ry1 + 3, 202, 'r-alu')
        rbox('leaf-e', lx1 - 6, ry1, 0, lx1, ry1 + 3, 202, 'r-alu')
        for k, (z0, z1) in enumerate(((0, 10), (70, 75), (136, 141), (196, 202))):
            rbox('leaf-rail%d' % k, lx0 + 6, ry1, z0, lx1 - 6, ry1 + 3, z1, 'r-alu')
        for k, (z0, z1) in enumerate(((10, 70), (75, 136), (141, 196))):
            rbox('leaf-pane%d' % k, lx0 + 6, ry1 + 1.2, z0, lx1 - 6, ry1 + 1.8, z1, 'r-glass')
        rbox('leaf-handle-b', lx1 - 10, ry1 - 1, 98, lx1 - 7, ry1, 112, 'r-alu')
        rbox('leaf-handle', lx1 - 22, ry1 - 3, 106, lx1 - 7, ry1 - 1, 108.5, 'r-alu')
        rbox('switch', DOOR_X1 - 0.8, ry0 + 8, 102, DOOR_X1, ry0 + 16, 112, 'r-socket')

    # Low cut wall stubs: the app hides a front wall and shows its stub.
    low, cap_h = 12, 2.4
    for side in ('n', 'e', 's', 'w'):
        with part('wall-%s-low' % side):
            if side == 'n':
                rbox('stub', 0, 0, -6, RW, WT, low, 'r-wall')
                rbox('cap', 0, 0, low, RW, WT + 0.8, low + cap_h, 'r-cap')
            elif side == 's':
                rbox('stub-l', 0, RD - WT, -6, DOOR_X0, RD, low, 'r-cup')
                rbox('stub-r', DOOR_X1, RD - WT, -6, RW, RD, low, 'r-cup')
                rbox('cap-l', 0, RD - WT - 0.8, low, DOOR_X0, RD, low + cap_h, 'r-cap')
                rbox('cap-r', DOOR_X1, RD - WT - 0.8, low, RW, RD, low + cap_h, 'r-cap')
            elif side == 'w':
                rbox('stub', 0, 0, -6, WT, RD, low, 'r-red')
                rbox('cap', 0, 0, low, WT + 0.8, RD, low + cap_h, 'r-cap-red')
            else:
                rbox('stub', RW - WT, 0, -6, RW, RD, low, 'r-wall')
                rbox('cap', RW - WT - 0.8, 0, low, RW, RD, low + cap_h, 'r-cap')


def build_ceiling():
    """Suspended ceiling at 2.9 m: 60 cm tile grid, square LED panels, smoke
    detector. Own node `ceiling`: the app hides it, the photo renders show it."""
    with part('ceiling'):
        rbox('ceil', 0, 0, WALL_H, RW, SOFFIT_Y, WALL_H + 2, 'r-ceil')
        z = WALL_H - 0.05
        x = 60
        while x < RW:
            ceil_quad(x - 0.8, 0, x + 0.8, SOFFIT_Y, z, 'r-grid')
            x += 60
        y = 65
        while y < SOFFIT_Y:
            ceil_quad(0, y - 0.8, RW, y + 0.8, z, 'r-grid')
            y += 60
        for k, (x0, y0) in enumerate(((240, 65), (60, 245), (420, 245))):
            rbox('led%d' % k, x0 + 1, y0 + 1, WALL_H - 1.2, x0 + 59, y0 + 59, WALL_H, 'r-grille-f')
            ceil_quad(x0 + 3, y0 + 3, x0 + 57, y0 + 57, WALL_H - 1.25, 'r-led')
        rcyl('smoke', 292, 110, WALL_H - 3, 5.5, 3, 'r-smoke')
        rcyl('smoke-led', 292, 110, WALL_H - 3.3, 1.2, 0.4, 'r-ink-r')


# ---------------------------------------------------------------- desks
def build_desks():
    grommets = {'C': [(374, 138), (374, 262)]}
    for d, (x0, y0, x1, y1) in DESKS.items():
        with part('desk-' + d):
            rbox('top', x0, y0, 72.5, x1, y1, DESK_Z, 'r-desk')
            for k, (lx, ly) in enumerate(((x0 + 2, y0 + 2), (x1 - 7, y0 + 2), (x0 + 2, y1 - 7),
                                          (x1 - 7, y1 - 7))):
                rbox('leg%d' % k, lx, ly, 0, lx + 5, ly + 5, 72.5, 'r-leg')
                rbox('foot%d' % k, lx - 0.3, ly - 0.3, 0, lx + 5.3, ly + 5.3, 1.2, 'r-castor')
            # apron rails under the top
            rbox('rail-n', x0 + 7, y0 + 2.5, 67, x1 - 7, y0 + 4.5, 72.5, 'r-leg')
            rbox('rail-s', x0 + 7, y1 - 4.5, 67, x1 - 7, y1 - 2.5, 72.5, 'r-leg')
            rbox('rail-w', x0 + 2.5, y0 + 7, 67, x0 + 4.5, y1 - 7, 72.5, 'r-leg')
            rbox('rail-e', x1 - 4.5, y0 + 7, 67, x1 - 2.5, y1 - 7, 72.5, 'r-leg')
            for k, (gx, gy) in enumerate(grommets.get(d, [])):
                rcyl('grommet%d' % k, gx, gy, DESK_Z, 4.2, 0.4, 'r-grommet', seg=8)
                rcyl('grommet-h%d' % k, gx, gy, DESK_Z + 0.05, 2.8, 0.4, 'r-hole', seg=8)
            rbox('shadow', x0 + 2, y0 + 2, 0, x1 - 2, y1 - 2, 0.6, 'r-shadow')
            # loose black cables falling off the monitor edge of the desk to the
            # floor (photos 1, 2, 8, 13); C drops them on its west side
            for k in range(2):
                if d == 'C':
                    t = y0 + (y1 - y0) * (0.3 + 0.4 * k)
                    pts = [(x0 + 6, t, 74), (x0 - 1, t, 70), (x0 - 3, t + 1, 36), (x0 - 4, t, 1.0),
                           (x0 - 14, t + 8, 0.7)]
                else:
                    t = x0 + (x1 - x0) * (0.3 + 0.4 * k)
                    e, o = (y0, -1) if d in 'AD' else (y1, 1)
                    pts = [(t, e - o * 6, 74), (t, e + o * 1, 70), (t + 1, e + o * 3, 36),
                           (t, e + o * 4, 1.0), (t + 10, e + o * 14, 0.7)]
                cable('dcab%d' % k, pts, 0.5, 'r-cable-k')


# ---------------------------------------------------------------- chairs
def chair_base(name, M):
    cyl(name + '-lift', (0, 0, 8), 2.4, 33, 'r-lift', M=M, seg=6)
    box(name + '-hub', (-3.5, -3.5, 7.5), (3.5, 3.5, 11), 'r-castor', M=M)
    for k in range(5):
        R = M @ Matrix.Rotation(math.radians(90 + 72 * k), 4, 'Z')
        box(name + '-leg%d' % k, (0, -2, 5.5), (27, 2, 9), 'r-castor', M=R)
        box(name + '-wheel%d' % k, (23.5, -2.2, 0), (28.5, 2.2, 5), 'r-castor', M=R)


def chair_arms(name, M, pad='r-castor'):
    for s in (-1, 1):
        box(name + '-armp%d' % s, (s * 24 - 1.5, -7, 44), (s * 24 + 1.5, -3, 64), 'r-castor', M=M)
        box(name + '-armpad%d' % s, (s * 24 - 3.0, -15, 64), (s * 24 + 3.0, 10, 67), pad, M=M,
            rv=1.2, rt=0.8, seg=1)


def chair_red(name, M, arms=True, sled=False):
    """Red leather seat and back, black plastic back shell (photos 07, 09)."""
    box(name + '-cush', (-23, -20, 44), (23, 22, 51), 'r-chair-red', M=M, rv=4, rt=2, seg=1)
    box(name + '-under', (-19, -16, 40.5), (19, 18, 44), 'r-chair-k', M=M)
    box(name + '-back', (-21, -29, 55), (21, -22.5, 99), 'r-chair-red', M=M, rv=4, rt=4, seg=1)
    box(name + '-shell', (-19.5, -31, 57), (19.5, -29, 96), 'r-chair-k', M=M, rv=3, seg=1)
    box(name + '-spine', (-3, -30, 38), (3, -24, 58), 'r-chair-k', M=M)
    if arms:
        chair_arms(name, M)
    if sled:
        # black tube sled base: floor runners, front and rear uprights
        for s in (-1, 1):
            x0, x1 = s * 22 - 1.5, s * 22 + 1.5
            box(name + '-run%d' % s, (x0, -24, 0), (x1, 24, 2.6), 'r-tube', M=M)
            box(name + '-fup%d' % s, (x0, 21, 0), (x1, 24, 42), 'r-tube', M=M)
            box(name + '-rup%d' % s, (x0, -24, 0), (x1, -21, 42), 'r-tube', M=M)
            box(name + '-srail%d' % s, (x0, -24, 39.5), (x1, 24, 42), 'r-tube', M=M)
        box(name + '-cross', (-22, 21, 0), (22, 24, 2.6), 'r-tube', M=M)
    else:
        chair_base(name, M)


def chair_mesh(name, M):
    """Black mesh task chair (photos 11, 14, 15)."""
    box(name + '-cush', (-23, -20, 44), (23, 22, 51), 'r-chair-k', M=M, rv=4, rt=2, seg=1)
    box(name + '-under', (-19, -16, 40.5), (19, 18, 44), 'r-castor', M=M)
    box(name + '-frame', (-21, -29, 55), (21, -24, 101), 'r-chair-k', M=M, rv=4, rt=4, seg=1)
    box(name + '-mesh', (-18.5, -24.2, 58), (18.5, -23.6, 98), 'r-mesh', M=M)
    box(name + '-lumbar', (-17, -24.4, 64), (17, -23.4, 70), 'r-chair-k', M=M)
    box(name + '-spine', (-3, -29, 38), (3, -24, 58), 'r-castor', M=M)
    chair_arms(name, M)
    chair_base(name, M)


def build_chairs():
    for n, (x, y, facing) in SEATS.items():
        M = frame(x, y, facing)
        with part('chair-%d' % n):
            kind = CHAIR_TYPE[n]
            if kind == 'mesh':
                chair_mesh('chair-%d' % n, M)
            else:
                chair_red('chair-%d' % n, M, arms=(kind == 'red' or n == 1), sled=(kind == 'sled'))
            c = M @ Vector((0, 0, 0))
            cyl('shadow', c, 26, 0.6, 'r-shadow', seg=8)


# ---------------------------------------------------------------- monitors
def screen_code(name, M, x0, x1, z0, z1, y):
    rows = 5
    for k in range(rows):
        zz = z1 - 3.5 - k * (z1 - z0 - 6) / (rows - 1)
        a = x0 + 2 + (k % 3) * 2.5
        b = min(x1 - 2, a + (x1 - x0) * (0.25 + 0.12 * ((k * 7) % 4)))
        box(name + '-code%d' % k, (a, y - 0.15, zz - 0.35), (b, y, zz + 0.35),
            CODE_GROUPS[k % 4], M=M)


def mon_curved(name, M, width=82, height=36, lift=13, back='r-mon', stand='v', code=True):
    """Curved ultra-wide: centre panel plus two panels turned 16 deg, V or
    pillar stand. Local frame: the screen faces -y (the sitter)."""
    half = width * 0.262
    side = width * 0.25
    z0 = DESK_Z + lift
    z1 = z0 + height
    box(name + '-mid', (-half, 0, z0), (half, 2.6, z1), back, M=M)
    box(name + '-scr', (-half + 0.8, -0.4, z0 + 2.2), (half - 0.8, 0, z1 - 0.9), 'r-screen', M=M)
    for s in (-1, 1):
        R = M @ Matrix.Translation((s * half, 0, 0)) @ Matrix.Rotation(math.radians(-s * 16), 4, 'Z')
        lo, hi = ((0, 0, z0), (side, 2.6, z1)) if s > 0 else ((-side, 0, z0), (0, 2.6, z1))
        box(name + '-side%d' % s, lo, hi, back, M=R)
        slo, shi = (((0, -0.4, z0 + 2.2), (side - 0.8, 0, z1 - 0.9)) if s > 0
                    else ((-side + 0.8, -0.4, z0 + 2.2), (0, 0, z1 - 0.9)))
        box(name + '-scrs%d' % s, slo, shi, 'r-screen', M=R)
    box(name + '-hump', (-9, 2.6, z0 + 6), (9, 5.5, z1 - 8), back, M=M)
    neck = 'r-silver' if back == 'r-silver' else 'r-mon'
    box(name + '-neck', (-3, 5.5, DESK_Z), (3, 8, z0 + 16), neck, M=M)
    if stand == 'v':
        for s in (-1, 1):
            R = M @ Matrix.Translation((0, 7, 0)) @ Matrix.Rotation(math.radians(s * 38), 4, 'Z')
            box(name + '-foot%d' % s, (-1.6, -22, DESK_Z), (1.6, 0, DESK_Z + 1.4), neck, M=R)
    else:
        box(name + '-base', (-12, -4, DESK_Z), (12, 12, DESK_Z + 1.4), neck, M=M, rv=2, seg=1)
    box(name + '-led', (half - 4, -0.5, z0 + 0.6), (half - 2.6, -0.3, z0 + 1.4), 'r-led-blue', M=M)
    if code:
        screen_code(name, M, -half, half, z0 + 2.2, z1 - 0.9, -0.4)


def mon_flat(name, M, width=82, height=36, lift=12, base='rect', code=True, col='r-mon'):
    z0 = DESK_Z + lift
    z1 = z0 + height
    box(name + '-body', (-width / 2, 0, z0), (width / 2, 2.2, z1), col, M=M)
    box(name + '-scr', (-width / 2 + 0.8, -0.4, z0 + 2.0), (width / 2 - 0.8, 0, z1 - 0.8),
        'r-screen', M=M)
    box(name + '-back', (-10, 2.2, z0 + 6), (10, 4.5, z1 - 8), 'r-mon-back', M=M)
    box(name + '-neck', (-2.5, 4.5, DESK_Z), (2.5, 7, z0 + 14), col, M=M)
    if base == 'round':
        cyl(name + '-base', (0, 4, DESK_Z), 11, 1.4, col, M=M, seg=10)
    else:
        box(name + '-base', (-13, -2, DESK_Z), (13, 12, DESK_Z + 1.3), col, M=M)
    if code:
        screen_code(name, M, -width / 2, width / 2, z0 + 2.0, z1 - 0.8, -0.4)


def mon_43(name, M, width=38, height=31, lift=10, col='r-mon', bezel_bottom=False, buttons=True,
           base_z=DESK_Z):
    """An old 4:3 monitor (the Dell on the rack, the BenQ on the pedestal)."""
    z0 = base_z + lift
    z1 = z0 + height
    box(name + '-body', (-width / 2, 0, z0), (width / 2, 4.5, z1), col, M=M)
    box(name + '-scr', (-width / 2 + 2, -0.4, z0 + 3), (width / 2 - 2, 0, z1 - 2), 'r-screen', M=M)
    box(name + '-back', (-12, 4.5, z0 + 5), (12, 9, z1 - 6), col, M=M)
    box(name + '-neck', (-3, 4, base_z), (3, 7, z0 + 8), col, M=M)
    cyl(name + '-base', (0, 4, base_z), 11, 1.5, col, M=M, seg=10)
    if buttons:
        for k in range(4):
            box(name + '-btn%d' % k, (width / 2 - 11 + k * 2.6, -0.5, z0 + 1), (width / 2 - 10 + k * 2.6,
                                                                              0, z0 + 2),
                'r-silver', M=M)


def build_monitors():
    # monitor-<seat>: position (room cm), facing (90 = screen faces north, the
    # sitter is north of it), kind. Seat 9 has none (owner).
    with part('monitor-1'):
        M = frame(52, 173, 90)
        # labelled cardboard box riser: white, black and red labels
        box('riser', (-20, -10, DESK_Z), (20, 12, DESK_Z + 14), 'r-riser', M=M)
        box('riser-lw', (-16, -10.3, DESK_Z + 3), (-4, -10, DESK_Z + 11), 'r-label-w', M=M)
        box('riser-lk', (-2, -10.3, DESK_Z + 4), (8, -10, DESK_Z + 10), 'r-label-k', M=M)
        box('riser-lr', (10, -10.3, DESK_Z + 3), (17, -10, DESK_Z + 7), 'r-label-r', M=M)
        mon_flat('monitor-1', M, width=82, height=36, lift=26)
    with part('monitor-2'):
        mon_curved('monitor-2', frame(125, 176, 90))
    with part('monitor-3'):
        mon_curved('monitor-3', frame(392, 194, 90), width=70, height=34)
    with part('monitor-4'):
        mon_flat('monitor-4', frame(482, 190, 90), width=82, height=36)
    with part('monitor-5'):
        M = frame(566, 184, 90)
        box('nzxt', (-22, -12, DESK_Z), (22, 12, DESK_Z + 13), 'r-nzxt', M=M)
        box('nzxt-txt', (-19, -12.3, DESK_Z + 6), (-6, -12, DESK_Z + 9.5), 'r-white', M=M)
        box('nzxt-txt2', (6, -12.3, DESK_Z + 3), (18, -12, DESK_Z + 4.5), 'r-white', M=M)
        mon_curved('monitor-5', M, width=70, height=34, lift=24, stand='pillar')
    with part('monitor-6'):
        mon_curved('monitor-6', frame(42, 204, 270), back='r-silver')
    with part('monitor-7'):
        mon_flat('monitor-7', frame(150, 214, 270), width=55, height=33, lift=11, base='round')
    with part('monitor-8'):
        mon_curved('monitor-8', frame(398, 212, 270))
    with part('monitor-10'):
        mon_curved('monitor-10', frame(540, 213, 270))


# ---------------------------------------------------------------- desk kit
def keyboard(name, x, y, w, d, ang, body='r-kbd', keys='r-kbd-key', accent=None, z=DESK_Z):
    """A compact keyboard at room (x, y): body plus key rows."""
    M = Matrix.Translation(B(x, y, 0)) @ Matrix.Rotation(math.radians(ang), 4, 'Z')
    box(name, (-w / 2, -d / 2, z), (w / 2, d / 2, z + 2.0), body, M=M, rv=0.8, seg=1)
    rows = max(3, int(d / 3))
    for r in range(rows):
        yy = -d / 2 + 1.5 + r * (d - 3) / max(1, rows - 1)
        box(name + '-row%d' % r, (-w / 2 + 1.2, yy - 0.6, z + 2.0), (w / 2 - 1.2, yy + 0.6, z + 2.6),
            keys, M=M)
    if accent:
        box(name + '-acc', (w / 2 - 5, -d / 2 + 1.2, z + 2.0), (w / 2 - 1.5, -d / 2 + 3.4, z + 2.8),
            accent, M=M)


def vmouse(name, x, y, z=DESK_Z, group='r-mouse'):
    rbox(name, x - 3, y - 4.5, z, x + 3, y + 4.5, z + 5.5, group, rv=1.5, rt=1.5, seg=1)


def bottle(name, x, y, r, h, body, cap, z=DESK_Z):
    rcyl(name, x, y, z, r, h, body, seg=8)
    rcyl(name + '-cap', x, y, z + h, r * 0.75, 2.5, cap, seg=8)


def papers(name, x, y, ang, n=2, z=DESK_Z, w=21, d=29.7):
    for k in range(n):
        rot_box(name + str(k), x + k * 2.5, y + k * 1.5, z + k * 0.25, w, d, 0.25, ang - k * 11,
                'r-paper')
    for r in range(4):
        M = Matrix.Translation(B(x + (n - 1) * 2.5, y + (n - 1) * 1.5, 0)) @ Matrix.Rotation(
            math.radians(ang - (n - 1) * 11), 4, 'Z')
        box(name + '-l%d' % r, (-7, 8 - r * 4, z + n * 0.25), (5 - (r % 2) * 4, 9 - r * 4,
                                                                 z + n * 0.25 + 0.1),
            'r-paper-l', M=M)


def build_desk_kit():
    with part('desk-kit'):
        # seat 1: black compact keyboard, vertical mouse, water bottles
        keyboard('kbd1', 32, 146, 30, 11, 0)
        vmouse('mouse1', 54, 146)
        bottle('bot1a', 14, 162, 3.6, 24, 'r-bottle-pl', 'r-cap-green')
        bottle('bot1b', 22, 168, 3.6, 24, 'r-bottle-pl', 'r-cap-green')
        papers('pap1', 32, 170, 8, 2)
        # A/B east end: red 3D-printed bottle; A/B joint: white power strip
        bottle('redbot', 146, 196, 3.4, 18, 'r-apple', 'r-apple')
        rbox('strip-ab', 85, 187, DESK_Z, 115, 193, DESK_Z + 3, 'r-strip')
        # seat 6: grey keyboard with orange keys, vertical mouse, wooden stand,
        # green 3D-printed parts
        keyboard('kbd6', 62, 229, 30, 11, 180, body='r-kbd-grey', keys='r-kbd-key',
                 accent='r-key-orange')
        vmouse('mouse6', 84, 231)
        rbox('stand6', 8, 246, DESK_Z, 14, 254, DESK_Z + 10, 'r-wood', rv=0.6, seg=1)
        rbox('stand6-lip', 13, 246, DESK_Z, 16, 254, DESK_Z + 3, 'r-wood')
        rbox('green6a', 90, 225, DESK_Z, 96, 228, DESK_Z + 2, 'r-green3d')
        rbox('green6b', 98, 232, DESK_Z, 102, 237, DESK_Z + 2, 'r-green3d')
        # desk C: brown four-arm print, a drawing
        for k in range(2):
            rot_box('fourarm%d' % k, 370, 240, DESK_Z, 11, 2.2, 1.6, 45 + 90 * k, 'r-brown3d')
        papers('papC', 375, 262, -12, 1)
        # seat 8: black compact keyboard
        keyboard('kbd8', 420, 254, 30, 11, 180)
        # seat 4: cream/purple keyboard, vertical mouse, bottles, mug,
        # notebook, papers, plastic bag (photo 14)
        keyboard('kbd4', 488, 150, 36, 13, 0, body='r-kbd-cream', keys='r-kbd-purple')
        vmouse('mouse4', 512, 152)
        bottle('bot4a', 500, 180, 4.0, 24, 'r-bottle-purple', 'r-kbd')
        bottle('bot4b', 509, 183, 3.5, 21, 'r-white', 'r-white')
        rcyl('mug4', 517, 178, DESK_Z, 4.0, 9, 'r-mug')
        rot_box('note4', 512, 132, DESK_Z, 18, 25, 1.4, -18, 'r-white')
        rot_box('note4-logo', 512, 132, DESK_Z + 1.4, 6, 3, 0.15, -18, 'r-st-blue')
        papers('pap4', 470, 172, 14, 2)
        lump('bag4', 528, 182, DESK_Z + 4, 6, 'r-plastic-bag', scale=(1.4, 1.0, 0.7))
        # D/E joint: purple bottle, orange USB hubs and clips
        bottle('bot-de', 470, 197, 3.5, 22, 'r-bottle-purple', 'r-kbd')
        rbox('hub1', 520, 192, DESK_Z, 534, 197, DESK_Z + 2.5, 'r-hub')
        rbox('hub2', 536, 193, DESK_Z, 545, 199, DESK_Z + 2.5, 'r-hub')
        rbox('hub3', 446, 228, DESK_Z, 454, 238, DESK_Z + 2.5, 'r-hub')
        # seat 5: cream/yellow/red keyboard, steel bottle with cork, green parts,
        # brown figurine and yellow toy by the NZXT box
        keyboard('kbd5', 576, 146, 30, 11, 0, body='r-kbd-cream', keys='r-key-yellow',
                 accent='r-key-red')
        bottle('bot5', 590, 164, 3.6, 25, 'r-steel', 'r-cork')
        rbox('green5a', 586, 142, DESK_Z, 592, 145, DESK_Z + 2, 'r-green3d')
        rbox('green5b', 589, 150, DESK_Z, 594, 152, DESK_Z + 2, 'r-green3d')
        lump('fig5', 541, 188, DESK_Z + 3, 3.0, 'r-brown3d', scale=(1.0, 1.0, 1.1))
        lump('toy5', 541, 180, DESK_Z + 2, 2.2, 'r-yellow')
        # seat 10: black compact keyboard, vertical mouse
        keyboard('kbd10', 548, 232, 30, 11, 180)
        vmouse('mouse10', 528, 234)
        # desk E east end: star-chart calendar, Computer Networks books, black
        # bottle, green gear, red apple toy, juggling ball, spinning top
        R = Matrix.Translation(B(586, 222, 0)) @ Matrix.Rotation(math.radians(90), 4, 'Z')
        CUR.prism('cal', [(-7.5, DESK_Z), (7.5, DESK_Z), (0.6, DESK_Z + 15), (-0.6, DESK_Z + 15)],
                  -3, 3, 'r-cal', M=R)
        rbox('cal-disc', 579.9, 217, DESK_Z + 3, 580.2, 227, DESK_Z + 11, 'r-white')
        rbox('book1', 580, 236, DESK_Z, 595, 257, DESK_Z + 3.2, 'r-book')
        rbox('book2', 581, 238, DESK_Z + 3.2, 594, 255, DESK_Z + 5.6, 'r-book2')
        rbox('book-title', 579.8, 240, DESK_Z + 0.8, 580, 252, DESK_Z + 2.4, 'r-white')
        bottle('bot-e', 590, 264, 4.0, 24, 'r-bottle-k', 'r-bottle-k')
        rcyl('gear', 568, 226, DESK_Z, 5.2, 1.4, 'r-gear', seg=10)
        rcyl('gear-hole', 568, 226, DESK_Z + 1.4, 2.0, 0.2, 'r-desk', seg=6)
        lump('apple', 560, 232, DESK_Z + 2.6, 2.8, 'r-apple')
        rbox('apple-leaf', 560, 231, DESK_Z + 5.0, 562, 232, DESK_Z + 6.0, 'r-gear')
        lump('ball', 574, 252, DESK_Z + 3, 3.0, 'r-key-red')
        rcyl('top', 505, 247, DESK_Z, 2.4, 2.5, 'r-leaf', seg=6, r2=0.4)
        # clamp lamps: white at desk E east end, black on the A/B joint
        clamp_lamp('lampE', 590, 203, 'r-lamp-w', reach=(-24, 26), height=58)
        clamp_lamp('lampAB', 40, 190, 'r-lamp-k', reach=(14, 0), height=40)
        # floor power strip by the rack and the desk A leg
        rbox('strip-floor', 140, 92, 0, 170, 98, 4, 'r-strip')
        cable('strip-cable', [(165, 95, 2), (166, 105, 40), (164, 112, 72)], 0.6, 'r-cable-k')


def clamp_lamp(name, x, y, shade, reach, height):
    """A clamp desk lamp: clamp on the desk edge, upright, arm, cone shade."""
    rbox(name + '-clamp', x - 2, y - 2, DESK_Z - 6, x + 2, y + 2, DESK_Z + 2, 'r-lamp-k')
    rbox(name + '-post', x - 0.8, y - 0.8, DESK_Z + 2, x + 0.8, y + 0.8, DESK_Z + height, 'r-lamp-k')
    tx, ty = x + reach[0], y + reach[1]
    cable(name + '-arm', [(x, y, DESK_Z + height), ((x + tx) / 2, (y + ty) / 2, DESK_Z + height + 6),
                          (tx, ty, DESK_Z + height - 2)], 0.8, 'r-lamp-k')
    rcyl(name + '-shade', tx, ty, DESK_Z + height - 12, 7.5, 11, shade, seg=8, r2=2.5)
    rcyl(name + '-bulb', tx, ty, DESK_Z + height - 12.2, 5.5, 0.4, 'r-led', seg=8)


# ---------------------------------------------------------------- passage
def pedestal(name, x0, y0, x1, y1, h, face, top='r-ped-top'):
    """Grey 3-drawer pedestal on castors; `face` 'e' or 'w' is the drawer side."""
    rbox(name, x0, y0, 2.5, x1, y1, h - 1.5, 'r-ped')
    rbox(name + '-top', x0 - 0.3, y0 - 0.3, h - 1.5, x1 + 0.3, y1 + 0.3, h, top)
    fx = x1 if face == 'e' else x0
    s = 1 if face == 'e' else -1
    for k, z in enumerate((h - 14, h - 34)):
        rbox('%s-seam%d' % (name, k), min(fx, fx + s * 0.3), y0 + 0.8, z - 0.5,
             max(fx, fx + s * 0.3), y1 - 0.8, z + 0.5, 'r-ped-d')
    ly = y1 - 6 if face == 'e' else y0 + 4
    rbox(name + '-lock', min(fx, fx + s * 0.8), ly, h - 7, max(fx, fx + s * 0.8), ly + 2.4, h - 4.6,
         'r-lock')
    for k, (cx, cy) in enumerate(((x0 + 4, y0 + 4), (x1 - 4, y0 + 4), (x0 + 4, y1 - 4),
                                  (x1 - 4, y1 - 4))):
        rcyl('%s-castor%d' % (name, k), cx, cy, 0, 2.2, 2.5, 'r-castor', seg=6)
    rbox(name + '-sh', x0 - 1, y0 - 1, 0, x1 + 1, y1 + 1, 0.6, 'r-shadow')


def build_plumjuice():
    """The wooden Raspberry Pi rack (photos 4, 6, 08, 09, 19), front to the east."""
    x0, x1, y0, y1, top = 166, 206, 78, 150, 76
    with part('plumjuice'):
        # pine box on castors
        rbox('side-n', x0, y0, 6, x1, y0 + 2, top - 2, 'r-pine')
        rbox('side-s', x0, y1 - 2, 6, x1, y1, top - 2, 'r-pine')
        rbox('top', x0 - 1, y0 - 1, top - 2, x1 + 1, y1 + 1, top, 'r-pine')
        rbox('bottom', x0, y0 + 2, 6, x1, y1 - 2, 8, 'r-pine-d')
        rbox('apron-f', x1 - 2, y0 + 2, 62, x1, y1 - 2, top - 2, 'r-pine')
        rbox('apron-b', x0, y0 + 2, 62, x0 + 2, y1 - 2, top - 2, 'r-pine-d')
        for k, (cx, cy) in enumerate(((x0 + 4, y0 + 4), (x1 - 4, y0 + 4), (x0 + 4, y1 - 4),
                                      (x1 - 4, y1 - 4))):
            hcyl('castor%d' % k, cx, cy, 2.6, 2.6, 2.0, 'y', 'r-castor', seg=6)
            rbox('castor-fork%d' % k, cx - 1.5, cy - 1.5, 3.5, cx + 1.5, cy + 1.5, 6, 'r-rail')
        # black perforated 19-inch rails on the front
        for k, (ry0, ry1) in enumerate(((y0 + 2, y0 + 4.6), (y1 - 4.6, y1 - 2))):
            rbox('rail%d' % k, x1, ry0, 8, x1 + 1.2, ry1, 62, 'r-rail')
            for j in range(8):
                z = 11 + j * 6.4
                wall_quad_x(ry0 + 0.8, ry1 - 0.8, z, z + 1.6, x1 + 1.25, 1, 'r-rail-hole')
        # green 3D-printed brackets and the bars that carry the two Pi rows
        rows = ((42, 188, 1.0), (24, 186, 0.0))
        for r, (zr, xb, _) in enumerate(rows):
            for k, (by0, by1) in enumerate(((y0 + 2, y0 + 9), (y1 - 9, y1 - 2))):
                rbox('brk%d%d' % (r, k), xb - 2, by0, zr - 2, x1 + 1.4, by1, zr + 3, 'r-green3d')
            rbox('bar-f%d' % r, x1 - 1.2, y0 + 4, zr, x1 + 0.6, y1 - 4, zr + 1.6, 'r-green3d')
            rbox('bar-b%d' % r, xb - 1, y0 + 4, zr, xb + 0.8, y1 - 4, zr + 1.6, 'r-green3d')
        # two rows of five Pis: white or dark cases, blue PoE HATs with fans,
        # USB and Ethernet ports to the front, a blue cable in each
        cases = [['r-pi-g', 'r-pi-w', 'r-pi-w', 'r-pi-w', 'r-pi-w'],
                 ['r-pi-g', 'r-pi-g', 'r-pi-w', 'r-pi-g', 'r-pi-w']]
        ports = []
        for r, (zr, xb, _) in enumerate(rows):
            for k in range(5):
                yc = y0 + 12 + k * 12.5
                px0, px1 = xb + 1, x1 - 1 - r * 1.5
                z0 = zr + 1.6
                rbox('pi%d%d' % (r, k), px0, yc - 4.8, z0, px1, yc + 4.8, z0 + 6.5, cases[r][k])
                rbox('pi-pcb%d%d' % (r, k), px0 + 1, yc - 4.2, z0 + 6.5, px1 - 0.5, yc + 4.2, z0 + 7.3,
                     'r-poe')
                rbox('pi-fan%d%d' % (r, k), (px0 + px1) / 2 - 2.6, yc - 2.6, z0 + 7.3,
                     (px0 + px1) / 2 + 2.6, yc + 2.6, z0 + 8.2, 'r-fan')
                rbox('pi-usb%d%d' % (r, k), px1, yc - 4.2, z0 + 0.6, px1 + 0.8, yc - 0.6, z0 + 3.4,
                     'r-port')
                rbox('pi-eth%d%d' % (r, k), px1, yc + 0.6, z0 + 0.6, px1 + 0.8, yc + 4.2, z0 + 4.0,
                     'r-port')
                plug = 'r-cable-p' if (r, k) == (0, 0) else 'r-cable'
                rbox('pi-plug%d%d' % (r, k), px1 + 0.8, yc + 1.2, z0 + 1.0, px1 + 2.6, yc + 3.6,
                     z0 + 3.4, plug)
                ports.append((px1 + 2.6, yc + 2.4, z0 + 2.2, plug))
        # switch and power bricks inside, black cable bundle at the back
        rbox('switch', x0 + 6, y0 + 20, 8, x0 + 30, y0 + 52, 12.5, 'r-brick')
        rbox('switch-led', x0 + 30, y0 + 24, 10, x0 + 30.3, y0 + 46, 11, 'r-code-c')
        rbox('brick1', x0 + 4, y0 + 6, 8, x0 + 14, y0 + 16, 13, 'r-brick', rv=1, seg=1)
        rbox('brick2', x0 + 4, y1 - 18, 8, x0 + 14, y1 - 8, 13, 'r-brick', rv=1, seg=1)
        for k in range(3):
            yy = y0 + 30 + k * 16
            cable('blk%d' % k, [(x0 + 4, yy, 60), (x0 + 14, yy + 6, 40), (x0 + 10, yy - 4, 14),
                                (x0 + 18, yy + 2, 12.5)], 0.6, 'r-cable-k')
        # the cables loop out of the front down towards the floor and back in
        for k, (px, py, pz, plug) in enumerate(ports):
            drop = 6 + (k % 5) * 3
            out = 10 + (k % 4) * 6
            side = -8 if plug == 'r-cable-p' else (k % 4 - 1.5) * 4
            # photos 6, 19: the patch cables sag in wide loops that touch the floor
            pts = [(px, py, pz), (px + 4, py, pz - 3), (px + out, py + side, max(4, pz - 18 - drop)),
                   (px + out + 3, py + side * 1.5, 1.2), (px + out - 8, py + side * 2.1, 0.9),
                   (x1 - 4, py + side * 1.2, 9)]
            cable('cab%d' % k, pts, 0.7, plug)
        # stickers: arm, Rocky Linux, slurm on the front apron; cerebras, a
        # round purple one and the robot on the sides
        fx = x1 + 0.05
        wall_quad_x(y0 + 30, y0 + 44, 68.5, 72.5, fx, 1, 'r-st-w')
        wall_quad_x(y0 + 32, y0 + 42, 69.8, 71.2, fx + 0.05, 1, 'r-st-k')
        wall_quad_x(y0 + 14, y0 + 29, 63.5, 67.5, fx, 1, 'r-st-w')
        wall_quad_x(y0 + 15, y0 + 17.5, 64.5, 66.5, fx + 0.05, 1, 'r-st-green')
        wall_quad_x(y0 + 46, y0 + 66, 63, 72, fx, 1, 'r-st-w')
        wall_quad_x(y0 + 48, y0 + 64, 66.5, 69.5, fx + 0.05, 1, 'r-st-blue')
        wall_quad_y(x1 - 12, x1 - 4, 48, 56, y1 + 0.05, 1, 'r-st-orange')
        wall_quad_y(x1 - 10.5, x1 - 5.5, 50, 54, y1 + 0.1, 1, 'r-st-w')
        wall_quad_y(x1 - 20, x1 - 15, 62, 67, y1 + 0.05, 1, 'r-st-purple')
        wall_quad_y(x1 - 14, x1 - 6, 50, 60, y0 + 2.05, 1, 'r-st-w')
        wall_quad_y(x1 - 12, x1 - 8, 52, 57, y0 + 2.1, 1, 'r-st-k')
        # top: old Dell 4:3 monitor, black keyboard, mouse, Giotto chalk boxes,
        # horseshoe-crab print, headphones
        mon_43('rack-dell', frame(176, 133, 180), width=38, height=30, lift=10, base_z=top)
        keyboard('rack-kbd', 196, 114, 45, 15, 90, z=top)
        rbox('rack-mouse', 176, 112, top, 182, 119, top + 3.4, 'r-mouse', rv=1.4, rt=1.2, seg=1)
        rbox('giotto1', 172, 99, top, 180, 108, top + 4.5, 'r-giotto')
        rbox('giotto1-t', 172.5, 99.5, top + 4.5, 179.5, 104, top + 4.7, 'r-white')
        rbox('giotto2', 184, 121, top, 192, 129, top + 3.5, 'r-white')
        rbox('giotto2-t', 184.5, 121.5, top + 3.5, 191.5, 125, top + 3.7, 'r-giotto')
        rot_box('crab', 189, 142, top, 7, 6, 1.0, 20, 'r-crab')
        rot_box('crab-tail', 193, 145, top, 1.0, 6, 0.8, 20, 'r-crab')
        for k, cy in enumerate((83, 95)):
            rcyl('phones%d' % k, 186, cy, top, 4.2, 3.0, 'r-kbd', seg=8)
        rbox('phones-band', 182, 83, top + 0.5, 184, 95, top + 2.5, 'r-kbd')
        rbox('shadow', x0 - 2, y0 - 2, 0, x1 + 4, y1 + 2, 0.6, 'r-shadow')
        # black backpack on the floor beside the rack front (photos 3, 4)
        bx, by = 226, 78
        rbox('bag', bx - 9, by - 17, 0.5, bx + 9, by + 17, 52, 'r-backpack', rv=3.5, seg=1)
        rbox('bag-pocket', bx - 11, by - 14, 1.5, bx - 8.5, by + 14, 28, 'r-backpack-l', rv=1.5, seg=1)
        rbox('bag-zip', bx - 11.2, by - 13, 29, bx - 10.8, by + 13, 30.2, 'r-handle')
        rbox('bag-top-strap', bx - 3, by - 3, 52, bx + 3, by + 3, 56, 'r-backpack-l', rv=1.0, seg=1)
        rbox('bag-shadow', bx - 14, by - 21, 0, bx + 14, by + 21, 0.6, 'r-shadow')
        # power strip on the floor under the south end of desk A, its lead to the rack
        rbox('strip', 140, 150, 0.5, 158, 156, 3, 'r-strip-w', rv=0.8, seg=1)
        rbox('strip-led', 155, 156, 1.6, 157, 156.3, 2.6, 'r-strip-led')
        cable('strip-lead', [(158, 153, 1.4), (172, 160, 0.8), (196, 156, 0.6), (210, 146, 1.2)],
              0.55, 'r-cable-k')
        cable('strip-lead2', [(140, 153, 1.4), (128, 160, 0.8), (112, 150, 0.6)], 0.55, 'r-cable-w')


def build_passage():
    build_plumjuice()

    # grey pedestals under the tree and the printer, drawers to the passage
    with part('pedestals'):
        pedestal('ped-tree', 165, 160, 220, 203, 56, 'e')
        pedestal('ped-printer', 165, 204, 220, 247, 56, 'e')
        # tree pedestal: green pen holder, cream angel, wooden figure, stickers
        rcyl('penholder', 211, 166, 56, 3.0, 9, 'r-green3d', seg=6)
        for k, (dx, dy, group) in enumerate(((0, 0, 'r-ink-b'), (1, 1, 'r-yellow'), (-1, 1, 'r-ink-r'))):
            rbox('pen%d' % k, 210.6 + dx, 165.6 + dy, 64, 211.4 + dx, 166.4 + dy, 70, group)
        lump('angel', 214, 197, 59, 2.2, 'r-pot', scale=(1.0, 1.0, 1.6))
        rbox('woodfig', 205, 199, 56, 208, 202, 61, 'r-wood-l')
        wall_quad_y(170, 178, 40, 46, 160 - 0.05, -1, 'r-st-yellow')
        wall_quad_y(181, 189, 30, 36, 160 - 0.05, -1, 'r-st-k')
        wall_quad_y(196, 203, 44, 50, 160 - 0.05, -1, 'r-st-blue')
        wall_quad_x(166, 180, 20, 38, 220.05, 1, 'r-paper')

    # Christmas tree, December only: the app shows `tree` only when the shown
    # date is in December. ~1.0 m in a cream tube pot, silver and blue
    # baubles, yellow 3D-printed Star of David topper (photos 3, 5, 17).
    with part('tree'):
        tx, ty, base = 196, 181, 56
        rcyl('pot', tx, ty, base, 8.5, 24, 'r-pot', seg=10)
        rcyl('trunk', tx, ty, base + 24, 1.6, 8, 'r-wood')
        tiers = [(33, 8, base + 30, 24), (27, 6, base + 46, 22), (20, 4, base + 62, 20),
                 (13, 2, base + 78, 18), (7, 0.8, base + 92, 14)]
        for k, (r0, r1, z0, h) in enumerate(tiers):
            cyl('tier%d' % k, B(tx, ty, z0), r0, h, 'r-tree' if k % 2 == 0 else 'r-tree-d',
                seg=9, r2=r1)
        rng = [(0.0, 0.85, 0), (1.3, 0.8, 0), (2.5, 0.75, 1), (3.7, 0.8, 0), (4.9, 0.85, 1),
               (0.6, 0.6, 2), (1.9, 0.65, 2), (3.1, 0.6, 3), (4.3, 0.6, 2), (5.6, 0.65, 3),
               (0.2, 0.45, 4), (2.2, 0.45, 4), (4.0, 0.45, 5),
               (0.4, 0.95, 0), (1.7, 0.9, 0), (3.0, 0.95, 0), (4.2, 0.9, 0), (5.5, 0.95, 0),
               (0.9, 0.8, 1), (2.0, 0.78, 1), (3.3, 0.8, 1), (4.6, 0.78, 1), (5.9, 0.8, 1),
               (1.1, 0.62, 2), (2.7, 0.6, 2), (3.9, 0.62, 2), (5.1, 0.6, 2)]
        for k, (a, frac, tier) in enumerate(rng):
            r0, r1, z0, h = tiers[min(tier, 3)]
            zz = z0 + 3 + (k % 3) * 2
            rr = r0 * frac
            # photos 4, 10, 17: mostly silver, some blue, a few grey-silver
            group = 'r-bauble-b' if k % 3 == 0 else ('r-bauble-g' if k % 7 == 5 else 'r-bauble-s')
            lump('bauble%d' % k, tx + rr * math.cos(a), ty + rr * math.sin(a), zz,
                 2.6 if group == 'r-bauble-b' else 2.3, group)
        zt = base + 104
        rcyl('topper-cone', tx, ty, zt, 2.6, 10, 'r-star', seg=6, r2=1.0)
        R = Matrix.Translation(B(tx, ty, zt + 18)) @ Matrix.Rotation(math.radians(-45), 4, 'Z')
        s = 8.0
        for k, rot in enumerate((90, -90)):
            pts = [(s * math.cos(math.radians(rot + 120 * j)), s * math.sin(math.radians(rot + 120 * j)))
                   for j in range(3)]
            CUR.prism('star%d' % k, pts, -0.6, 0.6, 'r-star', M=R)

    # Bambu Lab printer on its pedestal: black enclosure, glass door to the
    # passage, glass lid, screen, spool on the back, orange shark print on top
    with part('printer'):
        px0, px1, py0, py1, pz0, pz1 = 174, 214, 205, 246, 56, 108
        rbox('body', px0, py0, pz0, px1, py1, pz1, 'r-printer', rv=1.2, seg=1)
        rbox('door', px1, py0 + 3, pz0 + 6, px1 + 0.4, py1 - 3, pz1 - 8, 'r-printer-gl')
        rbox('door-handle', px1 + 0.4, py1 - 6, pz0 + 22, px1 + 1.4, py1 - 4.5, pz0 + 32, 'r-printer-lg')
        rbox('lid', px0 + 3, py0 + 3, pz1, px1 - 3, py1 - 3, pz1 + 0.4, 'r-printer-gl')
        rbox('screen', px1, py0 + 4, pz1 - 6.5, px1 + 0.5, py0 + 13, pz1 - 2.5, 'r-screen')
        rbox('btn', px1, py0 + 15, pz1 - 5.5, px1 + 0.5, py0 + 17, pz1 - 3.5, 'r-printer-lg')
        rbox('bed', px0 + 5, py0 + 6, pz0 + 10, px1 - 2, py1 - 6, pz0 + 11, 'r-printer-lg')
        rbox('logo', px0 + 26, py1, pz0 + 6, px0 + 34, py1 + 0.2, pz0 + 14, 'r-printer-lg')
        hcyl('spool-a', px0 - 2.5, py0 + 31, pz0 + 34, 10, 1.0, 'x', 'r-printer', seg=10)
        hcyl('spool-b', px0 - 7.5, py0 + 31, pz0 + 34, 10, 1.0, 'x', 'r-printer', seg=10)
        hcyl('spool-f', px0 - 5, py0 + 31, pz0 + 34, 7.5, 4.2, 'x', 'r-printer-lg', seg=10)
        rbox('spool-arm', px0 - 8, py0 + 29.5, pz0 + 32.5, px0, py0 + 32.5, pz0 + 35.5, 'r-printer')
        rot_box('shark', 196, 238, pz1, 15, 5, 5, 8, 'r-orange', rv=1.5, seg=1)
        rot_box('shark-fin', 196, 238, pz1 + 5, 4, 1.2, 4, 8, 'r-orange')
        rot_box('shark-tail', 204, 239, pz1, 2, 6, 4, 8, 'r-orange')

    # permanent cardboard box: BRT label west, MADE IN ITALY south, paper roll,
    # papers and 3D prints on top (photos 03, 07, 17)
    with part('box'):
        bx0, bx1, by0, by1, bh = 176, 224, 250, 284, 87
        rbox('box', bx0, by0, 0, bx1, by1, bh, 'r-card')
        rbox('box-seam', bx0 + 2, by1, 0, bx1 - 2, by1 + 0.2, 2, 'r-card-d')
        rbox('box-flap', bx0, by0 - 0.3, bh - 6, bx1, by0, bh, 'r-card-d')
        wall_quad_x(by0 + 8, by0 + 24, 62, 74, bx0 - 0.05, -1, 'r-label-w')
        for k in range(5):
            wall_quad_x(by0 + 10 + k * 2.6, by0 + 11.2 + k * 2.6, 63.5, 68, bx0 - 0.1, -1, 'r-label-k')
        wall_quad_x(by0 + 9, by0 + 23, 70.5, 72.5, bx0 - 0.1, -1, 'r-label-r')
        for k in range(11):
            if k in (3, 6):
                continue
            z = 12 + k * 4.2
            wall_quad_y(197, 202, z, z + 3.2, by1 + 0.05, 1, 'r-label-k')
        hcyl('roll', 186, 266, bh + 4.5, 4.5, 38, 'y', 'r-kraft', seg=8)
        papers('box-pap', 206, 262, 14, 3, z=bh, w=20, d=26)
        rbox('print-y', 198, 270, bh + 0.75, 210, 278, bh + 4, 'r-yellow')
        rbox('print-y2', 200, 272, bh + 4, 206, 276, bh + 7, 'r-yellow')
        rot_box('print-o', 214, 274, bh + 0.75, 8, 3, 3, -30, 'r-orange')
        rot_box('ribbon', 208, 258, bh + 1.1, 14, 1.6, 0.6, 35, 'r-ribbon')
        rbox('sh', bx0 - 1, by0 - 1, 0, bx1 + 1, by1 + 1, 0.6, 'r-shadow')
        # tall flat box leaning in the north-west corner
        rbox('flatbox', 8, 12, 0, 50, 24, 75, 'r-card')
        rbox('flatbox-l', 20, 24, 50, 34, 24.2, 60, 'r-label-w')

    # coat rack: floor stand, round grey base, white hooks, jackets
    with part('coat-rack'):
        rx, ry = 66, 350
        rcyl('base', rx, ry, 0, 22, 1.6, 'r-pole', seg=12)
        rcyl('dome', rx, ry, 1.6, 9, 4, 'r-pole', seg=10, r2=4)
        rcyl('pole', rx, ry, 5, 2.2, 168, 'r-pole', seg=6)
        rcyl('hub', rx, ry, 170, 3.4, 6, 'r-hook', seg=6)
        for k in range(6):
            a = math.radians(30 + 60 * k)
            hx, hy = rx + 12 * math.cos(a), ry + 12 * math.sin(a)
            cable('hook%d' % k, [(rx, ry, 172), (rx + 7 * math.cos(a), ry + 7 * math.sin(a), 176),
                                 (hx, hy, 182)], 1.1, 'r-hook')
        # photo 7: a short puffer jacket (not a tube), sleeves hanging at the sides
        rbox('jacket-t', 62, 334, 84, 92, 352, 148, 'r-teal', rv=5, seg=1)
        rbox('jacket-t-coll', 70, 337, 144, 84, 350, 158, 'r-teal', rv=2.5, seg=1)
        rbox('jacket-t-sl-l', 58, 337, 88, 64, 349, 136, 'r-teal', rv=2.5, seg=1)
        rbox('jacket-t-sl-r', 90, 337, 88, 96, 349, 136, 'r-teal', rv=2.5, seg=1)
        rbox('jacket-p', 54, 340, 112, 70, 356, 174, 'r-purple', rv=3, seg=1)
        rbox('scarf', 60, 360, 100, 68, 366, 176, 'r-scarf')
        rbox('scarf-tail', 60, 366, 96, 66, 370, 140, 'r-scarf')
        rbox('umbrella', 72, 357, 128, 77, 362, 168, 'r-umbrella', rv=1, seg=1)
        rbox('sh', rx - 23, ry - 23, 0, rx + 23, ry + 23, 0.6, 'r-shadow')


# ---------------------------------------------------------------- drawers column
def build_drawers():
    """North to south: PowerEdge T310 (empty case), grey pedestal (Marco puts
    his laptop there), grecale, maestrale (Supermicro towers, switch and the
    Dell keyboard on top), grey pedestal with the BenQ and small things."""
    with part('drawers'):
        pedestal('ped-n', 312, 117, 362, 175, 58, 'w')
        pedestal('ped-s', 312, 221, 362, 277, 58, 'w')
        # stickers and magnets on the south pedestal side (facing the door)
        for k, (sx, sz) in enumerate(((322, 44), (336, 40), (348, 30), (326, 22))):
            wall_quad_y(sx, sx + 7, sz, sz + 5, 277.05, 1, ('r-st-w', 'r-label-w', 'r-st-w',
                                                             'r-st-orange')[k])
            wall_quad_y(sx + 1.5, sx + 5.5, sz + 1.5, sz + 3.5, 277.1, 1, 'r-st-k')
        # T310: black tower, front bezel to the passage
        rbox('t310', 309, 89, 0, 356, 111, 45, 'r-tower', rv=1, seg=1)
        rbox('t310-front', 308.4, 90, 2, 309, 110, 43, 'r-dell-front')
        for k in range(6):
            z = 6 + k * 3.2
            rbox('t310-grille%d' % k, 308.2, 92, z, 308.4, 108, z + 1.4, 'r-tower')
        rbox('t310-label', 308.2, 92, 36, 308.4, 104, 39, 'r-dell-silver')
        # top of the south pedestal
        zt = 58
        mon_43('benq', frame(354, 243, 0), width=38, height=31, lift=9, col='r-benq',
               buttons=False, base_z=zt)
        rcyl('pencup', 344, 231, zt, 3.6, 10, 'r-white', seg=8)
        for k, (dx, dy, h, group) in enumerate(((0, 0, 17, 'r-yellow'), (1.5, 1, 15, 'r-gear'),
                                                (-1.5, 0.5, 16, 'r-st-blue'), (0.5, -1.5, 14, 'r-ink-r'))):
            rbox('pen-s%d' % k, 343.5 + dx, 230.5 + dy, zt + 8, 344.5 + dx, 231.5 + dy, zt + h, group)
        rcyl('jar', 337, 243, zt, 3.2, 11, 'r-jar', seg=8)
        for k, (dx, dy, dz) in enumerate(((0, 0, 16), (2.5, 2, 19), (-2, 2.5, 18))):
            lump('cutting%d' % k, 337 + dx, 243 + dy, zt + dz, 2.4, 'r-leaf', scale=(1.4, 0.6, 0.8))
        # 3D-printed planter: brown pot modules, green small modules, succulents
        for k, (cx, cy, group, h) in enumerate(((332, 254, 'r-planter-b', 7), (343, 255, 'r-planter-b', 7),
                                                (332, 265, 'r-planter-g', 5), (340, 264, 'r-planter-g', 6),
                                                (347, 266, 'r-planter-g', 5))):
            rbox('pl%d' % k, cx - 4.5, cy - 4.5, zt, cx + 4.5, cy + 4.5, zt + h, group)
            if group == 'r-planter-b':
                rcyl('soil%d' % k, cx, cy, zt + h, 3.4, 0.3, 'r-soil', seg=6)
                lump('succ%d' % k, cx, cy, zt + h + 1.2, 2.6, 'r-succ', scale=(1.2, 1.2, 0.6))
        rbox('pl-tray', 326, 248, zt, 352, 271, zt + 0.8, 'r-white')
        # yellow figurine in a paper cup, optical drive with a green part,
        # kraft box, hippo and its tiny display, mouse
        rcyl('papercup', 324, 231, zt, 3.6, 7, 'r-cup-paper', seg=8, r2=4.2)
        lump('figure', 324, 231, zt + 9, 2.2, 'r-figure-y', scale=(1.0, 1.0, 1.4))
        rbox('drive', 314, 238, zt, 329, 256, zt + 4.2, 'r-drive')
        rbox('drive-front', 313.6, 238, zt + 0.5, 314, 256, zt + 3.7, 'r-dell-front')
        rot_box('drive-green', 321, 246, zt + 4.2, 3, 9, 1.6, 30, 'r-green3d')
        rbox('kraft', 313, 262, zt, 322, 274, zt + 3, 'r-card')
        lump('hippo', 322, 257, zt + 1.8, 2.0, 'r-hippo', scale=(1.5, 1.0, 0.9))
        rbox('hippo-disp', 326, 259, zt, 329, 261, zt + 2.6, 'r-dell-front')
        rbox('mouse-s', 323, 222, zt, 329, 231, zt + 3.4, 'r-mouse', rv=1.4, rt=1.2, seg=1)

    for name, y0, y1 in (('grecale', 177, 198.5), ('maestrale', 199.5, 221)):
        with part('pc-' + name):
            rbox(name, 312, y0, 1.5, 362, y1, 60, 'r-tower', rv=1.0, seg=1)
            rbox(name + '-top', 313, y0 + 1, 60, 361, y1 - 1, 60.4, 'r-tower-top')
            for k in range(6):
                x = 316 + k * 7.5
                rbox('%s-fin%d' % (name, k), x, y0 + 1.5, 60.4, x + 2.2, y1 - 1.5, 60.8, 'r-tower')
            rbox(name + '-front', 311.4, y0 + 1, 3, 312, y1 - 1, 58, 'r-tower')
            rbox(name + '-strip', 311.2, y1 - 2.6, 4, 311.5, y1 - 1.4, 57, 'r-tower-led')
            rbox(name + '-logo', 311.2, y0 + 6, 34, 311.4, y0 + 15, 35.5, 'r-tower-logo')
            rbox(name + '-power', 311.2, y1 - 5.5, 46, 311.4, y1 - 4, 47.5, 'r-led-blue')
            for k in range(5):
                z = 6 + k * 3
                rbox('%s-vent%d' % (name, k), 311.2, y0 + 3, z, 311.4, y1 - 4, z + 1.4, 'r-tower-top')
            for fy in (y0 + 2, y1 - 4):
                rbox('%s-foot%d' % (name, fy), 314, fy, 0, 360, fy + 2, 1.5, 'r-castor')
            rbox(name + '-sh', 311, y0 - 0.5, 0, 363, y1 + 0.5, 0.6, 'r-shadow')
            if name == 'grecale':
                # the network switch lies across both towers
                rbox('switch', 334, 181, 60.8, 356, 197, 64.6, 'r-brick', rv=0.6, seg=1)
                rbox('switch-led', 333.8, 184, 62, 334, 193, 62.8, 'r-code-c')
            else:
                keyboard('dell-kbd', 337, 210, 44, 15, 85, z=60.8)


def build_room():
    build_floor()
    build_walls()
    build_ceiling()
    build_desks()
    build_chairs()
    build_monitors()
    build_desk_kit()
    build_passage()
    build_drawers()
    objects = [p.to_object(0.01) for p in NODES]
    by_name = {ob.name: ob for ob in objects}
    for child, parent in PARENTS.items():
        ob = by_name[child]
        ob.parent = by_name[parent]
        ob.matrix_parent_inverse = Matrix.Identity(4)
    return objects


# ---------------------------------------------------------------- person props
# Person-specific desk items follow their owner to whatever seat they are
# booked at (owner, 2026-12-09). Each prop is its own small glb under
# public/room3d/habbo/props/<person>/<name>.glb. Frame `seat`: origin on the
# desk top at the seat's desk anchor (the desk front edge in front of the
# sitter, see DESK_ANCHORS), +X = the sitter's right, -Z (three.js) = into the
# desk, +Y up. Built here in Blender cm with x = right, +y = into the desk,
# z up from the desk top. Frame `room`: room coordinates like room.glb, shown
# only at the listed seats.
PROPS_DIR = os.path.join(OUT_DIR, 'props')
KOI_SHEET = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'koi-sheet.png')


def P(x, y, z):
    return Vector((x, y, z))


def pbox(name, x0, y0, z0, x1, y1, z1, group, **kw):
    CUR.box(name, (x0, y0, z0), (x1, y1, z1), group, **kw)


def prot(name, cx, cy, z0, w, d, h, ang, group, **kw):
    M = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.radians(ang), 4, 'Z')
    CUR.box(name, (-w / 2, -d / 2, z0), (w / 2, d / 2, z0 + h), group, M=M, **kw)


def pcyl(name, x, y, z, r, h, group, seg=8, r2=None):
    CUR.cyl(name, (x, y, z), r, h, group, seg=seg, r2=r2)


def laptop_open(name, cx, cy, ang, body, deck, screen_group, w=34, d=24, tilt=-18, M0=None):
    """An open laptop in the seat frame: base on the desk, lid at the far edge."""
    T = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.radians(ang), 4, 'Z')
    if M0 is not None:
        T = M0 @ T
    CUR.box(name + '-base', (-w / 2, -d / 2, 0), (w / 2, d / 2, 1.8), body, M=T)
    CUR.box(name + '-keys', (-w / 2 + 2, -d / 2 + 9, 1.8), (w / 2 - 2, d / 2 - 1.5, 2.0), deck, M=T)
    CUR.box(name + '-pad', (-5, -d / 2 + 1.5, 1.8), (5, -d / 2 + 7.5, 1.95), 'r-laptop-g', M=T)
    L = T @ Matrix.Translation((0, d / 2, 1.8)) @ Matrix.Rotation(math.radians(tilt), 4, 'X')
    CUR.box(name + '-lid', (-w / 2, 0, 0), (w / 2, 1.2, d - 1), body, M=L)
    return L


def screen_quad(L, w, d, group, uv=None):
    """The lid's inner screen, a single quad facing the sitter (-y), with UVs."""
    pts = [L @ Vector((-w / 2 + 1.5, -0.05, 1.5)), L @ Vector((w / 2 - 1.5, -0.05, 1.5)),
           L @ Vector((w / 2 - 1.5, -0.05, d - 2.5)), L @ Vector((-w / 2 + 1.5, -0.05, d - 2.5))]
    part_obj = CUR
    index = part_obj.group_index(group)
    verts = [part_obj.bm.verts.new(p) for p in pts]
    face = part_obj.bm.faces.new(verts)
    face.material_index = index
    face.normal_update()
    normal = (L.to_3x3() @ Vector((0, -1, 0))).normalized()
    if face.normal.dot(normal) < 0:
        face.normal_flip()
    if uv is not None:
        layer = part_obj.bm.loops.layers.uv.verify()
        u0, v0, u1, v1 = uv
        corner = {0: (u0, v0), 1: (u1, v0), 2: (u1, v1), 3: (u0, v1)}
        for loop in face.loops:
            k = verts.index(loop.vert)
            loop[layer].uv = corner[k]


def prop_andrea():
    """Andrea's kit: big black dragon mouse mat with orange/blue/yellow flames,
    sticker-covered laptop, RGB mouse, grey bluetooth keyboard with an orange
    key, and his usual mess (papers, bottles, a plastic bag). Photos 4, 9, 19."""
    pbox('mat', -46, 6, 0, 46, 46, 0.35, 'r-mat')
    flames = [(-30, 30, 22, 4, 25, 'r-flame-o'), (-12, 36, 26, 4, -20, 'r-flame-o'),
              (14, 28, 24, 3.5, 30, 'r-flame-o'), (30, 38, 18, 3, -35, 'r-flame-o'),
              (-22, 22, 16, 3, -30, 'r-flame-b'), (4, 40, 18, 3, 15, 'r-flame-b'),
              (24, 20, 14, 3, -15, 'r-flame-b'), (-6, 18, 12, 2.5, 40, 'r-flame-y'),
              (36, 26, 10, 2.5, 50, 'r-flame-y')]
    for k, (cx, cy, w, d, ang, group) in enumerate(flames):
        prot('flame%d' % k, cx, cy, 0.35, w, d, 0.1, ang, group)
    L = laptop_open('lap', 4, 28, 4, 'r-laptop-k', 'r-rgb-g', 'r-screen', w=34, d=23)
    screen_quad(L, 34, 23, 'r-screen')
    for k, (sx, sz, group) in enumerate(((-12, 6, 'r-st-orange'), (-4, 14, 'r-st-blue'),
                                         (6, 8, 'r-st-yellow'), (12, 16, 'r-st-w'),
                                         (-10, 17, 'r-st-purple'), (2, 4, 'r-st-green'))):
        CUR.box('lap-st%d' % k, (sx - 3, 1.2, sz - 2.5), (sx + 3, 1.35, sz + 2.5), group, M=L)
    keyboard_p('bt-kbd', -26, 22, 30, 11, 6, 'r-kbd-grey', 'r-kbd-key', 'r-key-orange')
    pbox('rgb-mouse', 30, 16, 0.35, 36, 25, 3.8, 'r-mouse', rv=1.5, rt=1.5, seg=1)
    pbox('rgb-strip', 29.6, 16.5, 0.6, 30, 24.5, 2.0, 'r-rgb-p')
    # the mess: papers, two bottles, a crumpled plastic bag
    for k, (cx, cy, ang) in enumerate(((-44, 52, 12), (-38, 56, -8), (40, 54, 20))):
        prot('paper%d' % k, cx, cy, k * 0.25, 21, 29.7, 0.25, ang, 'r-paper')
    pcyl('bottle1', 46, 36, 0, 3.6, 24, 'r-bottle-pl')
    pcyl('bottle1-cap', 46, 36, 24, 2.6, 2.5, 'r-cap-green')
    pcyl('bottle2', 52, 46, 0, 3.6, 24, 'r-bottle-pl')
    pcyl('bottle2-cap', 52, 46, 24, 2.6, 2.5, 'r-ink-b')
    CUR.lump('bag', (-30, 40, 4), 7, 'r-plastic-bag', scale=(1.5, 1.1, 0.6))
    CUR.lump('bag2', (-24, 46, 5), 5, 'r-flame-o', scale=(1.2, 1.0, 0.6))


def keyboard_p(name, cx, cy, w, d, ang, body, keys, accent=None):
    T = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.radians(ang), 4, 'Z')
    CUR.box(name, (-w / 2, -d / 2, 0.35), (w / 2, d / 2, 2.4), body, M=T, rv=0.8, seg=1)
    for r in range(3):
        yy = -d / 2 + 2 + r * (d - 4) / 2
        CUR.box(name + '-row%d' % r, (-w / 2 + 1.2, yy - 0.6, 2.4), (w / 2 - 1.2, yy + 0.6, 3.0), keys, M=T)
    if accent:
        CUR.box(name + '-acc', (w / 2 - 5, d / 2 - 3.4, 2.4), (w / 2 - 1.5, d / 2 - 1.2, 3.2), accent, M=T)


def prop_chiara():
    """Chiara's Lenovo LOQ, open on the desk to her right (photo 2): dark grey
    body, keyboard visible, dark screen facing her."""
    L = laptop_open('loq', 24, 26, -14, 'r-loq', 'r-kbd-key', 'r-screen', w=36, d=25)
    screen_quad(L, 36, 25, 'r-screen')
    CUR.box('loq-logo', (-3, 1.2, 10), (3, 1.35, 12.5), 'r-laptop-g', M=L)


def prop_matteo():
    """Matteo's laptop showing his animated koi-pond wallpaper (material
    detail-koi, a 4 x 2 frame sheet; the app steps the frames), and his big
    blue steel bottle with a black cap and rubber handle to his left. The
    laptop sits a little to his right, deep on the desk and turned 15 deg
    towards him, on a low aluminium stand: from the two south views the koi
    screen then shows past his head (view 1) and over the head of whoever
    sits at his right (view 0)."""
    cx, cy, ang, lift = 12, 40, -15, 14
    T = Matrix.Translation((cx, cy, 0)) @ Matrix.Rotation(math.radians(ang), 4, 'Z')
    for side in (-1, 1):
        CUR.box('stand-leg%d' % (side + 1), (side * 13 - 1, -8, 0), (side * 13 + 1, 8, lift - 0.8),
                'r-alu', M=T)
    CUR.box('stand-top', (-14, -9, lift - 0.8), (14, 9, lift), 'r-alu', M=T)
    L = laptop_open('lap', cx, cy, ang, 'r-laptop-k', 'r-kbd-key', 'detail-koi', w=34, d=23,
                    M0=Matrix.Translation((0, 0, lift)))
    screen_quad(L, 34, 23, 'detail-koi', uv=(0.0, 0.5, 0.25, 1.0))
    pcyl('bottle', -36, 12, 0, 4.4, 27, 'r-bottle-blue', seg=10)
    pcyl('bottle-cap', -36, 12, 27, 3.4, 3.5, 'r-rubber', seg=10)
    pbox('bottle-loop', -37.5, 15.5, 27.5, -34.5, 18.5, 33.5, 'r-rubber')


def prop_marco_desk():
    """Marco's grey desk pad and mouse (photo 1)."""
    pbox('pad', -6, 8, 0, 30, 34, 0.4, 'r-pad')
    pbox('mouse', 16, 16, 0.4, 22, 26, 3.8, 'r-mouse', rv=1.5, rt=1.5, seg=1)
    pbox('mouse-led', 18, 15.7, 1.2, 20, 16, 2.6, 'r-st-blue')


def prop_marco_nightstand():
    """Marco's laptop on the empty north pedestal of the drawers column, lid
    open towards the passage, cable to the seat 3 monitor (seat 3 only)."""
    zt = 58
    M0 = Matrix.Translation(B(336, 146, zt)) @ Matrix.Rotation(math.radians(-90), 4, 'Z')
    L = laptop_open('lap', 0, 0, 0, 'r-laptop-k', 'r-kbd-key', 'r-screen', w=35, d=24, M0=M0)
    screen_quad(L, 35, 24, 'r-screen')
    cable('lap-cable', [(348, 158, zt + 1), (356, 166, zt + 4), (366, 178, DESK_Z + 1),
                        (380, 190, DESK_Z + 0.6)], 0.5, 'r-cable-k')


PROPS = [
    ('andrea', 'kit', 'seat', None, prop_andrea),
    ('chiara', 'laptop', 'seat', None, prop_chiara),
    ('matteo', 'laptop', 'seat', None, prop_matteo),
    ('marco', 'desk', 'seat', None, prop_marco_desk),
    ('marco', 'nightstand', 'room', [3], prop_marco_nightstand),
]


def export_props():
    """Write every person prop glb and props/manifest.json; returns tris."""
    image = bpy.data.images.load(KOI_SHEET, check_existing=False)
    image.name = 'tex-koi'
    image.colorspace_settings.name = 'sRGB'
    image.pack()
    TEX_IMAGES['koi'] = image
    manifest = {'frames': {'seat': 'desk anchor, +X sitter right, -Z into the desk, y = desk top',
                           'room': 'room.glb frame'},
                'koi': {'material': 'detail-koi', 'cols': 4, 'rows': 2, 'fps': 4},
                'people': {}, 'tris': {}}
    total = 0
    for person_key, name, frame_kind, seats, builder in PROPS:
        NODES.clear()
        with part('prop-%s-%s' % (person_key, name)):
            builder()
        objects = [p.to_object(0.01) for p in NODES]
        NODES.clear()
        rel = '%s/%s.glb' % (person_key, name)
        textured = name == 'laptop' and person_key == 'matteo'
        tris, gltf = export_glb(os.path.join(PROPS_DIR, rel), objects, textures=textured)
        entry = {'file': rel, 'frame': frame_kind}
        if seats:
            entry['seats'] = seats
        manifest['people'].setdefault(person_key, []).append(entry)
        manifest['tris'][rel] = tris
        total += tris
        print('prop %-22s %5d tris' % (rel, tris))
        remove_objects(objects)
    with open(os.path.join(PROPS_DIR, 'manifest.json'), 'w', encoding='utf-8') as handle:
        json.dump(manifest, handle, indent=2)
        handle.write('\n')
    return total


# ---------------------------------------------------------------- avatars
HEAD_SCALE = 1.24






def person(key, Hm, look, seated=True, pose='stand'):
    """Habbo avatar in the person root frame (origin at the seat, facing -Y).

    Seated: the origin is the point on the cushion under the hips, as the app
    places it on the chair. Standing: the origin is on the floor at the feet.
    `pose` is 'stand', 'mug' (right hand holding a mug) or 'point' (right arm
    raised forward, pointing at the whiteboard).
    """
    global CUR
    s = Hm / 1.75
    shh = s ** 0.35 * HEAD_SCALE
    T = 130 * s
    hh, hw, hd = 40 * shh, 34 * shh, 31 * shh
    R = T - hh - 1
    legl, th = R * 0.56, R * 0.44
    if seated:
        th = max(th, look.get('seat_th', 31.0))
    sw = s ** 0.5
    tw, td = 31 * sw * look.get('wide', 1.0), 18 * sw * look.get('deep', 1.0)
    t0 = 48 if seated else legl
    t1 = t0 + th
    h0 = t1 + 2.5 * s
    h1 = h0 + hh
    tex = 'detail-' + key
    texture_for(key, look)

    # sit at the seat point facing room +y, which is -Y in Blender; a standing
    # person keeps its feet on the root origin instead
    M = frame(0, 0, 90)
    M_root = M @ Matrix.Translation((0, 0, -t0)) if seated else M
    M_head = M @ Matrix.Translation((0, 0, -h0))
    geo = dict(s=s, shh=shh, hh=hh, hw=hw, hd=hd, h0=h0, h1=h1, t0=t0, t1=t1,
               tw=tw, td=td, seated=seated)

    body = Part('torso')
    head = Part('head')
    arm_l = Part('arm-l')
    arm_r = Part('arm-r')
    legs = Part('legs')
    parts = [body, head, arm_l, arm_r, legs]

    skin = look.get('skin', 'skin')
    prev = CUR
    CUR = body
    # neck and torso
    body.box(key + 'neck', (-5 * sw, -4 * sw, t1 - 2), (5 * sw, 4 * sw, h0 + 3), skin, M=M_root)
    look['torso'](key, M_root, (-tw / 2, -td / 2, t0), (tw / 2, td / 2, t1), body, geo)

    CUR = legs
    pants, shoe = look['pants'], look['shoe']
    lw = tw / 2 - 1.5 - look.get('leg_slim', 0.0)
    for sx in (-1, 1):
        xa, xb = (sx * 0.8, sx * (0.8 + lw)) if sx > 0 else (sx * (0.8 + lw), sx * 0.8)
        if seated:
            rbx(legs, key + 'thigh%d' % sx, M_root, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50),
                pants, r=1.5, seg=1)
            rbx(legs, key + 'shin%d' % sx, M_root, (xa + 0.3, td / 2 + 13 * s, 10),
                (xb - 0.3, td / 2 + 22 * s, 42), pants, r=1.5, seg=1)
            rbx(legs, key + 'shoe%d' % sx, M_root, (xa - 0.5, td / 2 + 11 * s, 2),
                (xb + 0.5, td / 2 + 29 * s, 10), shoe, r=2.5, rt=2.5, seg=1)
            legs.box(key + 'sole%d' % sx, (xa - 0.5, td / 2 + 11 * s, 0.5),
                     (xb + 0.5, td / 2 + 29 * s, 2.5), look.get('sole', shoe), M=M_root)
        else:
            rbx(legs, key + 'leg%d' % sx, M_root, (xa, -td / 2 + 1.5, 7),
                (xb, td / 2 - 1.5, t0 + 2), pants, r=1.5, seg=1)
            rbx(legs, key + 'shoe%d' % sx, M_root, (xa - 0.6, -td / 2 + 0.5, 1.2),
                (xb + 0.6, td / 2 + 7 * s, 8), shoe, r=2.5, rt=2.5, seg=1)
            legs.box(key + 'sole%d' % sx, (xa - 0.6, -td / 2 + 0.5, 0),
                     (xb + 0.6, td / 2 + 7 * s, 1.4), look.get('sole', shoe), M=M_root)
        stripe = look.get('shoe_stripe')
        if stripe:
            # One white side stripe, proud of the outer face of the shoe.
            xo = (max(xa, xb) + 0.5) if sx > 0 else (min(xa, xb) - 0.5)
            if seated:
                y0, y1, z0, z1 = td / 2 + 14 * s, td / 2 + 23 * s, 3.4, 4.9
            else:
                y0, y1, z0, z1 = -td / 2 + 4, td / 2 - 2, 2.4, 3.9
            x0, x1 = sorted((xo - 0.1, xo + 0.45)) if sx > 0 else \
                sorted((xo - 0.45, xo + 0.1))
            legs.box(key + 'stripe%d' % sx, (x0, y0, z0), (x1, y1, z1),
                     stripe, M=M_root)
        if look.get('cargo'):
            yy = td / 2 + 23 * s - 9 if seated else td / 2 - 1.5
            if seated:
                legs.box(key + 'pocket%d' % sx,
                         (min(xa, xb) - 0.8 if sx < 0 else max(xa, xb) - 0.2, 4, 41),
                         (min(xa, xb) + 0.2 if sx < 0 else max(xa, xb) + 0.8, 16, 48),
                         look['cargo'], M=M_root)
            else:
                xo = min(xa, xb) - 0.9 if sx < 0 else max(xa, xb) - 0.1
                legs.box(key + 'pocket%d' % sx, (xo, -4, t0 * 0.45), (xo + 1, 4, t0 * 0.7),
                         look['cargo'], M=M_root)

    # arms: pivot at the shoulders, local axes relative to the shoulder point
    aw = 7.5 * sw * look.get('arm_w', 1.0)
    sleeve, cuff = look['sleeve'], look.get('cuff', look['sleeve'])
    shoulder_z = t1 - 0.5
    broad = {}

    def build_arm(sx, arm_part):
        xo = sx * (tw / 2 + aw / 2 + 0.2 + look.get('arm_out', 0.0))
        M_arm = M @ Matrix.Translation((-xo, 0, -shoulder_z))
        split = look.get('sleeve_split')
        ribs = look.get('sleeve_ribs', False)
        short = look.get('short_sleeve')
        textured_sleeve = look.get('sleeve_tex', False)
        armtex = tex if (look.get('arm_tattoo') and sx < 0) else None
        # How far the tee sleeve stands proud of the bare arm. 0.45 is the
        # shared default; a person may ask for a fatter hem so the cloth step
        # survives the pixel pass.
        pad = look.get('sleeve_pad', 0.45)

        def sleeve_uv():
            """Sample the plaid atlas on the box just built, when opted in."""
            if textured_sleeve:
                arm_part.uv_box(tex, dict(front='sleeve', back='sleeve',
                                          side='sleeve', top='sleeve',
                                          bottom='sleeve'),
                                bounds=arm_part.last_bounds,
                                faces=arm_part.last_faces)

        def bare_along(M_frame, wrist, top, vrange):
            """Lay the ink cell along the bare box just built: V runs from
            the wrist end to the top end, in the arm's own direction."""
            if armtex:
                arm_part.uv_along('sleeve', M_frame @ Vector(wrist), M_frame @ Vector(top),
                                  vrange)

        def short_sleeve(zlo, zs, zhi, yhi, M_frame, v_lo):
            """A tee sleeve from the shoulder down to `zs` over one bare box.

            The sleeve stands a little proud of the arm on the outside, the
            front and the back; a darker, slightly prouder hem band at `zs`
            gives the cloth step that survives the room-size pixel pass. The
            bare box runs up inside it with a flat top, so no rounded notch
            shows at the hem. The bare box is one piece from `zlo` up, never
            stacked skin boxes, so the arm keeps one clean outline.
            """
            xa, xb = sorted((xo - sx * aw / 2, xo + sx * (aw / 2 + pad)))
            rbx(arm_part, key + 'ua%d' % sx, M_frame, (xa, -aw / 2 - pad, zs),
                (xb, yhi + pad, zhi), sleeve, r=2, rt=3)
            hem = look.get('sleeve_hem', sleeve)
            hx0, hx1 = sorted((xo - sx * (aw / 2 + pad + 0.45),
                               xo + sx * (aw / 2 + pad + 0.45)))
            rbx(arm_part, key + 'hem%d' % sx, M_frame,
                (hx0, -aw / 2 - pad - 0.45, zs),
                (hx1, yhi + pad + 0.45, zs + 1.4), hem, r=0.8, seg=1)
            rbx(arm_part, key + 'ba%d' % sx, M_frame, (xo - aw / 2, -aw / 2, zlo),
                (xo + aw / 2, yhi, zs + 1.0), armtex or cuff, r=1.5, rt=0, seg=1)
            bare_along(M_frame, (xo, 0, zlo), (xo, 0, zs), (v_lo, 1.0))

        def upper_arm(zlo, zhi, yhi, M_frame):
            if split:
                # The white/grey sleeve split, its print band and shards are
                # all painted into the person texture now; the arm is one
                # flush box.
                rbx(arm_part, key + 'ua%d' % sx, M_frame, (xo - aw / 2, -aw / 2, zlo),
                    (xo + aw / 2, yhi, zhi), tex, r=2, rt=3)
                arm_part.uv_box(tex, dict(front='sleeve', back='sleeve', side='sleeve',
                                          top='sleeve', bottom='sleeve'))
                return
            if short:
                # Short tee sleeve from the shoulder to mid upper arm, then
                # bare skin from the elbow up, with the left arm's ink.
                short_sleeve(zlo, zhi - (zhi - zlo) * short, zhi, yhi, M_frame, ELBOW_V)
                return
            rbx(arm_part, key + 'ua%d' % sx, M_frame, (xo - aw / 2, -aw / 2, zlo),
                (xo + aw / 2, yhi, zhi), tex if textured_sleeve else sleeve, r=2, rt=3)
            sleeve_uv()

        def sleeve_ribs(zlo, yhi, M_frame, seated_ribs=False):
            if not ribs:
                return
            if seated_ribs:
                # the forearm runs along +Y, so the ribs are thin Y plates
                for k, yy in enumerate((12.5, 14.5)):
                    rbx(arm_part, key + 'rib%d-%d' % (sx, k), M_frame,
                        (xo - aw / 2 - 0.3, yy * s, 76.2),
                        (xo + aw / 2 + 0.3, yy * s + 0.6, 76.5 + aw + 0.3),
                        'm-teal-dd', r=0.4, seg=1)
                return
            for k in range(3):
                z = zlo + (1.0 + k * 1.1) * s
                rbx(arm_part, key + 'rib%d-%d' % (sx, k), M_frame,
                    (xo - aw / 2 - 0.3, -aw / 2 - 0.3, z),
                    (xo + aw / 2 + 0.3, yhi + 0.3, z + 0.6 * s),
                    'm-teal-dd', r=0.4, seg=1)

        if short and pose == 'mug' and not seated:
            # the mug arm keeps its bent swept geometry (the cup sits by the
            # hip); every other short-sleeve pose uses the box arm below
            short_arm(arm_part, key, sx, aw, sleeve, cuff, armtex, pad, look,
                      seated, pose, th, shoulder_z, M)
            broad[sx] = M_root @ Vector((xo, 0, shoulder_z))
            return

        if seated:
            xh = sx * 10.5
            fa_group = tex if textured_sleeve else (armtex or cuff)
            # forearms on the desk; `arm_z` lowers them for a short person
            # so they stay under the chin
            fz = look.get('arm_z', 76.5) - 76.5
            fa_y = 0.0
            z_elbow = min(77, t1 - 6)
            fa_top = 76.5 + fz + aw
            fa2_top = 77 + fz + aw - 1
            hand_top = 81 + fz
            if short:
                # The upper arm hangs along the side from the shoulder to the
                # elbow by the waist, in the tee; the bare forearm lies on the
                # desk like the long-sleeved people's (same boxes, same hand).
                # Seated, the sleeve takes the one-tone-darker cloth so it
                # separates from the torso at room size; the hem band stands
                # a little prouder, so the cloth step also reads in silhouette.
                seated_sleeve = look.get('sleeve_hem', sleeve)
                rbx(arm_part, key + 'ua%d' % sx, M_arm,
                    (xo - aw / 2, -aw / 2, z_elbow),
                    (xo + aw / 2, aw / 2 + 2, t1 - 0.5), seated_sleeve, r=2, rt=3)
                rbx(arm_part, key + 'hem%d' % sx, M_arm,
                    (xo - aw / 2 - pad - 0.25, -aw / 2 - pad - 0.25, z_elbow - 0.3),
                    (xo + aw / 2 + pad + 0.25, aw / 2 + pad + 0.7, z_elbow + 3.0),
                    seated_sleeve, r=1.0, seg=1)
            else:
                upper_arm(z_elbow, t1 - 0.5, aw / 2 + 2, M_arm)
            rbx(arm_part, key + 'fa%d' % sx, M_arm, (xo - aw / 2, fa_y, 76.5 + fz),
                (xo + aw / 2, 18, fa_top), fa_group, r=1.5, seg=1)
            sleeve_uv()
            # the forearm lies along the desk: the wrist is at the hand end.
            # The cell starts above the painted watch here, so a seated wrist
            # ends in skin and the 2 x 2 hand block stays readable; the watch
            # still shows on the standing arm.
            bare_along(M_arm, (xo, 26, 80), (xo, 0, 80), (0.10, ELBOW_V))
            rbx(arm_part, key + 'fa2%d' % sx, M_arm,
                (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77 + fz),
                (max(xo, xh * 1.25) + aw / 2 - 1, 27, fa2_top), fa_group, r=1.5, seg=1)
            sleeve_uv()
            bare_along(M_arm, (xo, 26, 80), (xo, 0, 80), (0.10, ELBOW_V))
            if short:
                # a solid 2 x 2 art-pixel hand at the desk, not a stick end
                rbx(arm_part, key + 'hand%d' % sx, M_arm,
                    (xh - 3.6, 25.5, 77.0 + fz),
                    (xh + 3.6, 35.0, max(hand_top, 82.0 + fz)), skin, r=1.2, seg=1)
            else:
                rbx(arm_part, key + 'hand%d' % sx, M_arm, (xh - 3.2, 26, 77.3 + fz),
                    (xh + 3.2, 33, hand_top), skin, r=1.2, seg=1)
            if look.get('watch') and sx < 0:
                # a black watch band round the left forearm at the wrist
                rbx(arm_part, key + 'watch%d' % sx, M_arm,
                    (min(xo, xh * 1.25) - aw / 2 + 0.4, 23.0,
                     77.2 + fz),
                    (max(xo, xh * 1.25) + aw / 2 - 0.4, 25.4, fa2_top + 0.25),
                    'watch', r=0.8, seg=1)
            sleeve_ribs(z_elbow, aw / 2 + 2, M_arm, seated_ribs=True)
        elif pose == 'point' and sx > 0:
            # whole arm swung up and forward (and a touch outward) from the
            # shoulder; -Z in the arm frame points at the whiteboard
            L = th * 1.2
            M_point = (M @ Matrix.Rotation(math.radians(-130), 4, 'Y')
                       @ Matrix.Rotation(math.radians(-24), 4, 'X'))
            rbx(arm_part, key + 'ua%d' % sx, M_point, (-aw / 2, -aw / 2, -L * 0.62),
                (aw / 2, aw / 2, 0.5), tex if textured_sleeve else sleeve, r=2, rt=3)
            sleeve_uv()
            rbx(arm_part, key + 'fa%d' % sx, M_point, (-aw / 2 + 0.4, -aw / 2 + 0.4, -L),
                (aw / 2 - 0.4, aw / 2 - 0.4, -L * 0.62),
                tex if textured_sleeve else cuff, r=1.5, seg=1)
            sleeve_uv()
            rbx(arm_part, key + 'hand%d' % sx, M_point, (-3.2, -3.2, -L - 5),
                (3.2, 3.2, -L + 0.5), skin, r=1.5, seg=1)
            rbx(arm_part, key + 'finger%d' % sx, M_point, (-1.1, -1.1, -L - 10),
                (1.1, 1.1, -L - 4), skin, r=0.6, seg=1)
        elif pose == 'mug' and sx > 0:
            # upper arm down, forearm bent forward and out, mug by the hip:
            # visible from behind, which is how a coffee circle reads in iso
            L = th * 0.86
            ez = shoulder_z - L * 0.5
            upper_arm(ez - aw / 2, t1 - 0.5, aw / 2, M_arm)
            M_elbow = (M @ Matrix.Translation((xo, 0, ez - shoulder_z))
                       @ Matrix.Rotation(math.radians(-35), 4, 'Z'))
            rbx(arm_part, key + 'fa%d' % sx, M_elbow, (-aw / 2 + 0.4, 0, -aw / 2 + 0.4),
                (aw / 2 - 0.4, 15, aw / 2 - 0.4),
                tex if textured_sleeve else cuff, r=1.5, seg=1)
            sleeve_uv()
            rbx(arm_part, key + 'hand%d' % sx, M_elbow, (-3, 13, -3),
                (3, 20, 3), skin, r=1.5, seg=1)
            mug_col = look.get('mugcol', 'mug-w')
            arm_part.cyl(key + 'mug', Vector((0, 17.5, 0.6)), 4.2, 9.4, mug_col, M=M_elbow)
            arm_part.box(key + 'mugh', (3.5, 16.5, 2.6), (7.2, 18.5, 7.2), mug_col, M=M_elbow)
            sleeve_ribs(ez - aw / 2, aw / 2, M_arm)
        else:
            zlo, zhi = t1 - th * 0.85, t1 - 0.5
            if short:
                # the bare arm is one box from the wrist to the sleeve hem; the
                # ink cell runs along it with the elbow at ELBOW_V
                elbow = zlo + (zhi - zlo) * 0.48
                zs = zhi - (zhi - elbow) * short
                short_sleeve(zlo, zs, zhi, aw / 2, M_arm, 0.0)
            else:
                upper_arm(zlo, zhi, aw / 2, M_arm)
                if cuff != sleeve and not split:
                    rbx(arm_part, key + 'cuff%d' % sx, M_arm,
                        (xo - aw / 2 - 0.2, -aw / 2 - 0.2, zlo),
                        (xo + aw / 2 + 0.2, aw / 2 + 0.2, t1 - th * 0.6), cuff, r=2)
            rbx(arm_part, key + 'hand%d' % sx, M_arm,
                (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5),
                skin, r=1.5, seg=1)
            if look.get('watch') and sx < 0:
                # a black watch band round the left wrist
                rbx(arm_part, key + 'watch%d' % sx, M_arm,
                    (xo - aw / 2 - 0.35, -aw / 2 - 0.35, zlo + 1.5),
                    (xo + aw / 2 + 0.35, aw / 2 + 0.35, zlo + 3.8),
                    'watch', r=0.6, seg=1)
            sleeve_ribs(zlo, aw / 2, M_arm)
        broad[sx] = M_root @ Vector((xo, 0, shoulder_z))

    CUR = arm_l
    build_arm(-1, arm_l)
    CUR = arm_r
    build_arm(1, arm_r)
    CUR = head

    # head: the mockup's two-step rounded block. The bigger chamfer keeps the
    # front panel wide enough for both eyes while the silhouette is round,
    # never a cube, from every view.
    cham = 9.5 * shh
    # `jaw` rounds the lower head corners further (Chiara's softer jaw)
    head.box(key + 'head', (-hw / 2, -hd / 2, h0), (hw / 2, hd / 2, h1), skin, M=M_head,
             rv=cham, rt=8.5 * shh, rb=look.get('jaw', 8) * shh, seg=2)
    # ears sit behind the face plane, at eye height, so no eye can land on them
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 - 0.8), sx * (hw / 2 + 2.4)))
        rbx(head, key + 'ear%d' % sx, M_head,
            (x0, hd * 0.08, h0 + hh * 0.38),
            (x1, hd * 0.22, h0 + hh * 0.50), skin, r=0.8, seg=1)
    if look.get('hairfn'):
        look['hairfn'](key, M_head, head, look['hair'], geo)
    beard = look.get('beard')
    full = look.get('beardfull', True) if beard else False
    bo = (1.1 * shh if full else 0.2) if beard else 0.0
    if beard and look.get('beardfn'):
        look['beardfn'](key, M_head, head, geo, beard, cham)
    elif beard and look.get('beard_round'):
        beard_andrea(key, M_head, head, geo, beard, cham)
    elif beard:
        # The mockup's beard: a jaw shell with a window cut for the mouth, so
        # the smile stays on skin above the chin and the cheeks stay framed.
        cutz = h0 + hh * (0.33 if full else 0.28)
        mouth_cut = ((-hw * 0.27, hd / 2 - 1.5, h0 + hh * (0.13 if full else 0.10)),
                     (hw * 0.27, hd / 2 + 4, cutz + 1))
        head.box(key + 'beard', (-hw / 2 - bo, -hd * 0.05, h0 - (5 if full else 1.5) * shh),
                 (hw / 2 + bo, hd / 2 + bo, cutz), beard, M=M_head,
                 rv=cham, rt=0, rb=6 * shh, seg=2, cuts=[mouth_cut])
        # sideburns join the beard to the hair, like the mockup's painted edge
        # A look can narrow them to a strip in front of the ear, so the cheek
        # on the side of the head stays skin (Taha: otherwise hair, sideburn
        # and beard made the whole side one dark mass at room size).
        sy0, sy1 = look.get('sideburn_y', (-0.30, 0.22))
        stop = look.get('sideburn_top', 0.56)
        for sx in (-1, 1):
            x0, x1 = sorted((sx * (hw / 2 - 1.2), sx * (hw / 2 + bo)))
            head.box(key + 'sideburn%d' % sx, (x0, hd * sy0, h0 + hh * 0.30),
                     (x1, hd * sy1, h0 + hh * stop), beard, M=M_head,
                     rv=0.8, seg=1)

    # face: one painted decal on the flat front panel. The eyes are sized in
    # room art pixels (about two tall), not modelled, so they never turn into
    # shading noise or tiny 3D stamps at room scale.
    tex = 'detail-' + key
    head.decal(key + 'face',
               -(hw / 2 - cham - 0.35), hw / 2 - cham - 0.35,
               h0 + 8 * shh + 0.35, h1 - 8.5 * shh - 0.35,
               hd / 2 + 0.22, tex, 'face', M=M_head)
    for k, pos in enumerate(look.get('earring', [])):
        x, y, z = pos
        head.box(key + 'earring%d' % k, (x - 0.6, y - 0.6, z - 1.2),
                 (x + 0.6, y + 0.6, z + 0.8), 'star', M=M_head)

    # modelled glasses: their own mesh, parented to the head node by the
    # exporter, so they follow the head and its room head scale
    glasses = None
    spec = look.get('glasses_mesh')
    if spec:
        glasses = Part('glasses')
        glasses_wire_mesh(glasses, key, M_head, geo, spec)

    # head/arm node pivots in root space
    head_loc = M_root @ Vector((0, 0, h0))
    arm_loc = {sx: broad[sx] for sx in (-1, 1)}
    CUR = prev
    return dict(
        key=key, height=Hm, parts=parts,
        head=dict(part=head, loc=head_loc),
        glasses=dict(part=glasses) if glasses else None,
        arm_l=dict(part=arm_l, loc=arm_loc[-1]),
        arm_r=dict(part=arm_r, loc=arm_loc[1]),
        torso_loc=Vector((0, 0, 0)),
        legs=legs,
        top=(h1 - t0) / 100.0,
    )


# hair -----------------------------------------------------------------------


def hair_lorenzo(key, M, p, c, geo):
    # Short, tight, dark curls. A hollow cap follows the hairline all round
    # the scalp (ear tops and the nape stay skin), then small overlapping
    # ellipsoids make a close crop: a low crown, short sides and a fringe of
    # little curls over the forehead, about half Matteo's height. The back
    # and the sides take the same size of curl as the crown, dropped straight
    # onto the cap, so they overlap the shell instead of hanging over skin.
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    z_top = h1 + 0.7 * shh
    hair_dome(p, key, M, c, geo, top=0.7,
              rings=(0.0, 0.30, 0.55, 0.75, 0.90, 0.97))
    fixed = [
        # crown: low, small lumps so the top stays about half Matteo's height
        (-0.32, -0.13, 0.99, 3.5, 1.00, 0.94, 1.10, 20),
        (-0.11, -0.15, 1.01, 3.6, 1.00, 0.94, 1.20, 0),
        (0.12, -0.14, 1.00, 3.5, 1.00, 0.94, 1.12, -20),
        (0.33, -0.11, 0.99, 3.4, 1.00, 0.94, 1.08, 25),
        (-0.28, 0.19, 0.99, 3.4, 1.00, 0.94, 1.10, 20),
        (0.28, 0.19, 0.99, 3.4, 1.00, 0.94, 1.10, -20),
        (0.00, 0.20, 1.01, 3.5, 1.00, 0.94, 1.16, 0),
        (0.00, -0.02, 1.03, 3.4, 1.05, 0.92, 1.30, 35),
        (0.00, -0.35, 0.97, 3.6, 1.05, 0.92, 1.10, 10),
        (0.00, -0.22, 1.02, 3.5, 1.00, 0.92, 1.18, 10),
        (0.00, 0.36, 0.97, 3.5, 1.05, 0.92, 1.10, 35),
        # fringe: four small curls whose lowest edge stays above 0.72 of the
        # head, so both eyes stay visible from the 30 degree room camera
        (-0.35, 0.49, 0.79, 3.0, 0.95, 0.88, 0.62, 15),
        (-0.12, 0.51, 0.82, 2.9, 0.95, 0.88, 0.62, -10),
        (0.13, 0.51, 0.80, 2.9, 0.95, 0.88, 0.62, 20),
        (0.36, 0.49, 0.81, 2.8, 0.95, 0.88, 0.62, -20),
        # sides above the ears, still short and close to the head
        (-0.50, 0.16, 0.86, 3.3, 0.95, 0.90, 0.58, 10),
        (0.50, 0.16, 0.86, 3.3, 0.95, 0.90, 0.58, -10),
        (-0.50, -0.15, 0.78, 3.3, 0.95, 0.90, 0.58, 25),
        (0.50, -0.15, 0.78, 3.3, 0.95, 0.90, 0.58, -25),
        # temples and above the ears: short and close, ear tops left bare
        (-0.50, 0.22, 0.74, 3.5, 0.95, 0.90, 0.60, 10),
        (0.50, 0.22, 0.74, 3.5, 0.95, 0.90, 0.60, -10),
        (-0.50, -0.08, 0.66, 3.4, 0.95, 0.90, 0.56, 25),
        (0.50, -0.08, 0.66, 3.4, 0.95, 0.90, 0.56, -25),
        (-0.50, 0.02, 0.80, 3.4, 0.95, 0.92, 0.60, -15),
        (0.50, 0.02, 0.80, 3.4, 0.95, 0.92, 0.60, 15),
    ]
    clumps = [(hw * fx, hd * fy, h0 + hh * fz, r, sx, sy, sz, rot)
              for fx, fy, fz, r, sx, sy, sz, rot in fixed]

    # Lorenzo-only copy of the dome's outline: the same hairline table and the
    # same rounded-box section, so a curl can be dropped onto the shell at any
    # azimuth and height. Nothing here is shared with another person.
    edge = [(0, 0.82), (22.5, 0.80), (45, 0.76), (67.5, 0.66),
            (90, 0.64), (112.5, 0.46), (135, 0.34), (157.5, 0.20),
            (180, 0.12)]

    def hairline(az):
        for k in range(len(edge) - 1):
            a0, v0 = edge[k]
            a1, v1 = edge[k + 1]
            if az <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (az - a0) / (a1 - a0))
        return h0 + hh * edge[-1][1]

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > h1 - 8.5 * shh:
            q = min(1.0, (z - (h1 - 8.5 * shh)) / (8.5 * shh))
            inset = 8.5 * shh * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        if z < h0 + 8.0 * shh:
            q = min(1.0, (h0 + 8.0 * shh - z) / (8.0 * shh))
            inset = 8.0 * shh * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        k = 1.0
        if z > h1:
            q = (z - h1) / (z_top - h1)
            k = (1.0 - q ** 2.6) ** (1.0 / 2.6)
        t = min(1.0, max(0.0, (z - (h1 - 16 * shh)) / (16 * shh)))
        return (ax + (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * shh) * k, \
               (ay + (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * shh) * k

    # Back and sides: rows of the same curl in a brick pattern over the whole
    # back of the cap. Each column starts just above the hairline, so no curl
    # centre ever sits below the cap edge, and the lowest rows make one
    # continuous, slightly uneven edge (just above the ears at the sides, the
    # nape at the back). The field starts behind the ear on purpose: a curl in
    # front of it would cover the far eye in the room's diagonal views.
    # 0 deg faces the front, 90 deg is the side, 180 the nape.
    for ring, az in enumerate((114.0, 132.0, 150.0, 168.0, 180.0)):
        sides = (1,) if az >= 180.0 else (-1, 1)
        z0 = hairline(az)
        rows = []
        z = z0 + 0.6 * shh
        while z <= h0 + hh * 0.895:
            rows.append(z)
            z += 5.0 * shh
        # The two front-back rings run under the crown curls; their topmost
        # row adds nothing but overlap there, so drop it and keep the budget.
        if az in (114.0, 132.0) and len(rows) > 3:
            rows = rows[:-1]
        for k, z in enumerate(rows):
            z += ((ring * 2 + k) % 3 - 1) * 0.25 * shh
            r = 3.05 + 0.25 * ((ring + k) % 3)
            for side in sides:
                ax, ay = section(z)
                rr = min(11.9 * shh, 0.95 * min(ax, ay))
                cx, cy = rrect_azimuth(math.radians(90.0 + side * az), ax, ay, rr)
                clumps.append((cx, cy, z, r, 1.0, 0.95, 0.88,
                               12.0 * ((ring + 2 * k) % 5) * side))

    for i, (x, y, z, r, sx, sy, sz, rot) in enumerate(clumps):
        p.lump(key + 'curl%d' % i, (x, y, z), r * shh, c, M=M,
               scale=(sx, sy, sz), rot=math.radians(rot))




def hair_matteo(key, M, p, c, geo):
    # Loose wavy dark curls. A hollow cap hugs the whole scalp from the
    # hairline up, so no skin can show between the curls; big overlapping
    # low-poly clumps then make the bumpy curl silhouette on the crown, the
    # temples, round the ear tops, the fringe and down to the nape.
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh
    hair_dome(p, key, M, c, geo)
    clumps = [
        # nape: a bumpy lower edge that reaches the top of the neck
        (-0.34, -0.54, 0.15, 5.2, 1.05, 0.75, 0.92, 15),
        (-0.11, -0.56, 0.14, 5.4, 1.10, 0.75, 0.88, -10),
        (0.12, -0.56, 0.16, 5.3, 1.05, 0.75, 0.90, 10),
        (0.35, -0.54, 0.17, 5.1, 1.05, 0.75, 0.92, -20),
        # lower back
        (-0.38, -0.55, 0.30, 5.8, 1.10, 0.72, 0.95, -15),
        (-0.13, -0.56, 0.29, 5.8, 1.10, 0.72, 0.95, 20),
        (0.14, -0.56, 0.31, 5.7, 1.10, 0.72, 0.95, -20),
        (0.39, -0.55, 0.30, 5.6, 1.10, 0.72, 0.95, 15),
        # middle back, the widest row
        (-0.46, -0.56, 0.45, 7.0, 1.15, 0.74, 1.00, 20),
        (0.00, -0.58, 0.44, 6.8, 1.20, 0.72, 1.00, 0),
        (0.47, -0.56, 0.46, 6.9, 1.15, 0.74, 1.00, -20),
        # upper back
        (-0.36, -0.55, 0.60, 5.8, 1.05, 0.72, 0.98, -25),
        (-0.12, -0.56, 0.62, 5.8, 1.10, 0.72, 0.98, 15),
        (0.14, -0.56, 0.61, 5.7, 1.10, 0.72, 0.98, -15),
        (0.37, -0.55, 0.60, 5.6, 1.05, 0.72, 0.98, 25),
        # back crown
        (-0.26, -0.52, 0.76, 5.4, 1.00, 0.78, 0.95, 20),
        (0.02, -0.54, 0.77, 5.5, 1.05, 0.78, 0.95, -10),
        (0.27, -0.52, 0.75, 5.2, 1.00, 0.78, 0.95, -25),
        (-0.40, -0.34, 0.82, 4.6, 0.95, 0.85, 0.90, 25),
        (0.40, -0.33, 0.81, 4.5, 0.95, 0.85, 0.90, -25),
        (-0.27, -0.46, 0.86, 5.0, 1.00, 0.85, 0.90, 15),
        (0.28, -0.45, 0.85, 5.0, 1.00, 0.85, 0.90, -15),
        # top of the crown, a row of smaller lumps over the dome
        (-0.31, -0.14, 0.99, 4.8, 1.00, 0.95, 0.85, 20),
        (-0.10, -0.17, 1.01, 5.0, 1.05, 0.95, 0.82, 0),
        (0.12, -0.15, 1.00, 4.9, 1.05, 0.95, 0.82, -20),
        (0.32, -0.12, 0.98, 4.7, 1.00, 0.95, 0.85, 25),
        (0.00, -0.02, 1.03, 4.6, 1.10, 0.90, 0.80, 35),
        (0.00, -0.36, 0.96, 5.6, 1.10, 0.85, 0.85, 10),
        (0.00, 0.38, 0.965, 5.4, 1.05, 0.85, 0.85, 35),
        # front crown between fringe and top
        (-0.33, 0.40, 0.90, 5.0, 1.05, 0.80, 0.90, 25),
        (0.34, 0.39, 0.91, 4.9, 1.05, 0.80, 0.90, -25),
        # fringe: uneven curls over the forehead, kept above the brows from
        # the 30 degree room camera, still falling onto the forehead
        (-0.36, 0.50, 0.775, 4.6, 0.95, 0.68, 0.95, 15),
        (-0.11, 0.52, 0.800, 4.4, 1.00, 0.68, 0.95, -10),
        (0.13, 0.52, 0.780, 4.5, 0.95, 0.68, 0.95, 20),
        (0.36, 0.50, 0.810, 4.1, 0.95, 0.68, 0.95, -20),
        # temples, one curl hanging by each ear, above the eye line; they
        # stand out from the head so the mop is the widest outline in the
        # room (his signature at room size)
        (-0.55, 0.26, 0.69, 5.4, 0.95, 0.95, 1.00, 10),
        (0.55, 0.26, 0.69, 5.4, 0.95, 0.95, 1.00, -10),
        (-0.59, 0.06, 0.62, 5.4, 0.95, 0.95, 1.00, 25),
        (0.59, 0.06, 0.62, 5.4, 0.95, 0.95, 1.00, -25),
        # behind the ears, hair falling to the nape
        (-0.58, -0.32, 0.52, 5.6, 0.95, 0.92, 1.00, -10),
        (0.58, -0.32, 0.52, 5.6, 0.95, 0.92, 1.00, 10),
    ]
    for i, (fx, fy, fz, r, sx, sy, sz, rot) in enumerate(clumps):
        p.lump(key + 'curl%d' % i, (hw * fx, hd * fy, h0 + hh * fz),
               r * u, c, M=M, scale=(sx, sy, sz), rot=math.radians(rot))


def hair_chiara(key, M, p, c, geo):
    # Long brown hair with a soft side part. A rounded cap follows the
    # hairline, then one continuous sheet of hair falls past the shoulders.
    # The side locks hang behind the ear and outside the face panel, so the
    # cheeks and both eyes stay open from the front and from the room's 3/4
    # views; only two slim strands in front of the ears frame the face.
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh

    def lock(name, x, y, z_top, z_bot, w_top, w_bot, d_top, d_bot,
             bend_x=0.0, bend_y=0.0, sides=6, bands=4, group=None):
        """A smooth tapered lock: an elliptical tube that narrows to a soft
        point and bends slightly on the way down, so the long hair reads as
        wavy strands instead of a flat curtain or a string of beads."""
        verts, faces = [], []
        for k in range(bands + 1):
            t = k / bands
            z = z_top + (z_bot - z_top) * t
            cx = x + bend_x * math.sin(math.pi * t)
            cy = y + bend_y * t
            rx = 0.5 * (w_top + (w_bot - w_top) * t)
            ry = 0.5 * (d_top + (d_bot - d_top) * t)
            for i in range(sides):
                a = 2 * math.pi * i / sides + 0.35
                verts.append((cx + rx * math.cos(a), cy + ry * math.sin(a), z))
        for k in range(bands):
            for i in range(sides):
                i1 = (i + 1) % sides
                a, b = k * sides + i, k * sides + i1
                c1, d1 = (k + 1) * sides + i1, (k + 1) * sides + i
                faces.append((a, d1, c1, b))
        top = len(verts)
        verts.append((x, y, z_top))
        for i in range(sides):
            faces.append((top, i, (i + 1) % sides))
        tip = len(verts)
        verts.append((x + bend_x * math.sin(math.pi), y + bend_y,
                      z_bot - w_bot * 0.35))
        base = bands * sides
        for i in range(sides):
            faces.append((tip, base + (i + 1) % sides, base + i))
        p.mesh(name, verts, faces, group or c, M=M)

    # The cap's lower edge drops over the sides (the default stops at the ear
    # tops), so it overlaps the side locks and the back sheet: no hard seam
    # line between the crown and the long hair in the front views.
    hair_dome(p, key, M, c, geo, top=4.0, taper=2.15,
              rings=(0.0, 0.16, 0.32, 0.48, 0.63, 0.76, 0.87, 0.95, 0.99),
              edge=[(0, 0.82), (22.5, 0.80), (45, 0.72), (67.5, 0.54),
                    (90, 0.42), (112.5, 0.36), (135, 0.30), (157.5, 0.20),
                    (180, 0.12)])

    dome_faces = [[M.inverted() @ v.co for v in f.verts] for f in p.last_faces]

    def part_strip(x, y0, y1, w):
        """A dark, shallow strip lying on the crown.

        Each vertex is dropped onto the cap mesh just built (a ray straight
        down onto its faces), then lifted a hair's width, so the strip lies
        on the real faceted surface. The old analytic guess ignored the
        cap's top bevel and floated the front end above the hair, which the
        outline pass drew as stray pixels over the head.
        """
        from mathutils.bvhtree import BVHTree
        pts = [tuple(v) for f in dome_faces for v in f]
        polys, k = [], 0
        for f in dome_faces:
            polys.append(tuple(range(k, k + len(f))))
            k += len(f)
        tree = BVHTree.FromPolygons(pts, polys)

        def surface_z(px, py):
            hit = tree.ray_cast(Vector((px, py, h1 + 30 * u)), Vector((0, 0, -1)))
            return None if hit[0] is None else hit[0].z

        segs = 12
        verts, faces = [], []
        for j in range(segs + 1):
            t = j / segs
            y = y0 + (y1 - y0) * t
            za = surface_z(x - w / 2, y)
            zb = surface_z(x + w / 2, y)
            if za is None or zb is None:
                break
            verts.extend([(x - w / 2, y, za + 0.25 * u), (x + w / 2, y, zb + 0.25 * u)])
        for j in range(len(verts) // 2 - 1):
            a = j * 2
            faces.append((a, a + 1, a + 3, a + 2))
        p.mesh(key + 'part', verts, faces, c + '-d', M=M)

    part_strip(-hw * 0.14, -hd * 0.24, hd * 0.42, 0.9 * u)

    # Back: one continuous sheet of hair. A closed rounded tube, wide enough
    # at shoulder level to reach past the side locks, hangs from under the cap
    # to just below the shoulders; its hem dips into five soft scallops. No
    # gap can open between strands, so the back never reads as dreadlocks.
    # (it starts high under the crown, in the cap's own colour, so the cap
    # and the lengths read as one auburn mass from crown to below the shoulders)
    sheet_z = (h0 + hh * 0.72, h0 + hh * 0.40, h0 + hh * 0.12,
               h0 - hh * 0.05, h0 - hh * 0.20, h0 - hh * 0.34)
    sheet_a = (hw * 0.45, hw * 0.50, hw * 0.54, hw * 0.56, hw * 0.53, hw * 0.47)
    sheet_b = (3.4 * u, 3.8 * u, 4.2 * u, 4.3 * u, 4.0 * u, 3.6 * u)
    sheet_y = (-hd / 2 - 0.4 * u, -hd / 2 - 0.1 * u, -hd / 2 + 0.9 * u,
               -hd / 2 + 2.2 * u, -hd / 2 + 3.2 * u, -hd / 2 + 4.2 * u)
    nsides = 30
    verts, faces = [], []
    # The sheet is two meshes: the dark base colour, and auburn streaks
    # (whole columns of faces, so they run down the hair like strands). A few
    # thin streaks start under the crown; more columns turn warm towards the
    # ends, so the lengths read warmer without a hard colour line.
    def streak(k, i):
        if k == 0:
            return i in (18, 23)
        if k <= 2:
            return i in (17, 18, 22, 23, 27)
        return i in (16, 17, 18, 20, 22, 23, 25, 27, 28)
    for band, (z, ax, by, cy) in enumerate(zip(sheet_z, sheet_a, sheet_b, sheet_y)):
        for i in range(nsides):
            a = 2 * math.pi * i / nsides
            x = ax * math.cos(a)
            y = cy + by * math.sin(a)
            zz = z
            if band == len(sheet_z) - 1:
                lobe = abs(math.cos(math.pi * 5.0 * x / ax))
                zz = z - 2.8 * u * lobe
            verts.append((x, y, zz))
    faces_r = []
    for k in range(len(sheet_z) - 1):
        for i in range(nsides):
            i1 = (i + 1) % nsides
            (faces_r if streak(k, i) else faces).append(
                ((k + 1) * nsides + i, (k + 1) * nsides + i1,
                 k * nsides + i1, k * nsides + i))
    top = len(verts)
    verts.append((0.0, sheet_y[0], sheet_z[0]))
    for i in range(nsides):
        faces.append((i, (i + 1) % nsides, top))
    base = (len(sheet_z) - 1) * nsides
    bottom = len(verts)
    verts.append((0.0, sheet_y[-1], sheet_z[-1] - 2.8 * u))
    for i in range(nsides):
        (faces_r if streak(len(sheet_z) - 1, i) else faces).append(
            (base + i, bottom, base + (i + 1) % nsides))

    def sub_mesh(name, fs, group):
        used = sorted({i for f in fs for i in f})
        index = {old: new for new, old in enumerate(used)}
        p.mesh(name, [verts[i] for i in used],
               [tuple(index[i] for i in f) for f in fs], group, M=M)

    sub_mesh(key + 'back', faces, c)
    sub_mesh(key + 'backr', faces_r, c + '-r')

    # Behind each ear a flat hair panel lies on the side of the head, under
    # the locks, so no skin shows through the gaps that open between them
    # as they taper and bend.
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 - 1.0), sx * (hw / 2 + 1.3)))
        p.box(key + 'sidefill%d' % sx, (x0, -hd * 0.42, h0 + hh * 0.04),
              (x1, -hd * 0.02, h0 + hh * 0.72), c, M=M, rv=1.0, rb=1.0, seg=1)

    # Sides: a corner lock that joins the back sheet to the ear lock and the
    # broad lock just behind the ear. (A slim strand in front of the ear used
    # to sit here, but it lay almost wholly inside the head and only poked
    # out as dark slivers on the cheek and jaw, so it is gone.)
    for sx in (-1, 1):
        lock(key + 'corner%d' % sx, sx * (hw / 2 + 1.6), -hd * 0.28,
             h0 + hh * 0.66, h0 - hh * 0.28,
             5.4, 2.0, 8.0, 3.0,
             bend_x=-0.4 * sx, bend_y=2.6)
        # the broad lock behind the ear is one of the warm auburn locks
        lock(key + 'side%d' % sx, sx * (hw / 2 + 2.2), -hd * 0.13,
             h0 + hh * 0.62, h0 - hh * 0.24,
             4.2, 1.6, 6.4, 3.0,
             bend_x=-0.8 * sx, bend_y=2.0, group=c + '-r')
        # a slim strand in front of the shoulder frames the face; it starts
        # under the crown beside the cheek and bends forward past the collar
        lock(key + 'front%d' % sx, sx * (hw / 2 - 6.2), hd * 0.10,
             h0 + hh * 0.50, h0 - hh * 0.16,
             2.8, 1.6, 3.6, 2.4,
             bend_x=0.6 * sx, bend_y=8.5, group=c)


def hair_short_midpart(key, M, p, c, geo, top, edge, fringe, clumps,
                       grow=0.0, part_w=2.4, part_back=-0.22, taper=2.2):
    """Short hair parted in the middle (Elia and Francesco only).

    A close cap follows a short hairline: above the ears at the sides and
    high on the nape at the back. A thin dark groove runs up the centre line
    from the forehead over the crown. On each side a swept lock falls from
    the parting down and away to the temple, so the forehead shows as an
    inverted V in the middle. `fringe` lists per-side locks as
    (x_top, z_top, x_bot, z_bot, w_top, w_bot, depth, bow) in head fractions
    (x of hw, z of hh) and art units; `clumps` lists soft lumps as
    (fx, fy, fz, r, sx, sy, sz, rot), mirrored when fx != 0.
    """
    from mathutils.bvhtree import BVHTree
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh
    hair_dome(p, key, M, c, geo, top=top, taper=taper,
              rings=(0.0, 0.18, 0.36, 0.54, 0.70, 0.83, 0.93, 0.99),
              sides=20, edge=edge, grow=grow)
    Mi = M.inverted()
    dome = [[Mi @ v.co for v in f.verts] for f in p.last_faces]
    pts = [tuple(v) for f in dome for v in f]
    polys, k = [], 0
    for f in dome:
        polys.append(tuple(range(k, k + len(f))))
        k += len(f)
    tree = BVHTree.FromPolygons(pts, polys)

    def front_y(x, z):
        hit = tree.ray_cast(Vector((x, hd, z)), Vector((0, -1, 0)))
        return None if hit[0] is None else hit[0].y

    def top_z(x, y):
        hit = tree.ray_cast(Vector((x, y, h1 + 30 * u)), Vector((0, 0, -1)))
        return None if hit[0] is None else hit[0].z

    # The parting: up the front of the cap, then back over the crown. Each
    # point is dropped onto the real cap surface and lifted a hair's width.
    path = []
    for j in range(5):
        z = h0 + hh * (edge[0][1] + 0.01) + (h1 - 5 * u - h0 - hh * (edge[0][1] + 0.01)) * j / 4
        path.append(('f', z))
    for j in range(7):
        y = hd * 0.40 + (hd * part_back - hd * 0.40) * j / 6
        path.append(('t', y))
    verts, faces = [], []
    for kind, v in path:
        row = []
        for x in (-part_w * u / 2, part_w * u / 2):
            if kind == 'f':
                y = front_y(x, v)
                row.append(None if y is None or y < hd * 0.2 else (x, y + 0.3 * u, v))
            else:
                z = top_z(x, v)
                row.append(None if z is None else (x, v, z + 0.3 * u))
        if None in row:
            continue
        verts.extend(row)
    for j in range(len(verts) // 2 - 1):
        a = 2 * j
        faces.append((a, a + 1, a + 3, a + 2))
    p.mesh(key + 'part', verts, faces, c + '-d', M=M)

    # Swept locks from the parting to the temples, lying on the forehead.
    def lock(name, x0, z0, x1, z1, w0, w1, d, bow, sides=6, bands=4):
        dx, dz = x1 - x0, z1 - z0
        ln = math.hypot(dx, dz)
        nx, nz = -dz / ln, dx / ln
        if nz < 0:
            nx, nz = -nx, -nz
        ring = []
        for b in range(bands + 1):
            t = b / bands
            cx = x0 + dx * t + nx * bow * math.sin(math.pi * t)
            cz = z0 + dz * t + nz * bow * math.sin(math.pi * t)
            ys = front_y(cx, cz)
            if ys is None or ys < hd * 0.2:
                ys = hd / 2 + 1.0 * u
            cy = ys + 0.05 * d
            rx = 0.5 * (w0 + (w1 - w0) * t)
            ry = 0.5 * d * (1.0 - 0.25 * t)
            ring.append([(cx + nx * rx * math.cos(a), cy + ry * math.sin(a),
                          cz + nz * rx * math.cos(a))
                         for a in (2 * math.pi * i / sides + 0.3 for i in range(sides))])
        verts = [v for r in ring for v in r]
        faces = []
        for b in range(bands):
            for i in range(sides):
                i1 = (i + 1) % sides
                faces.append((b * sides + i, b * sides + i1,
                              (b + 1) * sides + i1, (b + 1) * sides + i))
        verts.append((x0 - dx / ln * w0 * 0.3, ring[0][0][1], z0 - dz / ln * w0 * 0.3))
        verts.append((x1 + dx / ln * w1 * 0.4, ring[-1][0][1] - 0.2 * d,
                      z1 + dz / ln * w1 * 0.4))
        s0, s1 = len(verts) - 2, len(verts) - 1
        for i in range(sides):
            faces.append((s0, (i + 1) % sides, i))
            faces.append((s1, bands * sides + i, bands * sides + (i + 1) % sides))
        p.mesh(name, verts, faces, c, M=M)

    for i, (xa, za, xb, zb, wa, wb, d, bow) in enumerate(fringe):
        for sx in (-1, 1):
            lock(key + 'sw%d_%d' % (i, sx), sx * hw * xa, h0 + hh * za,
                 sx * hw * xb, h0 + hh * zb, wa * u, wb * u, d * u, bow * u)

    for i, (fx, fy, fz, r, scx, scy, scz, rot) in enumerate(clumps):
        for sx in ((1,) if fx == 0 else (-1, 1)):
            p.lump(key + 'cl%d_%d' % (i, sx), (sx * hw * fx, hd * fy, h0 + hh * fz),
                   r * u, c, M=M, scale=(scx, scy, scz), rot=math.radians(rot * sx))


def hair_francesco(key, M, p, c, geo):
    # Short dark hair parted in the middle (the owner: much shorter now than
    # in the photo). Flatter and neater than Elia's: low on the crown, the
    # two swept locks longer and heavier, so the parting is a narrow V and
    # more of the forehead is covered down to just above the glasses. Short
    # over the ears and short at the back; nothing reaches the jaw.
    hair_short_midpart(
        key, M, p, c, geo, top=2.4, taper=2.0,
        edge=[(0, 0.920), (22.5, 0.860), (45, 0.770), (67.5, 0.650),
              (90, 0.620), (105, 0.600), (120, 0.420), (140, 0.250),
              (160, 0.205), (180, 0.200)],
        fringe=[(0.03, 0.935, 0.48, 0.735, 6.6, 4.6, 3.4, 0.9)],
        clumps=[
            # crown, either side of the parting, kept low
            (0.24, 0.20, 0.995, 4.2, 1.15, 1.00, 0.50, 10),
            (0.28, -0.16, 0.990, 4.4, 1.10, 1.00, 0.50, -8),
            # short sideburns in front of the ears
            (0.49, 0.12, 0.600, 3.0, 0.40, 0.80, 1.00, 0),
            # back: flat clumps break up the cap so it reads as hair, not a
            # hat, all close to the head
            (0.24, -0.50, 0.720, 4.0, 1.10, 0.50, 0.85, 0),
            (0.00, -0.51, 0.520, 4.0, 1.20, 0.48, 0.85, 0),
            (0.30, -0.48, 0.420, 3.6, 1.10, 0.45, 0.80, 8)])


def hair_vladimiro(key, M, p, c, geo):
    # Medium-length, voluminous loose brown curls. A hollow cap follows the
    # hairline all round the scalp, then overlapping curl clusters fill the
    # crown, the sides and the back down to the nape. The volume sits between
    # Lorenzo's close crop and Matteo's big waves: bigger curls than Lorenzo,
    # a lower crown and a shorter back than Matteo.
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh
    z_top = h1 + 1.8 * u
    edge = [(0, 0.815), (22.5, 0.80), (45, 0.755), (67.5, 0.665),
            (90, 0.625), (112.5, 0.46), (135, 0.33), (157.5, 0.19),
            (180, 0.10)]
    hair_dome(p, key, M, c, geo, top=1.8,
              rings=(0.0, 0.26, 0.50, 0.72, 0.88, 0.97), edge=edge,
              sides=14)
    fixed = [
        # crown: soft lumps over the dome, taller than Lorenzo but lower
        # than Matteo, all inside the 15% crown budget
        (-0.34, -0.12, 0.985, 4.1, 1.00, 0.95, 0.72, 20),
        (-0.12, -0.16, 1.005, 4.2, 1.05, 0.95, 0.72, 0),
        (0.12, -0.14, 1.000, 4.1, 1.05, 0.95, 0.72, -20),
        (0.34, -0.10, 0.985, 4.0, 1.00, 0.95, 0.72, 25),
        (-0.26, 0.18, 0.985, 4.0, 1.00, 0.92, 0.70, 20),
        (0.27, 0.18, 0.990, 4.0, 1.00, 0.92, 0.70, -20),
        (0.00, 0.22, 1.005, 4.1, 1.03, 0.92, 0.70, 0),
        (0.00, -0.02, 1.025, 4.0, 1.05, 0.90, 0.70, 35),
        (0.00, -0.34, 0.975, 4.2, 1.05, 0.92, 0.72, 10),
        (0.00, 0.37, 0.968, 4.0, 1.03, 0.92, 0.70, 35),
        (-0.30, -0.42, 0.860, 3.9, 0.95, 0.88, 0.82, 20),
        (0.30, -0.42, 0.860, 3.9, 0.95, 0.88, 0.82, -20),
        # fringe: uneven curls resting on the forehead, kept above the brows
        # so both eyes stay open from the 30 degree room camera
        (-0.36, 0.49, 0.835, 3.3, 0.95, 0.80, 0.62, 15),
        (-0.18, 0.52, 0.812, 3.5, 0.98, 0.76, 0.62, -10),
        (0.00, 0.525, 0.840, 3.6, 1.00, 0.76, 0.62, 5),
        (0.19, 0.52, 0.812, 3.5, 0.98, 0.76, 0.62, 20),
        (0.37, 0.49, 0.835, 3.2, 0.95, 0.80, 0.62, -20),
        # sides: bigger than Lorenzo's, above the ear tops so the ears stay
        # partly visible and the eye line stays open
        (-0.50, 0.16, 0.820, 3.5, 0.92, 0.90, 0.72, 10),
        (0.50, 0.16, 0.820, 3.5, 0.92, 0.90, 0.72, -10),
        (-0.51, -0.16, 0.740, 3.6, 0.88, 0.92, 0.78, 25),
        (0.51, -0.16, 0.740, 3.6, 0.88, 0.92, 0.78, -25),
        (-0.50, -0.34, 0.660, 3.6, 0.86, 0.92, 0.82, -10),
        (0.50, -0.34, 0.660, 3.6, 0.86, 0.92, 0.82, 10),
    ]
    clumps = [(hw * fx, hd * fy, h0 + hh * fz, r, sx, sy, sz, rot)
              for fx, fy, fz, r, sx, sy, sz, rot in fixed]

    # Vladimiro-only copy of the dome outline, so a curl can be dropped onto
    # the cap at any azimuth and height.
    def hairline(az):
        for k in range(len(edge) - 1):
            a0, v0 = edge[k]
            a1, v1 = edge[k + 1]
            if az <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (az - a0) / (a1 - a0))
        return h0 + hh * edge[-1][1]

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > h1 - 8.5 * u:
            q = min(1.0, (z - (h1 - 8.5 * u)) / (8.5 * u))
            inset = 8.5 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        if z < h0 + 8.0 * u:
            q = min(1.0, (h0 + 8.0 * u - z) / (8.0 * u))
            inset = 8.0 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        k = 1.0
        if z > h1:
            q = (z - h1) / (z_top - h1)
            k = (1.0 - q ** 2.6) ** (1.0 / 2.6)
        t = min(1.0, max(0.0, (z - (h1 - 16 * u)) / (16 * u)))
        return (ax + (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * u) * k, \
               (ay + (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * u) * k

    # Back and sides: rows of overlapping curls in a brick pattern, each
    # column starting just above the hairline. The lowest rows make one
    # continuous, slightly uneven edge: the nape at the back, just above the
    # ears at the sides, never an isolated curl on skin.
    for ring, az in enumerate((108.0, 130.0, 152.0, 172.0, 180.0)):
        sides = (1,) if az >= 180.0 else (-1, 1)
        z0 = hairline(az)
        rows = []
        z = z0 + 0.7 * u
        while z <= h0 + hh * 0.88:
            rows.append(z)
            z += 6.4 * u
        for k, z in enumerate(rows):
            z += ((ring * 2 + k) % 3 - 1) * 0.25 * u
            r = 3.75 + 0.22 * ((ring + k) % 3)
            for side in sides:
                ax, ay = section(z)
                rr = min(11.9 * u, 0.95 * min(ax, ay))
                cx, cy = rrect_azimuth(math.radians(90.0 + side * az),
                                       ax, ay, rr)
                clumps.append((cx, cy, z, r, 1.0, 0.94, 0.92,
                               12.0 * ((ring + 2 * k) % 5) * side))

    for i, (x, y, z, r, sx, sy, sz, rot) in enumerate(clumps):
        p.lump(key + 'curl%d' % i, (x, y, z), r * u, c, M=M,
               scale=(sx, sy, sz), rot=math.radians(rot))


def beard_vladimiro(key, M, p, geo, c, cham):
    """Vladimiro's short trimmed beard: a thin even shell on the jaw and chin.

    In his photo the beard is close-cropped stubble, a little denser on the
    chin. The shell hugs the head's rounded lower section only just proud of
    the skin, wraps under the chin and narrows along the jaw to a thin point
    that sinks into the head before the ear, so it never reads as a strap.
    It is a touch thicker over the chin, stops under the painted mouth and
    uses the lighter beard brown (`c`, the darker one, is not used). A thin,
    light moustache rests over the upper lip without sticking out in profile.
    """
    hw, hd, h0, hh, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                           geo['shh'])
    u = shh

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > geo['h1'] - 8.5 * u:
            q = min(1.0, (z - (geo['h1'] - 8.5 * u)) / (8.5 * u))
            inset = 8.5 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        if z < h0 + 8.0 * u:
            q = min(1.0, (h0 + 8.0 * u - z) / (8.0 * u))
            inset = 8.0 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        return ax, ay

    def smooth(q):
        q = min(1.0, max(0.0, q))
        return q * q * (3.0 - 2.0 * q)

    def edge_z(a):
        t = abs(a)
        # the bottom edge wraps under the chin and rises along the jaw line;
        # the top edge sits just under the painted mouth, climbs a little over
        # the cheeks and then drops to meet the bottom edge, so the beard
        # narrows to a thin jaw line in front of the ear instead of ending
        # as a blunt strap
        zb = h0 + u * (0.3 + 4.6 * smooth(t / 76.0))
        zt = h0 + hh * (0.250 + 0.065 * smooth((t - 12.0) / 48.0))
        q = smooth((t - 40.0) / 36.0)
        return zb, zt + (zb + 0.9 * u - zt) * q

    def thickness(a, row):
        t = abs(a)
        # a little denser on the chin, thin stubble along the jaw, and the two
        # ends sink inside the head in front of the ears
        if t <= 22.0:
            w = 0.70
        elif t <= 50.0:
            w = 0.70 - 0.20 * smooth((t - 22.0) / 28.0)
        else:
            w = 0.50 - 0.80 * smooth((t - 50.0) / 26.0)
        # soft top and bottom lips, so the shell never ends as a step
        return w * (0.25, 1.0, 1.0, 0.05)[row]

    def point(a, t, off):
        zb, zt = edge_z(a)
        z = zb + (zt - zb) * t
        ax, ay = section(z)
        # the head's own corner radius, so the thin shell hugs the jaw
        # corners instead of letting them poke through
        rr = min(cham, 0.95 * min(ax, ay))
        th = math.radians(90.0 + a)
        cx, cy = rrect_azimuth(th, ax, ay, rr)
        co, si = math.cos(th), math.sin(th)
        x = cx + off * u * co
        # never wider than the head, from the front or the 3/4 views
        lim = ax - 0.10 * u
        if abs(x) > lim:
            x = lim if x > 0 else -lim
        return (x, cy + off * u * si, z)

    # One closed band: an outer skin just proud of the face, an inner one
    # tucked into the head, and a rim at the top, the bottom and both ends.
    n = 14
    azs = [-76.0 + 152.0 * i / n for i in range(n + 1)]
    rows = (0.0, 0.3, 0.7, 1.0)
    nr = len(rows)
    verts = []
    for layer in (0, 1):
        for a in azs:
            for r in range(nr):
                # the inner skin stays under the outer one, also where the
                # two ends sink into the head
                off = thickness(a, r)
                if layer == 1:
                    off = min(-0.35, off - 0.30)
                verts.append(point(a, rows[r], off))

    def ix(layer, i, r):
        return layer * (n + 1) * nr + i * nr + r

    faces = []
    for i in range(n):
        for r in range(nr - 1):
            faces.append((ix(0, i, r), ix(0, i + 1, r),
                          ix(0, i + 1, r + 1), ix(0, i, r + 1)))
            faces.append((ix(1, i + 1, r), ix(1, i, r),
                          ix(1, i, r + 1), ix(1, i + 1, r + 1)))
        top = nr - 1
        faces.append((ix(0, i, top), ix(1, i, top), ix(1, i + 1, top),
                      ix(0, i + 1, top)))
        faces.append((ix(0, i, 0), ix(0, i + 1, 0), ix(1, i + 1, 0),
                      ix(1, i, 0)))
    for i, flip in ((0, False), (n, True)):
        for r in range(nr - 1):
            quad = (ix(0, i, r), ix(1, i, r),
                    ix(1, i, r + 1), ix(0, i, r + 1))
            faces.append(quad[::-1] if flip else quad)
    p.mesh(key + 'beard', verts, faces, 'b-vla-l', M=M)

    # moustache: two thin, flat lobes over the upper lip, barely proud of the
    # face so they never poke out in profile
    for sx in (-1, 1):
        r, sy = 3.0, 0.20
        p.lump(key + 'stache%d' % sx,
               (sx * hw * 0.145, hd / 2 + 0.45 * u - r * u * sy, h0 + hh * 0.368),
               r * u, 'b-vla-l', M=M, scale=(1.10, sy, 0.20),
               rot=math.radians(-6 * sx))


def _desensi_smooth(x, a, b):
    """Smoothstep of x from a to b, clamped to 0..1 (De Sensi's beard only)."""
    q = min(1.0, max(0.0, (x - a) / (b - a)))
    return q * q * (3.0 - 2.0 * q)


def beard_desensi(key, M, p, geo, c, cham):
    """De Sensi's short, full, neatly trimmed dark beard.

    One continuous closed shell wraps the lower face from ear to ear. Each
    azimuth column is a closed profile: the outer skin rises from a rounded
    edge under the jaw, over the chin and cheeks, to a soft lip at the top;
    the inner skin runs back down just inside the head surface. The bottom
    rounding is tighter than the head's own, so the beard covers the jaw
    corners instead of leaving skin under them, and the chin edge is one
    broad flat curve, never a V or a point. The top edge sits just under the
    painted mouth in front and climbs over the cheeks to short sideburns in
    front of the ears. Both ends sink inside the head, so no dark line shows
    on the side or back silhouette. A full dark moustache joins the shell at
    the corners of the mouth.
    """
    hw, hd, h0, hh, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                           geo['shh'])
    u = shh
    sm = _desensi_smooth
    rr0 = min(11.9 * u, 0.95 * min(hw / 2, hd / 2))
    Rb = 4.5 * u          # rounding of the beard edge under the jaw

    def head_n(z):
        # the head's own surface as an offset from its straight sides
        q = min(1.0, max(0.0, (h0 + 8.0 * u - z) / (8.0 * u)))
        return -8.0 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))

    def top_z(t):
        # under the mouth in front, a quick climb past the mouth corners, a
        # gentle slope over the cheeks below the lenses, sideburns at the ears
        # The cheeks stay a little under the lens bottoms, so at room size a
        # row of skin parts the beard from the glasses; when they touched,
        # the near eye, rim and sideburn read as one dark patch.
        return h0 + hh * (0.255 + 0.080 * sm(t, 12.0, 30.0)
                          + 0.020 * sm(t, 30.0, 62.0)
                          + 0.005 * sm(t, 62.0, 84.0))

    def low_z(t):
        # lowest point of the outer skin: one broad chin edge a little under
        # the jaw, rising along the jaw corners towards the ears
        return h0 + u * (-1.6 + 1.4 * sm(t, 8.0, 46.0)
                         + 3.0 * sm(t, 46.0, 68.0)
                         + 6.2 * sm(t, 64.0, 86.0))

    def thick(t):
        # an even short pile over chin and cheeks, a touch fuller on the chin,
        # sinking under the skin only at the two ends
        return u * (1.25 + 0.30 * (1.0 - sm(t, 0.0, 30.0))
                    - 1.95 * sm(t, 56.0, 84.0))

    def at(a, n, z):
        th = math.radians(90.0 + a)
        ax, ay = hw / 2 + n, hd / 2 + n
        rr = max(0.5 * u, rr0 + n)
        x, y = rrect_azimuth(th, ax, ay, rr)
        # never wider than the head at the same height, seen from the front
        # or from behind: the jaw corners round like the head's own
        lim = hw / 2 - 0.15 * u + head_n(z)
        x = max(-lim, min(lim, x))
        return (x, y, z)

    def ring(a):
        t = abs(a)
        T = thick(t)
        zl, zt = low_z(t), top_z(t)
        zc = zl + Rb + T              # centre height of the bottom rounding
        zc = min(zc, zt - 1.6 * u)
        R = Rb + T
        pts = []
        # outer skin: the rounded edge under the jaw, from below to the side
        for psi in (90.0, 62.0, 34.0, 0.0):
            ps = math.radians(psi)
            pts.append(at(a, -Rb + R * math.cos(ps), zc - R * math.sin(ps)))
        # straight run over chin and cheeks, then a soft rounded top lip
        for f in (0.40, 0.78):
            pts.append(at(a, T, zc + (zt - 1.1 * u - zc) * f))
        pts.append(at(a, T * 0.92, zt - 0.9 * u))
        pts.append(at(a, T * 0.50, zt))
        # inner skin: back down just inside the head
        inner = -0.35 * u - 0.6 * u * sm(t, 60.0, 84.0)
        zi = max(h0 + 0.3 * u, zl + 0.6 * u)
        for f in (0.0, 0.30, 0.60, 0.85, 1.0):
            z = zt + (zi - zt) * f
            pts.append(at(a, head_n(z) + inner, z))
        return pts

    azs = [-84.0 + 168.0 * i / 22.0 for i in range(23)]
    rings = [ring(a) for a in azs]
    m = len(rings[0])
    verts = [v for rg in rings for v in rg]
    faces = []
    for i in range(len(azs) - 1):
        for k in range(m):
            k2 = (k + 1) % m
            faces.append((i * m + k, (i + 1) * m + k,
                          (i + 1) * m + k2, i * m + k2))
    last = (len(azs) - 1) * m
    faces.append(tuple(range(m)))
    faces.append(tuple(last + k for k in reversed(range(m))))
    p.mesh(key + 'beard', verts, faces, c, M=M)

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, c, M=M,
               scale=(sx, sy, sz), rot=math.radians(rot))

    # full dark moustache over the upper lip, above the painted mouth; the
    # corner lobes run down onto the top lip of the shell at the mouth corners
    for sx in (-1, 1):
        front_lump(key + 'stache%d' % sx, sx * hw * 0.110, h0 + hh * 0.352,
                   3.6, 1.20, 0.40, 0.36, out=1.25, rot=-7 * sx)
        front_lump(key + 'stacorner%d' % sx, sx * hw * 0.225,
                   h0 + hh * 0.300, 2.6, 0.80, 0.42, 0.75, out=1.15)


def hair_elia(key, M, p, c, geo):
    # Short dark hair parted in the middle (the owner: much shorter now, no
    # quiff). Fuller than Francesco's: a little more height on the crown either
    # side of the parting and the swept locks shorter and higher, so a wide V
    # of forehead shows. Short over the ears and short at the back.
    hair_short_midpart(
        key, M, p, c, geo, top=3.6,
        edge=[(0, 0.960), (22.5, 0.890), (45, 0.790), (67.5, 0.660),
              (90, 0.630), (105, 0.610), (120, 0.430), (140, 0.250),
              (160, 0.190), (180, 0.180)],
        fringe=[(0.035, 0.990, 0.45, 0.775, 5.0, 4.0, 3.8, 1.6)],
        clumps=[
            # crown, either side of the parting: soft volume
            (0.22, 0.22, 1.020, 4.6, 1.10, 1.00, 0.62, 14),
            (0.27, -0.12, 1.015, 4.8, 1.10, 1.00, 0.60, -10),
            (0.20, -0.40, 0.960, 4.6, 1.10, 0.85, 0.65, 6),
            # short sideburns in front of the ears
            (0.49, 0.12, 0.610, 3.0, 0.40, 0.80, 1.00, 0),
            # back: soft clumps on the cap, close to the head; the cap
            # itself carries the short hair down to the nape
            (0.28, -0.52, 0.680, 4.0, 1.10, 0.55, 0.85, 10),
            (0.00, -0.53, 0.700, 4.2, 1.20, 0.55, 0.85, 0),
            (0.20, -0.50, 0.450, 3.8, 1.15, 0.45, 0.80, -6)])


def bandana_marco(p, key, M, geo):
    """Marco's tied bandana: a close cloth skin over the skull, not a lid.

    The surface follows the head's rounded box at a small constant gap, so
    the top stays as round as the skull instead of the flat wide crown that
    read as a beret. The gap grows only towards the back, where the cloth
    covers the top of the long hair. The bottom edge is a rolled hem: two
    rings pushed a little further out, then a step back in to the cloth.
    Returns the hem height at the nape, where the knot goes.
    """
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh
    n = 20
    r_head = 8.5 * u
    rb_head = 8.0 * u
    r_corner = 9.5 * u
    z_top = h1 + 2.4 * u
    taper = 2.2
    # |angle from the face| (deg) -> hem height as a fraction of the head:
    # just above the brows at the front, over the ear tops, low at the nape
    edge = [(0, 0.70), (22.5, 0.69), (45, 0.66), (67.5, 0.61),
            (90, 0.57), (112.5, 0.50), (135, 0.42), (157.5, 0.37),
            (180, 0.35)]

    def hemline(deg):
        for k in range(len(edge) - 1):
            a0, v0 = edge[k]
            a1, v1 = edge[k + 1]
            if deg <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (deg - a0) / (a1 - a0))
        return h0 + hh * edge[-1][1]

    def gap(deg, z):
        """Thin cloth at the front and sides, swelling over the hair behind."""
        t = min(1.0, max(0.0, (deg - 80.0) / 80.0))
        back = 3.6 * t * t * (3.0 - 2.0 * t)
        # the swell fades out over the crown, so the top stays round; the
        # crown itself keeps a little more room so no corner of the faceted
        # head can poke through the cloth
        fade = min(1.0, max(0.0, (h1 - 4 * u - z) / (10 * u)))
        top = min(1.0, max(0.0, (z - (h1 - 10 * u)) / (10 * u)))
        return (1.2 + 0.8 * top + back * (0.35 + 0.65 * fade)) * u

    def section(z, deg, extra):
        ax, ay = hw / 2, hd / 2
        if z > h1 - r_head:
            q = min(1.0, (z - (h1 - r_head)) / r_head)
            inset = r_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        if z < h0 + rb_head:
            q = min(1.0, (h0 + rb_head - z) / rb_head)
            inset = rb_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        k = 1.0
        if z > h1:
            q = (z - h1) / (z_top - h1)
            k = (1.0 - q ** taper) ** (1.0 / taper)
        mm = gap(deg, z) + extra * u
        return (ax + mm) * k, (ay + mm) * k

    # rings: (height above the hem in head units or fraction to the top, extra gap)
    hem = [(0.0, 0.45), (1.5, 0.45), (1.9, 0.0)]
    upper = (0.10, 0.25, 0.42, 0.60, 0.76, 0.89, 0.97)
    verts, faces = [], []
    nr = len(hem) + len(upper)
    for j in range(n):
        th = 2 * math.pi * j / n
        phi = abs((math.degrees(th) - 90 + 180) % 360 - 180)
        z0 = hemline(phi)
        zs = [(z0 + dz * u, ex) for dz, ex in hem]
        zb = z0 + hem[-1][0] * u
        zs += [(zb + (z_top - zb) * f, 0.0) for f in upper]
        for z, ex in zs:
            ax, ay = section(z, phi, ex)
            # corners follow the head's own chamfer, offset by the gap, so
            # the cloth never cuts in at the four rounded edges
            rr = min(r_corner + gap(phi, z) + ex * u, 0.95 * min(ax, ay))
            cx, cy = rrect_azimuth(th, ax, ay, rr)
            verts.append((cx, cy, z))
    verts.append((0.0, 0.0, z_top))
    pole = len(verts) - 1
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(nr - 1):
            faces.append((j * nr + i, j1 * nr + i, j1 * nr + i + 1, j * nr + i + 1))
        faces.append((j * nr + nr - 1, j1 * nr + nr - 1, pole))
    p.mesh(key + 'bandana', verts, faces, 'bandana', M=M)
    return hemline(180.0)


def hair_marco(key, M, p, c, geo):
    # Long, slightly wavy dark-brown hair under a black bandana. The bandana
    # is a rounded cloth cap over the whole crown, down to the upper forehead
    # and the nape, with a small knot and two short tails at the back. The
    # hair starts under its edge: one smooth sheet down the middle of the
    # back with a softly uneven hem, and slim locks at the sides that hang
    # behind the face panel, so both eyes stay open from the room camera.
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh

    def lock(name, x, y, z_top, z_bot, w_top, w_bot, d_top, d_bot,
             bend_x=0.0, bend_y=0.0, wig=0.0, sides=5, bands=4):
        """A smooth tapered lock: an elliptical tube that narrows to a soft
        point, leaning and curling slightly on the way down, so the long hair
        reads as wavy strands instead of a flat curtain."""
        verts, faces = [], []
        for k in range(bands + 1):
            t = k / bands
            z = z_top + (z_bot - z_top) * t
            cx = (x + bend_x * math.sin(math.pi * t) +
                  wig * math.sin(math.pi * t) * math.sin(2.0 * math.pi * t))
            cy = y + bend_y * t
            rx = 0.5 * (w_top + (w_bot - w_top) * t)
            ry = 0.5 * (d_top + (d_bot - d_top) * t)
            for i in range(sides):
                a = 2 * math.pi * i / sides + 0.35
                verts.append((cx + rx * math.cos(a), cy + ry * math.sin(a), z))
        for k in range(bands):
            for i in range(sides):
                i1 = (i + 1) % sides
                a, b = k * sides + i, k * sides + i1
                c1, d1 = (k + 1) * sides + i1, (k + 1) * sides + i
                faces.append((a, d1, c1, b))
        top = len(verts)
        verts.append((x, y, z_top))
        for i in range(sides):
            faces.append((top, i, (i + 1) % sides))
        tip = len(verts)
        verts.append((x + bend_x * math.sin(math.pi), y + bend_y,
                      z_bot - w_bot * 0.35))
        base = bands * sides
        for i in range(sides):
            faces.append((tip, base + (i + 1) % sides, base + i))
        p.mesh(name, verts, faces, c, M=M)

    # Bandana: a thin cloth skin pulled tight over the skull, low on the
    # forehead just above the brows, over the ear tops and down to the nape,
    # with a rolled hem all round. At the back it swells over the bulk of the
    # hair, where the knot sits with two short tails hanging on the hair.
    hem_back = bandana_marco(p, key, M, geo)
    kz = hem_back + 1.0 * u
    ky = -hd / 2 - 4.6 * u
    p.box(key + 'knot', (-2.2 * u, ky - 1.6 * u, kz - 1.8 * u),
          (2.2 * u, ky + 1.6 * u, kz + 1.8 * u),
          'bandana', M=M, rv=1.3 * u, rt=1.2 * u, rb=1.2 * u, seg=1)
    for sx in (-1, 1):
        lock(key + 'tail%d' % sx, sx * 1.4 * u, ky - 0.3 * u, kz - 0.6 * u, kz - 10.5 * u,
             2.8 * u, 1.6 * u, 0.9 * u, 0.6 * u, bend_x=sx * 1.6 * u,
             bend_y=0.5 * u, wig=0.0, sides=4, bands=3)

    # Back: one continuous sheet of hair. A closed rounded tube hangs from
    # under the bandana to the middle of the back; its hem dips into four soft
    # scallops of uneven depth. No gap can open between strands.
    bottom = h0 - hh * 0.455
    sheet_z = (h0 + hh * 0.56, h0 + hh * 0.30, h0 + hh * 0.04,
               h0 - hh * 0.16, h0 - hh * 0.32, bottom)
    sheet_a = (hw * 0.44, hw * 0.50, hw * 0.55, hw * 0.56, hw * 0.52, hw * 0.44)
    sheet_b = (3.2 * u, 3.7 * u, 4.2 * u, 4.3 * u, 3.9 * u, 3.4 * u)
    sheet_y = (-hd / 2 - 0.5 * u, -hd / 2 + 0.4 * u, -hd / 2 + 2.4 * u,
               -hd / 2 + 4.8 * u, -hd / 2 + 6.4 * u, -hd / 2 + 7.4 * u)
    nsides = 24
    verts, faces = [], []
    for band, (z, ax, by, cy) in enumerate(zip(sheet_z, sheet_a, sheet_b, sheet_y)):
        for i in range(nsides):
            a = 2 * math.pi * i / nsides
            x = ax * math.cos(a)
            y = cy + by * math.sin(a)
            zz = z
            if band == len(sheet_z) - 1:
                lobe = abs(math.cos(math.pi * 4.0 * x / ax))
                side = math.cos(math.pi * x / ax)
                zz = z - (1.2 + 2.6 * lobe + 0.8 * side) * u
            verts.append((x, y, zz))
    for k in range(len(sheet_z) - 1):
        for i in range(nsides):
            i1 = (i + 1) % nsides
            faces.append(((k + 1) * nsides + i, (k + 1) * nsides + i1,
                          k * nsides + i1, k * nsides + i))
    top = len(verts)
    verts.append((0.0, sheet_y[0], sheet_z[0]))
    for i in range(nsides):
        faces.append((i, (i + 1) % nsides, top))
    base = (len(sheet_z) - 1) * nsides
    bottomv = len(verts)
    verts.append((0.0, sheet_y[-1], sheet_z[-1] - 4.8 * u))
    for i in range(nsides):
        faces.append((base + i, bottomv, base + (i + 1) % nsides))
    p.mesh(key + 'back', verts, faces, c, M=M)

    # Sides: a broad lock behind the ear joining the sheet to the shoulder, a
    # wavy lock just outside it at the cheek, and a slim strand at the very
    # edge of the face panel that reaches the chest. The face stays open.
    for sx in (-1, 1):
        lock(key + 'corner%d' % sx, sx * (hw / 2 + 1.4), -hd * 0.30,
             h0 + hh * 0.47, h0 - hh * 0.40,
             5.2, 4.0, 3.0, 2.6,
             bend_x=-0.6 * sx, bend_y=2.4, wig=1.1)
        lock(key + 'side%d' % sx, sx * (hw / 2 + 2.4), -hd * 0.10,
             h0 + hh * 0.53, h0 - hh * 0.30,
             4.2, 3.0, 2.6, 2.0,
             bend_x=-0.9 * sx, bend_y=1.8, wig=1.4)
        lock(key + 'front%d' % sx, sx * (hw / 2 - 1.5), hd * 0.18,
             h0 + hh * 0.50, h0 - hh * 0.24,
             3.6, 2.0, 1.6, 1.1,
             bend_x=0.3 * sx, bend_y=1.2, wig=0.7, sides=5, bands=3)


def hair_andrea(key, M, p, c, geo):
    # Short dark hair (his current cut): a rounded cap tight over the ears
    # and the nape, with a little wavy volume on top. Nothing hangs below
    # the ear tops at the sides and the neck stays bare at the back.
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh

    hair_dome(p, key, M, c, geo, top=4.2, taper=2.2,
              rings=(0.0, 0.18, 0.38, 0.58, 0.76, 0.90, 0.98),
              edge=[(0, 0.81), (22.5, 0.80), (45, 0.74), (67.5, 0.57),
                    (90, 0.50), (112.5, 0.42), (135, 0.33), (157.5, 0.27),
                    (180, 0.25)], sides=18)

    # Wavy top: soft low clumps over the crown and a short swept wave along
    # the front hairline. They stay inside a short silhouette, never a quiff
    # or a fringe on the forehead.
    for i, (fx, fy, fz, r, scx, scy, scz, rot) in enumerate([
            (-0.22, 0.30, 0.93, 3.6, 1.30, 0.80, 1.05, 18),
            (0.20, 0.32, 0.94, 3.6, 1.30, 0.80, 1.05, -14),
            (-0.32, -0.06, 1.01, 3.8, 1.05, 1.00, 1.00, 10),
            (0.30, -0.04, 1.02, 3.8, 1.05, 1.00, 1.00, -10),
            (0.00, 0.10, 1.04, 3.8, 1.20, 1.00, 1.10, 0),
            (-0.16, -0.36, 0.99, 3.8, 1.15, 0.90, 1.00, -8),
            (0.18, -0.36, 0.99, 3.8, 1.15, 0.90, 1.00, 8),
            (0.00, -0.16, 1.06, 3.4, 1.10, 0.90, 1.10, 0)]):
        p.lump(key + 'curl%d' % i, (hw * fx, hd * fy, h0 + hh * fz),
               r * u, c, M=M, scale=(scx, scy, scz), rot=math.radians(rot))


def hair_taha(key, M, p, c, geo):
    # the shared short black crop (guest), unchanged
    hair_shell(p, key, M, c, geo, o=1.0, top=1.6, back_z=0.14, front_z=0.84,
               side_z=0.62, crown=4)
    fringe_row(p, key, M, c, geo, [-8, 0, 8], [0.80, 0.82, 0.80], w=5.0, depth=2.5)


def hair_taha_current(key, M, p, c, geo):
    """Taha's short neat crop, from his photo.

    A close shell follows the rounded head at a small gap: a little fuller
    on top towards the front, a squared hairline over the forehead and the
    temples. Below it the sides and the back are a skin-fade: a second, even
    closer band in a dark skin tone ('t-fade') from the ear tops and the nape
    up under the hair, so the back never reads as a wall of hair.
    """
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh
    r_head, rb_head, r_corner = 8.5 * u, 8.0 * u, 9.5 * u
    z_top = h1 + TAHA_HAIR['top'] * u

    def smooth(t, a0, a1):
        q = min(1.0, max(0.0, (t - a0) / (a1 - a0)))
        return q * q * (3.0 - 2.0 * q)

    def table(edge, deg):
        for k in range(len(edge) - 1):
            a0, v0 = edge[k]
            a1, v1 = edge[k + 1]
            if deg <= a1:
                return h0 + hh * (v0 + (v1 - v0) * (deg - a0) / (a1 - a0))
        return h0 + hh * edge[-1][1]

    # |angle from the face| -> hairline height (fraction of the head):
    # level over the forehead, a squared corner at the temple, then the top
    # of the fade round the sides and the back
    cap_edge = TAHA_HAIR['cap_edge']
    fade_edge = TAHA_HAIR['fade_edge']

    def section(z, gap, z_cap):
        ax, ay, inset = hw / 2, hd / 2, 0.0
        if z > h1 - r_head:
            q = min(1.0, (z - (h1 - r_head)) / r_head)
            inset = r_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
        if z < h0 + rb_head:
            q = min(1.0, (h0 + rb_head - z) / rb_head)
            inset = rb_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
        ax -= inset
        ay -= inset
        k = 1.0
        if z > h1:
            q = min(1.0, (z - h1) / (z_cap - h1))
            k = (1.0 - q ** 2.0) ** 0.5
        return (ax + gap) * k, (ay + gap) * k, inset

    def gap(deg, z):
        # close at the edge, a little fuller on the crown, and a gentle lift
        # over the front of the top
        top = smooth(z, h1 - 12 * u, h1 - 1 * u)
        front = 1.0 - smooth(deg, 30.0, 75.0)
        return (TAHA_HAIR['gap_edge']
                + (TAHA_HAIR['gap_top'] - TAHA_HAIR['gap_edge']) * top
                + TAHA_HAIR['lift'] * front * top) * u

    def ring_point(th, deg, z, g, z_cap):
        ax, ay, inset = section(z, g, z_cap)
        # the head's corners tighten over its top bevel: a squarer corner
        # here keeps the shell outside them, so no skin pokes through
        rr = min(max(r_corner - inset, 1.0 * u) + g, 0.95 * min(ax, ay))
        return rrect_azimuth(th, ax, ay, rr)

    # the hair cap, closed over the crown
    n = 24
    fr = (0.0, 0.10, 0.22, 0.36, 0.50, 0.63, 0.74, 0.83, 0.90, 0.95, 0.985)
    verts, faces = [], []
    nr = len(fr)
    for j in range(n):
        th = 2 * math.pi * j / n
        deg = abs((math.degrees(th) - 90 + 180) % 360 - 180)
        z0 = table(cap_edge, deg)
        for f in fr:
            z = z0 + (z_top - z0) * f
            cx, cy = ring_point(th, deg, z, gap(deg, z), z_top)
            verts.append((cx, cy, z))
    verts.append((0.0, 0.0, z_top))
    pole = len(verts) - 1
    for j in range(n):
        j1 = (j + 1) % n
        for i in range(nr - 1):
            faces.append((j * nr + i, j1 * nr + i, j1 * nr + i + 1, j * nr + i + 1))
        faces.append((j * nr + nr - 1, j1 * nr + nr - 1, pole))
    p.mesh(key + 'hcap', verts, faces, c, M=M)

    # the fade: an open band round the sides and the back, tucked under the
    # cap's edge, from the temple on one side to the other
    # in two tones: the darker upper half, close to the hair colour, then
    # the lighter lower half that blends into the skin at the nape
    d0 = TAHA_HAIR['fade_from']
    na = 20
    split = TAHA_HAIR['fade_split']
    for band, (r0, r1, grp, g) in enumerate(((0.0, split, 't-fade', 0.18),
                                             (split, 1.0, 't-fade-d', 0.24))):
        rows = (r0, (r0 + r1) / 2, r1)
        verts, faces = [], []
        for k in range(na + 1):
            deg_s = d0 + (360.0 - 2 * d0) * k / na
            th = math.radians(90.0 + deg_s)
            deg = abs((deg_s + 180) % 360 - 180)
            zb = table(fade_edge, deg)
            zt = table(cap_edge, deg) + 1.6 * u
            for r in rows:
                z = zb + (zt - zb) * r
                cx, cy = ring_point(th, deg, z, g * u, z_top)
                verts.append((cx, cy, z))
        m = len(rows)
        for k in range(na):
            for r in range(m - 1):
                faces.append((k * m + r, (k + 1) * m + r, (k + 1) * m + r + 1,
                              k * m + r + 1))
        p.mesh(key + 'hfade%d' % band, verts, faces, grp, M=M)

    # a little texture on the top, towards the front: low soft lumps that
    # lie on the cap, brushed slightly up and back
    for i, (fx, fy, dz, r, scx, scy, scz, rot) in enumerate(TAHA_HAIR['lumps']):
        p.lump(key + 'crown%d' % i, (hw * fx, hd * fy, h1 + dz * u),
               r * u, c, M=M, scale=(scx, scy, scz), rot=math.radians(rot))


TAHA_HAIR = dict(
    top=1.6, gap_edge=0.35, gap_top=0.85, lift=0.55, fade_split=0.45,
    cap_edge=[(0, 0.860), (35, 0.860), (46, 0.845), (54, 0.760),
              (64, 0.700), (90, 0.680), (135, 0.660), (180, 0.640)],
    fade_from=56.0,
    fade_edge=[(56, 0.740), (64, 0.560), (70, 0.530), (84, 0.520),
               (100, 0.440), (125, 0.300), (150, 0.210), (180, 0.180)],
    lumps=[(-0.18, 0.30, 0.10, 3.0, 1.30, 0.90, 0.32, 12),
           (0.14, 0.32, 0.15, 3.0, 1.30, 0.90, 0.32, -8),
           (-0.02, 0.14, 0.45, 3.2, 1.30, 1.00, 0.30, 4)])


def hair_desensi(key, M, p, c, geo):
    # bald crown; no hair band, so no dark bar ever crosses the head. The
    # beard's sideburns give the only short dark hair at the temples.
    hw, hd, h0, hh, shh = geo['hw'], geo['hd'], geo['h0'], geo['hh'], geo['shh']
    # pale stamps on the bald crown, like the mockup's De Sensi
    p.box(key + 'shine', (-hw * 0.30, -hd * 0.16, geo['h1'] - 1.2),
          (hw * 0.02, hd * 0.02, geo['h1'] - 0.2), 'skin-shine', M=M, rv=1.0, seg=1)


SAVERIO_DOME_TOP = 3.4


def saverio_dome_z(geo, x, y, top=SAVERIO_DOME_TOP, taper=2.6):
    """Height of Saverio's smooth hair cap over the head point (x, y).

    Mirrors the rounded section `hair_dome` sweeps (same margins and crown
    taper), so strands laid at this height rest on the cap instead of
    floating or sinking into it.
    """
    hw, hd, h0, hh, h1, u = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                             geo['h1'], geo['shh'])
    r_head, r_corner = 8.5 * u, 11.9 * u
    z_top = h1 + top * u

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > h1 - r_head:
            q = min(1.0, (z - (h1 - r_head)) / r_head)
            inset = r_head * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        k = 1.0
        if z > h1:
            q = (z - h1) / (z_top - h1)
            k = (1.0 - q ** taper) ** (1.0 / taper)
        t = min(1.0, max(0.0, (z - (h1 - 16 * u)) / (16 * u)))
        mm = (1.0 + 2.2 * t * t * (3.0 - 2.0 * t)) * u
        return (ax + mm) * k, (ay + mm) * k

    def inside(z):
        ax, ay = section(z)
        if abs(x) > ax or abs(y) > ay:
            return False
        rr = min(r_corner, 0.95 * min(ax, ay))
        dx = max(0.0, abs(x) - (ax - rr))
        dy = max(0.0, abs(y) - (ay - rr))
        return math.hypot(dx, dy) <= rr

    lo, hi = h0 + 0.55 * hh, z_top
    if not inside(lo):
        return lo
    for _ in range(40):
        mid = (lo + hi) * 0.5
        if inside(mid):
            lo = mid
        else:
            hi = mid
    return lo


def saverio_strand(p, key, M, geo, c, pts, width, thick, lift=0.35):
    """A flat combed strand lying on the cap along the head points `pts`.

    Each (x, y) is dropped onto the cap; the ribbon is `width` wide across
    the stroke and `thick` deep along the outward normal, so from above it
    reads as one darker swept-back line.
    """
    h1, u = geo['h1'], geo['shh']
    centre = Vector((0.0, 0.0, h1 - 12.0 * u))
    path = []
    for x, y in pts:
        z = saverio_dome_z(geo, x, y)
        point = Vector((x, y, z))
        normal = (point - centre).normalized()
        path.append((point + normal * lift, normal))
    rings = []
    for i, (point, normal) in enumerate(path):
        nxt = path[min(i + 1, len(path) - 1)][0]
        prev = path[max(i - 1, 0)][0]
        tangent = (nxt - prev).normalized()
        side = tangent.cross(normal).normalized()
        up = side.cross(tangent).normalized()
        rings.append([tuple(point + side * (sa * width / 2) + up * (sb * thick / 2))
                      for sa, sb in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
    p.tube(key, rings, c, M=M, closed=False, caps=True)


def hair_saverio(key, M, p, c, geo):
    # Dark brown hair combed straight back off the face and tied in a bun at
    # the upper back. A rounded cap follows the hairline (high over the
    # forehead, low at the nape) with a little lift over the crown; darker
    # combed strands run from the hairline over the crown and converge on the
    # bun, so from above the cap reads as swept-back hair, not a helmet. Two
    # soft side sweeps go back over the temples, a few thin wisps hang in
    # front of the ears, and a big round bun sits high at the back so it
    # breaks the silhouette from every room camera. No fringe, so the
    # forehead and both eyes stay open.
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh
    dark = c + '-d'
    hair_dome(p, key, M, c, geo, top=SAVERIO_DOME_TOP,
              rings=(0.0, 0.26, 0.50, 0.72, 0.88, 0.97), sides=16,
              edge=[(0, 0.835), (22.5, 0.820), (45, 0.775), (67.5, 0.690),
                    (90, 0.640), (112.5, 0.470), (135, 0.320),
                    (157.5, 0.180), (180, 0.170)])
    # Soft volume: a raised front where the hair lifts off the forehead and
    # two side sweeps over the temples, all long front-to-back ellipsoids.
    for i, (fx, fy, fz, r, sx, sy, sz, rot) in enumerate([
            (0.00, 0.34, 0.965, 4.4, 1.30, 0.95, 0.42, 0),
            (-0.40, 0.04, 0.850, 3.6, 0.62, 1.55, 0.62, 8),
            (0.40, 0.04, 0.850, 3.6, 0.62, 1.55, 0.62, -8)]):
        p.lump(key + 'wave%d' % i, (hw * fx, hd * fy, h0 + hh * fz),
               r * u, c, M=M, scale=(sx, sy, sz), rot=math.radians(rot))
    # Combed strands: from just behind the hairline over the crown down to
    # the bun, fanning in towards the middle at the back.
    y_back = -hd / 2 - 0.4 * u
    for i, xf in enumerate((-0.34, -0.17, 0.0, 0.17, 0.34)):
        x0, x1 = hw * xf, hw * xf * 0.30
        pts = []
        for k in range(6):
            t = k / 5.0
            s = t * t * (3.0 - 2.0 * t)
            pts.append((x0 + (x1 - x0) * s, hd * 0.34 + (y_back - hd * 0.34) * t))
        saverio_strand(p, key + 'strand%d' % i, M, geo, dark, pts,
                       width=1.35 * u, thick=0.45 * u, lift=0.15)
    # Loose wavy strands at the temples: a slim wisp each side, just in front
    # of the ears and outside the face panel, above the eye line.
    for sx in (-1, 1):
        p.lump(key + 'wisp%d' % sx, (sx * hw * 0.490, hd * 0.30,
                                     h0 + hh * 0.660),
               2.6 * u, c, M=M, scale=(0.50, 0.60, 1.05),
               rot=math.radians(10 * sx))
    # The bun: a big round knot high at the back, proud of the cap, on a short
    # gathered root, with a thin dark tie ring between root and knot.
    # The knot takes the warm dark brown of a non-hair group: the pixel pass
    # draws no outline between two hair parts, so a hair-material bun melts
    # into the back of the head from the room cameras. Outlined, it reads.
    # At room size the bun is Saverio's signature, so it sits high on the
    # back of the crown, where it sticks out of the head outline from all four
    # room cameras instead of hiding behind the skull.
    bz = h0 + hh * 0.965
    by = -hd / 2 - 4.6 * u
    p.lump(key + 'bunroot', (0.0, -hd / 2 - 1.2 * u, bz - 1.4 * u), 4.4 * u,
           dark, M=M, scale=(1.0, 0.85, 0.90))
    p.lump(key + 'bun', (0.0, by, bz), 7.4 * u, 'b-vla', M=M,
           scale=(1.0, 0.84, 0.94))
    for k in range(8):
        th = 2.0 * math.pi * k / 8.0
        Mring = (M @ Matrix.Translation((4.0 * u * math.cos(th),
                                        -hd / 2 - 2.5 * u,
                                        bz + 3.7 * u * math.sin(th)))
                 @ Matrix.Rotation(-th, 4, 'Y'))
        p.box(key + 'buntie%d' % k, (-0.30 * u, -0.35 * u, -0.80 * u),
              (0.30 * u, 0.35 * u, 0.80 * u), 'boot', M=Mring)


def beard_saverio(key, M, p, geo, c, cham):
    """Saverio's short trimmed dark beard and moustache.

    One thin rounded shell hugs the jaw from sideburn to sideburn. It follows
    the head's rounded bottom bevel, so from the front the beard outline is
    the jaw and chin, never a rectangle. The top edge sits under the mouth in
    front, climbs gently over the cheeks and rises in front of the ears as a
    narrow sideburn up to the hairline; the bottom edge wraps just under the
    chin and climbs along the jaw. It is fuller on the chin and thin on the
    cheeks. A small chin volume, a slim moustache and two connectors at the
    mouth corners finish it; the mouth stays open.
    """
    hw, hd, h0, hh, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                           geo['shh'])
    u = shh

    def smooth(t, a0, a1):
        q = min(1.0, max(0.0, (t - a0) / (a1 - a0)))
        return q * q * (3.0 - 2.0 * q)

    def edge_z(a):
        t = abs(a)
        # top: under the mouth in front, a gentle climb over the cheeks, then
        # a steeper rise in front of the ear into the sideburn
        top = (0.245 + 0.085 * smooth(t, 13.0, 36.0)
               + 0.090 * smooth(t, 36.0, 56.0)
               + 0.250 * smooth(t, 56.0, 70.0))
        # bottom: just under the chin, rising along the jaw to the ear
        bottom = (0.012
                  + 0.060 * smooth(t, 30.0, 56.0)
                  + 0.300 * smooth(t, 56.0, 70.0))
        return h0 + hh * bottom, h0 + hh * top

    def thickness(a, row):
        # fuller on the chin, thin over the cheeks and the sideburns, and
        # tucked into the head at both ends
        t = abs(a)
        w = 1.05 - 0.45 * smooth(t, 10.0, 42.0) - 0.20 * smooth(t, 50.0, 66.0)
        w *= 1.0 - 1.4 * smooth(t, 68.0, 74.0)
        # rounded top and bottom lips: the shell never ends as a slab
        return w * (0.45, 0.95, 1.0, 0.90, 0.40)[row]

    jaw_shell(key, M, p, geo, c, cham, edge_z, thickness)

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, c, M=M,
               scale=(sx, sy, sz), rot=math.radians(rot))

    # a small rounded chin, inside the head width
    front_lump(key + 'chin', 0.0, h0 + hh * 0.110, 3.6, 1.15, 0.50, 0.62,
               out=1.25)
    # moustache: two slim lobes over the upper lip, and a connector at each
    # mouth corner joining it to the chin beard
    for sx in (-1, 1):
        front_lump(key + 'stache%d' % sx, sx * hw * 0.115, h0 + hh * 0.368,
                   2.8, 1.05, 0.34, 0.15, out=0.95, rot=-6 * sx)
        front_lump(key + 'stacorner%d' % sx, sx * hw * 0.150,
                   h0 + hh * 0.300, 2.2, 0.55, 0.36, 0.95, out=0.85)




def beard_taha(key, M, p, geo, c, cham):
    """Taha's short boxed beard and moustache, from his photo.

    The jaw shell is thin and close: it runs under the lower lip and round
    the chin, climbs to a cheek line about halfway between the mouth corner
    and the eye, and rises in front of the ear as a low sideburn that meets
    the faded sides of the hair. The cheeks above that line stay skin, and a
    slim moustache joins the beard at the mouth corners; the mouth stays open.
    """
    hw, hd, h0, hh, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                           geo['shh'])
    u = shh

    def smooth(t, a0, a1):
        q = min(1.0, max(0.0, (t - a0) / (a1 - a0)))
        return q * q * (3.0 - 2.0 * q)

    def edge_z(a):
        t = abs(a)
        # top: just under the lower lip, up to the mouth corners, a level
        # cheek line, then the sideburn in front of the ear
        top = (TAHA_BEARD['front'] + TAHA_BEARD['corner'] * smooth(t, 10.0, 24.0)
               + TAHA_BEARD['cheek'] * smooth(t, 30.0, 52.0)
               + TAHA_BEARD['burn'] * smooth(t, 58.0, 70.0))
        # bottom: under the chin, rising along the jaw to the ear
        bottom = (0.020
                  + 0.060 * smooth(t, 30.0, 56.0)
                  + 0.300 * smooth(t, 56.0, 70.0))
        return h0 + hh * bottom, h0 + hh * top

    def thickness(a, row):
        # short all over: a little fuller on the chin, close on the cheeks
        t = abs(a)
        w = (TAHA_BEARD['chin_w'] - (TAHA_BEARD['chin_w'] - TAHA_BEARD['cheek_w'])
             * smooth(t, 10.0, 42.0))
        w *= 1.0 - 1.4 * smooth(t, 68.0, 74.0)
        return w * (0.45, 0.95, 1.0, 0.90, 0.40)[row]

    jaw_shell(key, M, p, geo, c, cham, edge_z, thickness)

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, c, M=M,
               scale=(sx, sy, sz), rot=math.radians(rot))

    # a low, square chin: just enough volume to box the beard
    front_lump(key + 'chin', 0.0, h0 + hh * 0.120, 3.4, 1.20, 0.45, 0.50,
               out=0.80)
    # moustache over the upper lip, joined to the beard at the mouth corners
    for sx in (-1, 1):
        front_lump(key + 'stache%d' % sx, sx * hw * 0.105, h0 + hh * TAHA_BEARD['stache_z'],
                   2.8, 1.15, 0.32, 0.30, out=0.75, rot=-6 * sx)
        front_lump(key + 'stacorner%d' % sx, sx * hw * 0.150,
                   h0 + hh * 0.300, 2.0, 0.55, 0.34, 0.95, out=0.60)


TAHA_BEARD = dict(front=0.235, corner=0.085, cheek=0.020, burn=0.180,
                  chin_w=0.75, cheek_w=0.45, stache_z=0.362)


def beard_andrea(key, M, p, geo, c, cham):
    """Andrea's short full beard under a heavy moustache.

    One thin continuous shell follows the head's lower section from ear to
    ear with an even, close thickness, so the beard reads short. Its top edge
    runs just under the painted mouth, rises past the mouth corners and
    climbs over the cheeks to the sideburns; its bottom edge sits just under
    the chin and rises along the jaw. The moustache is the heavy part: two
    thick lobes over the upper lip and the mouth corners, drooping into the
    shell, so it still reads as a dark bar at room size.
    """
    hw, hd, h0, hh, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                           geo['shh'])
    u = shh

    def section(z):
        ax, ay = hw / 2, hd / 2
        if z > geo['h1'] - 8.5 * u:
            q = min(1.0, (z - (geo['h1'] - 8.5 * u)) / (8.5 * u))
            inset = 8.5 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        # a softer version of the head's bottom rounding: the beard follows
        # the jaw and curls back under the chin, never a flat shelf
        if z < h0 + 8.0 * u:
            q = min(1.0, (h0 + 8.0 * u - z) / (8.0 * u))
            inset = 0.55 * 8.0 * u * (1.0 - math.sqrt(max(0.0, 1.0 - q * q)))
            ax -= inset
            ay -= inset
        return ax, ay

    def smooth(q):
        q = min(1.0, max(0.0, q))
        return q * q * (3.0 - 2.0 * q)

    def edge_z(a):
        t = abs(a)
        # just under the mouth in front; from the mouth corners it climbs
        # smoothly over the cheeks towards the cheekbones and the hair
        # (owner 2026-12-10: short and thin, low on the cheeks; the moustache
        # stays the heavy part)
        top = 0.252 + 0.025 * (smooth((t - 12.0) / 52.0) ** 0.62)
        # in front of the ears it climbs on as a short sideburn that meets
        # the hair, so beard and hair frame the face as one ring
        top += 0.050 * smooth((t - 48.0) / 20.0)
        # just under the chin, rising along the jaw towards the ears
        bottom = -0.030 + 0.110 * smooth((t - 30.0) / 48.0)
        return h0 + hh * bottom, h0 + hh * top

    def thickness(a, row):
        t = abs(a)
        # even all round, a little thinner on the sideburns; the shell ends
        # in front of the ears with a closed cap
        w = 1.0 - 0.40 * smooth((t - 44.0) / 20.0)
        # short and even: rounded top lip and a bottom lip that curls back
        # under the chin
        return 0.30 * w * (0.35, 0.90, 1.0, 0.95, 0.60)[row]

    def point(a, t, off):
        zb, zt = edge_z(a)
        z = zb + (zt - zb) * t
        ax, ay = section(z)
        # the head's own corner radius: a rounder section would sink the thin
        # shell into the head's chamfered corners and let skin streak through
        rr = min(cham, 0.95 * min(ax, ay))
        th = math.radians(90.0 + a)
        cx, cy = rrect_azimuth(th, ax, ay, rr)
        co, si = math.cos(th), math.sin(th)
        x = cx + off * u * co
        # at most a short beard's depth wider than the head; a flat clamp
        # onto the head's side would z-fight with the skin
        lim = ax + 0.60 * u
        if abs(x) > lim:
            x = lim if x > 0 else -lim
        return (x, cy + off * u * si, z)

    # from ear to ear, ending just in front of the ears
    # A solid, short, thin shell in a softened tone (b-and-s, about 60% hair
    # colour) with a slightly darker jawline edge (b-and-j). Its upper edge is
    # irregular by one art pixel on the cheeks, never a pattern.
    n = 20
    azs = [-68.0 + 136.0 * i / n for i in range(n + 1)]
    rows = (0.0, 0.25, 0.5, 0.75, 1.0)
    nr = len(rows)
    verts = []
    for layer in (0, 1):
        for a in azs:
            for r in range(nr):
                off = thickness(a, r) if layer == 0 else -0.35
                verts.append(point(a, rows[r], off))

    def ix(layer, i, r):
        return layer * (n + 1) * nr + i * nr + r

    faces_s, faces_j = [], []
    for i in range(n):
        mid_angle = 0.5 * (azs[i] + azs[i + 1])
        for r in range(nr - 1):
            # the topmost row skips a few cheek cells: a ragged 1-pixel edge
            if r == nr - 2 and abs(mid_angle) > 24.0 and i % 4 == 1:
                continue
            target = faces_j if r == 0 else faces_s
            target.append((ix(0, i, r), ix(0, i + 1, r),
                           ix(0, i + 1, r + 1), ix(0, i, r + 1)))
            target.append((ix(1, i + 1, r), ix(1, i, r),
                           ix(1, i, r + 1), ix(1, i + 1, r + 1)))
        top = nr - 1
        faces_s.append((ix(0, i, top), ix(1, i, top), ix(1, i + 1, top),
                        ix(0, i + 1, top)))
        faces_j.append((ix(0, i, 0), ix(0, i + 1, 0), ix(1, i + 1, 0),
                        ix(1, i, 0)))
    for i, flip in ((0, False), (n, True)):
        for r in range(nr - 1):
            quad = (ix(0, i, r), ix(1, i, r),
                    ix(1, i, r + 1), ix(0, i, r + 1))
            (faces_j if r == 0 else faces_s).append(quad[::-1] if flip else quad)

    def sub_mesh(name, fs, group):
        used = sorted({v for f in fs for v in f})
        index = {old: new for new, old in enumerate(used)}
        p.mesh(name, [verts[v] for v in used],
               [tuple(index[v] for v in f) for f in fs], group, M=M)

    sub_mesh(key + 'beard', faces_s, 'b-and-s')
    sub_mesh(key + 'beardj', faces_j, 'b-and-j')

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0, g=c):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, g, M=M,
               scale=(sx, sy, sz), rot=math.radians(rot))

    # heavy moustache: two thick lobes over the upper lip that meet under
    # the nose, drooping at the mouth corners into the shell. The lobes take
    # the plain hair colour (not the darker variant), and the corners take
    # the beard's tone, so the moustache stays thick but blends into the beard
    # instead of reading as a dark bar.
    for sx in (-1, 1):
        front_lump(key + 'stache%d' % sx, sx * hw * 0.135, h0 + hh * 0.352,
                   3.9, 1.22, 0.48, 0.52, out=2.0, rot=-8 * sx, g=c)
        front_lump(key + 'stacorner%d' % sx, sx * hw * 0.235,
                   h0 + hh * 0.300, 3.0, 0.70, 0.46, 0.70, out=1.6, g='b-and-s')


# torsos ---------------------------------------------------------------------
def T_plain(group, collar=None):
    def fn(key, M, lo, hi, p, geo):
        rbx(p, key + 'torso', M, lo, hi, group, r=3, rt=3)
        if collar:
            p.box(key + 'coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5),
                  (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5), collar, M=M)
    return fn


def torso_lorenzo(key, M, lo, hi, p, geo):
    tex = 'detail-' + key
    # Plain heather-grey crew-neck tee, painted into the atlas. The short
    # sleeves and the bare tattooed arms are built in the arm parts.
    p.box(key + 't', lo, hi, tex, M=M, rv=3, rt=3, seg=1)
    p.uv_box(tex, dict(front='torso-front', back='torso-back', side='side',
                       top='shoulder', bottom='side'))
    # crew-neck rib: a low grey band around the neck, the skin above it
    p.box(key + 'coll', (lo[0] + 6, lo[1] + 3, hi[2] - 2.2),
          (hi[0] - 6, hi[1] + 0.5, hi[2] + 1.6), 'l-tee', M=M, rv=2, seg=1)


def torso_matteo(key, M, lo, hi, p, geo):
    tw, td = hi[0] - lo[0], hi[1] - lo[1]
    th = hi[2] - lo[2]
    tex = 'detail-' + key
    # 90s track jacket: the whole white/grey-teal body, the chevron and the
    # raglan print are one flush box painted with the person atlas. Nothing
    # sticks out of the chest or the shoulders any more.
    p.box(key + 't', lo, hi, tex, M=M, rv=3, rt=3, seg=1)
    p.uv_box(tex, dict(front='torso-front', back='torso-back', side='side',
                       top='shoulder', bottom='side'))
    # grey zip and pull
    p.box(key + 'zip', (-0.6, hi[1], lo[2] + 1.2),
          (0.6, hi[1] + 0.75, hi[2] - 2.2), 'm-zip', M=M)
    p.box(key + 'zipp', (-1.0, hi[1] + 0.75, hi[2] - 8.0),
          (1.0, hi[1] + 1.0, hi[2] - 6.4), 'm-zip', M=M)
    # stand-up collar with a darker top edge
    p.box(key + 'coll', (lo[0] + 6, lo[1] + 2, hi[2] - 1),
          (hi[0] - 6, hi[1] + 0.6, hi[2] + 3.5), 'm-teal', M=M, rv=1.5, seg=1)
    p.box(key + 'colltop', (lo[0] + 6.5, hi[1] + 0.6, hi[2] + 2.8),
          (hi[0] - 6.5, hi[1] + 0.9, hi[2] + 3.5), 'm-teal-dd', M=M)
    # ribbed waist band
    p.box(key + 'band', (lo[0] - 0.3, lo[1] - 0.3, lo[2]),
          (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3.5), 'm-teal', M=M, rv=3, seg=1)
    for k in range(2):
        x = lo[0] + 6.0 + k * (tw - 12.0)
        p.box(key + 'hemf%d' % k, (x - 0.28, hi[1] + 0.3, lo[2] + 0.4),
              (x + 0.28, hi[1] + 0.58, lo[2] + 3.2), 'm-teal-dd', M=M)
        p.box(key + 'hemb%d' % k, (x - 0.28, lo[1] - 0.58, lo[2] + 0.4),
              (x + 0.28, lo[1] - 0.3, lo[2] + 3.2), 'm-teal-dd', M=M)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (tw / 2 + 0.3), sx * (tw / 2 + 0.58)))
        p.box(key + 'hems%d' % sx, (x0, -0.28, lo[2] + 0.4),
              (x1, 0.28, lo[2] + 3.2), 'm-teal-dd', M=M)


def torso_chiara(key, M, lo, hi, p, geo):
    # Narrow shoulders over a gentle waist and hip. The white tee hangs all
    # the way down to the hip; only a short trouser waistband shows below its
    # hem, so it never reads as a crop top over a tall dark block. The hip and
    # waist steps are one or two art pixels, and a modest bust is two soft
    # volumes under the tee, not a hard shelf.
    sw = geo['s'] ** 0.5
    tw = hi[0] - lo[0]
    td = hi[1] - lo[1]
    th = hi[2] - lo[2]
    hip_w = tw * 1.26
    waist_w = tw * 0.92
    band_top = lo[2] + 2.5 * sw
    waist_top = lo[2] + th * 0.60
    chest_bottom = waist_top + 4.5 * sw
    # Trousers: just the waistband at the hip, mostly under the tee's hem.
    p.box(key + 'hips', (-hip_w / 2, lo[1], lo[2]), (hip_w / 2, hi[1], band_top + 1.6),
          'c-pants', M=M, rv=2.5, rb=1.5, seg=1)
    p.box(key + 'belt', (-hip_w / 2 - 0.3, lo[1] - 0.3, band_top - 0.2),
          (hip_w / 2 + 0.3, hi[1] + 0.3, band_top + 0.9), 'c-cargo', M=M,
          rv=1.2, seg=1)
    # The tee: hem over the hip, a gentle pinch at the waist, chest above.
    p.box(key + 'teehip', (-hip_w / 2, lo[1] - 0.2, lo[2] + 1.8),
          (hip_w / 2, hi[1] + 0.2, waist_top + 0.5), 'c-tee', M=M,
          rv=3.0, rb=2.0, seg=1)
    p.box(key + 'waist', (-waist_w / 2, lo[1], waist_top - 0.8),
          (waist_w / 2, hi[1], chest_bottom + 0.6), 'c-tee', M=M,
          rv=2.5, seg=1)
    p.box(key + 't', (-tw / 2, lo[1], chest_bottom - 1.2), (tw / 2, hi[1], hi[2]),
          'c-tee', M=M, rv=3.0, rt=3.0, seg=1)
    for sx in (-1, 1):
        cx = sx * 3.6 * sw
        p.box(key + 'bust%d' % sx,
              (cx - 3.2 * sw, hi[1] - 0.6, hi[2] - 13.5 * sw),
              (cx + 3.2 * sw, hi[1] + 1.8 * sw, hi[2] - 6.0 * sw),
              'c-tee', M=M, rv=2.2, rt=2.2, rb=2.2, seg=1)
    # Crew-neck rib: a low white band round the neck, the skin neck above it.
    p.box(key + 'coll', (-tw / 2 + 6, lo[1] + 3, hi[2] - 2.2),
          (tw / 2 - 6, hi[1] + 0.5, hi[2] + 1.4), 'c-rib', M=M, rv=2, seg=1)
    # A soft scoop neckline: a small skin panel low on the chest with a rib
    # edge round it, and a darker cleft line down its middle. Habbo-level and
    # tasteful: a rounded dip a few units deep, nothing more.
    # (owner 2026-12-10: a touch more visible at room size, still subtle)
    # (owner 2026-12-10 round 2: the skin patch read as a flat square under
    # the neck. It is now a small, narrow dip sitting INSIDE a rib frame, so
    # the tee's fabric surrounds it on all sides; only a subtle hint of skin.)
    nz0, nz1 = hi[2] - 3.6 * sw, hi[2] + 0.6
    ny = hi[1] + 1.0 * sw
    # (plain boxes: no rounding, the triangle budget is tight)
    # rib frame: a wider, slightly proud panel the dip is cut into
    p.box(key + 'neckhem', (-3.0 * sw, hi[1] - 0.1, nz0 - 1.2 * sw),
          (3.0 * sw, ny + 0.1, nz1), 'c-rib', M=M)
    p.box(key + 'scoop', (-1.25 * sw, hi[1] - 0.2, nz0), (1.25 * sw, ny + 0.2, nz1),
          'skin', M=M)
    p.box(key + 'cleft', (-0.3 * sw, ny + 0.15, nz0 + 0.3 * sw),
          (0.3 * sw, ny + 0.35, nz0 + 2.0 * sw), 'skin-cleft', M=M)
    # the small gold necklace pendant sits in the dip
    p.box(key + 'pendant', (-0.6, ny + 0.4, nz0 - 0.2),
          (0.6, ny + 0.8, nz0 + 1.0), 'star', M=M)


def torso_francesco(key, M, lo, hi, p, geo):
    n = 8
    hz = (hi[2] - lo[2]) / n
    for k in range(n):
        group = 'z-navy' if k % 2 else 'z-white'
        p.box(key + 't%d' % k, (lo[0], lo[1], lo[2] + k * hz), (hi[0], hi[1], lo[2] + (k + 1) * hz),
              group, M=M, rv=3, seg=1, rt=3 if k == n - 1 else 0)
    p.box(key + 'coll', (lo[0] + 6, hi[1] - 3, hi[2] - 3), (hi[0] - 6, hi[1] + 0.6, hi[2] + 1.5),
          'z-navy', M=M)
    p.box(key + 'placket', (-1.2, hi[1], lo[2] + 2), (1.2, hi[1] + 0.5, hi[2] - 2), 'z-white', M=M)
    p.box(key + 'belt', (lo[0] - 0.2, lo[1] - 0.2, lo[2]), (hi[0] + 0.2, hi[1] + 0.2, lo[2] + 3),
          'boot', M=M, rv=3, seg=1)


def torso_vladimiro(key, M, lo, hi, p, geo):
    rbx(p, key + 't', M, lo, hi, 'v-black', r=3, rt=3)
    p.box(key + 'rib', (lo[0] - 0.3, lo[1] - 0.3, lo[2]), (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3),
          'v-black', M=M, rv=3, seg=1)
    p.box(key + 'coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5), (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5),
          'v-black', M=M)
    zc = lo[2] + (hi[2] - lo[2]) * 0.66
    p.box(key + 'logo', (hi[0] * 0.25, hi[1], zc - 2.5), (hi[0] * 0.25 + 4.5, hi[1] + 0.5, zc + 2.5),
          'c-tee', M=M)


def torso_elia(key, M, lo, hi, p, geo):
    tex = 'detail-' + key
    # Open black jacket over a dark red and black plaid flannel shirt. The
    # shirt body is one textured box; the atlas carries the check at the
    # plaid scale, so the front between the jacket panels reads as flannel.
    # The collar wings stay a solid burgundy band at the neck.
    rbx(p, key + 'shirt', M, (lo[0] + 3, lo[1] + 2, lo[2]), (hi[0] - 3, hi[1] - 0.2, hi[2]),
        tex, r=2, rt=2)
    p.uv_box(tex, dict(front='torso-front', back='torso-back', side='side',
                       top='shoulder', bottom='side'))
    for sx in (-1, 1):
        a, b = (lo[0], -5.0) if sx < 0 else (5.0, hi[0])
        rbx(p, key + 'bl%d' % sx, M, (a, lo[1], lo[2] - 2), (b, hi[1] + 0.6, hi[2]),
            'e-blazer', r=2.5, rt=2.5)
        p.box(key + 'lap%d' % sx, (sx * 5.0 - 2, hi[1] + 0.5, hi[2] - 13),
              (sx * 5.0 + 2, hi[1] + 1.2, hi[2]), 'e-blazer', M=M)
        p.box(key + 'shc%d' % sx, (sx * 3.4 - 1.8, hi[1] - 0.5, hi[2] - 3),
              (sx * 3.4 + 1.8, hi[1] + 0.9, hi[2] + 1.5), 'e-shirt', M=M)
    rbx(p, key + 'blb', M, (lo[0], lo[1], lo[2] - 2), (hi[0], hi[1] - 2, hi[2]),
        'e-blazer', r=2.5, rt=2.5)
    p.box(key + 'button', (5.6, hi[1] + 0.6, lo[2] + 7), (7.2, hi[1] + 1.1, lo[2] + 8.6),
          'plastic', M=M)


def torso_marco(key, M, lo, hi, p, geo):
    tex = 'detail-' + key
    # Light grey crew-neck tee, one flush textured box: the atlas carries the
    # heather, the neck rib and the dark chest print. The black long sleeves
    # and the small grey caps are built in the arm parts.
    rbx(p, key + 't', M, lo, hi, tex, r=3, rt=3, seg=1)
    p.uv_box(tex, dict(front='torso-front', back='torso-back', side='side',
                       top='shoulder', bottom='side'))
    p.box(key + 'coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5),
          (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5), 'k-rib', M=M, rv=2, seg=1)
    # Black fanny pack at the waist front, with a thin strap running all the
    # way round the waist. A small lime pull sits on the zip.
    p.box(key + 'strap', (lo[0] - 0.25, lo[1] - 0.25, lo[2] + 6.2),
          (hi[0] + 0.25, hi[1] + 0.25, lo[2] + 8.0), 'k-bag', M=M,
          rv=2.4, seg=1)
    p.box(key + 'bag', (lo[0] + 8.0, hi[1] + 0.1, lo[2] + 1.2),
          (hi[0] - 8.0, hi[1] + 4.4, lo[2] + 9.4), 'k-bag', M=M,
          rv=2.5, rt=2.2, rb=2.2, seg=1)
    p.box(key + 'zipline', (lo[0] + 8.7, hi[1] + 4.4, lo[2] + 5.6),
          (hi[0] - 8.7, hi[1] + 4.8, lo[2] + 6.5), 'k-bag-d', M=M)
    p.box(key + 'neon', (hi[0] - 16.0, hi[1] + 4.4, lo[2] + 5.4),
          (hi[0] - 14.0, hi[1] + 4.9, lo[2] + 7.2), 'neon', M=M, rv=0.4, seg=1)


def torso_andrea(key, M, lo, hi, p, geo):
    tw = hi[0] - lo[0]
    th = hi[2] - lo[2]
    tex = 'detail-' + key
    # Light sky-blue hoodie in one flush box; the hem, the kangaroo pocket and
    # the long sleeves keep the same colour, so the print, the hood roll and
    # the white cords are the only details.
    rbx(p, key + 't', M, lo, hi, 'a-hood', r=3.5, rt=3.5)
    p.box(key + 'rib', (lo[0] - 0.3, lo[1] - 0.3, lo[2]),
          (hi[0] + 0.3, hi[1] + 0.3, lo[2] + 3.2), 'a-hood', M=M,
          rv=3.5, seg=1)
    p.box(key + 'pocket', (lo[0] + 5, hi[1], lo[2] + 3.2),
          (hi[0] - 5, hi[1] + 0.8, lo[2] + 12), 'a-hood', M=M, rv=1, seg=1)
    # The small yellow script print across the chest, a painted decal.
    p.decal(key + 'print', -tw * 0.40, tw * 0.40,
            lo[2] + th * 0.55, lo[2] + th * 0.55 + 5.0, hi[1] + 0.28,
            tex, 'torso-front', M=M, sub=ANDREA_PRINT_SUB, flip_u=True)
    # The hood lies behind the neck: a rounded roll at the back and two soft
    # side rolls on the shoulders, with a darker inner fold at the top.
    p.box(key + 'hood', (lo[0] + 1, lo[1] - 3.4, hi[2] - 4.5),
          (hi[0] - 1, lo[1] + 7.0, hi[2] + 5.4), 'a-hood', M=M,
          rv=7, rt=4.5, rb=3, seg=1)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (tw / 2 - 7.0), sx * (tw / 2 + 1.0)))
        p.box(key + 'hoodside%d' % sx, (x0, lo[1] - 1.5, hi[2] - 3.6),
              (x1, lo[1] + 9.0, hi[2] + 3.0), 'a-hood', M=M,
              rv=3, rt=3, rb=2, seg=1)
    p.box(key + 'hoodin', (lo[0] + 4, lo[1] + 5.2, hi[2] + 2.4),
          (hi[0] - 4, lo[1] + 8.4, hi[2] + 5.2), 'a-hood-d', M=M,
          rv=2.2, seg=1)
    # Two white drawstrings down the chest, knotted where they leave the
    # hood, with a small darker aglet at each end.
    for sx in (-1, 1):
        p.box(key + 'cord%d' % sx, (sx * 3.2 - 0.45, hi[1] + 1.2, hi[2] - 12.5),
              (sx * 3.2 + 0.45, hi[1] + 2.1, hi[2] - 1.0), 'a-cord', M=M)
        p.box(key + 'knot%d' % sx, (sx * 3.2 - 0.8, hi[1] + 0.8, hi[2] - 2.4),
              (sx * 3.2 + 0.8, hi[1] + 2.5, hi[2] - 0.6), 'a-cord', M=M,
              rv=0.5, seg=1)
        p.box(key + 'tip%d' % sx, (sx * 3.2 - 0.55, hi[1] + 1.1, hi[2] - 13.4),
              (sx * 3.2 + 0.55, hi[1] + 2.2, hi[2] - 12.4), 'a-hood-d', M=M)


def torso_taha(key, M, lo, hi, p, geo):
    # Beige/khaki short-sleeve polo: one clean body, a low collar, a three
    # button placket and a ribbed hem band at the waist. The sleeves live on
    # the arm parts, like every other short-sleeved person.
    tw = hi[0] - lo[0]
    rbx(p, key + 't', M, lo, hi, 't-polo', r=3, rt=3)
    # collar: a low band round the neck with a slightly darker under-edge
    p.box(key + 'coll', (lo[0] + 6, lo[1], hi[2] - 2.4),
          (hi[0] - 6, hi[1] + 0.9, hi[2] + 2.2), 't-polo-d', M=M, rv=1.5, seg=1)
    p.box(key + 'collx', (lo[0] + 6.5, hi[1] + 0.9, hi[2] - 2.4),
          (hi[0] - 6.5, hi[1] + 1.25, hi[2] + 1.5), 't-polo', M=M)
    # placket down the chest, with three buttons close to the collar
    placket_top = hi[2] - 0.6
    placket_bot = hi[2] - 12.5
    p.box(key + 'placket', (-1.7, hi[1], placket_bot),
          (1.7, hi[1] + 0.55, placket_top), 't-polo-d', M=M)
    for k in range(3):
        z = placket_top - 3.0 - k * 2.8
        p.box(key + 'btn%d' % k, (-0.65, hi[1] + 0.55, z),
              (0.65, hi[1] + 0.95, z + 1.3), 'c-rib', M=M)
    # ribbed hem band at the waist: a darker band with fine vertical ribs
    p.box(key + 'band', (lo[0] - 0.25, lo[1] - 0.25, lo[2]),
          (hi[0] + 0.25, hi[1] + 0.25, lo[2] + 3.4), 't-polo-d', M=M,
          rv=3.0, seg=1)
    for k in range(3):
        x = -tw * 0.30 + k * tw * 0.30
        p.box(key + 'rib%d' % k, (x - 0.35, hi[1] - 0.1, lo[2] + 0.4),
              (x + 0.35, hi[1] + 0.35, lo[2] + 3.0), 't-polo', M=M)




def hair_pontarelli(key, M, p, c, geo):
    # Long, almost fully grey hair parted in the middle and pulled back off
    # the face into a low ponytail at the nape. A rounded cap follows the
    # skull (the same hairline as a short cut: ears free, low at the nape),
    # with soft volume over the temples. Darker and near-white strands are
    # combed from the hairline over the crown and converge on the tie, so the
    # grey reads as salt and pepper. The sides keep only small wisps by the
    # ears; the single thick tail at the nape is the long hair, slightly
    # exaggerated so it reads from the back and the side at room size.
    hw, hd, h0, hh, h1, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                               geo['h1'], geo['shh'])
    u = shh
    dark = c + '-d'
    white = 'h-pon-w'
    top, taper = 2.0, 2.0
    hair_dome(p, key, M, c, geo, top=top, taper=taper,
              rings=(0.0, 0.26, 0.50, 0.72, 0.88, 0.97), sides=16,
              edge=[(0, 0.82), (22.5, 0.80), (45, 0.74), (67.5, 0.66),
                    (90, 0.60), (112.5, 0.44), (135, 0.30),
                    (157.5, 0.20), (180, 0.14)])
    # soft volume where the hair sweeps back over the temples, and a low
    # swell at the crown where it is gathered
    for i, sx in enumerate((-1, 1)):
        p.lump(key + 'temple%d' % i, (sx * hw * 0.40, hd * 0.04, h0 + hh * 0.74),
               4.4 * u, c, M=M, scale=(0.62, 1.55, 0.85), rot=math.radians(-8 * sx))
    p.lump(key + 'crown', (0.0, -hd * 0.12, h0 + hh * 0.96), 5.6 * u, c, M=M,
           scale=(1.15, 1.30, 0.42))

    def strand(name, col, pts, width, thick=0.45 * u):
        h1_, u_ = geo['h1'], geo['shh']
        centre = Vector((0.0, 0.0, h1_ - 12.0 * u_))
        path = []
        for x, y in pts:
            point = Vector((x, y, saverio_dome_z(geo, x, y, top=top, taper=taper)))
            normal = (point - centre).normalized()
            path.append((point + normal * 0.15, normal))
        rings = []
        for i, (point, normal) in enumerate(path):
            nxt = path[min(i + 1, len(path) - 1)][0]
            prev = path[max(i - 1, 0)][0]
            tangent = (nxt - prev).normalized()
            side = tangent.cross(normal).normalized()
            up = side.cross(tangent).normalized()
            rings.append([tuple(point + side * (sa * width / 2) + up * (sb * thick / 2))
                          for sa, sb in ((1, 1), (-1, 1), (-1, -1), (1, -1))])
        p.tube(key + name, rings, col, M=M, closed=False, caps=True)

    y_back = -hd / 2 - 0.4 * u
    y_front = hd * 0.36
    # combed strands, pulled back from the hairline towards the tie: darker
    # grey and near-white ones alternate over the mid grey cap
    layout = [(-0.44, dark), (-0.34, white), (-0.24, dark), (-0.13, white),
              (0.13, dark), (0.24, white), (0.34, dark), (0.44, white)]
    for i, (xf, col) in enumerate(layout):
        x0, x1 = hw * xf, hw * xf * 0.22
        pts = []
        for k in range(7):
            t = k / 6.0
            s = t * t * (3.0 - 2.0 * t)
            pts.append((x0 + (x1 - x0) * s, y_front + (y_back - y_front) * t))
        strand('strand%d' % i, col, pts, width=1.25 * u)
    # the parting: a thin dark line, only over the front half of the crown
    strand('part', dark, [(0.0, y_front - k * hd * 0.10) for k in range(5)],
           width=0.6 * u, thick=0.35 * u)
    # small wisps by the ears and in front of them
    for sx in (-1, 1):
        hair_lock(p, key + 'wisp%d' % sx, M, c, sx * (hw / 2 + 1.3), -hd * 0.10,
                  h0 + hh * 0.58, h0 + hh * 0.20, 2.8, 1.4, 1.8, 1.0,
                  bend_x=-0.3 * sx, bend_y=1.0, wig=0.5, sides=4, bands=3)
        hair_lock(p, key + 'fwisp%d' % sx, M, white, sx * (hw / 2 - 0.4), hd * 0.22,
                  h0 + hh * 0.62, h0 + hh * 0.36, 1.8, 1.0, 1.2, 0.8,
                  bend_x=0.2 * sx, bend_y=0.6, wig=0.3, sides=4, bands=2)
    # the ponytail: gathered at the nape under the converging strands, a thick
    # dark tie, then one thick tail falling between the shoulder blades
    ty = -hd / 2 - 1.2 * u
    tz = h0 + hh * 0.30
    p.lump(key + 'ptroot', (0.0, ty - 0.8 * u, tz + 1.6 * u), 5.0 * u, c, M=M,
           scale=(1.05, 0.90, 1.0))
    p.box(key + 'ptie', (-3.0 * u, ty - 4.2 * u, tz - 1.8 * u),
          (3.0 * u, ty - 0.2 * u, tz + 0.2 * u), 'boot', M=M, rv=1.0 * u, seg=1)
    hair_lock(p, key + 'tail', M, dark, 0.0, ty - 2.8 * u, tz - 0.6 * u,
              h0 - hh * 0.72, 8.6 * u, 5.2 * u, 6.2 * u, 3.8 * u,
              bend_x=0.0, bend_y=-2.0 * u, wig=1.6 * u, sides=6, bands=6)
    hair_lock(p, key + 'tail2', M, white, 1.7 * u, ty - 5.4 * u, tz - 1.4 * u,
              h0 - hh * 0.60, 3.0 * u, 1.8 * u, 2.2 * u, 1.4 * u,
              bend_x=0.9 * u, bend_y=-1.2 * u, wig=1.0 * u, sides=4, bands=4)


def beard_pontarelli(key, M, p, geo, c, cham):
    """Pontarelli's full salt-and-pepper beard, medium length.

    Like Saverio's, one thin shell hugs the jaw from sideburn to sideburn, but
    it climbs higher over the cheeks and stands further proud, with no hanging
    tuft; a full moustache sits over the mouth, which
    stays open. Lighter grey than the hair, with darker flecks on the chin.
    """
    hw, hd, h0, hh, shh = (geo['hw'], geo['hd'], geo['h0'], geo['hh'],
                           geo['shh'])
    u = shh

    def smooth(t, a0, a1):
        q = min(1.0, max(0.0, (t - a0) / (a1 - a0)))
        return q * q * (3.0 - 2.0 * q)

    def edge_z(a):
        t = abs(a)
        top = (0.250 + 0.150 * smooth(t, 13.0, 36.0)
               + 0.110 * smooth(t, 36.0, 56.0)
               + 0.200 * smooth(t, 56.0, 70.0))
        bottom = (0.004 + 0.060 * smooth(t, 30.0, 56.0)
                  + 0.300 * smooth(t, 56.0, 70.0))
        return h0 + hh * bottom, h0 + hh * top

    def thickness(a, row):
        t = abs(a)
        w = 1.50 - 0.45 * smooth(t, 10.0, 42.0) - 0.25 * smooth(t, 50.0, 66.0)
        w *= 1.0 - 1.4 * smooth(t, 68.0, 74.0)
        return w * (0.45, 0.95, 1.0, 0.90, 0.40)[row]

    jaw_shell(key, M, p, geo, c, cham, edge_z, thickness)

    def front_lump(name, x, z, r, sx, sy, sz, out=1.0, rot=0.0, col=c):
        ry = r * u * sy
        p.lump(name, (x, hd / 2 + out * u - ry, z), r * u, col, M=M,
               scale=(sx, sy, sz), rot=math.radians(rot))

    dark = c + '-d'
    # chin volume only: no hanging tuft and no darker centre piece (it read as
    # a braid, owner feedback 2026-12-10)
    front_lump(key + 'chin', 0.0, h0 + hh * 0.090, 4.6, 1.20, 0.62, 0.75, out=1.7)
    mid = 'h-pon-bd'
    # full moustache: two heavy lobes and a connector at each mouth corner
    for sx in (-1, 1):
        front_lump(key + 'stache%d' % sx, sx * hw * 0.115, h0 + hh * 0.372,
                   3.2, 1.10, 0.42, 0.32, out=1.4, rot=-6 * sx, col=mid)
        front_lump(key + 'stacorner%d' % sx, sx * hw * 0.155,
                   h0 + hh * 0.300, 2.6, 0.60, 0.42, 1.0, out=1.1, col=mid)
        front_lump(key + 'fleck%d' % sx, sx * hw * 0.20, h0 + hh * 0.130,
                   2.0, 0.60, 0.40, 0.90, out=1.2, col=dark)


def torso_pontarelli(key, M, lo, hi, p, geo):
    # Green-grey crew-neck sweater with a ribbed neckline and hem, and a dark
    # lanyard: two straps from the neck meeting at a small white badge.
    tw = hi[0] - lo[0]
    rbx(p, key + 't', M, lo, hi, 'p-sweater', r=3, rt=3)
    p.box(key + 'coll', (lo[0] + 6, lo[1] + 2, hi[2] - 2.0),
          (hi[0] - 6, hi[1] + 0.8, hi[2] + 2.0), 'p-sweater-d', M=M, rv=1.5, seg=1)
    p.box(key + 'band', (lo[0] - 0.25, lo[1] - 0.25, lo[2]),
          (hi[0] + 0.25, hi[1] + 0.25, lo[2] + 3.2), 'p-sweater-d', M=M, rv=3.0, seg=1)
    th = hi[2] - lo[2]
    zb = lo[2] + th * 0.50
    for sx in (-1, 1):
        x0, z0 = sx * 4.4, hi[2] - 0.5
        x1, z1 = sx * 0.9, zb + 3.2
        L = math.hypot(x1 - x0, z1 - z0)
        ang = math.atan2(x1 - x0, z1 - z0)
        Mseg = (M @ Matrix.Translation(((x0 + x1) / 2, hi[1] + 0.25, (z0 + z1) / 2))
                @ Matrix.Rotation(ang, 4, 'Y'))
        p.box(key + 'strap%d' % sx, (-0.7, -0.35, -L / 2), (0.7, 0.35, L / 2),
              'p-lanyard', M=Mseg)
    p.box(key + 'clip', (-1.1, hi[1] + 0.1, zb + 2.6), (1.1, hi[1] + 0.9, zb + 4.4),
          'boot', M=M)
    p.box(key + 'badge', (-2.6, hi[1] + 0.1, zb - 4.2), (2.6, hi[1] + 1.0, zb + 2.8),
          'p-badge', M=M, rv=0.5, seg=1)


def torso_desensi(key, M, lo, hi, p, geo):
    tex = 'detail-' + key
    # Mustard and navy checked flannel, painted into the person atlas so the
    # front, back and sides all carry the same large check.
    p.box(key + 't', lo, hi, tex, M=M, rv=3, rt=3, seg=1)
    p.uv_box(tex, dict(front='torso-front', back='torso-back', side='side',
                       top='shoulder', bottom='side'))
    p.box(key + 'coll', (lo[0] + 5, hi[1] - 3, hi[2] - 4), (hi[0] - 5, hi[1] + 0.8, hi[2] + 1.5),
          'd-flan', M=M)
    for k in range(4):
        p.box(key + 'btn%d' % k, (-0.8, hi[1] + 0.3, lo[2] + 5 + k * 10),
              (0.8, hi[1] + 0.9, lo[2] + 6.6 + k * 10), 'mug-w', M=M)


def torso_saverio(key, M, lo, hi, p, geo):
    rbx(p, key + 't', M, lo, hi, 's-tee', r=3, rt=3)
    p.box(key + 'coll', (lo[0] + 7, lo[1] + 3, hi[2] - 1.5), (hi[0] - 7, hi[1] + 0.4, hi[2] + 1.5),
          's-tee', M=M)
    # Yellow banana print: a tapered crescent of small slabs, thick in the
    # middle and thin at the tips, so the chest reads as a banana rather than
    # a squiggle. A dark stem and tip finish the two ends.
    th = hi[2] - lo[2]
    zc = lo[2] + th * 0.55
    n = 9
    for k in range(n):
        t = -1.0 + 2.0 * k / (n - 1)
        x = 0.5 + 3.1 * t * t
        z = zc + 7.0 * t
        ang = math.atan2(6.2 * t, 7.0)
        w = 2.45 * (1.0 - 0.62 * t * t)
        Mseg = M @ Matrix.Translation((x, hi[1], z)) @ Matrix.Rotation(ang, 4, 'Y')
        p.box(key + 'ban%d' % k, (-w / 2, 0.0, -1.35), (w / 2, 0.62, 1.35),
              'banana', M=Mseg)
    p.box(key + 'banstem', (3.0, hi[1], zc + 7.6), (4.4, hi[1] + 0.55, zc + 9.3),
          'boot', M=M)
    p.box(key + 'bantip', (2.8, hi[1], zc - 9.1), (3.9, hi[1] + 0.55, zc - 7.4),
          'boot', M=M)


LOOKS = {
    'lorenzo': dict(name='Lorenzo', torso=torso_lorenzo, pants='l-pants', shoe='sneak', sole='sole',
                    sleeve='l-tee', sleeve_hem='l-tee-d', cuff='skin-o', short_sleeve=0.45,
                    arm_tattoo=True, skin='skin-o',
                    hair='h-lor', hairfn=hair_lorenzo, brow='#2C201B',
                    glasses_mesh=dict(group='glasses', lens_w=4.7, lens_h=4.5, n=2.0, dx=1.1, dz=0.3,
                                      segments=12, section=0.50, depth=0.85, bridge_z=0.50,
                                      arch=0.7, bridge_points=3, pads=True, pad_arm=False,
                                      glint=True, temple_section=0.45, temple_back=0.0),
                    browthick=2, mouth='#9A4B3C', mugcol='mug-r', eye='#2C201B'),
    'matteo': dict(name='Matteo', torso=torso_matteo, pants='m-pants', shoe='sneak', sole='sole',
                   sleeve='m-white', cuff='m-teal', hair='h-mat', hairfn=hair_matteo,
                   sleeve_split=dict(at=0.62), eye='#3B2A20',
                   sleeve_ribs=True,
                   brow='#2E201A', mouth='#9A4B3C', mugcol='mug-y'),
    'chiara': dict(name='Chiara', torso=torso_chiara, pants='c-pants', shoe='c-shoe',
                   sole='sneak', sleeve='c-tee', sleeve_hem='c-tee-d', cuff='skin',
                   short_sleeve=0.55, sleeve_pad=0.55,
                   hair='h-chi', hairfn=hair_chiara,
                   # Narrow shoulders, a waist and slight hips; slender arms
                   # and smaller hands than the men, but the same arm boxes
                   # and the same 2 px hands as everyone else.
                   wide=0.98, deep=1.10, arm_w=0.95, arm_out=1.55, hand_scale=0.90,
                   leg_slim=0.5, seat_th=35.0, arm_z=75.8, jaw=11.5,
                   glasses_mesh=dict(group='glasses-grey', lens_w=4.9, lens_h=4.8, n=2.6, n_bottom=2.1,
                                     dx=1.25, dz=-0.3, section=0.50, depth=0.80, bridge_z=0.45,
                                     arch=0.8, pads=True, glint=True, temple_section=0.45,
                                     temple_clear=0.30),
                   brow='#6B4A36', browthin=True, fuller_lips=True, blush=True,
                   mouth='#C06E6C', lash=2,
                   cargo='c-cargo', earring=[], mugcol='mug-w', eye='#4E6B3A'),
    'francesco': dict(name='Francesco', torso=torso_francesco, pants='z-pants', shoe='boot', sole='boot-y',
                sleeve='z-white', cuff='z-navy', hair='h-francesco', hairfn=hair_francesco,
                glasses_mesh=dict(group='glasses-francesco', lens_w=4.8, lens_h=3.3, n=4.5, dx=1.15, dz=0.1,
                                  section=0.50, top_section=0.75, depth=0.80, bridge_z=0.45,
                                  arch=0.35, pads=True, glint=True, temple_section=0.44),
                brow='#211A1C', piercings=True, mouth='#8A4A40', ecol='#E8E6DE', mugcol='mug-b',
                eye='#211A1C'),
    'vladimiro': dict(name='Vladimiro', torso=torso_vladimiro, pants='v-khaki', shoe='grey-shoe',
                      sole='sneak', sleeve='v-black', hair='h-vla', hairfn=hair_vladimiro,
                      beard='b-vla', beardfn=beard_vladimiro, stache=False, brow='#483021',
                      skin='skin-o', mouth='#8F4A3A', mugcol='mug-w', eye='#3A2A20'),
    'elia': dict(name='Elia', torso=torso_elia, pants='jeans', shoe='sneak', sole='sole',
                 sleeve='e-blazer', hair='h-eli', hairfn=hair_elia, brow='#211814',
                 browthick=2, mouth='#9A4B3C', mugcol='mug-r', eye='#211814'),
    'marco': dict(name='Marco', torso=torso_marco, pants='k-cargo', shoe='shoe-kw', sole='boot',
                  sleeve='k-tee', sleeve_hem='k-tee-d', cuff='k-long', short_sleeve=0.46,
                  cargo='k-cargo-d', hair='h-mar', hairfn=hair_marco,
                  glasses_mesh=dict(group='glasses-silver', lens_w=4.7, lens_h=3.1, n=4.0, taper=0.90,
                                    dx=1.1, section=0.42, depth=0.70, bridge_z=0.40, arch=0.3,
                                    pads=True, glint=True, temple_section=0.42),
                  brow='#483323', mouth='#8F4A3A', mugcol='mug-b',
                  eye='#483323'),
    'andrea': dict(name='Andrea', torso=torso_andrea, pants='a-jeans', shoe='a-shoe', sole='a-sole',
                   shoe_stripe='a-stripe', sleeve='a-hood', hair='h-and', hairfn=hair_andrea,
                   beard='b-and', beardfn=beard_andrea,
                   brow='#3C2A1D', skin='skin-o', mouth='#8F4A3A', earring=[], mugcol='mug-y',
                   eye='#5A4630'),
    'taha': dict(name='Taha', torso=torso_taha, pants='t-pants', shoe='boot', sole='boot',
                 sleeve='t-polo', sleeve_hem='t-polo-d', cuff='skin-t', short_sleeve=0.85,
                 sleeve_pad=0.6,
                 arm_w=1.12, hand_scale=1.06, watch=True,
                 skin='skin-t', hair='h-tah', hairfn=hair_taha_current,
                 beard='b-tah', beardfn=beard_taha,
                 glasses_mesh=dict(group='glasses-tah', lens_w=4.7, lens_h=4.5, n=2.0,
                                   n_bottom=2.0, dx=1.08, section=0.48, top_section=0.55,
                                   depth=0.72, bridge_z=0.42, arch=0.4, pads=True,
                                   glint=True, temple_section=0.42),
                 brow='#191416', mouth='#6E3A2E', mugcol='mug-r', eye='#191416'),
    'desensi': dict(name='De Sensi', torso=torso_desensi, pants='d-jeans', shoe='d-shoe',
                    sleeve='d-flan', sleeve_tex=True, hair='h-des', hairfn=hair_desensi,
                    glasses_mesh=dict(group='glasses-des', lens_w=4.8, lens_h=3.4, n=4.5, n_bottom=3.6,
                                      dx=1.15, section=0.60, top_section=0.78, depth=0.85,
                                      bridge='saddle', bridge_z=0.35, temple_section=0.55,
                                      temple_clear=0.15, temple_back=2.5),
                    beard='h-des-d', beardfn=beard_desensi, brow='#3B2D23', mouth='#7C4D39',
                    bald=True, mugcol='mug-r', eye='#3B2D23'),
    'pontarelli': dict(name='Pontarelli', torso=torso_pontarelli, pants='p-pants', shoe='p-shoe',
                       sole='boot', sleeve='p-sweater', cuff='p-sweater-d', skin='skin-p',
                       hair='h-pon', hairfn=hair_pontarelli,
                       beard='h-pon-b', beardfn=beard_pontarelli,
                       wide=0.96, arm_w=0.96, brow='#4A443E', mouth='#8A5444',
                       mugcol='mug-b', eye='#3A2C22'),
    'saverio': dict(name='Saverio', torso=torso_saverio, pants='s-pants', shoe='sneak', sole='sole',
                    sleeve='s-tee', sleeve_hem='s-tee-d', cuff='skin', short_sleeve=0.85,
                    sleeve_pad=0.55,
                    hair='h-sav', hairfn=hair_saverio,
                    glasses_mesh=dict(group='glasses-warm', lens_w=4.7, lens_h=3.8, n=3.0, n_bottom=2.2,
                                      dx=1.1, section=0.60, top_section=0.75, depth=0.80,
                                      arch=0.6, pads=True, glint=True, temple_section=0.48,
                                      temple_back=2.5),
                    beard='h-des', beardfn=beard_saverio, brow='#241A16',
                    mouth='#7C4D39', mugcol='mug-w', eye='#241A16'),
    'guest': dict(name='Guest', torso=T_plain('g-cloth', collar='g-cloth'), pants='g-pants',
                  shoe='g-shoe', sole='g-shoe', sleeve='g-cloth', hair='g-hair',
                  hairfn=hair_taha, guest=True, mugcol='mug-w', eye='#3C444C'),
}

HEIGHTS = {'lorenzo': 1.75, 'matteo': 1.75, 'chiara': 1.50, 'francesco': 1.88, 'vladimiro': 1.75,
           'elia': 1.75, 'marco': 1.75, 'andrea': 1.75, 'taha': 1.78, 'desensi': 1.98,
           'pontarelli': 1.80, 'saverio': 1.75}

ORDER = ['lorenzo', 'matteo', 'chiara', 'francesco', 'vladimiro', 'elia', 'marco', 'andrea', 'taha',
         'desensi', 'pontarelli', 'saverio', 'guest']


def look_for(key):
    if key == 'guest':
        return LOOKS['guest']
    look = dict(LOOKS[key])
    s = HEIGHTS[key] / 1.75
    shh = s ** 0.35 * HEAD_SCALE
    hw, hh = 34 * shh, 40 * shh
    if key == 'andrea':
        look['earring'] = [(-hw / 2 - 0.5, 0.5, 0)]
    if key == 'chiara':
        look['earring'] = [(-hw / 2 - 0.5, 0.5, 0), (hw / 2 + 0.5, 0.5, 0)]
    if key == 'francesco':
        look['earring'] = [(-hw / 2 - 0.5, 0.5, 0), (hw / 2 + 0.5, 0.5, 0)]
    if look.get('earring'):
        T = 130 * s
        R = T - hh - 1
        t0 = 48
        h0 = t0 + max(R * 0.44, look.get('seat_th', 31.0)) + 2.5 * s
        look['earring'] = [(x, y, h0 + hh * 0.40) for x, y, _ in look['earring']]
    return look


# ---------------------------------------------------------------- glb reader
def read_glb(path):
    with open(path, 'rb') as handle:
        data = handle.read()
    magic, version, length = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67, 'not a glb: ' + path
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


def write_glb(path, gltf, binary):
    """Rewrite a GLB from its parsed JSON and binary chunks (4-byte aligned)."""
    payload = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    payload += b' ' * ((4 - len(payload) % 4) % 4)
    blob = binary + b'\x00' * ((4 - len(binary) % 4) % 4)
    total = 12 + 8 + len(payload) + 8 + len(blob)
    data = struct.pack('<III', 0x46546C67, 2, total)
    data += struct.pack('<II', len(payload), 0x4E4F534A) + payload
    data += struct.pack('<II', len(blob), 0x004E4942) + blob
    with open(path, 'wb') as handle:
        handle.write(data)


def tri_count(gltf):
    total = 0
    for mesh in gltf.get('meshes', []):
        for primitive in mesh.get('primitives', []):
            if primitive.get('mode', 4) != 4:
                continue
            if 'indices' in primitive:
                total += gltf['accessors'][primitive['indices']]['count'] // 3
            else:
                total += gltf['accessors'][primitive['attributes']['POSITION']]['count'] // 3
    return total


# ---------------------------------------------------------------- export
def export_glb(path, objects, textures=False):
    """Export the selected objects. People carry one embedded texture; the
    room stays texture-free."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    args = dict(
        filepath=path,
        export_format='GLB',
        export_yup=True,
        use_selection=True,
        export_apply=False,
        export_materials='EXPORT',
        export_image_format='AUTO' if textures else 'NONE',
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_extras=False,
        export_normals=True,
        export_texcoords=textures,
        export_tangents=False,
        export_skins=False,
        export_morph=False,
        export_draco_mesh_compression_enable=False,
        export_meshopt_compression_enable=False,
    )
    bpy.ops.export_scene.gltf(**args)
    gltf, binary = read_glb(path)
    if textures:
        # Blender writes NEAREST_MIPMAP_NEAREST for a Closest image; the
        # contract wants plain NEAREST with no mipmaps. Rewrite the sampler.
        for sampler in gltf.get('samplers', []):
            sampler['magFilter'] = 9728
            sampler['minFilter'] = 9728
        write_glb(path, gltf, binary)
    return tri_count(gltf), gltf


def remove_objects(objects):
    for ob in objects:
        mesh = ob.data if ob.type == 'MESH' else None
        bpy.data.objects.remove(ob, do_unlink=True)
        if mesh is not None and mesh.users == 0:
            bpy.data.meshes.remove(mesh)


def parent_glasses(built, nodes, objects):
    """Turn the glasses part into a child mesh of the head node.

    The geometry is already in the head frame, so the child sits at the head
    node origin: it follows the head and the runtime head scale, and the head
    bbox and its checks stay untouched.
    """
    spec = built.get('glasses')
    if not spec:
        return None
    ob = spec['part'].to_object(0.01)
    ob.parent = nodes['head']
    ob.matrix_parent_inverse = Matrix.Identity(4)
    ob.location = (0, 0, 0)
    objects.append(ob)
    nodes['glasses'] = ob
    return ob


def export_people():
    heights = {}
    total = 0
    for key in ORDER:
        Hm = 1.75 if key == 'guest' else HEIGHTS[key]
        built = person(key, Hm, look_for(key))
        root = bpy.data.objects.new('person-' + key, None)
        bpy.context.scene.collection.objects.link(root)
        objects = [root]
        nodes = {}
        for label in ('torso', 'head', 'arm-l', 'arm-r', 'legs'):
            if label == 'torso':
                p = built['parts'][0]
                loc = built['torso_loc']
            elif label == 'head':
                p = built['head']['part']
                loc = built['head']['loc']
            elif label == 'arm-l':
                p = built['arm_l']['part']
                loc = built['arm_l']['loc']
            elif label == 'arm-r':
                p = built['arm_r']['part']
                loc = built['arm_r']['loc']
            else:
                p = built['legs']
                loc = Vector((0, 0, 0))
            ob = p.to_object(0.01)
            ob.location = (loc.x / 100.0, loc.y / 100.0, loc.z / 100.0)
            ob.parent = root
            ob.matrix_parent_inverse = Matrix.Identity(4)
            objects.append(ob)
            nodes[label] = ob
        parent_glasses(built, nodes, objects)
        # measure the head top before exporting so the gate cannot surprise us
        head = nodes['head']
        top = head.location.z + max(v.co.z for v in head.data.vertices)
        if not (0.55 <= top <= 1.0):
            raise RuntimeError('%s head top %.3f m outside 0.55..1.0' % (key, top))
        path = os.path.join(PEOPLE_DIR, key + '.glb')
        tris, gltf = export_glb(path, objects, textures=True)
        names = [node.get('name') for node in gltf.get('nodes', [])]
        assert 'person-' + key in names, (key, names)
        for child in ('torso', 'head', 'arm-l', 'arm-r'):
            assert child in names, (key, child, names)
        heights[key] = Hm
        total += tris
        print('%-10s %5d tris  head top %.3f m' % (key, tris, top))
        remove_objects(objects)
    return heights, total


def export_standing():
    """Standing variants: every key once, plus the mug and pointing poses."""
    poses = [(key, '', 'stand') for key in ORDER]
    poses += [(key, '-mug', 'mug') for key in ('lorenzo', 'matteo', 'chiara', 'elia', 'marco',
                                               'andrea')]
    poses.append(('desensi', '-point', 'point'))
    files = {}
    total = 0
    for key, suffix, pose in poses:
        Hm = 1.75 if key == 'guest' else HEIGHTS[key]
        built = person(key, Hm, look_for(key), seated=False, pose=pose)
        root = bpy.data.objects.new('person-' + key, None)
        bpy.context.scene.collection.objects.link(root)
        objects = [root]
        nodes = {}
        for label in ('torso', 'head', 'arm-l', 'arm-r', 'legs'):
            if label == 'torso':
                p = built['parts'][0]
                loc = built['torso_loc']
            elif label == 'head':
                p = built['head']['part']
                loc = built['head']['loc']
            elif label == 'arm-l':
                p = built['arm_l']['part']
                loc = built['arm_l']['loc']
            elif label == 'arm-r':
                p = built['arm_r']['part']
                loc = built['arm_r']['loc']
            else:
                p = built['legs']
                loc = Vector((0, 0, 0))
            ob = p.to_object(0.01)
            ob.location = (loc.x / 100.0, loc.y / 100.0, loc.z / 100.0)
            ob.parent = root
            ob.matrix_parent_inverse = Matrix.Identity(4)
            objects.append(ob)
            nodes[label] = ob
        parent_glasses(built, nodes, objects)
        head = nodes['head']
        top = head.location.z + max(v.co.z for v in head.data.vertices)
        if not (1.10 <= top <= 1.55):
            raise RuntimeError('%s%s head top %.3f m outside 1.10..1.55' % (key, suffix, top))
        stem = key + suffix
        path = os.path.join(STANDING_DIR, stem + '.glb')
        tris, gltf = export_glb(path, objects, textures=True)
        names = [node.get('name') for node in gltf.get('nodes', [])]
        assert 'person-' + key in names, (stem, names)
        for child in ('torso', 'head', 'arm-l', 'arm-r'):
            assert child in names, (stem, child, names)
        files[stem] = {'heightM': Hm, 'tris': tris}
        total += tris
        print('%-14s %5d tris  head top %.3f m' % (stem, tris, top))
        remove_objects(objects)
    return files, total


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(PEOPLE_DIR, exist_ok=True)
    os.makedirs(STANDING_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.view_settings.view_transform = 'Standard'

    room_objects = build_room()
    room_tris, room_gltf = export_glb(ROOM_PATH, room_objects)
    room_names = [node.get('name') for node in room_gltf.get('nodes', [])]
    print('room %d tris, %d nodes' % (room_tris, len(room_names)))
    for required in ['wall-n', 'wall-e', 'wall-s', 'wall-w', 'floor'] + \
            ['desk-' + d for d in 'ABCDE'] + ['chair-%d' % i for i in range(1, 11)]:
        assert required in room_names, (required, room_names)
    remove_objects(room_objects)
    props_tris = export_props()

    if os.environ.get('HABBO_ROOM_ONLY'):
        # Room and props only: keep the people entries of the last full export.
        with open(os.path.join(OUT_DIR, 'manifest.json'), encoding='utf-8') as handle:
            manifest = json.load(handle)
        manifest['tris']['room'] = room_tris
        manifest['tris']['props'] = props_tris
        with open(os.path.join(OUT_DIR, 'manifest.json'), 'w', encoding='utf-8') as handle:
            json.dump(manifest, handle, indent=2)
            handle.write('\n')
        print('room %d tris, props %d tris (room-only export)' % (room_tris, props_tris))
        return

    heights, people_tris = export_people()
    standing, standing_tris = export_standing()
    people_heights = {key: {'heightM': heights[key]} for key in ORDER}
    manifest = {
        'theme': 'habbo',
        'people': people_heights,
        'tris': {'room': room_tris, 'props': props_tris},
    }
    with open(os.path.join(OUT_DIR, 'manifest.json'), 'w', encoding='utf-8') as handle:
        json.dump(manifest, handle, indent=2)
        handle.write('\n')
    legacy = {
        'theme': 'habbo',
        'note': 'Baked per-person glbs archived by T20 (archive/legacy-people). Written by scripts/room3d/habbo/export.py.',
        'people': people_heights,
        'standing': standing,
        'tris': {'people': people_tris, 'standing': standing_tris},
    }
    with open(os.path.join(LEGACY_DIR, 'manifest.json'), 'w', encoding='utf-8') as handle:
        json.dump(legacy, handle, indent=2)
        handle.write('\n')
    print('room %d tris, people %d tris total, standing %d tris' %
          (room_tris, people_tris, standing_tris))
    cleanup_textures()


if __name__ == '__main__':
    main()
