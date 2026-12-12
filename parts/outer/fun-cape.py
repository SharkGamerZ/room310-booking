"""Hero cape: a long cloak that hangs from the shoulders down the back, fastened by two gold clasps at the neck.

Standing, the cape falls from the shoulders to the calves behind the wearer, flaring from 32 cm wide at the top to 50 cm at the
hem, with a contrasting lining stripe at the bottom; seated, it is cut off at the seat (it hangs between the body and the
chair back). A thick standing collar and the clasps are on the torso, the long panel is on the `legs` node (like the
backpack: it does not breathe, and it is the one node that has its own seated and standing shape). Does not touch the
sleeves. Channels: `main` the cloth, `lining` the hem stripe, `clasp` the clasps and the collar edge.
"""

from lib.bands import rrect_band

META = dict(
    id='fun-cape', name='Hero cape', category='outer', tags=['cape', 'cloak', 'costume', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, patterns=['plain'],
    channels={'main': dict(label='Cloth', default='#d43a3a', family='cloth'),
              'lining': dict(label='Hem stripe', default='#f2c230', family='cloth'),
              'clasp': dict(label='Clasps', default='#e8b930', family='frame')},
)


def build(ctx):
    main, lining, clasp = ctx.channel('main'), ctx.channel('lining'), ctx.channel('clasp')
    t0, t1, tw, td = ctx.t0, ctx.t1, ctx.tw, ctx.td
    torso = ctx.part('torso')
    M = ctx.M_torso
    g = 2.2
    rrect_band(torso, 'collar', M, main, tw / 2 + g, td / 2 + g, 4.0 + g, t1 - 3.4, t1 + 4.2, lip=0, n=16)
    for sx in (-1, 1):
        torso.box('clasp%d' % sx, (sx * 7.0 - 1.9, td / 2 + g - 1.0, t1 - 3.0), (sx * 7.0 + 1.9, td / 2 + g, t1 + 0.4), clasp, M=M, rv=0.6, seg=1)
    legs = ctx.part('legs')
    Mr = ctx.M_root
    y1, y0 = -td / 2 - 2.6, -td / 2 - 4.2
    if ctx.seated:
        zb = t0 + 2.0
    else:
        zb = 16.0
    height = t1 - zb
    top = 17.4
    bot = 25.0 + (0.0 if ctx.seated else 3.0)
    panel = [(-top, t1 + 0.8), (top, t1 + 0.8), (bot, zb + 3.6), (bot - 0.6, zb), (-bot + 0.6, zb), (-bot, zb + 3.6)]
    legs.prism('cape', panel, y0, y1, main, M=Mr)
    stripe = [(-bot, zb + 3.6), (bot, zb + 3.6), (bot - 0.6, zb), (-bot + 0.6, zb)]
    legs.prism('hem', stripe, y0 - 0.2, y1 + 0.2, lining, M=Mr)
    # the shoulder strap across the top of the panel, over the shoulders
    legs.box('yoke', (-top, y0, t1 - 0.8), (top, td / 2 + g, t1 + 1.4), main, M=Mr)
