"""Bear backpack: a round cuddly pack with two round ears on top and a bear face on the back, 14 cm snout.

Standing it hangs on the back with two straps (the face looks away from the wearer, so people behind see it); seated
it stands on the floor beside the chair like the plain backpack (`seated: floor`, the `legs` node). Channel `main` is the fur,
`face` the muzzle and the inner ears, `dark` the eyes, the nose and the straps.
"""

from lib.mesh import rbx

META = dict(
    id='fun-backpack-bear', name='Bear backpack', category='bag', tags=['bag', 'backpack', 'bear', 'fun'],
    author='room310', licence='CC0-1.0', layer=4, seated='floor',
    channels={'main': dict(label='Fur', default='#a8744a', family='cloth'),
              'face': dict(label='Muzzle', default='#ecd9b8', family='cloth'),
              'dark': dict(label='Eyes and straps', default='#2b2420', family='cloth')},
)


def pack(legs, M, main, face, dark, x, y, z0, w, d, h, out):
    """The pack centred on (x, y); `out` (+1 or -1) is the side the bear face looks to."""
    rbx(legs, 'bag', M, (x - w / 2, y - d / 2, z0), (x + w / 2, y + d / 2, z0 + h), main, r=5.5, rt=6.0, seg=1)
    for sx in (-1, 1):
        rbx(legs, 'ear%d' % sx, M, (x + sx * w * 0.30 - 4.5, y - 3.0, z0 + h - 1.0), (x + sx * w * 0.30 + 4.5, y + 3.0, z0 + h + 7.0),
            main, r=2.5, rt=3.0, seg=1)

    yf = y + out * d / 2
    y0, y1 = sorted((yf, yf + out * 1.8))
    legs.box('muzzle', (x - 5.0, y0, z0 + h * 0.38), (x + 5.0, y1, z0 + h * 0.62), face, M=M, rv=1.2, seg=1)
    ya, yb = sorted((yf + out * 1.5, yf + out * 2.4))
    legs.box('nose', (x - 1.8, ya, z0 + h * 0.52), (x + 1.8, yb, z0 + h * 0.60), dark, M=M)
    for sx in (-1, 1):
        ya, yb = sorted((yf, yf + out * 1.2))
        legs.box('eye%d' % sx, (x + sx * 6.6 - 1.4, ya, z0 + h * 0.70), (x + sx * 6.6 + 1.4, yb, z0 + h * 0.80), dark, M=M)


def build(ctx):
    main, face, dark = ctx.channel('main'), ctx.channel('face'), ctx.channel('dark')
    legs = ctx.part('legs')
    M = ctx.M_root
    td, t0, t1 = ctx.td, ctx.t0, ctx.t1
    if ctx.seated:
        pack(legs, M, main, face, dark, -36.0, 4.0, 0.0, 28.0, 16.0, 36.0, 1)
    else:
        pack(legs, M, main, face, dark, 0.0, -td / 2 - 9.0, t0 + 3.0, 28.0, 16.0, 32.0, -1)
        for sx in (-1, 1):
            legs.box('strap%d' % sx, (sx * 6.4 - 1.8, td / 2 + 2.3, t1 - 18.0), (sx * 6.4 + 1.8, td / 2 + 3.2, t1 - 0.8), dark, M=M)
            legs.box('over%d' % sx, (sx * 6.4 - 1.8, -td / 2 - 2.0, t1 + 0.9), (sx * 6.4 + 1.8, td / 2 + 3.2, t1 + 1.9), dark, M=M)
