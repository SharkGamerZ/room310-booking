"""Dark acetate glasses with a saddle bridge: medium-weight rims, soft-square upper lenses, a rounder lower rim.

Wrapped from the `glasses_mesh` spec of De Sensi (the dark-brown acetate of his photo): a thick brow edge at the
top of each lens, a solid saddle bridge, temples that run a short way behind the ear. No pads and no glint. A
spec, not geometry code. Channel `frame` is the acetate colour. Option `fit`: `scaled` (the reference head, scaled
by the assembler) or `desensi` (baked on his 1.98 m head: the frame section and the lens depth are absolute
offsets, so a scaled copy stands 0.09 cm proud of the legacy glasses in front).
"""

from lib.fit import rebody
from lib.glasses import glasses_wire_mesh
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='dark-saddle', name='Dark acetate glasses', category='eyewear', tags=['glasses', 'acetate', 'dark'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2,
    options={'fit': ['scaled', 'desensi']},
    channels={'frame': dict(label='Frame', default='#382820', family='frame')},
)

DESENSI = dict(height=1.98, build='average', legs='average', head='standard')


def build(ctx, fit='scaled'):
    if fit == 'desensi':
        ctx = rebody(ctx, DESENSI)
    spec = dict(group=ctx.channel('frame'), lens_w=4.8, lens_h=3.4, n=4.5, n_bottom=3.6, dx=1.15,
                section=0.60, top_section=0.78, depth=0.85, bridge='saddle', bridge_z=0.35,
                temple_section=0.55, temple_clear=0.15, temple_back=2.5)
    head = ctx.part('head')
    glasses_wire_mesh(head, 'glasses', ctx.M_head, ctx.geo, spec)
    fixed_diagonal(ctx)
