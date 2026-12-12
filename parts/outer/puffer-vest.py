"""Puffer vest: a sleeveless quilted vest, built as four stacked puffy bands with a high collar and a front zip.

Four horizontal bands, each a rounded block a little wider in the middle, so the quilting shows at room size.
Shell 2.0 cm outside the body, closed, no sleeves (the top's arms show). A standing collar and a zip tape. Channel
`main` is the puffer cloth, `trim` the collar lining and the armhole edge, `zip` the tape.
"""

from lib import topkit

META = dict(
    id='puffer-vest', name='Puffer vest', category='outer', tags=['vest', 'puffer', 'quilted', 'sleeveless', 'zip'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={
        'main': dict(label='Puffer', default='#d98a2e', family='cloth'),
        'trim': dict(label='Collar and edge', default='#2b2d33', family='cloth'),
        'zip': dict(label='Zip', default='#cfccc0', family='cloth'),
    },
)


def build(ctx):
    main, trim, zipc = ctx.channel('main'), ctx.channel('trim'), ctx.channel('zip')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    torso = ctx.part('torso')
    M = ctx.M_torso
    z_lo, z_hi = t0 - 1.5, t1 + 0.4
    n = 4
    step = (z_hi - z_lo) / n
    for k in range(n):
        o = 2.0 if k % 2 == 0 else 1.45
        # armholes: each band stops short of the arm column at the sides
        w = tw / 2 + o - (2.4 if k >= 2 else 0.0)
        torso.box('band%d' % k, (-w, -td / 2 - o, z_lo + k * step), (w, td / 2 + o, z_lo + (k + 1) * step + 0.25), main, M=M,
                  rv=3.2 if k else 3.4, rt=2.4, rb=1.4, seg=1)
    yf = td / 2 + 2.0
    torso.box('collar', (-tw / 2 + 5.0, -td / 2 - 1.6, t1 - 0.6), (tw / 2 - 5.0, yf - 0.6, t1 + 3.6), trim, M=M, rv=2.2,
              rt=1.2, seg=1, cuts=[((-3.4, 0.5, t1), (3.4, yf + 2.0, t1 + 5.0))])
    torso.box('tape', (-0.5, yf - 0.05, z_lo + 1.0), (0.5, yf + 0.4, t1 + 3.0), zipc, M=M)
