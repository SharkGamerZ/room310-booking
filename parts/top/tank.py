"""Tank top: a fitted sleeveless top with wide armholes and a scoop neck, bare arms and shoulders.

A skin torso block sits under the shell (so the armholes and the neckline show skin); the shell is
0.5 cm outside the body with two armhole cuts at the sides and a scoop at the front. Channel `main` is
the cloth, `trim` the neck and armhole edge (a thin band), `skin` the body, the arms and the hands.
"""

from lib import topkit

META = dict(
    id='tank', name='Tank top', category='top', tags=['tank', 'sleeveless', 'scoop'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#d9d6cc', family='cloth'),
        'trim': dict(label='Neck and armhole edge', default='#b7b3a6', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    main, trim, skin = ctx.channel('main'), ctx.channel('trim'), ctx.channel('skin')
    torso = ctx.part('torso')
    M = ctx.M_torso
    tw, td, t0, t1 = ctx.tw, ctx.td, ctx.t0, ctx.t1
    o = 0.5
    # bare torso under the shell: its rim shows through the armholes and the neckline
    torso.box('bare', (-tw / 2, -td / 2, t0), (tw / 2, td / 2, t1), skin, M=M, rv=3.0, rt=3.0, seg=1)
    ah = tw / 2 - 5.6
    cuts = []
    for sx in (-1, 1):
        a, b = sorted((sx * ah, sx * (tw / 2 + o + 2.0)))
        cuts.append(((a, -td / 2 - o - 1.0, t1 - 13.5), (b, td / 2 + o + 1.0, t1 + 1.0)))
    cuts.append(((-7.0, 0.0, t1 - 9.0), (7.0, td / 2 + o + 1.0, t1 + 1.0)))
    cuts.append(((-6.4, -td / 2 - o - 1.0, t1 - 3.2), (6.4, 0.0, t1 + 1.0)))
    topkit.shell(ctx, main, o=o, z1=t1 + 0.2, cuts=cuts)
    # a thin lighter edge along the front scoop
    torso.prism('scoop', [(-7.2, t1 + 0.0), (7.2, t1 + 0.0), (6.6, t1 - 9.2), (-6.6, t1 - 9.2)],
                td / 2 + o - 0.05, td / 2 + o + 0.12, trim, M=M)
    torso.prism('scoopin', [(-5.6, t1 + 0.0), (5.6, t1 + 0.0), (5.0, t1 - 7.4), (-5.0, t1 - 7.4)],
                td / 2 + o - 0.05, td / 2 + o + 0.22, skin, M=M)
    topkit.arms(ctx, main, skin, bare=skin, reach='none')
