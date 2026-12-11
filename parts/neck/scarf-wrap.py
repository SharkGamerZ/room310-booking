"""Chunky scarf: a thick wrap that lies on the shoulders and the upper chest, one end hanging down the front.

Everything is in the torso node, so it breathes with the chest. The wrap sits 2.6 cm outside the
torso block, outside the 2.2 cm jacket band, from 10 cm under the shoulder line to just under the
chin: the head overhangs the neck, so only a deep wrap shows from the room camera. A beard that hangs below the jaw
would clip through the wrap, so the part `hides` the `beard-chin` sub-mesh. Channel `main` is the
scarf, `accent` the stripes on the end.
"""

from lib.bands import rrect_band

META = dict(
    id='scarf-wrap', name='Chunky scarf', category='neck', tags=['scarf', 'warm'],
    author='room310', licence='CC0-1.0', layer=3, slot=['neck-a'], hides=['beard-chin'],
    channels={'main': dict(label='Scarf', default='#b5483a', family='cloth'),
              'accent': dict(label='End stripe', default='#efe7d6', family='cloth')},
)


def build(ctx):
    t1, tw, td = ctx.t1, ctx.tw, ctx.td
    M = ctx.M_torso
    torso = ctx.part('torso')
    g = 2.6
    rrect_band(torso, 'wrap', M, ctx.channel('main'), tw / 2 + g, td / 2 + g, 3.0 + g, t1 - 10.0, t1 + 2.2, lip=0, n=24)
    # the end that hangs over the chest, in front of the wrap
    y0, y1 = td / 2 + g, td / 2 + g + 1.2
    torso.box('end', (-6.0, y0, t1 - 22.0), (-0.8, y1, t1 - 9.0), ctx.channel('main'), M=M, rv=0.6, seg=1)
    torso.box('stripe', (-6.1, y0 + 0.1, t1 - 18.8), (-0.7, y1 + 0.2, t1 - 17.0), ctx.channel('accent'), M=M)
    torso.box('stripe2', (-6.1, y0 + 0.1, t1 - 15.0), (-0.7, y1 + 0.2, t1 - 13.2), ctx.channel('accent'), M=M)
