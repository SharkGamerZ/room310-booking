"""Shared pieces of the variety tops and outer layers (stream W14, tasks N5 and N6; SDK helper, runs in Blender).

`shell` is a rounded torso block a little larger than the body, `arms` builds both arms of the current pose
(seated forearms on the desk, standing hanging) with a chosen sleeve length, an optional cuff band and an
optional stripe mapping. Everything is authored on the reference body like the older sleeves helper
(`lib/sleeves.py`) and scaled by the assembler, so the parts work on every body variant. No change to `sdk.py`.

Sleeve reach: `none` (bare arm), `short` and `elbow` (upper arm only, the sleeve ends at the elbow seated;
standing `short` ends a quarter of the way down and `elbow` half way), `three-quarter` (upper arm and the first forearm
box) and `long` (down to the wrist). Seated, the upper arm hangs along the side and the forearm lies on the
desk; standing the sleeve runs down the single hanging arm box.
"""

from mathutils import Vector

from .mesh import rbx

# One stripe cell of the atlas is 64 texels tall; a texel is this many centimetres of cloth, so a stripe
# period (8 texels) is 12 cm. At the room's 28 to 30 px per metre that is a 3.5 px period, which reads.
CM_PER_TEXEL = 1.5
CELL_CM = 64 * CM_PER_TEXEL
UV_FACES = dict(front='torso-front', back='torso-back', side='side', top='shoulder', bottom='side')


def shell(ctx, group, o=0.55, z0=None, z1=None, rv=3.2, rt=3.2, cuts=None, name='body', stripes=False,
          widen=0.0):
    """The torso block `o` cm outside the body. `z0` and `z1` are the hem and the top (hip plane up to
    the shoulders by default); `cuts` are the box cuts of `Part.box`; `stripes` samples the atlas rows
    with the stripe scale so rings line up with the sleeves; `widen` adds width at the hem only."""
    torso = ctx.part('torso')
    z0 = ctx.t0 if z0 is None else z0
    z1 = ctx.t1 if z1 is None else z1
    lo = (-ctx.tw / 2 - o - widen, -ctx.td / 2 - o, z0)
    hi = (ctx.tw / 2 + o + widen, ctx.td / 2 + o, z1)
    torso.box(name, lo, hi, group, M=ctx.M_torso, rv=rv, rt=rt, seg=1, cuts=cuts)
    if stripes:
        torso.uv_box(group, UV_FACES, bounds=torso.last_bounds, vrange=(0.0, (z1 - z0) / CELL_CM),
                     faces=torso.last_faces)
    return lo, hi


def _grow(lo, hi, pad, down=0.0):
    return ((lo[0] - pad, lo[1] - pad, lo[2] - pad - down), (hi[0] + pad, hi[1] + pad, hi[2] + pad))


def _seg(ctx, arm, key, M, lo, hi, group, pad, r=1.5, rt=None, stripes=None, p0=None, p1=None, down=0.0):
    """One arm box grown by `pad`. With `stripes` (a v offset in cell units) the sleeve cell is wrapped
    along the limb from p0 to p1 so the rings of a striped top go round the arm."""
    lo, hi = _grow(lo, hi, pad, down)
    rbx(arm, key, M, lo, hi, group, r=r, rt=rt, seg=1)
    if stripes is not None:
        a, b = Vector(p0), Vector(p1)
        span = (b - a).length / CELL_CM
        arm.uv_along('sleeve', M @ a, M @ b, (stripes, stripes + span), bounds=arm.last_bounds,
                     faces=arm.last_faces)


def arms(ctx, sleeve, skin, bare=None, cuff=None, reach='short', pad=0.45, cuff_h=1.6, stripes=False,
         roll=None, hem=None):
    """Both arms. `sleeve`, `skin`, `bare`, `cuff`, `hem` and `roll` are material groups (ctx.channel(...) or the
    atlas for a striped sleeve; `bare` is the skin of an uncovered forearm, default `skin`). `cuff`
    puts a band of that group at the sleeve end, `hem` colours the short-sleeve edge band, `roll` adds a
    rolled-up band at the elbow (three-quarter and long sleeves, seated forearm lying bare below it)."""
    bare = bare or skin
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        if ctx.seated:
            _seated(ctx, arm, sx, sleeve, skin, bare, cuff, reach, pad, cuff_h, stripes, roll, hem)
        else:
            _standing(ctx, arm, sx, sleeve, skin, bare, cuff, reach, pad, cuff_h, stripes, roll, hem)


def _seated(ctx, arm, sx, sleeve, skin, bare, cuff, reach, pad, cuff_h, stripes, roll, hem):
    aw, t1 = ctx.aw, ctx.t1
    xo = ctx.arm_x(sx)
    M = ctx.M_arm(sx)
    key = 'a%d' % sx
    xh = sx * 10.5
    fz = ctx.armZ - 76.5
    z_elbow = min(77, t1 - 6)
    covered = {'none': 0, 'short': 1, 'elbow': 1, 'three-quarter': 2, 'long': 3}[reach]
    ua_g = sleeve if covered >= 1 else bare
    fa_g = sleeve if covered >= 2 else bare
    fa2_g = sleeve if covered >= 3 else bare
    p = pad if covered else 0.0
    ua = ((xo - aw / 2, -aw / 2, z_elbow), (xo + aw / 2, aw / 2 + 2, t1 - 0.5))
    fa = ((xo - aw / 2, 0.0, 76.5 + fz), (xo + aw / 2, 18, 76.5 + fz + aw))
    fa2 = ((min(xo, xh * 1.25) - aw / 2 + 1, 16, 77 + fz), (max(xo, xh * 1.25) + aw / 2 - 1, 27, 77 + fz + aw - 1))
    s_ua = 0.0 if stripes else None
    _seg(ctx, arm, key + 'ua', M, ua[0], ua[1], ua_g, p, r=2, rt=3, stripes=s_ua if covered >= 1 else None,
         p0=(xo, 0, z_elbow), p1=(xo, 0, t1))
    if covered == 1 and (hem or cuff):
        # the edge of a short sleeve hangs at the elbow
        h = hem or cuff
        rbx(arm, key + 'hem', M, (xo - aw / 2 - p - 0.25, -aw / 2 - p - 0.25, z_elbow - 0.3),
            (xo + aw / 2 + p + 0.25, aw / 2 + p + 0.7, z_elbow + 3.0), h, r=1.0, seg=1)
    if covered >= 2:
        _seg(ctx, arm, key + 'fa', M, fa[0], fa[1], fa_g, p, r=1.5, stripes=0.0 if stripes else None,
             p0=(xo, 0, 76.5 + fz), p1=(xo, 18, 76.5 + fz))
    else:
        _seg(ctx, arm, key + 'fa', M, fa[0], fa[1], fa_g, 0.0, r=1.5)
    if covered >= 3:
        _seg(ctx, arm, key + 'fa2', M, fa2[0], fa2[1], fa2_g, p, r=1.5, stripes=0.0 if stripes else None,
             p0=(xo, 16, 77 + fz), p1=(xo, 27, 77 + fz))
    else:
        _seg(ctx, arm, key + 'fa2', M, fa2[0], fa2[1], fa2_g, 0.0, r=1.5)
    if cuff is not None and covered >= 2:
        # a band at the end of the last covered forearm box
        y1 = 18 if covered == 2 else 27
        box = fa if covered == 2 else fa2
        rbx(arm, key + 'cuff', M, (box[0][0] - p - 0.2, y1 - cuff_h, box[0][2] - p - 0.2),
            (box[1][0] + p + 0.2, y1 + (0.2 if covered == 3 else 0.0), box[1][2] + p + 0.2), cuff, r=1.2, seg=1)
    if roll is not None and covered >= 2:
        # a rolled-up cuff: a thick band just below the elbow where the sleeve ends
        rbx(arm, key + 'roll', M, (xo - aw / 2 - p - 0.5, 0.0, 76.5 + fz - p - 0.5),
            (xo + aw / 2 + p + 0.5, 4.2, 76.5 + fz + aw + p + 0.5), roll, r=1.6, seg=1)
    rbx(arm, key + 'hand', M, (xh - 3.6, 25.5, 77.0 + fz), (xh + 3.6, 35.0, max(81.0 + fz, 82.0 + fz)), skin,
        r=1.2, seg=1)


def _standing(ctx, arm, sx, sleeve, skin, bare, cuff, reach, pad, cuff_h, stripes, roll, hem):
    aw, t1, th, s = ctx.aw, ctx.t1, ctx.th, ctx.s
    xo = ctx.arm_x(sx)
    M = ctx.M_arm(sx)
    key = 'a%d' % sx
    zlo, zhi = t1 - th * 0.85, t1 - 0.5
    cover = {'none': None, 'short': 0.234, 'elbow': 0.5, 'three-quarter': 0.72, 'long': 1.0}[reach]
    zs = zhi if cover is None else (zlo if cover >= 1.0 else zhi - (zhi - zlo) * cover)
    if cover is not None:
        lo, hi = (xo - aw / 2, -aw / 2, zs), (xo + aw / 2, aw / 2, zhi)
        _seg(ctx, arm, key + 'ua', M, lo, hi, sleeve, pad, r=2, rt=3, stripes=0.0 if stripes else None,
             p0=(xo, 0, zs), p1=(xo, 0, zhi))
        if hem is not None or cuff is not None:
            h = (cuff if cover >= 0.7 else (hem or cuff))
            rbx(arm, key + 'hem', M, (xo - aw / 2 - pad - 0.3, -aw / 2 - pad - 0.3, zs - 0.15),
                (xo + aw / 2 + pad + 0.3, aw / 2 + pad + 0.3, zs + cuff_h), h, r=1.0, seg=1)
        if cover < 1.0:
            rbx(arm, key + 'ba', M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, zs + 1.0), bare, r=1.5,
                rt=0, seg=1)
    else:
        rbx(arm, key + 'ua', M, (xo - aw / 2, -aw / 2, zlo), (xo + aw / 2, aw / 2, zhi), bare, r=2, rt=3,
            seg=1)
    if roll is not None and cover is not None and cover > 0.5:
        rbx(arm, key + 'roll', M, (xo - aw / 2 - pad - 0.5, -aw / 2 - pad - 0.5, zs - 0.3),
            (xo + aw / 2 + pad + 0.5, aw / 2 + pad + 0.5, zs + 3.6), roll, r=1.6, seg=1)
    rbx(arm, key + 'hand', M, (xo - 3, -3, zlo - 6.5 * s), (xo + 3, 3, zlo + 0.5), skin, r=1.5, seg=1)


# ----------------------------------------------------------------------------------------------- outer layers

def outer_shell(ctx, group, o=1.7, z0=None, z1=None, gap=0.0, rv=3.0, rt=3.0, name='shell'):
    """The torso block of an outer layer `o` cm outside the body (band 1.2 to 2.2). `gap` is the half width
    of an open front (0 closes it); the default hem hangs 2 cm below the hip plane like `jacket-open`."""
    torso = ctx.part('torso')
    z0 = ctx.t0 - 2.0 if z0 is None else z0
    z1 = ctx.t1 + 0.8 if z1 is None else z1
    td = ctx.td
    cuts = [((-gap, td / 2, z0 - 3), (gap, td / 2 + o + 3, z1 + 3))] if gap > 0 else None
    lo = (-ctx.tw / 2 - o, -td / 2 - o, z0)
    hi = (ctx.tw / 2 + o, td / 2 + o, z1)
    torso.box(name, lo, hi, group, M=ctx.M_torso, rv=rv, rt=rt, seg=1, cuts=cuts)
    return lo, hi


def outer_arms(ctx, main, cuff=None, infl=1.5, cuff_h=1.8, reach='long', cuff_pad=0.2):
    """Sleeves of an outer layer, 1.5 cm outside the arms and without hands (the top's hands come out of the
    cuffs). `reach='none'` builds nothing (a vest). Same geometry as `jacket-open`."""
    if reach == 'none':
        return
    aw = ctx.aw + 2 * infl
    t1 = ctx.t1
    for sx in (-1, 1):
        arm = ctx.part('arm-l' if sx < 0 else 'arm-r')
        xo = ctx.arm_x(sx)
        Ma = ctx.M_arm(sx)
        if ctx.seated:
            fz = ctx.armZ - 76.5
            z_elbow = min(77, t1 - 6)
            rbx(arm, 'ua%d' % sx, Ma, (xo - aw / 2, -aw / 2, z_elbow - 0.5), (xo + aw / 2, aw / 2 + 2, t1 + 0.3),
                main, r=2, rt=3)
            arm.box('fa%d' % sx, (xo - aw / 2, -aw / 2 + 1, 76.5 + fz - infl),
                    (xo + aw / 2, 26.0, 76.5 + fz + ctx.aw + infl), main, M=Ma, rv=1.2, seg=1)
            if cuff is not None:
                arm.box('cuff%d' % sx, (xo - aw / 2 - cuff_pad, 26.6 - cuff_h, 76.5 + fz - infl - cuff_pad),
                        (xo + aw / 2 + cuff_pad, 26.6, 76.5 + fz + ctx.aw + infl + cuff_pad), cuff, M=Ma)
        else:
            zlo, zhi = t1 - ctx.th * 0.85, t1 + 0.3
            rbx(arm, 'ua%d' % sx, Ma, (xo - aw / 2, -aw / 2, zlo + 1.6), (xo + aw / 2, aw / 2, zhi), main, r=2,
                rt=3)
            if cuff is not None:
                arm.box('cuff%d' % sx, (xo - aw / 2 - cuff_pad, -aw / 2 - cuff_pad, zlo),
                        (xo + aw / 2 + cuff_pad, aw / 2 + cuff_pad, zlo + cuff_h), cuff, M=Ma, rv=1.0, seg=1)


def pocket(ctx, group, x0, x1, z0, z1, y, lift=0.4):
    """A flat patch (pocket, flap, panel) on the front at depth `y`."""
    ctx.part('torso').box('pocket', (x0, y - 0.1, z0), (x1, y + lift, z1), group, M=ctx.M_torso)


def front_buttons(ctx, group, y, zs, x=0.0, size=0.55):
    for k, z in enumerate(zs):
        ctx.part('torso').box('fbtn%d' % k, (x - size, y, z - size), (x + size, y + 0.45, z + size), group,
                              M=ctx.M_torso)


def hood_back(ctx, group, o=1.7, rise=5.0, depth=4.2, half=7.5, name='hood'):
    """A hood bunched behind the neck: a rounded block that sits on the shoulders under the back of the head.
    It lives in the `head` node (the torso band check allows no more than 2.2 cm of depth), so it keeps
    its place behind the neck when the head turns; `rise` is how far it climbs behind the skull, `depth` how
    far it stands out behind the shoulders."""
    ctx.part('head').box(name, (-half, -ctx.td / 2 - o - depth, ctx.h0 - 8.5), (half, -ctx.td / 2 - o + 5.0, ctx.h0 + rise),
                         group, M=ctx.M_head, rv=2.4, rt=2.0, seg=1)
