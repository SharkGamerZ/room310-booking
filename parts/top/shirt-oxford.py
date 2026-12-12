"""Oxford shirt: a button-down casual shirt, sleeves rolled to the forearm, a chest pocket and a button front.

Shell 0.7 cm outside the body (same as the dress shirt, so an outer layer clears it), a button-down
collar (two flaps), a front placket with four buttons, a chest pocket and
sleeves rolled up with a thick cuff band at the elbow, the forearms bare. Channel `main` is the cloth,
`trim` the pocket, placket and rolled cuffs (one tone darker), `buttons` the buttons, `skin` the arms.
"""

from lib import topkit

META = dict(
    id='shirt-oxford', name='Oxford shirt', category='top',
    tags=['shirt', 'oxford', 'button-down', 'collared', 'rolled'],
    author='room310', licence='CC0-1.0', layer=1, patterns=['plain'],
    channels={
        'main': dict(label='Cloth', default='#9db6d4', family='cloth'),
        'trim': dict(label='Pocket, placket, rolled cuffs', default='#86a1c2', family='cloth'),
        'buttons': dict(label='Buttons', default='#f1eee4', family='cloth'),
        'skin': dict(label='Skin', default='#e8b592', family='skin'),
    },
)


def build(ctx):
    main, trim, skin = ctx.channel('main'), ctx.channel('trim'), ctx.channel('skin')
    buttons = ctx.channel('buttons')
    torso = ctx.part('torso')
    M = ctx.M_torso
    lo, hi = topkit.shell(ctx, main, o=0.7)
    t1, tw, yf = ctx.t1, ctx.tw, hi[1]
    torso.box('band', (-tw / 2 + 6.4, lo[1] + 0.2, t1 - 0.8), (tw / 2 - 6.4, hi[1] - 0.6, t1 + 2.3), main, M=M,
              rv=1.4, seg=1)
    for sx in (-1, 1):
        pts = [(sx * 1.3, t1 + 1.9), (sx * 6.3, t1 + 1.5), (sx * 6.9, t1 - 2.2), (sx * 1.8, t1 - 6.5)]
        torso.prism('collar%d' % sx, pts, yf - 0.1, yf + 0.5, main, M=M)
    # placket and buttons down the front
    torso.box('placket', (-1.4, yf - 0.05, ctx.t0 - 1.0), (1.4, yf + 0.3, t1 - 6.0), trim, M=M)
    for k in range(4):
        z = t1 - 9.0 - k * 6.8
        torso.box('btn%d' % k, (-0.6, yf + 0.3, z - 0.6), (0.6, yf + 0.65, z + 0.6), buttons, M=M)
    # a chest pocket on the left of the chest (the person's left is -x of the front view)
    torso.box('pocket', (3.8, yf - 0.05, t1 - 14.2), (10.0, yf + 0.32, t1 - 7.6), trim, M=M)
    topkit.arms(ctx, main, skin, bare=skin, cuff=trim, roll=trim, reach='three-quarter', pad=0.5, cuff_h=0.9)
