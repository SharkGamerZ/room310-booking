"""Big party sunglasses: two fat dark lenses in a bright frame, a thick bridge and short arms.

Each lens is a rounded plate 8.8 cm wide and 8.6 cm tall (the painted eye is 2.2 cm), so from the room camera the
eyes become one dark band with a coloured edge. Channel `frame` is the rim and the arms, `lens` the glass.
"""

from lib.funkit import Face, rrect, grow, plate, temples

META = dict(
    id='fun-shades-big', name='Big sunglasses', category='eyewear', tags=['glasses', 'sunglasses', 'fun'],
    author='room310', licence='CC0-1.0', layer=2,
    channels={'frame': dict(label='Frame', default='#e8508f', family='frame'),
              'lens': dict(label='Lens', default='#1b1b24', family='cloth')},
)


def build(ctx):
    F = Face(ctx)
    head = ctx.part('head')
    M = ctx.M_head
    frame, lens = ctx.channel('frame'), ctx.channel('lens')
    y = F.face_y
    z = F.eye_z - 0.1
    for sx in (-1, 1):
        outline = rrect(sx * 5.05, z, 8.8, 8.6, 2.6)
        plate(head, 'rim%d' % sx, M, frame, grow(outline, 1.3), y + 0.15, y + 1.0)
        plate(head, 'lens%d' % sx, M, lens, outline, y + 0.9, y + 1.6)
    head.box('bridge', (-1.8, y + 0.15, z + 1.6), (1.8, y + 1.3, z + 3.6), frame, M=M)
    temples(head, M, frame, F, z + 2.4, 9.6, half=0.4, back=3.0, off=0.7)
