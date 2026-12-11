"""Round glasses: two wire rims, an arched bridge and two temples, modelled (never painted).

A six-line part: the whole shape is the `glasses_wire_mesh` spec (the SDK helper the legacy glasses use),
so a new style is a new spec. Channel `frame` is the wire colour.
"""

from lib.glasses import glasses_wire_mesh

META = dict(
    id='glasses-round', name='Round glasses', category='eyewear', tags=['glasses', 'round', 'wire'],
    author='room310', licence='CC0-1.0', layer=2,
    channels={'frame': dict(label='Frame', default='#c9a24a', family='frame')},
)


def build(ctx):
    spec = dict(group=ctx.channel('frame'), lens_w=4.7, lens_h=4.5, n=2.0, dx=1.1, dz=0.3, segments=12,
                section=0.50, depth=0.85, bridge_z=0.50, arch=0.7, bridge_points=3, temple_section=0.45,
                temple_back=0.0)
    glasses_wire_mesh(ctx.part('head'), 'glasses', ctx.M_head, ctx.geo, spec)
