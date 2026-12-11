"""Round gold glasses: two thin wire rims, an arched bridge, silicone nose pads and a lens glint.

Wrapped from Lorenzo's `glasses_mesh` spec of the legacy export, with the pads and the glint that
`glasses-round` leaves out (they are fixed colours here, never recoloured). The whole shape is the
`glasses_wire_mesh` spec of the SDK. Channel `frame` is the wire colour. The glasses sit over the
brows: the painted brows are drawn by the face painter as before (legacy Lorenzo has thick brows
and glasses together), so this part hides nothing.
"""

from lib.glasses import glasses_wire_mesh
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='round-gold', name='Round gold glasses', category='eyewear',
    tags=['glasses', 'round', 'wire'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2,
    channels={'frame': dict(label='Frame', default='#a88b58', family='frame')},
)

SPEC = dict(lens_w=4.7, lens_h=4.5, n=2.0, dx=1.1, dz=0.3, segments=12, section=0.50, depth=0.85,
            bridge_z=0.50, arch=0.7, bridge_points=3, pads=True, pad_arm=False, glint=True,
            temple_section=0.45, temple_back=0.0)

# the legacy materials of the pads and the glint, as fixed colours
FIXED = {'glasses-pad': '#dcd6cb', 'glint': '#f4f8fa'}


def build(ctx):
    head = ctx.part('head')
    glasses_wire_mesh(head, 'glasses', ctx.M_head, ctx.geo, dict(SPEC, group=ctx.channel('frame')))
    head.groups = [ctx.fx(name, FIXED[name]) if name in FIXED else name for name in head.groups]
    fixed_diagonal(ctx)
