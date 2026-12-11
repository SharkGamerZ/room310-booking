"""A small ring at the lower lip, off centre.

Channel `metal` is the ring colour.
"""

META = dict(
    id='lip-ring', name='Lip ring', category='piercing', tags=['piercing', 'lip', 'jewellery'],
    author='room310', licence='CC0-1.0', layer=2, slot=['lip-piercing'],
    channels={'metal': dict(label='Metal', default='#d9d9d2', family='frame')},
)


def build(ctx):
    hd, h0, hh = ctx.hd, ctx.h0, ctx.hh
    M = ctx.M_head
    ctx.part('head').box('ring', (1.6, hd / 2 + 0.3, h0 + hh * 0.215), (3.2, hd / 2 + 1.3, h0 + hh * 0.255),
                         ctx.channel('metal'), M=M, rv=0.3, seg=1)
