"""Thin silver glasses: two narrow rectangle-ish rims, an arched bridge, nose pads and a lens glint.

Wrapped from Marco's `glasses_mesh` spec of the legacy export (silver wire, small tapered lenses),
with the pads and the glint as fixed colours, never recoloured. The whole shape is the
`glasses_wire_mesh` spec of the SDK. Channel `frame` is the silver wire.
"""

from lib.glasses import glasses_wire_mesh
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='silver', name='Silver glasses', category='eyewear',
    tags=['glasses', 'silver', 'wire'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2,
    channels={'frame': dict(label='Frame', default='#9a9590', family='frame')},
)

SPEC = dict(lens_w=4.7, lens_h=3.1, n=4.0, taper=0.90, dx=1.1, section=0.42, depth=0.70,
            bridge_z=0.40, arch=0.3, pads=True, glint=True, temple_section=0.42)

# the legacy materials of the pads and the glint, as fixed colours
FIXED = {'glasses-pad': '#dcd6cb', 'glint': '#f4f8fa'}


def build(ctx):
    head = ctx.part('head')
    glasses_wire_mesh(head, 'glasses', ctx.M_head, ctx.geo, dict(SPEC, group=ctx.channel('frame')))
    head.groups = [ctx.fx(name, FIXED[name]) if name in FIXED else name for name in head.groups]
    fixed_diagonal(ctx)
