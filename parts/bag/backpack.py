"""Backpack: worn on the back with two shoulder straps when standing, on the floor beside the chair when seated.

`seated: floor` in META says the bag leaves the body when the person sits. The glb does it with the
`legs` node, the one rig node that has a separate seated and standing variant and does not
breathe or turn: `legs@seated` holds the bag on the floor beside the left side of the chair,
`legs@stand` holds the bag on the back and the straps on the chest (2.6 cm out, over a jacket).
Channel `main` is the bag, `accent` the pocket, the straps and the zip.
"""

from lib.mesh import rbx

META = dict(
    id='backpack', name='Backpack', category='bag', tags=['bag', 'backpack'],
    author='room310', licence='CC0-1.0', layer=4, seated='floor',
    channels={'main': dict(label='Bag', default='#c9702f', family='cloth'),
              'accent': dict(label='Pocket and straps', default='#33353a', family='cloth')},
)


def body(legs, M, main, accent, x, y, z0, w, d, h):
    """The bag itself, a rounded block with a front pocket and a zip, centred on (x, y)."""
    rbx(legs, 'bag', M, (x - w / 2, y - d / 2, z0), (x + w / 2, y + d / 2, z0 + h), main, r=3.0, rt=3.5, seg=1)
    legs.box('pocket', (x - w * 0.36, y + d / 2 - 0.2, z0 + 1.5), (x + w * 0.36, y + d / 2 + 2.0, z0 + h * 0.46),
             accent, M=M, rv=1.2, seg=1)
    legs.box('zip', (x - w * 0.34, y + d / 2 - 0.1, z0 + h * 0.56), (x + w * 0.34, y + d / 2 + 0.3, z0 + h * 0.60),
             accent, M=M)
    legs.box('handle', (x - 2.4, y - 1.5, z0 + h - 0.2), (x + 2.4, y + 1.5, z0 + h + 1.8), accent, M=M, rv=0.6, seg=1)


def build(ctx):
    main, accent = ctx.channel('main'), ctx.channel('accent')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, t0, t1 = ctx.td, ctx.t0, ctx.t1
    if ctx.seated:
        # on the floor (z = 0 is the floor), beside the chair, leaning a little back
        body(legs, M, main, accent, -36.0, 4.0, 0.0, 30.0, 17.0, 38.0)
    else:
        body(legs, M, main, accent, 0.0, -td / 2 - 9.0, t0 + 3.0, 30.0, 17.0, 34.0)
        for sx in (-1, 1):
            # a strap over the shoulder and down the chest, outside the 2.2 cm jacket band
            legs.box('strap%d' % sx, (sx * 6.4 - 1.6, td / 2 + 2.3, t1 - 18.0), (sx * 6.4 + 1.6, td / 2 + 3.2, t1 - 0.8),
                     accent, M=M)
            legs.box('over%d' % sx, (sx * 6.4 - 1.6, -td / 2 - 2.0, t1 + 0.9), (sx * 6.4 + 1.6, td / 2 + 3.2, t1 + 1.9),
                     accent, M=M)
