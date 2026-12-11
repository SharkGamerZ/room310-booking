"""Seated and hanging arms with a sleeve, for tops and outerwear (SDK helper, runs in Blender).

`sleeved_arms(ctx, ...)` builds both arms of the current pose (`ctx.pose` is `seated` or `stand`) in
the arm nodes `arm-l` and `arm-r`: a sleeve, an optional darker hem band, the bare lower arm in the
`bare` group and the hand in the `skin` group. It is the box arm of `person()` (the tee path of its
`build_arm`: no tattoo, ribs or split sleeve) with the colours taken from channels. The mug and the
pointing arm are not built here: the assembler adds the mug, and the point pose is open (see
docs/characters/PARTS-SDK.md).
"""

from .mesh import rbx


def sleeved_arms(ctx, sleeve, hem=None, bare=None, skin=None, short=0.45, pad=0.45):
    """Both arms. `sleeve`, `hem`, `bare` and `skin` are material groups (ctx.channel(...));
    `short` is the share of the upper arm the sleeve covers, None for a long sleeve down to the wrist."""
    hem = hem or sleeve
    bare = bare or skin
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        _arm(ctx, arm, sx, sleeve, hem, bare, skin, short, pad)


def _arm(ctx, arm, sx, sleeve, hem, bare, skin, short, pad):
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    xo = ctx.arm_x(sx)
    M = ctx.M_arm(sx)
    key = 'arm%d' % sx
    if ctx.seated:
        xh = sx * 10.5
        fz = ctx.armZ - 76.5
        z_elbow = min(77, t1 - 6)
        fa_top = 76.5 + fz + aw
        fa2_top = 77 + fz + aw - 1
        hand_top = 81 + fz
        if short is not None:
            # the upper arm hangs along the side in the (one tone darker) tee, bare forearm on the desk
            rbx(arm, key + 'ua', M, (xo - aw / 2, -aw / 2, z_elbow),
                (xo + aw / 2, aw / 2 + 2, t1 - 0.5), hem, r=2, rt=3)
            rbx(arm, key + 'hem', M, (xo - aw / 2 - pad - 0.25, -aw / 2 - pad - 0.25, z_elbow - 0.3),
                (xo + aw / 2 + pad + 0.25, aw / 2 + pad + 0.7, z_elbow + 3.0), hem, r=1.0, seg=1)
            fa_group = bare
        else:
            rbx(arm, key + 'ua', M, (xo - aw / 2, -aw / 2, z_elbow),
                (xo + aw / 2, aw / 2 + 2, t1 - 0.5), sleeve, r=2, rt=3)
            fa_group = sleeve
        rbx(arm, key + 'fa', M, (xo - aw / 2, 0.0, 76.5 + fz), (xo + aw / 2, 18, fa_top), fa_group,
            r=1.5, seg=1)
        rbx(arm, key + 'fa2', M, (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77 + fz),
            (max(xo, xh * 1.25) + aw / 2 - 1, 27, fa2_top), fa_group, r=1.5, seg=1)
        rbx(arm, key + 'hand', M, (xh - 3.6, 25.5, 77.0 + fz),
            (xh + 3.6, 35.0, max(hand_top, 82.0 + fz)), skin, r=1.2, seg=1)
        return
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    if short is not None:
        elbow = zlo + (zhi - zlo) * 0.48
        zs = zhi - (zhi - elbow) * short
        yhi = aw / 2
        xa, xb = sorted((xo - sx * aw / 2, xo + sx * (aw / 2 + pad)))
        rbx(arm, key + 'ua', M, (xa, -aw / 2 - pad, zs), (xb, yhi + pad, zhi), sleeve, r=2, rt=3)
        hx0, hx1 = sorted((xo - sx * (aw / 2 + pad + 0.45), xo + sx * (aw / 2 + pad + 0.45)))
        rbx(arm, key + 'hem', M, (hx0, -aw / 2 - pad - 0.45, zs), (hx1, yhi + pad + 0.45, zs + 1.4),
            hem, r=0.8, seg=1)
        rbx(arm, key + 'ba', M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, yhi, zs + 1.0), bare,
            r=1.5, rt=0, seg=1)
    else:
        rbx(arm, key + 'ua', M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, zhi), sleeve,
            r=2, rt=3)
    rbx(arm, key + 'hand', M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, r=1.5,
        seg=1)
