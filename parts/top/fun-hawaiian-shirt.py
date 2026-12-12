"""Hawaiian shirt: a loud short-sleeved shirt with an open camp collar and big flowers all over.

The shirt is the torso block with short sleeves (the same fit as the crew tee), an open V with the skin showing, two
wide flat lapels and a back collar. Five flowers, three on the front and two on the back, each a 7.2 cm square of petals
with a bright centre, stand 0.7 cm proud of the cloth; no painted print, so they work on every body. Channels: `main` the
cloth, `bloom` and `bloom2` the two flower colours (alternating, the centre of one is the petal of the other), `skin`
the bare arms and chest, bound to the character's skin.
"""

from lib.sleeves import sleeved_arms

META = dict(
    id='fun-hawaiian-shirt', name='Hawaiian shirt', category='top', tags=['shirt', 'hawaiian', 'short-sleeve', 'fun'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#1d8f9a', family='cloth'),
              'bloom': dict(label='Flowers A', default='#f2c230', family='cloth'),
              'bloom2': dict(label='Flowers B', default='#e8508f', family='cloth'),
              'skin': dict(label='Skin', default='#e8b592', family='skin')},
)

FRONT = [(-8.0, 14.0, 0), (8.5, 21.0, 1), (-8.5, 29.0, 1)]
BACK = [(-7.0, 15.0, 1), (6.5, 26.0, 0)]


def build(ctx):
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    main, skin = ctx.channel('main'), ctx.channel('skin')
    cols = (ctx.channel('bloom'), ctx.channel('bloom2'))
    torso = ctx.part('torso')
    M = ctx.M_torso
    torso.box('shirt', (-tw / 2, -td / 2, t0), (tw / 2, td / 2, t1), main, M=M, rv=3, rt=3, seg=1)
    # the open V: bare skin in the middle, a wide lapel each side
    torso.prism('vee', [(-3.2, t1 + 0.9), (3.2, t1 + 0.9), (0.0, t1 - 9.0)], td / 2 - 0.1, td / 2 + 0.4, skin, M=M)
    for sx in (-1, 1):
        torso.prism('lapel%d' % sx, [(sx * 2.6, t1 + 1.4), (sx * 11.0, t1 + 0.4), (sx * 6.6, t1 - 10.0)], td / 2 - 0.1, td / 2 + 0.9,
                    ctx.channel('main', 'l1'), M=M)
    torso.box('back-collar', (-tw / 2 + 5, -td / 2 - 0.5, t1 - 1.0), (tw / 2 - 5, -td / 2 + 3.0, t1 + 1.8), ctx.channel('main', 'l1'),
              M=M, rv=1.0, seg=1)
    for items, y0, y1, ya, yb in ((FRONT, td / 2, td / 2 + 0.7, td / 2 + 0.6, td / 2 + 1.1),
                                  (BACK, -td / 2 - 0.7, -td / 2, -td / 2 - 1.1, -td / 2 - 0.6)):
        for k, (x, z, c) in enumerate(items):
            zz = t1 - z
            torso.box('petal%d-%s' % (k, y0 > 0), (x - 3.6, y0, zz - 3.6), (x + 3.6, y1, zz + 3.6), cols[c], M=M)
            torso.box('heart%d-%s' % (k, y0 > 0), (x - 1.5, ya, zz - 1.5), (x + 1.5, yb, zz + 1.5), cols[1 - c], M=M)
    sleeved_arms(ctx, sleeve=main, hem=ctx.channel('main', 'd1'), bare=skin, skin=skin, short=0.5)
