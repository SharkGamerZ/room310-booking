"""Large soft-square wire glasses with a round lower rim, pale metal.

Wrapped from the `glasses_mesh` spec of Chiara (the champagne wire of her photo): big lenses, a round
panto-style lower half, an arched wire bridge with silicone pads, a light glint in each lens corner and
temples that clear the hair. A spec, not geometry code (the pads and the glint are fixed colours). Channel `frame` is the wire colour.
"""

from lib.glasses import glasses_wire_mesh
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='grey-wire', name='Large wire glasses', category='eyewear', tags=['glasses', 'wire', 'large'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2,
    channels={'frame': dict(label='Frame', default='#a68559', family='frame')},
)


def build(ctx):
    spec = dict(group=ctx.channel('frame'), lens_w=4.9, lens_h=4.8, n=2.6, n_bottom=2.1, dx=1.25, dz=-0.3,
                section=0.50, depth=0.80, bridge_z=0.45, arch=0.8, pads=True, glint=True,
                temple_section=0.45, temple_clear=0.30)
    head = ctx.part('head')
    glasses_wire_mesh(head, 'glasses', ctx.M_head, ctx.geo, spec)
    # the helper names the silicone pads and the glint after legacy palette groups; parts may only use
    # channels and fixed colours, so rename them to the same colours as `fx` materials
    names = {'glasses-pad': ctx.fx('pad', '#dcd6cb'), 'glint': ctx.fx('glint', '#f4f8fa')}
    head.groups = [names.get(group, group) for group in head.groups]
    fixed_diagonal(ctx)
