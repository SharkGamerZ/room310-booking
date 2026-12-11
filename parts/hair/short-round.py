"""Short rounded crop with a straight fringe: a close shell round the head and three fringe locks.

Wrapped from the guest's `hair_taha` of the legacy export (the shared short crop shape, grey). A close shell
follows the rounded head at a small gap, and three short locks sit over the forehead. The fringe is the
`hair-fringe` sub-mesh a headband hides. Channel `main` is the hair.
"""

from lib.hair import fringe_row, hair_shell
from lib.legacy_tess import fixed_diagonal

META = dict(
    id='short-round', name='Short round crop', category='hair', tags=['short', 'crop', 'round'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    channels={'main': dict(label='Hair', default='#7a8896', family='hair')},
)


def build(ctx):
    M = ctx.M_head
    c = ctx.channel('main')
    geo = ctx.geo
    head = ctx.part('head')
    fringe = ctx.part('head', tag='hair-fringe')
    hair_shell(head, 'g', M, c, geo, o=1.0, top=1.6, back_z=0.14, front_z=0.84,
               side_z=0.62, crown=4)
    fringe_row(fringe, 'g', M, c, geo, [-8, 0, 8], [0.80, 0.82, 0.80], w=5.0, depth=2.5)
    fixed_diagonal(ctx)
