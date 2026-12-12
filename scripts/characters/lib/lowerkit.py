"""Helpers for the lower body: trousers, shorts, skirts and dresses (SDK helper for parts, runs in Blender).

Everything here takes the same matrix `M` as the other builders (`ctx.M_root` for the legs node,
`ctx.M_torso` for the torso). It adds no rig node and changes no shared SDK file, so parts that do not
import it keep their source hash.

- `side_x`: the x range of one leg box, grown or shrunk at its inner (towards the other leg) and outer edge.
- `leg_box`: a rounded leg box built from `side_x`.
- `loft`: a solid flared body (a skirt) through rounded-rectangle rings of different size and height.
- `pleats`: the same shape as a ring of wedge slabs that alternate between two colour groups, every
  other one pushed back at the hem, so the pixel pass draws folds.
- `dress_arms`: cheap arms for a one-piece (a dress owns its arms because it takes the `top` slot).
"""

import math

from .hair import rrect_azimuth
from .mesh import rbx


def side_x(sx, xa, xb, inner=0.0, outer=0.0):
    """x range of the leg box (xa, xb) of side `sx`; `inner` and `outer` grow the edge towards the other
    leg and the edge on the outside (negative shrinks)."""
    if sx > 0:
        return xa - inner, xb + outer
    return xa - outer, xb + inner


def leg_box(part, key, M, sx, base, y0, y1, z0, z1, group, inner=0.0, outer=0.0, r=1.4, rt=0.0):
    xa, xb = side_x(sx, base[0], base[1], inner, outer)
    rbx(part, key, M, (xa, y0, z0), (xb, y1, z1), group, r=r, rt=rt, seg=1)


def _ring(z, a, b, n, cy=0.0):
    r = max(0.4, min(a, b) * 0.62)
    pts = []
    for j in range(n):
        x, y = rrect_azimuth(2 * math.pi * j / n, a, b, r)
        pts.append((x, cy + y, z))
    return pts


def loft(part, key, M, group, levels, n=12, caps=True):
    """A closed flared solid. `levels` is a list of (z, half width a, half depth b[, centre y]) from the
    top down; every level is a rounded rectangle of n points (a multiple of 4)."""
    rings = [_ring(lv[0], lv[1], lv[2], n, lv[3] if len(lv) > 3 else 0.0) for lv in levels]
    part.tube(key, rings, group, M=M, closed=False, caps=caps)


def pleats(part, key, M, groups, levels, n=12, depth=0.13, zig=0.9):
    """A skirt of `n` wedge slabs round the same rounded rectangles as `loft`. Even slabs use groups[0],
    odd ones groups[1] and are pulled in towards the axis by `zig` at the last level (so they read as the
    folds between the pleats). `depth` is the slab thickness as a share of the ring size."""
    count = len(levels)
    outer = [_ring(lv[0], lv[1], lv[2], n, lv[3] if len(lv) > 3 else 0.0) for lv in levels]
    for j in range(n):
        j1 = (j + 1) % n
        rings = []
        for i in range(count):
            k = 1.0 if j % 2 == 0 else 1.0 - (1.0 - zig) * (i / max(1, count - 1))
            cy = levels[i][3] if len(levels[i]) > 3 else 0.0
            a = outer[i][j]
            b = outer[i][j1]

            def sc(p, f):
                return (p[0] * f, cy + (p[1] - cy) * f, p[2])

            ring = [sc(a, k), sc(b, k), sc(b, k * (1.0 - depth)), sc(a, k * (1.0 - depth))]
            rings.append(ring)
        part.tube('%s%d' % (key, j), rings, groups[j % 2], M=M, closed=False, caps=True)


def dress_arms(ctx, sleeve, skin, long_sleeve=False, cuff=None):
    """Both arms of a one-piece: plain boxes only (a dress has to stay under the 300 triangle budget).
    Short sleeves end at the elbow and leave the forearm bare; long sleeves cover the arm to the wrist.
    `cuff` is an optional material group for a band at the wrist of long sleeves."""
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        xo = ctx.arm_x(sx)
        M = ctx.M_arm(sx)
        key = 'arm%d' % sx
        if ctx.seated:
            xh = sx * 10.5
            fz = ctx.armZ - 76.5
            z_elbow = min(77, t1 - 6)
            fa = sleeve if long_sleeve else skin
            rbx(arm, key + 'ua', M, (xo - aw / 2 - 0.3, -aw / 2 - 0.3, z_elbow), (xo + aw / 2 + 0.3, aw / 2 + 2.3, t1 - 0.5),
                sleeve, r=1.4, rt=0.0, seg=1)
            arm.box(key + 'fa', (xo - aw / 2, 0.0, 76.5 + fz), (xo + aw / 2, 18, 76.5 + fz + aw), fa, M=M)
            arm.box(key + 'fa2', (min(xo, xh * 1.25) - aw / 2 + 1, 16, 77 + fz),
                    (max(xo, xh * 1.25) + aw / 2 - 1, 27, 77 + fz + aw - 1), fa, M=M)
            arm.box(key + 'hand', (xh - 3.6, 25.5, 77.0 + fz), (xh + 3.6, 35.0, max(81 + fz, 82.0 + fz)), skin, M=M)
            continue
        zlo, zhi = t1 - th * 0.85, t1 - 0.5
        if long_sleeve:
            rbx(arm, key + 'ua', M, (xo - aw / 2 - 0.3, -aw / 2 - 0.3, zlo), (xo + aw / 2 + 0.3, aw / 2 + 0.3, zhi),
                sleeve, r=1.4, rt=0.0, seg=1)
            if cuff:
                arm.box(key + 'cuff', (xo - aw / 2 - 0.5, -aw / 2 - 0.5, zlo), (xo + aw / 2 + 0.5, aw / 2 + 0.5, zlo + 2.4),
                        cuff, M=M)
        else:
            elbow = zlo + (zhi - zlo) * 0.48
            rbx(arm, key + 'ua', M, (xo - aw / 2 - 0.3, -aw / 2 - 0.3, elbow), (xo + aw / 2 + 0.3, aw / 2 + 0.3, zhi),
                sleeve, r=1.4, rt=0.0, seg=1)
            arm.box(key + 'ba', (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, elbow + 1.0), skin, M=M)
        arm.box(key + 'hand', (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, M=M)


# ---------------------------------------------------------------------------------- shoes

def foot(ctx):
    """The foot frame of the reference body, as `sneakers-low` lays it out (cm, person frame, floor at z = 0):
    `y0` heel, `y1` toe, `top` the ankle line where the trousers end, `base` the floor under the sole, and the
    x margin `m` of the foot box beyond the leg box. `shaft_y` is the y range of the shin above the foot."""
    td, s = ctx.td, ctx.s
    if ctx.seated:
        return dict(y0=td / 2 + 11 * s, y1=td / 2 + 29 * s, top=10.0, base=0.5, m=0.5,
                    shaft_y=(td / 2 + 13.3 * s, td / 2 + 21.7 * s))
    return dict(y0=-td / 2 + 0.5, y1=td / 2 + 7 * s, top=8.0, base=0.0, m=0.6, shaft_y=(-td / 2 + 1.8, td / 2 - 1.8))


def foot_x(ctx, sx, inner=None, outer=None):
    """x range of the foot box of side `sx`: the leg box grown by the margin (inner towards the other foot)."""
    f = foot(ctx)
    xa, xb = ctx.leg_x(sx)
    return side_x(sx, xa, xb, f['m'] if inner is None else inner, f['m'] if outer is None else outer)


def wedge(part, key, M, group, x0, x1, y0, y1, bot0, top0, bot1, top1):
    """A solid slab whose bottom and top slope along y: heights (bot, top) at y0 (heel) and at y1 (toe)."""
    def ring(y, bot, top):
        return [(x0, y, bot), (x1, y, bot), (x1, y, top), (x0, y, top)]
    part.tube(key, [ring(y0, bot0, top0), ring(y1, bot1, top1)], group, M=M, closed=False, caps=True)
