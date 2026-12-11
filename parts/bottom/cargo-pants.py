"""Slim cargo trousers with a short waistband and a patch pocket on each thigh.

Wrapped from the trousers of `person()` (thighs on the cushion, shins to the shoes, standing legs from
the hem to the hip, the `cargo` pockets) and from the waistband of `torso_chiara` (a hip block with a
belt line that shows under the tee's hem). The part owns the legs and a hip block on the torso node, so
the tee above can hang over it. Channel `main` is the cloth, `accent` the pockets and the belt line. Option `fit`: `scaled` (reference legs,
scaled by the assembler) or `chiara` (legs and hips built on her body).
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='cargo-pants', name='Cargo pants', category='bottom', tags=['trousers', 'cargo', 'casual'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    options={'fit': ['scaled', 'chiara']},
    channels={
        'main': dict(label='Cloth', default='#2f2f34', family='cloth'),
        'accent': dict(label='Pockets and belt', default='#3d3d43', family='cloth'),
    },
)


CHIARA = dict(height=1.5, build='curvy', legs='average', head='soft')


def build(ctx, fit='scaled'):
    main, accent = ctx.channel('main'), ctx.channel('accent')
    legs = ctx.part('legs')
    # `fit=chiara`: the legs and the hip block are built on her body
    leg_ctx = rebody(ctx, CHIARA) if fit == 'chiara' else ctx
    M = leg_ctx.M_root
    td, s, t0 = leg_ctx.td, leg_ctx.s, leg_ctx.t0
    for sx in (-1, 1):
        xa, xb = leg_ctx.leg_x(sx)
        if leg_ctx.seated:
            rbx(legs, 'thigh%d' % sx, M, (xa, -td / 2, 40), (xb, td / 2 + 23 * s, 50), main, r=1.5, seg=1)
            rbx(legs, 'shin%d' % sx, M, (xa + 0.3, td / 2 + 13 * s, 10), (xb - 0.3, td / 2 + 22 * s, 42),
                main, r=1.5, seg=1)
            legs.box('pocket%d' % sx,
                     (min(xa, xb) - 0.8 if sx < 0 else max(xa, xb) - 0.2, 4, 41),
                     (min(xa, xb) + 0.2 if sx < 0 else max(xa, xb) + 0.8, 16, 48), accent, M=M)
        else:
            rbx(legs, 'leg%d' % sx, M, (xa, -td / 2 + 1.5, 7), (xb, td / 2 - 1.5, t0 + 2), main, r=1.5, seg=1)
            xo = min(xa, xb) - 0.9 if sx < 0 else max(xa, xb) - 0.1
            legs.box('pocket%d' % sx, (xo, -4, t0 * 0.45), (xo + 1, 4, t0 * 0.7), accent, M=M)
    # Waistband: just the hip block and a belt line under the tee's hem, hip-relative like the torso. It is
    # the same in every pose, so `fit=chiara` builds it on her body too (the assembler then leaves it unscaled).
    torso = ctx.part('torso')
    Mt = leg_ctx.M_torso
    lo = (-leg_ctx.tw / 2, -leg_ctx.td / 2, leg_ctx.t0)
    hi = (leg_ctx.tw / 2, leg_ctx.td / 2, leg_ctx.t1)
    hip_w = (hi[0] - lo[0]) * 1.26
    band_top = lo[2] + 2.5 * leg_ctx.sw
    torso.box('hips', (-hip_w / 2, lo[1], lo[2]), (hip_w / 2, hi[1], band_top + 1.6), main, M=Mt,
              rv=2.5, rb=1.5, seg=1)
    torso.box('belt', (-hip_w / 2 - 0.3, lo[1] - 0.3, band_top - 0.2), (hip_w / 2 + 0.3, hi[1] + 0.3, band_top + 0.9),
              accent, M=Mt, rv=1.2, seg=1)
    fixed_diagonal(ctx)
