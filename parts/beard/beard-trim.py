"""Trimmed beard: a neat jaw beard from sideburn to sideburn with a short chin pad, no moustache.

The jaw part is a thin skin hugging the head (the shared `lib/ribbon.py` surface) that follows the jaw line, rises
to a sharp sideburn at the ear and leaves the mouth and the cheeks bare. It has no loose boxes: edges are chamfered
back into the skull, so there is no step at the ears. Option `length` (`short`, `medium`, `long`): the chin pad
hangs lower (the `beard-chin` sub-mesh, hidden by a high collar). Channel `main` is the beard colour, its darker
tone the lower edge; the moustache is a separate part (slot `moustache`).
"""
from lib.ribbon import columns, ribbon, smooth

META = dict(
    id='beard-trim', name='Trimmed beard', category='beard', tags=['beard', 'trimmed'],
    author='room310', licence='CC0-1.0', layer=1,
    options={'length': ['short', 'medium', 'long']},
    channels={'main': dict(label='Beard', default='#3a2a23', family='hair')},
)

DROP = {'short': 1.5, 'medium': 4.0, 'long': 8.0}
OFF = 0.75
U_END = 31.0
HANG_W = 10.0


def fill(u):
    return 0.1 + 0.3 * (1.0 - smooth((abs(u) - 3.0) / 12.0))


def top(u):
    au = abs(u)
    if au < 7.0:
        return 10.2
    return 10.2 + 8.0 * smooth((au - 7.0) / 22.0)


def build(ctx, length='short'):
    drop = DROP[length]
    main, edge = 'ch:main', 'ch:main:d1'
    segs = [(0.0, -0.5, 0.0, OFF, main, 1), (0.0, OFF, 0.1, OFF, edge, 1), (0.1, OFF, 0.9, OFF, main, 1),
            (0.9, OFF, 1.0, 0.0, main, 1)]
    ribbon(ctx, 'jaw', columns(ctx, U_END, -U_END, 5.0), lambda u: 0.25, top, segs, fill=fill, snap=True)

    def hang_lo(u):
        x = min(1.0, abs(u) / HANG_W)
        return 0.25 - (drop + 0.25) * (1.0 - x ** 1.7) ** 0.85

    hang = [(0.0, -2.5, 0.0, OFF, main, 1), (0.0, OFF, 0.12, OFF, edge, 1), (0.12, OFF, 1.0, OFF, main, 1)]
    ribbon(ctx, 'hang', columns(ctx, HANG_W, -HANG_W, 4.0), hang_lo, lambda u: 0.25, hang, fill=fill, tag='beard-chin')
