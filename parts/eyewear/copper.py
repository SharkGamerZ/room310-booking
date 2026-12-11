"""Copper glasses: warm copper-brown rims, softly squared lenses, an arch bridge, nose pads and a lens glint.

Wrapped from Saverio's `glasses_mesh` spec of the legacy export. Soft-square upper rims with round lower rims
(a panto shape), a slightly thicker top edge, silicone pads and a glint in the upper outer corner of each lens. The
whole shape is the `glasses_wire_mesh` spec of the SDK. Channel `frame` is the rim colour; the pads and the glint
are fixed colours, never recoloured. The glasses sit over the brows and hide nothing.
"""

from lib.glasses import glasses_wire_mesh
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='copper', name='Copper glasses', category='eyewear',
    tags=['glasses', 'panto', 'wire'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2,
    channels={'frame': dict(label='Frame', default='#7e5a40', family='frame')},
)

SPEC = dict(lens_w=4.7, lens_h=3.8, n=3.0, n_bottom=2.2, dx=1.1, section=0.60, top_section=0.75, depth=0.80,
            arch=0.6, pads=True, glint=True, temple_section=0.48, temple_back=2.5)

# the legacy materials of the pads and the glint, as fixed colours
FIXED = {'glasses-pad': '#dcd6cb', 'glint': '#f4f8fa'}


def build(ctx):
    head = ctx.part('head')
    glasses_wire_mesh(head, 'glasses', ctx.M_head, ctx.geo, dict(SPEC, group=ctx.channel('frame')))
    head.groups = [ctx.fx(name, FIXED[name]) if name in FIXED else name for name in head.groups]
    fixed_diagonal(ctx)
