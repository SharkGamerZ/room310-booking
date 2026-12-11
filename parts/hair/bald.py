"""Bald head: no hair at all, only a pale shine stamp on the crown.

Wrapped from `hair_desensi` of the legacy export (De Sensi), body unchanged. There is no hair band, so no dark
bar ever crosses the head; the only dark hair at the temples is the sideburns of a beard. The one piece of
geometry is a tiny flat stamp lying on the crown, just above the top of the head, in the skin material (channel
`skin`, which always takes the body's skin colour, like the legacy `habbo-skin-shine` group: the pixel pass
paints skin flat and gives it the muted brown outline, which a fixed colour would not get). It stays with the
head node (there is no hair for a hat to hide). Option `fit`: `scaled` (the reference head) or `desensi` (baked on
his head: the stamp sits at an absolute offset from the crown).
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='bald', name='Bald', category='hair', tags=['bald', 'none'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    options={'fit': ['scaled', 'desensi']},
    channels={'skin': dict(label='Crown shine', default='#f2d3b8', family='skin')},
)


DESENSI = dict(height=1.98, build='average', legs='average', head='standard')


def build(ctx, fit='scaled'):
    if fit == 'desensi':
        ctx = rebody(ctx, DESENSI)
    hw, hd = ctx.hw, ctx.hd
    h1 = ctx.geo['h1']
    head = ctx.part('head')
    shine = ctx.channel('skin')
    head.box('shine', (-hw * 0.30, -hd * 0.16, h1 - 1.2), (hw * 0.02, hd * 0.02, h1 - 0.2), shine,
             M=ctx.M_head, rv=1.0, seg=1)
    fixed_diagonal(ctx)
