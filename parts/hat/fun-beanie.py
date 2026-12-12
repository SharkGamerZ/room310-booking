"""Beanie: a snug knit dome, a thick turned-up cuff and a big pom-pom on top.

The dome sits 2.4 cm off the skull (it hides the crown of the hair, so nothing pokes through), the cuff is a
lighter band 3.3 cm off the skull that stops above the brows, the pom-pom stands 8 cm over the dome. The fringe and
the hair round the ears stay visible. Channel `main` is the knit, `cuff` the turned-up band, `pom` the pom-pom.
"""

from lib.funkit import head_box

META = dict(
    id='fun-beanie', name='Pom-pom beanie', category='hat', tags=['beanie', 'winter', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, hides=['hair-crown'],
    channels={'main': dict(label='Knit', default='#d8423d', family='cloth'),
              'cuff': dict(label='Cuff', default='#f3efe6', family='cloth'),
              'pom': dict(label='Pom-pom', default='#f3efe6', family='cloth')},
)


def build(ctx):
    h1 = ctx.h1
    M = ctx.M_head
    head = ctx.part('head')
    head_box(ctx, head, 'dome', M, ctx.channel('main'), 2.6, h1 - 12.0, h1 + 3.4)
    head_box(ctx, head, 'cuff', M, ctx.channel('cuff'), 3.5, h1 - 17.0, h1 - 8.8, seg=1, top=False)
    head.box('pom', (-4.6, -5.6, h1 + 2.6), (4.6, 3.6, h1 + 11.6), ctx.channel('pom'), M=M, rv=2.4, rt=2.4, seg=1)
