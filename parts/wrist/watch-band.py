"""Plain watch band for the left wrist: one strap round the forearm, no dial.

Wrapped from the `watch` band of Taha's legacy glb, body unchanged, with the legacy fixed diagonal.
Seated, the forearm lies on the desk and the band sits behind the hand (the legacy numbers); standing
it sits just above the hand on the hanging arm. The T4a `watch` adds a small dial face, which Taha's
legacy watch never had, so this is the exact migration part. Channel `band` is the strap. Option
`fit`: `scaled` (the reference arm, scaled by the assembler) or `taha` (his broad arm, so the hand
and forearm offsets stay the legacy ones).
"""

from lib.fit import rebody
from lib.legacy_tess import fixed_diagonal
from lib.mesh import rbx

META = dict(
    id='watch-band', name='Watch band', category='wrist', tags=['watch', 'accessory', 'band'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2, slot=['wrist-l'],
    options={'fit': ['scaled', 'taha']},
    channels={'band': dict(label='Strap', default='#26262a', family='cloth')},
)

TAHA = dict(height=1.78, build='broad', legs='average', head='standard')


def build(ctx, fit='scaled'):
    body = rebody(ctx, TAHA) if fit == 'taha' else ctx
    sx = -1
    arm = ctx.part('arm-l')
    M = body.M_arm(sx)
    aw = body.aw
    xo = body.arm_x(sx)
    band = ctx.channel('band')
    if body.seated:
        fz = body.armZ - 76.5
        top = 77 + fz + aw - 1 + 0.25
        xh = sx * 10.5
        x0, x1 = min(xo, xh * 1.25) - aw / 2 + 0.4, max(xo, xh * 1.25) + aw / 2 - 0.4
        rbx(arm, 'band', M, (x0, 23.0, 77.2 + fz), (x1, 25.4, top), band, r=0.8, seg=1)
    else:
        zlo = body.t1 - body.th * 0.85
        rbx(arm, 'band', M, (xo - aw / 2 - 0.35, -aw / 2 - 0.35, zlo + 1.5),
            (xo + aw / 2 + 0.35, aw / 2 + 0.35, zlo + 3.8), band, r=0.6, seg=1)
    fixed_diagonal(ctx)
