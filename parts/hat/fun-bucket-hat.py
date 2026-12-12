"""Bucket hat: a soft crown with a wide brim that droops all the way round.

Crown 2.5 cm off the skull, brim 9 cm wide at the front and sides, sloping down 3 cm at its edge, a contrasting
band round the crown. Hides the hair crown. Channel `main` is the cloth, `band` the band.
"""

from lib.funkit import head_box, brim

META = dict(
    id='fun-bucket-hat', name='Bucket hat', category='hat', tags=['bucket', 'sun', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, hides=['hair-crown'],
    channels={'main': dict(label='Cloth', default='#7fb26a', family='cloth'),
              'band': dict(label='Band', default='#f6f0dc', family='cloth')},
)


def build(ctx):
    h1, hw, hd, shh = ctx.h1, ctx.hw, ctx.hd, ctx.shh
    M = ctx.M_head
    head = ctx.part('head')
    main, band = ctx.channel('main'), ctx.channel('band')
    head_box(ctx, head, 'crown', M, main, 2.6, h1 - 10.2, h1 + 3.0, seg=1, rt=4.0)
    head_box(ctx, head, 'band', M, band, 3.1, h1 - 10.2, h1 - 5.4, seg=1, top=False)
    brim(head, 'brim', M, main, (hw / 2 + 2.4, hd / 2 + 2.4, 9.5 * shh + 2.4),
         (hw / 2 + 10.5, hd / 2 + 10.5, 9.5 * shh + 10.5), h1 - 8.6, h1 - 12.0, thick=1.0, n=16)
