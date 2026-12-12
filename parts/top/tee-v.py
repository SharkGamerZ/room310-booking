"""V-neck tee: a plain short-sleeve tee with a deep V of bare skin in a rib edge.

A torso shell 0.55 cm outside the body and short sleeves on the reference arms (a darker hem at
the sleeve end). The V is a skin wedge on the chest inside a slightly larger rib wedge, and the
back of the neck has a rib band. Channel `main` is the cloth, `trim` the neck rib and sleeve hem,
`skin` the wedge, the bare forearms and the hands.
"""

from lib import topkit

META = dict(
    id='tee-v', name='V-neck tee', category='top', tags=['tee', 'short-sleeve', 'v-neck'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#6f8fa8', family='cloth'),
        'trim': dict(label='Neck rib and hems', default='#587489', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    main, trim, skin = ctx.channel('main'), ctx.channel('trim'), ctx.channel('skin')
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo, hi = topkit.shell(ctx, main, o=0.55)
    t1, yf, tw = ctx.t1, hi[1], ctx.tw
    # the V: a rib wedge, then the skin wedge a hair proud of it
    torso.prism('vrib', [(-6.6, t1 + 0.05), (6.6, t1 + 0.05), (0.0, t1 - 12.0)], yf - 0.2, yf + 0.3, trim, M=M)
    torso.prism('vskin', [(-4.9, t1 + 0.1), (4.9, t1 + 0.1), (0.0, t1 - 9.4)], yf - 0.1, yf + 0.55, skin, M=M)
    torso.box('nape', (-tw / 2 + 6.5, lo[1] - 0.15, t1 - 2.4), (tw / 2 - 6.5, lo[1] + 3.6, t1 + 1.2), trim, M=M,
              rv=1.2, seg=1)
    topkit.arms(ctx, main, skin, cuff=trim, hem=trim, reach='short', pad=0.45)
