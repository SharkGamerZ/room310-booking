"""Baked fit for parts that must match one real body exactly (migration of today's people, runs in Blender).

A part is authored on the reference body (1.75 m, average) and the assembler scales the rig nodes to the
character's body. That is exact for the head and close for most torsos, but arms and legs of a body like
Chiara's (1.50 m, curvy) are not a scaled copy: forearm height, reach and leg depth follow the body's own
numbers. Such a part declares the option `fit` with the values `scaled` (the default) and the name of the
body it was baked for, and builds that variant through `rebody(ctx, BODY)`: every number and matrix of the
returned context is that body's, the geometry targets and fixed colours are shared with `ctx`. The assembler
undoes the rig node scale for a variant whose `fit` is not `scaled` (assemble.ts). Torso and head stay on
`ctx`, or a fixed-pose `rebody` for the torso (its length differs between seated and standing for some bodies).
"""

from mathutils import Matrix

from .body import body_frame, legacy_geo
from .sdk import PartContext, person_frame

_KEYS = ('s', 'shh', 'hh', 'hw', 'hd', 'th', 'tw', 'td', 't0', 't1', 'h0', 'h1', 'aw', 'legl', 'legW', 'armX',
         'shoulderZ', 'sw', 'handLen', 'armZ', 'jaw')


def rebody(ctx, body, pose=None):
    """`ctx` on another body (`dict(height, build, legs, head)`), optionally in another pose (`seated` or
    `stand`): the torso is shared by every pose, so a part that bakes it builds it in a fixed pose per
    variant (option `stance`) whichever pose is being built."""
    other = PartContext(ctx.meta, pose or ctx.pose, ctx.options)
    f = body_frame(seated=other.seated, **body)
    other.frame = f
    for key in _KEYS:
        setattr(other, key, f[key])
    other.shoulder_z = f['shoulderZ']
    other.geo = legacy_geo(f, other.seated)
    other.M = person_frame()
    other.M_torso = other.M @ Matrix.Translation((0, 0, -other.t0))
    other.M_head = other.M @ Matrix.Translation((0, 0, -other.h0))
    other.M_root = other.M_torso if other.seated else other.M
    other._parts = ctx._parts
    other.fx_colours = ctx.fx_colours
    return other
