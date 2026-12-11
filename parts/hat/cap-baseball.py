"""Baseball cap: a rounded crown, a flat brim and a button. Hides the crown of the hair.

Worn over `hair-crown` (hidden by `hides`), the fringe and the shell round the ears stay. Channel
`main` is the crown and the brim, `accent` the button and the brim's edge. Layer 2, sits 1 cm
outside the hair shell.
"""

META = dict(
    id='cap-baseball', name='Baseball cap', category='hat', tags=['cap', 'casual'],
    author='room310', licence='CC0-1.0', layer=2, hides=['hair-crown'],
    channels={'main': dict(label='Cap', default='#2f5d8a', family='cloth'),
              'accent': dict(label='Button and edge', default='#e8e6de', family='cloth')},
)


def build(ctx):
    hw, hd, h1, shh = ctx.hw, ctx.hd, ctx.h1, ctx.shh
    M = ctx.M_head
    main, accent = ctx.channel('main'), ctx.channel('accent')
    head = ctx.part('head')
    o = 2.1
    top = h1 + 4.0
    head.box('crown', (-hw / 2 - o, -hd / 2 - o, h1 - 8.6 * shh), (hw / 2 + o, hd / 2 + o, top), main, M=M,
             rv=10.6 * shh, rt=10.0 * shh, seg=2)
    head.box('button', (-1.2, -1.2, top - 0.3), (1.2, 1.2, top + 1.0), accent, M=M, rv=0.5, seg=1)
    # the brim: flat, tipped slightly down at the front, with a light edge
    head.box('brim', (-hw * 0.36, hd / 2 + o - 1.0, h1 - 8.6 * shh), (hw * 0.36, hd / 2 + o + 8.0, h1 - 6.6 * shh),
             main, M=M, rv=2.4, seg=1)
    head.box('brim-edge', (-hw * 0.36 + 0.3, hd / 2 + o + 7.4, h1 - 8.6 * shh - 0.2),
             (hw * 0.36 - 0.3, hd / 2 + o + 8.3, h1 - 6.4 * shh), accent, M=M, rv=0.6, seg=1)
