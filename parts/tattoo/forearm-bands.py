"""Forearm bands: a tattoo of three rings and a dotted line, painted into the atlas and shown on a forearm.

A tattoo has no look of its own: its picture is a painter in src/lib/characters/paint.ts (`TATTOOS`,
keyed by this id). The part is only the skin-coloured sleeve of the bare forearm that carries it, 0.15 cm
outside the arm, with UVs into the `extras.tattoo-l` or `extras.tattoo-r` cell. Option `side` bakes
one variant per arm. Worn through `tattoos: [{ id, side, color }]` in the look, never through `wear`.
It needs a bare forearm (a short sleeve or none): over a long sleeve it would float on the cloth.
"""

META = dict(
    id='forearm-bands', name='Forearm bands', category='tattoo', tags=['tattoo', 'forearm', 'lines'],
    author='room310', licence='CC0-1.0', layer=1,
    options={'side': ['left', 'right']},
    channels={},
)

GROW = 0.15


def build(ctx, side='left'):
    sx = -1 if side == 'left' else 1
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    M = ctx.M_arm(sx)
    aw = ctx.aw
    xo = ctx.arm_x(sx)
    cell = 'extras.tattoo-l' if sx < 0 else 'extras.tattoo-r'
    if ctx.seated:
        fz = ctx.armZ - 76.5
        z0, z1 = 76.5 + fz - GROW, 76.5 + fz + aw + GROW
        y0, y1 = 3.0, 17.4
        arm.box('ink', (xo - aw / 2 - GROW, y0, z0), (xo + aw / 2 + GROW, y1, z1), ctx.atlas, M=M)
        zc = (z0 + z1) / 2
        arm.uv_along(cell, M @ _vec((xo, y1, zc)), M @ _vec((xo, y0, zc)), (0.04, 0.96))
    else:
        zlo = ctx.t1 - ctx.th * 0.85
        z0, z1 = zlo + 0.6, zlo + 14.0
        arm.box('ink', (xo - aw / 2 - GROW, -aw / 2 - GROW, z0), (xo + aw / 2 + GROW, aw / 2 + GROW, z1),
                ctx.atlas, M=M)
        arm.uv_along(cell, M @ _vec((xo, 0, z0)), M @ _vec((xo, 0, z1)), (0.04, 0.96))


def _vec(point):
    from mathutils import Vector
    return Vector(point)
