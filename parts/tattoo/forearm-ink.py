"""Forearm ink: a watch band, a sun burst, a coiled snake and two thin lines, painted on a bare arm.

Wrapped from Lorenzo's inked left arm of the legacy export. The picture is a painter in
src/lib/characters/paint/lorenzo.ts (`TATTOOS`, keyed by this id); the part is the skin-coloured sleeve
that carries it, 0.06 cm outside the bare arm and shaped like it (the same rounded boxes the arm
uses), with UVs along the arm from the wrist (the watch) to above the elbow (the two lines): seated it
covers the forearm that lies on the desk, standing the whole bare arm from the wrist to the sleeve hem.
In the mug pose the arm is the legacy swept tube of `short_arm` (the tee ships it as `arm-l@mug`); the
shell is that tube again, 0.06 cm wider, with the picture wrapped along it the way the legacy glb did.
Option `side` bakes one variant per arm. Worn through `tattoos: [{ id, side, color }]`, never through
`wear`. It needs a bare forearm (a short sleeve or none): over a long sleeve it would float on the cloth.
"""

from mathutils import Vector

from lib.arm import short_arm
from lib.mesh import rbx
from lib.legacy_tess import fixed_diagonal
from lib.tex import ELBOW_V

META = dict(
    id='forearm-ink', name='Forearm ink', category='tattoo', tags=['tattoo', 'forearm', 'snake', 'watch'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1,
    options={'side': ['left', 'right']},
    poses=['seated', 'stand', 'mug'],
    channels={},
)

GROW = 0.06
SHORT_SLEEVE = 0.45


def lay_along(arm, cell, p0, p1, vrange):
    """`uv_along` with the bounds of the bare arm under the shell, so the picture wraps exactly as the
    legacy arm's did (the shell is GROW bigger on every side)."""
    lo, hi = arm.last_bounds
    bounds = ([lo[i] + GROW for i in range(3)], [hi[i] - GROW for i in range(3)])
    arm.uv_along(cell, p0, p1, vrange, bounds=bounds)


def build(ctx, side='left'):
    sx = -1 if side == 'left' else 1
    arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
    M = ctx.M_arm(sx)
    aw = ctx.aw
    xo = ctx.arm_x(sx)
    cell = 'extras.tattoo-l' if sx < 0 else 'extras.tattoo-r'
    g = GROW
    if ctx.pose == 'mug':
        # the swept tube of the mug pose, tube only, GROW wider; the picture wraps the bare tube
        look = dict(short_sleeve=SHORT_SLEEVE, skin='skin', hand_scale=1.0)
        short_arm(arm, 'ink', sx, aw, ctx.atlas, ctx.atlas, ctx.atlas, 0.45, look, False, 'mug', ctx.th,
                  ctx.shoulder_z, ctx.M, grow=GROW, tube_only=True, ink_cell=cell)
        fixed_diagonal(ctx)
        return
    if ctx.seated:
        fz = ctx.armZ - 76.5
        xh = sx * 10.5
        fa_top = 76.5 + fz + aw
        fa2_top = 77 + fz + aw - 1
        along = (M @ Vector((xo, 26, 80)), M @ Vector((xo, 0, 80)), (0.10, ELBOW_V))
        rbx(arm, 'ink-fa', M, (xo - aw / 2 - g, 0.0, 76.5 + fz - g), (xo + aw / 2 + g, 18, fa_top + g),
            ctx.atlas, r=1.5, seg=1)
        lay_along(arm, cell, *along)
        rbx(arm, 'ink-fa2', M, (min(xo, xh * 1.25) - aw / 2 + 1 - g, 16, 77 + fz - g),
            (max(xo, xh * 1.25) + aw / 2 - 1 + g, 27, fa2_top + g), ctx.atlas, r=1.5, seg=1)
        lay_along(arm, cell, *along)
    else:
        zlo, zhi = ctx.t1 - ctx.th * 0.85, ctx.t1 - 0.5
        elbow = zlo + (zhi - zlo) * 0.48
        zs = zhi - (zhi - elbow) * SHORT_SLEEVE
        rbx(arm, 'ink-ba', M, (xo - aw / 2 - g, -aw / 2 - g, zlo), (xo + aw / 2 + g, aw / 2 + g, zs + 1.0),
            ctx.atlas, r=1.5, rt=0, seg=1)
        lay_along(arm, cell, M @ Vector((xo, 0, zlo)), M @ Vector((xo, 0, zs)), (0.0, 1.0))
    fixed_diagonal(ctx)
