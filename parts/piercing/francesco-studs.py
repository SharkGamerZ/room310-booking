"""Francesco's two pale face studs: one at the lower lip, one at the outer end of the left brow.

From the mockup's `piercings` mark of Francesco (a pale dot beside the mouth and one at the eye corner), modelled as
small boxes on the face like the other legacy accessories. The legacy 3D glb never exported the piercings, so
this part is not worn by the default `francesco` look; it is here for the editor. Channel `metal` is the stud.
"""

from lib.legacy_tess import fixed_diagonal

META = dict(
    id='francesco-studs', name='Pale face studs', category='piercing',
    tags=['piercing', 'lip', 'brow', 'jewellery'],
    author='room310', licence='CC0-1.0', legacy=True, layer=2,
    slot=['lip-piercing'], occupies=['brow-piercing'],
    channels={'metal': dict(label='Metal', default='#e8e6de', family='frame')},
)


def build(ctx):
    hd, h0, hh = ctx.hd, ctx.h0, ctx.hh
    M = ctx.M_head
    head = ctx.part('head')
    metal = ctx.channel('metal')
    head.box('lip', (2.4, hd / 2 + 0.3, h0 + hh * 0.245), (3.6, hd / 2 + 1.1, h0 + hh * 0.275),
             metal, M=M, rv=0.3, seg=1)
    head.box('brow', (-9.4, hd / 2 + 0.3, h0 + hh * 0.585), (-8.2, hd / 2 + 1.1, h0 + hh * 0.615),
             metal, M=M, rv=0.3, seg=1)
    fixed_diagonal(ctx)
