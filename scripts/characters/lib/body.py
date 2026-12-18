"""Body proportions: the Python side of the contract in docs/characters/FORMAT.md section 6.

Pure standard library, no Blender. `body_frame()` repeats the proportion maths of
`person()` in scripts/room3d/habbo/export.py (which stays untouched so the legacy
glbs are reproduced) and equals `bodyFrame()` in src/lib/characters/body.ts.
`gen_reference.py` writes the numbers to reference-body.json for the vitest
cross-check; `check_parts.py --body` compares them with the legacy glbs in
docs/characters/baseline/golden.json (head and arm pivots of the 12 people).

All lengths are centimetres in the person frame: +x to the person's side, +y to
the front, +z up. Seated, the origin of a glb is on the cushion under the hips
and the floor is at z = -t0; standing, the origin is on the floor.
"""

REFERENCE_HEIGHT = 1.75
HEAD_SCALE = 1.24

DEFAULT_SHAPE = dict(wide=1.0, deep=1.0, arm_w=1.0, arm_out=0.0, hand_scale=1.0, leg_slim=0.0,
                     seat_th=31.0)

BUILD_SHAPES = {
    'average': dict(DEFAULT_SHAPE),
    'slim': dict(DEFAULT_SHAPE, wide=0.96, arm_w=0.96),
    'broad': dict(DEFAULT_SHAPE, arm_w=1.12, hand_scale=1.06),
    'curvy': dict(wide=0.98, deep=1.10, arm_w=0.95, arm_out=1.55, hand_scale=0.90, leg_slim=0.5,
                  seat_th=35.0),
}
HEAD_JAW = {'standard': 8.0, 'soft': 11.5, 'square': 4.0}
LEG_RATIO = {'short': 0.52, 'average': 0.56, 'long': 0.60}

REFERENCE_BODY = dict(height=REFERENCE_HEIGHT, build='average', legs='average', head='standard')

# the 12 legacy people: (height, build, legs, head)
LEGACY_BODIES = {
    'lorenzo': (1.75, 'average', 'average', 'standard'),
    'matteo': (1.75, 'average', 'average', 'standard'),
    'chiara': (1.50, 'curvy', 'average', 'soft'),
    'francesco': (1.88, 'average', 'average', 'standard'),
    'vladimiro': (1.75, 'average', 'average', 'standard'),
    'elia': (1.75, 'average', 'average', 'standard'),
    'marco': (1.75, 'average', 'average', 'standard'),
    'andrea': (1.75, 'average', 'average', 'standard'),
    'taha': (1.78, 'broad', 'average', 'standard'),
    'desensi': (1.98, 'average', 'average', 'standard'),
    'pontarelli': (1.80, 'slim', 'average', 'standard'),
    'saverio': (1.75, 'average', 'average', 'standard'),
}


def arm_z(height):
    """Forearm height on the desk (cm): 76.5, lowered to 75.8 for short people."""
    drop = min(1.0, max(0.0, (REFERENCE_HEIGHT - height) / 0.25))
    return 76.5 - 0.7 * drop


def body_frame(height=REFERENCE_HEIGHT, build='average', legs='average', head='standard',
               seated=True):
    """Every measurement `person()` derives from a body, keyed like BodyFrame in body.ts."""
    shape = BUILD_SHAPES[build]
    s = height / REFERENCE_HEIGHT
    shh = s ** 0.35 * HEAD_SCALE
    T = 130 * s
    hh, hw, hd = 40 * shh, 34 * shh, 31 * shh
    R = T - hh - 1
    ratio = LEG_RATIO[legs]
    legl = R * ratio
    th = R * (1 - ratio)
    if seated:
        th = max(th, shape['seat_th'])
    sw = s ** 0.5
    tw = 31 * sw * shape['wide']
    td = 18 * sw * shape['deep']
    t0 = 48.0 if seated else legl
    t1 = t0 + th
    h0 = t1 + 2.5 * s
    h1 = h0 + hh
    aw = 7.5 * sw * shape['arm_w']
    return dict(
        s=s, shh=shh, hh=hh, hw=hw, hd=hd, T=T, R=R, legl=legl, th=th, sw=sw, tw=tw, td=td,
        t0=t0, t1=t1, h0=h0, h1=h1, aw=aw,
        armX=tw / 2 + aw / 2 + 0.2 + shape['arm_out'],
        shoulderZ=t1 - 0.5,
        legW=tw / 2 - 1.5 - shape['leg_slim'],
        handLen=7 * shape['hand_scale'],
        armZ=arm_z(height),
        jaw=HEAD_JAW[head],
    )


def reference_frame(seated):
    return body_frame(seated=seated, **{k: v for k, v in REFERENCE_BODY.items()})


def legacy_geo(frame, seated):
    """The `geo` dict the legacy hair, beard and glasses builders take."""
    return dict(s=frame['s'], shh=frame['shh'], hh=frame['hh'], hw=frame['hw'], hd=frame['hd'],
                h0=frame['h0'], h1=frame['h1'], t0=frame['t0'], t1=frame['t1'], tw=frame['tw'],
                td=frame['td'], seated=seated)
