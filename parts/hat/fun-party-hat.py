"""Party hat: a striped cone leaning to the right with a pom-pom, perched on top of the hair.

Four stacked cone steps in two colours, base 21 cm wide, 10 cm long, tilted 26 degrees (the tilt keeps it inside the 16 cm headwear limit and makes it read as a cone, not a saucer). It does not hide the hair (the cone is
narrower than the head, so the hair shows round it). Round 1212 (W20): the cone stands 2 cm higher (on the hair, not
in it); bulky hair that still swallows it is listed in `conflicts`. Channel `main` and `stripe` are the two cone colours, `pom`
the ball at the tip.
"""

from mathutils import Matrix
from lib.hairfit import PARTY

META = dict(
    id='fun-party-hat', name='Party hat', category='hat', tags=['party', 'cone', 'tall-hat', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=PARTY,
    channels={'main': dict(label='Cone', default='#e8508f', family='cloth'),
              'stripe': dict(label='Stripe', default='#f6d44a', family='cloth'),
              'pom': dict(label='Pom-pom', default='#3fb6e8', family='cloth')},
)


def build(ctx):
    h1 = ctx.h1
    M = ctx.M_head
    head = ctx.part('head')
    c = (-3.5, -0.5, h1 + 3.8)
    # the whole cone is built upright round `c` and leaned to the right, so the tip ends above the crown
    Mt = M @ Matrix.Translation(c) @ Matrix.Rotation(0.45, 4, 'Y')
    steps = [(10.6, 7.2, 'main'), (7.2, 4.8, 'stripe'), (4.8, 2.6, 'main'), (2.6, 0.9, 'stripe')]
    z = 0.0
    for k, (r0, r1, col) in enumerate(steps):
        head.cyl('cone%d' % k, (0.0, 0.0, z), r0, 2.5, ctx.channel(col), M=Mt, seg=8, r2=r1)
        z += 2.5
    head.box('pom', (-2.3, -2.3, z - 0.4), (2.3, 2.3, z + 2.6), ctx.channel('pom'), M=Mt, rv=0.8, rt=0.8, seg=1)
