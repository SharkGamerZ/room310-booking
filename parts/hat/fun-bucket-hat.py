"""Bucket hat: a roomy crown with a wide brim that droops all the way round.

Round 1212 (W20): the hat no longer hides the hair. The crown is 4.4 cm off the skull with boxy corners and 9 cm taller
than the head top, so the hair dome sits inside it and the hair shows under the brim like it does on a real head (before,
the hair crown was hidden and a floating strip of nape hair hung under a bald dome). Tall or bulky hair does not fit and
is listed in `conflicts`. Brim 7 cm wide at the front and sides, sloping down 3.4 cm at its edge, a cream band round the
crown. Channel `main` is the cloth, `band` the band.
"""

from lib.funkit import head_box, brim
from lib.hairfit import TALL_HAIR

META = dict(
    id='fun-bucket-hat', name='Bucket hat', category='hat', tags=['bucket', 'sun', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=TALL_HAIR,
    channels={'main': dict(label='Cloth', default='#7fb26a', family='cloth'),
              'band': dict(label='Band', default='#f6f0dc', family='cloth')},
)


def build(ctx):
    h1, hw, hd, shh = ctx.h1, ctx.hw, ctx.hd, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    main, band = ctx.channel('main'), ctx.channel('band')
    head_box(ctx, head, 'crown', M, main, 4.4, h1 - 10.2, h1 + 9.3, seg=1, rt=5.0, extra=-3.5)
    head_box(ctx, head, 'band', M, band, 5.1, h1 - 10.2, h1 - 5.4, seg=1, top=False, extra=-3.5)
    brim(head, 'brim', M, main, (hw / 2 + 5.2, hd / 2 + 5.2, 9.5 * shh + 5.2),
         (hw / 2 + 12.5, hd / 2 + 12.5, 9.5 * shh + 12.5), h1 - 8.6, h1 - 12.0, thick=1.0, n=16)
