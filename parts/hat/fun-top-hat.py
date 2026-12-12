"""Top hat: a tall straight crown, a flat brim and a bright hat band.

The crown is 25 cm wide and 14 cm tall on the flat of the skull, the brim 38 cm across, the band a different
colour. Hides the hair crown. Channel `main` is the felt, `band` the band.
"""

from lib.funkit import brim

META = dict(
    id='fun-top-hat', name='Top hat', category='hat', tags=['top-hat', 'formal', 'tall-hat', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, hides=['hair-crown'],
    channels={'main': dict(label='Felt', default='#1e1e24', family='cloth'),
              'band': dict(label='Band', default='#d4a62a', family='cloth')},
)


def build(ctx):
    h1 = ctx.h1
    M = ctx.M_head
    head = ctx.part('head')
    main, band = ctx.channel('main'), ctx.channel('band')
    head.box('crown', (-12.4, -11.2, h1 - 1.5), (12.4, 11.2, h1 + 13.6), main, M=M, rv=3.0, rt=1.6, seg=1)
    head.box('band', (-12.9, -11.7, h1 + 0.4), (12.9, 11.7, h1 + 4.4), band, M=M, rv=3.2, seg=1)
    brim(head, 'brim', M, main, (11.5, 10.3, 3.0), (19.8, 18.4, 8.0), h1 + 0.4, h1 + 0.7, thick=1.1, n=20)
