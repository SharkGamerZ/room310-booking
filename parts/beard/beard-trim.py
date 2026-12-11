"""Trimmed beard with three lengths: a jaw shell with a window for the mouth, sideburns and a chin pad.

Option `length` (`short`, `medium`, `long`) bakes three variants: the shell thickens a little and the
chin pad hangs lower. The chin pad is the `beard-chin` sub-mesh, hidden by a high collar. Channel
`main` is the beard colour; the moustache is a separate part (slot `moustache`).
"""

META = dict(
    id='beard-trim', name='Trimmed beard', category='beard', tags=['beard', 'trimmed'],
    author='room310', licence='CC0-1.0', layer=1,
    options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair')},
)

LENGTHS = {'short': (0.9, 1.5), 'medium': (1.3, 4.0), 'long': (1.7, 8.0)}


def build(ctx, length='short'):
    hw, hd, h0, hh, shh = ctx.hw, ctx.hd, ctx.h0, ctx.hh, ctx.shh
    M = ctx.M_head
    c = ctx.channel('main')
    bo, chin = LENGTHS[length]
    # the corner radius must stay under half the shell depth (22 cm), or the bevel collapses the front face
    cham = 8.4 * shh
    face = ctx.part('head')
    pad = ctx.part('head', tag='beard-chin')
    cutz = h0 + hh * 0.28
    mouth_cut = ((-hw * 0.27, hd / 2 - 1.5, h0 + hh * 0.10), (hw * 0.27, hd / 2 + 4, cutz + 1))
    face.box('shell', (-hw / 2 - bo, -hd * 0.05, h0 + 0.5), (hw / 2 + bo, hd / 2 + bo, cutz), c, M=M,
             rv=cham, rt=0, rb=6 * shh, seg=1, cuts=[mouth_cut])
    for sx in (-1, 1):
        x0, x1 = sorted((sx * (hw / 2 - 1.2), sx * (hw / 2 + bo)))
        face.box('sideburn%d' % sx, (x0, hd * -0.08, h0 + hh * 0.28), (x1, hd * 0.20, h0 + hh * 0.52), c, M=M,
                 rv=0.8, seg=1)
    # the chin pad hangs below the jaw line, narrower than the shell
    pad.box('chin', (-hw * 0.26, hd * 0.0, h0 - chin * shh), (hw * 0.26, hd / 2 + bo, h0 + 3), c, M=M,
            rv=2.0, rb=1.5, seg=1)
