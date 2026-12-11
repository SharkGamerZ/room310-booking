"""Named anchor points of the reference body (docs/spec 5.5), pure Python.

Points are centimetres in each rig node's own authoring frame: +x to the person's side (x < 0 is the
`-l` side, as sx = -1 in the legacy builders), +y to the front, +z up, with the origin at the node's
pivot: `head` at the neck (h0, the bottom of the head box), `torso` at the hip plane (t0),
`arm-*` at the shoulder, `legs` at the root (the cushion when seated, the floor when standing).
`gen_reference.py` writes them to anchors.json; the SDK exposes them as `ctx.anchor('head.top')`;
check_parts.py uses them to see that a part sits where its category says.
"""

from .body import body_frame, REFERENCE_BODY


def _eye_grid(f):
    """The face decal's geometry, exactly as person() lays it down (head frame, cm)."""
    shh, hw, hd, hh = f['shh'], f['hw'], f['hd'], f['hh']
    cham = 9.5 * shh
    fx = hw / 2 - cham - 0.35
    fz0 = 8 * shh + 0.35
    fz1 = hh - 8.5 * shh - 0.35
    return dict(fx=fx, fz0=fz0, cw=2 * fx / 8, ch=(fz1 - fz0) / 16, y=hd / 2 + 0.22)


def anchors(seated):
    f = body_frame(seated=seated, **REFERENCE_BODY)
    g = _eye_grid(f)
    hw, hd, hh, s, th, td = f['hw'], f['hd'], f['hh'], f['s'], f['th'], f['td']
    out = {}
    # head, pivot at the bottom of the head box
    out['head.top'] = (0.0, 0.0, hh)
    out['head.front'] = (0.0, hd / 2, hh * 0.5)
    out['head.back'] = (0.0, -hd / 2, hh * 0.5)
    out['head.ear-l'] = (-(hw / 2 + 0.8), hd * 0.15, hh * 0.44)
    out['head.ear-r'] = (hw / 2 + 0.8, hd * 0.15, hh * 0.44)
    eye_x = g['fx'] - 2 * g['cw']
    out['head.eye-l'] = (-eye_x, g['y'], g['fz0'] + 7.5 * g['ch'])
    out['head.eye-r'] = (eye_x, g['y'], g['fz0'] + 7.5 * g['ch'])
    out['head.nose'] = (0.0, g['y'], g['fz0'] + 5.0 * g['ch'])
    out['head.brow-l'] = (-eye_x, g['y'], g['fz0'] + 10.0 * g['ch'])
    out['head.brow-r'] = (eye_x, g['y'], g['fz0'] + 10.0 * g['ch'])
    out['head.lip'] = (0.0, g['y'], g['fz0'] + 2.5 * g['ch'])
    out['head.chin'] = (0.0, hd * 0.3, 0.0)
    # torso, pivot at the hip plane
    out['torso.neck-base'] = (0.0, 0.0, th)
    out['torso.chest'] = (0.0, td / 2, th * 0.7)
    out['torso.back'] = (0.0, -td / 2, th * 0.7)
    out['torso.waist'] = (0.0, 0.0, th * 0.1)
    # arms, pivot at the shoulder (left arm is sx = -1)
    for side, sx in (('l', -1), ('r', 1)):
        xo = sx * f['armX']
        if seated:
            elbow_z = min(77.0, f['t1'] - 6) - f['shoulderZ']
            hand = (sx * 10.5 - xo, 30.0, 79.0 - f['shoulderZ'])
            out['arm.elbow-' + side] = (0.0, 0.0, elbow_z)
            out['arm.wrist-' + side] = (sx * 10.5 * 1.25 - xo, 26.0, 77.5 - f['shoulderZ'])
            out['arm.hand-' + side] = hand
        else:
            length = th * 0.85
            out['arm.elbow-' + side] = (0.0, 0.0, -length * 0.5)
            out['arm.wrist-' + side] = (0.0, 0.0, -length)
            out['arm.hand-' + side] = (0.0, 0.0, -length - 3.0)
        out['arm.shoulder-' + side] = (0.0, 0.0, 0.0)
    # legs, root pivot
    floor = -f['t0'] if seated else 0.0
    for side, sx in (('l', -1), ('r', 1)):
        x = sx * (0.8 + f['legW'] / 2)
        if seated:
            out['legs.hip-' + side] = (x, 0.0, 0.0)
            out['legs.knee-' + side] = (x, td / 2 + 22 * s, 45.0 + floor)
            out['legs.ankle-' + side] = (x, td / 2 + 17 * s, 10.0 + floor)
        else:
            out['legs.hip-' + side] = (x, 0.0, f['t0'])
            out['legs.knee-' + side] = (x, 0.0, f['t0'] * 0.5)
            out['legs.ankle-' + side] = (x, 0.0, 7.0)
    return out


def mug_anchor():
    """Where the mug sits in the `arm-r@mug` frame of the reference body (cm): centre of the cup base,
    cup axis up. Legacy short_arm() numbers: elbow, 35 degrees out, cup 17.5 cm along the forearm."""
    f = body_frame(seated=False, **REFERENCE_BODY)
    lu = f['th'] * 0.86 * 0.5
    return dict(elbow=(0.0, 0.0, -lu), forearm_degrees=35.0, cup_offset=(0.0, 17.5, 0.6), radius=4.2,
                height=9.4, handle=((3.5, 16.5, 2.6), (7.2, 18.5, 7.2)))
