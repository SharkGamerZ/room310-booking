"""Beanie: a roomy knit dome, a thick turned-up cuff and a big pom-pom on top.

Round 1212 (W20): the beanie no longer hides the hair. The dome is 4.4 cm off the skull with boxy corners and 9 cm over the
head top, so the hair dome sits inside it and the hair shows under the cuff. Tall or bulky hair does not fit and is listed
in `conflicts`. The cuff is a lighter band 5 cm off the skull that stops above the brows, the pom-pom stands 8 cm over the
dome. Channel `main` is the knit, `cuff` the turned-up band, `pom` the pom-pom.
"""

from lib.funkit import head_box
from lib.hairfit import SNUG_HAT

META = dict(
    id='fun-beanie', name='Pom-pom beanie', category='hat', tags=['beanie', 'winter', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=SNUG_HAT,
    channels={'main': dict(label='Knit', default='#d8423d', family='cloth'),
              'cuff': dict(label='Cuff', default='#f3efe6', family='cloth'),
              'pom': dict(label='Pom-pom', default='#f3efe6', family='cloth')},
)


def build(ctx):
    h1 = ctx.h1
    M = ctx.M_head
    head = ctx.part('head')
    head_box(ctx, head, 'dome', M, ctx.channel('main'), 4.4, h1 - 12.0, h1 + 9.0, extra=-3.5)
    head_box(ctx, head, 'cuff', M, ctx.channel('cuff'), 5.0, h1 - 17.0, h1 - 8.8, seg=1, top=False, extra=-3.5)
    head.box('pom', (-4.6, -5.6, h1 + 7.4), (4.6, 3.6, h1 + 15.6), ctx.channel('pom'), M=M, rv=2.4, rt=2.4, seg=1)
