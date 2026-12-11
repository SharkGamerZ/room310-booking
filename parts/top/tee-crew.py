"""Crew-neck tee with short sleeves: the torso block, a collar band and two short-sleeved arms.

Wrapped from Lorenzo's tee (`torso_lorenzo` and the short-sleeve box arms of `person()`), without
the painted heather and the tattoo. The part owns the torso volume and both arms with their hands,
seated (forearms on the desk) and standing (hanging). Channel `main` is the cloth (the sleeve hem
is one dark step of it), `skin` the bare lower arm and hand, bound to the character's skin colour.
"""

from lib.sleeves import sleeved_arms

META = dict(
    id='tee-crew', name='Crew-neck tee', category='top', tags=['tee', 'short-sleeve'],
    author='room310', licence='CC0-1.0', legacy=True, layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#8e8f91', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    main, skin = ctx.channel('main'), ctx.channel('skin')
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo = (-ctx.tw / 2, -ctx.td / 2, ctx.t0)
    hi = (ctx.tw / 2, ctx.td / 2, ctx.t1)
    torso.box('tee', lo, hi, main, M=M, rv=3, rt=3, seg=1)
    # crew-neck rib: a low band round the neck, the skin above it
    torso.box('collar', (lo[0] + 6, lo[1] + 3, hi[2] - 2.2), (hi[0] - 6, hi[1] + 0.5, hi[2] + 1.6),
              main, M=M, rv=2, seg=1)
    sleeved_arms(ctx, sleeve=main, hem=ctx.channel('main', 'd1'), bare=skin, skin=skin, short=0.45)
