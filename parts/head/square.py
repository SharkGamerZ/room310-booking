"""The square head: the standard rounded skull with a sharper, squarer jaw (`jaw` 4 against 8).

Same ears, neck and painted face decal as `standard`; only the lower corners of the head block are
rounded less, so the chin reads as a firm square jaw from every view. Chosen through `body.head: "square"`.
"""

from lib.mesh import rbx

META = dict(
    id='square', name='Square head', category='head', tags=['base', 'square-jaw'], author='room310',
    licence='CC0-1.0', layer=0,
    channels={'skin': dict(label='Skin', default='#e8b592', family='skin')},
)

JAW = 4.0


def build(ctx):
    skin = ctx.channel('skin')
    hw, hd, hh, h0, h1, shh = ctx.hw, ctx.hd, ctx.hh, ctx.h0, ctx.h1, ctx.shh
    head = ctx.part('head')
    M = ctx.M_head
    cham = 9.5 * shh
    head.box('head', (-hw / 2, -hd / 2, h0), (hw / 2, hd / 2, h1), skin, M=M, rv=cham,
             rt=8.5 * shh, rb=JAW * shh, seg=2)
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 - 0.8), sx * (hw / 2 + 2.4)))
        rbx(head, 'ear%d' % sx, M, (x0, hd * 0.08, h0 + hh * 0.38), (x1, hd * 0.22, h0 + hh * 0.50),
            skin, r=0.8, seg=1)
    head.decal('face', -(hw / 2 - cham - 0.35), hw / 2 - cham - 0.35, h0 + 8 * shh + 0.35,
               h1 - 8.5 * shh - 0.35, hd / 2 + 0.22, ctx.atlas, 'face', M=M)
    torso = ctx.part('torso')
    torso.box('neck', (-5 * ctx.sw, -4 * ctx.sw, ctx.t1 - 2), (5 * ctx.sw, 4 * ctx.sw, h0 + 3), skin,
              M=ctx.M_torso)
