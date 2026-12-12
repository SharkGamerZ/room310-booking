"""Heart-shaped party shades: two big hearts, point down, in a bright tint with a white rim.

Each heart is 8.8 cm wide and 8 cm tall plate on the face. Channel `lens` is the tint, `frame` the rim, the bridge
and the arms.
"""

from lib.funkit import Face, heart, grow, plate, temples

META = dict(
    id='fun-heart-shades', name='Heart shades', category='eyewear', tags=['glasses', 'sunglasses', 'heart', 'fun'],
    author='room310', licence='CC0-1.0', layer=2,
    channels={'lens': dict(label='Lens', default='#ff4d94', family='cloth'),
              'frame': dict(label='Rim', default='#f6f2ea', family='frame')},
)


def build(ctx):
    F = Face(ctx)
    head = ctx.part('head')
    M = ctx.M_head
    frame, lens = ctx.channel('frame'), ctx.channel('lens')
    y = F.face_y
    z = F.eye_z + 0.2
    for sx in (-1, 1):
        outline = heart(sx * 5.2, z, 8.8, 8.2)
        plate(head, 'rim%d' % sx, M, frame, grow(outline, 0.8), y + 0.15, y + 0.9)
        plate(head, 'lens%d' % sx, M, lens, outline, y + 0.8, y + 1.5)
    head.box('bridge', (-1.4, y + 0.15, z + 1.4), (1.4, y + 1.1, z + 2.8), frame, M=M)
    temples(head, M, frame, F, z + 2.2, 9.5, half=0.35, back=3.0, off=0.7)
