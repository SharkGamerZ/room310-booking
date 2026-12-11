"""Dark tortoise round glasses: two thick rims, an arched bridge, nose pads and a lens glint.

Wrapped from Taha's `glasses_mesh` spec of the legacy export, with the pads and the glint that the
pads-less T4a specs leave out (they are fixed colours here, never recoloured). The whole shape is the
`glasses_wire_mesh` spec of the SDK. Channel `frame` is the acetate. A `legacy` wrap, so the part
keeps the legacy fixed diagonal. Option `fit`: `scaled` (the reference head, scaled by the assembler) or
`taha` (baked on his head: the rim section and the lens depth are absolute offsets, a scaled copy stands
0.01 cm proud of the legacy glasses in front, which moves the pixel-diff camera by a sub-pixel).
"""

from lib.fit import rebody
from lib.glasses import glasses_wire_mesh
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='tortoise-round', name='Tortoise round glasses', category='eyewear',
    tags=['glasses', 'round', 'tortoise', 'acetate'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2,
    options={'fit': ['scaled', 'taha']},
    channels={'frame': dict(label='Frame', default='#3e2a1e', family='frame')},
)

SPEC = dict(lens_w=4.7, lens_h=4.5, n=2.0, n_bottom=2.0, dx=1.08, section=0.48, top_section=0.55,
            depth=0.72, bridge_z=0.42, arch=0.4, pads=True, glint=True, temple_section=0.42)

# the legacy materials of the pads and the glint, as fixed colours
FIXED = {'glasses-pad': '#dcd6cb', 'glint': '#f4f8fa'}


TAHA = dict(height=1.78, build='broad', legs='average', head='standard')


def build(ctx, fit='scaled'):
    if fit == 'taha':
        ctx = rebody(ctx, TAHA)
    head = ctx.part('head')
    glasses_wire_mesh(head, 'glasses', ctx.M_head, ctx.geo, dict(SPEC, group=ctx.channel('frame')))
    names = {'glasses-pad': ctx.fx('pad', FIXED['glasses-pad']), 'glint': ctx.fx('glint', FIXED['glint'])}
    head.groups = [names.get(group, group) for group in head.groups]
    fixed_diagonal(ctx)
