"""Francesco's champagne rectangular glasses: wide lens rims, an arch bridge, nose pads and a lens glint.

Wrapped from Francesco's `glasses_mesh` spec of the legacy export, with the pads and the glint as fixed colours.
Channel `frame` is the metal. The frame is modelled, never painted; the painted brows stay visible under it
and the part hides nothing.
"""

from lib.glasses import glasses_wire_mesh
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='francesco-glasses', name='Champagne rectangle glasses', category='eyewear',
    tags=['glasses', 'rectangle', 'metal'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2,
    channels={'frame': dict(label='Frame', default='#a6967a', family='frame')},
)

SPEC = dict(lens_w=4.8, lens_h=3.3, n=4.5, dx=1.15, dz=0.1, section=0.50, top_section=0.75,
            depth=0.80, bridge_z=0.45, arch=0.35, pads=True, glint=True, temple_section=0.44)

# the legacy materials of the pads and the glint, as fixed colours
FIXED = {'glasses-pad': '#dcd6cb', 'glint': '#f4f8fa'}


def build(ctx):
    head = ctx.part('head')
    glasses_wire_mesh(head, 'glasses', ctx.M_head, ctx.geo, dict(SPEC, group=ctx.channel('frame')))
    head.groups = [ctx.fx(name, FIXED[name]) if name in FIXED else name for name in head.groups]
    fixed_diagonal(ctx)
