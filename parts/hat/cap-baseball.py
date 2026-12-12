"""Baseball cap: a roomy rounded crown, a flat brim and a button.

Round 1212 (W20): the cap no longer hides the hair. The crown is 4 cm off the skull with boxy corners and 8.8 cm over the
head top, so the hair dome sits inside it and the hair shows below the cap at the nape and over the ears. Tall or bulky
hair does not fit and is listed in `conflicts`. The fringe stays under the brim. Channel `main` is the crown and the brim,
`accent` the button and the brim's edge. Layer 2.
"""

from lib.hairfit import TALL_HAIR

META = dict(
    id='cap-baseball', name='Baseball cap', category='hat', tags=['cap', 'casual'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=TALL_HAIR,
    channels={'main': dict(label='Cap', default='#2f5d8a', family='cloth'),
              'accent': dict(label='Button and edge', default='#e8e6de', family='cloth')},
)


def build(ctx):
    hw, hd, h1, shh = ctx.hw, ctx.hd, ctx.h1, ctx.shh
    M = ctx.M_head
    main, accent = ctx.channel('main'), ctx.channel('accent')
    head = ctx.part('head')
    o = 4.0
    top = h1 + 8.8
    head.box('crown', (-hw / 2 - o, -hd / 2 - o, h1 - 8.6 * shh), (hw / 2 + o, hd / 2 + o, top), main, M=M,
             rv=9.5 * shh + o - 3.5, rt=9.0 * shh + o - 3.5, seg=2)
    head.box('button', (-1.2, -1.2, top - 0.3), (1.2, 1.2, top + 1.0), accent, M=M, rv=0.5, seg=1)
    # the brim: flat, tipped slightly down at the front, with a light edge
    head.box('brim', (-hw * 0.36, hd / 2 + o - 1.0, h1 - 8.6 * shh), (hw * 0.36, hd / 2 + o + 8.0, h1 - 6.6 * shh),
             main, M=M, rv=2.4, seg=1)
    head.box('brim-edge', (-hw * 0.36 + 0.3, hd / 2 + o + 7.4, h1 - 8.6 * shh - 0.2),
             (hw * 0.36 - 0.3, hd / 2 + o + 8.3, h1 - 6.4 * shh), accent, M=M, rv=0.6, seg=1)
