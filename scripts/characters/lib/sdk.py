"""The part SDK: what `build(ctx, **options)` in parts/<category>/<id>.py receives.

A part is built for the reference body (1.75 m, average build) once per pose and option combination
by scripts/characters/build_parts.py; the runtime assembler scales the rig nodes to the character's
body. Runs inside Blender. See docs/characters/PARTS-SDK.md for the authoring guide.

Coordinates are the legacy person frame, centimetres: +x to the person's side, +y to the front,
+z up, the floor at z = 0 (so seated, the hips are at z = t0 = 48 and the cushion origin of the glb
is at that height). Every builder helper takes a matrix `M` that maps this frame to the rig node's
own frame and the SDK hands out the right one: `ctx.M_torso`, `ctx.M_head`, `ctx.M_arm(sx)`,
`ctx.M_root` (legs). Geometry that goes through the matching matrix lands in the node-local frame
the glb contract expects, the same frames `person()` uses.
"""

import math

from mathutils import Matrix, Vector

from . import anchors as anchor_table
from . import atlas as atlas_layout
from .body import body_frame, legacy_geo, REFERENCE_BODY
from .colour import HEX_RE
from .mesh import Part


def person_frame():
    """frame(0, 0, 90) of export.py: the matrix that turns the authoring frame to Blender space
    (the person faces -Y in Blender, +Z in three.js)."""
    a = math.radians(90)
    f = Vector((math.cos(a), -math.sin(a), 0))
    r = f.cross(Vector((0, 0, 1)))
    M = Matrix(((r.x, f.x, 0, 0), (r.y, f.y, 0, 0), (0, 0, 1, 0), (0, 0, 0, 1)))
    return Matrix.Translation(Vector((0, -0, 0))) @ M


class PartContext:
    def __init__(self, meta, pose, options):
        self.meta = meta
        self.pose = pose
        self.seated = pose == 'seated'
        self.options = dict(options)
        f = body_frame(seated=self.seated, **REFERENCE_BODY)
        self.frame = f
        for key in ('s', 'shh', 'hh', 'hw', 'hd', 'th', 'tw', 'td', 't0', 't1', 'h0', 'h1', 'aw',
                    'legl', 'legW', 'armX', 'shoulderZ', 'sw', 'handLen', 'armZ', 'jaw'):
            setattr(self, key, f[key])
        self.shoulder_z = f['shoulderZ']
        self.geo = legacy_geo(f, self.seated)
        self.M = person_frame()
        self.M_torso = self.M @ Matrix.Translation((0, 0, -self.t0))
        self.M_head = self.M @ Matrix.Translation((0, 0, -self.h0))
        self.M_root = self.M_torso if self.seated else self.M
        self._parts = {}
        self.fx_colours = {}

    # -- geometry targets ------------------------------------------------------------------
    def part(self, node, tag=None):
        """The mesh builder of a rig node (`torso`, `head`, `arm-l`, `arm-r`, `legs`). A `tag` makes a
        separate sub-mesh named `tag:<name>` inside that node, the target of hiding rules."""
        key = (node, tag)
        if key not in self._parts:
            self._parts[key] = Part('%s%s' % (node, '' if tag is None else ':' + tag),
                                    cells=atlas_layout.cells(),
                                    atlas_size=(atlas_layout.WIDTH, atlas_layout.HEIGHT))
        return self._parts[key]

    def M_arm(self, sx):
        """Matrix into the frame of arm node `sx` (-1 = `arm-l`, +1 = `arm-r`), pivot at the shoulder."""
        return self.M @ Matrix.Translation((-sx * self.armX, 0, -self.shoulder_z))

    def arm_x(self, sx):
        """Centre line of the arm in the authoring frame (the `xo` of the legacy arm code)."""
        return sx * self.armX

    def leg_x(self, sx):
        """Leg box x range (xa, xb) of side sx, as person() lays it out."""
        lw = self.legW
        return (sx * 0.8, sx * (0.8 + lw)) if sx > 0 else (sx * (0.8 + lw), sx * 0.8)

    # -- materials -------------------------------------------------------------------------
    def channel(self, name, tone=None):
        """Material group of a recolourable channel; `tone` 'd1' or 'l1' derives one dark or light step."""
        if name not in self.meta['channels']:
            raise KeyError('part %r has no channel %r' % (self.meta['id'], name))
        if tone not in (None, 'd1', 'l1'):
            raise ValueError('tone must be None, d1 or l1')
        return 'ch:%s' % name if tone is None else 'ch:%s:%s' % (name, tone)

    def fx(self, name, colour):
        """Material group of a fixed colour (never recoloured), e.g. black soles."""
        if not HEX_RE.match(colour):
            raise ValueError('fx colour must be lowercase #rrggbb: %r' % colour)
        group = 'fx:%s' % name
        if self.fx_colours.get(group, colour) != colour:
            raise ValueError('fx:%s used with two colours' % name)
        self.fx_colours[group] = colour
        return group

    @property
    def atlas(self):
        """Material group of the painted per-character atlas (cells: see lib/atlas.py)."""
        return 'atlas'

    # -- anchors ---------------------------------------------------------------------------
    def anchor(self, name):
        """A named point of the reference body in its rig node's frame (cm), e.g. 'head.top'."""
        table = anchor_table.anchors(self.seated)
        return Vector(table[name])
