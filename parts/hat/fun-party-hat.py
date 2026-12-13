"""Party hat: an upright striped cone with a pom-pom, standing on top of the hair.

Round 1212 (W21): the cone is 18 cm wide at the base and 12 cm tall, with the pom 15.6 cm over the skull (the check caps
headwear at 16 cm). Four colour bands of 3 cm each (cone, stripe, cone, stripe; the pink base shows on blond hair, a yellow one did not) so at least two bands read at room size,
an eight-sided cone so the silhouette is a clean triangle from every side, no tilt. It does not hide the hair: the
base sits 1 cm over the skull (on the hair dome; on a bald head it nearly touches the crown) and the cone is narrower
than the head, so the hair shows round it. Hair that still swallows or crowds it (bulk, buns, spikes, crests) is listed in
`conflicts`. Channel `main` and `stripe` are the two cone colours, `pom` the ball on the tip.
"""

from lib.hairfit import PARTY

META = dict(
    id='fun-party-hat', name='Party hat', category='hat', tags=['party', 'cone', 'tall-hat', 'fun'],
    author='room310', licence='CC0-1.0', layer=2, conflicts=PARTY,
    channels={'main': dict(label='Cone', default='#e8508f', family='cloth'),
              'stripe': dict(label='Stripe', default='#f6d44a', family='cloth'),
              'pom': dict(label='Pom-pom', default='#3fb6e8', family='cloth')},
)

R0, R1 = 9.6, 1.8                    # radius at the base and at the tip
BANDS = [(3.0, 'main'), (3.0, 'stripe'), (3.0, 'main'), (3.0, 'stripe')]


def build(ctx):
    h1 = ctx.h1
    M = ctx.M_head
    head = ctx.part('head')
    total = sum(h for h, _ in BANDS)
    z = h1 + 1.0
    for k, (hb, col) in enumerate(BANDS):
        r_lo = R0 + (R1 - R0) * (z - (h1 + 1.0)) / total
        r_hi = R0 + (R1 - R0) * (z + hb - (h1 + 1.0)) / total
        head.cyl('cone%d' % k, (0.0, -0.5, z), r_lo, hb, ctx.channel(col), M=M, seg=8, r2=r_hi)
        z += hb
    head.box('pom', (-2.6, -3.1, z - 1.2), (2.6, 2.1, z + 2.6), ctx.channel('pom'), M=M, rv=0.9, rt=0.9, seg=1)
