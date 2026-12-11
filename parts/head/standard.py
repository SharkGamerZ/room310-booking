"""The base head: the rounded skull block, the ears, the neck and the painted face.

Every character wears one head part (chosen through `body.head`, never through `wear`). It owns the
bare skin that is not in any other part: the head block with its two-step rounded corners, two ears,
the neck (in the `torso` node, as in the legacy glbs) and one flat decal for the face that samples the
`face` cell of the atlas (the painter, src/lib/characters/paint.ts, draws the eyes, brows, nose and
mouth into it; a part never paints the face). Geometry is the legacy `person()` head, unchanged.

Option `fit`: `scaled` (the reference head, scaled by the assembler) or `desensi` (baked on his 1.98 m body: the
ears and the neck use absolute offsets, so a scaled copy of a tall person's head is 0.1 cm off at the ears; the
assembler picks the variant named after the character, see `resolveWear`).
"""

from lib.fit import rebody
from lib.mesh import rbx

META = dict(
    id='standard', name='Standard head', category='head', tags=['base'], author='room310',
    licence='CC0-1.0', legacy=True, layer=0,
    options={'fit': ['scaled', 'desensi']},
    channels={'skin': dict(label='Skin', default='#e8b592', family='skin')},
)


DESENSI = dict(height=1.98, build='average', legs='average', head='standard')


def build(ctx, fit='scaled'):
    if fit == 'desensi':
        ctx = rebody(ctx, DESENSI)
    skin = ctx.channel('skin')
    hw, hd, hh, h0, h1, shh = ctx.hw, ctx.hd, ctx.hh, ctx.h0, ctx.h1, ctx.shh
    head = ctx.part('head')
    M = ctx.M_head
    cham = 9.5 * shh
    # `jaw` rounds the lower corners further (soft jaw 11.5, square 4, standard 8)
    head.box('head', (-hw / 2, -hd / 2, h0), (hw / 2, hd / 2, h1), skin, M=M, rv=cham,
             rt=8.5 * shh, rb=ctx.jaw * shh, seg=2)
    # ears sit behind the face plane, at eye height, so no eye can land on them
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 - 0.8), sx * (hw / 2 + 2.4)))
        rbx(head, 'ear%d' % sx, M, (x0, hd * 0.08, h0 + hh * 0.38), (x1, hd * 0.22, h0 + hh * 0.50),
            skin, r=0.8, seg=1)
    # the face: one decal on the flat front panel, sampling top.face of the atlas
    head.decal('face', -(hw / 2 - cham - 0.35), hw / 2 - cham - 0.35, h0 + 8 * shh + 0.35,
               h1 - 8.5 * shh - 0.35, hd / 2 + 0.22, ctx.atlas, 'face', M=M)
    # the neck belongs to the torso node
    torso = ctx.part('torso')
    torso.box('neck', (-5 * ctx.sw, -4 * ctx.sw, ctx.t1 - 2), (5 * ctx.sw, 4 * ctx.sw, h0 + 3), skin,
              M=ctx.M_torso)
