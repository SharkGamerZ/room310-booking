"""The short-sleeved swept arm, extracted from export.py (task T2). Runs inside Blender."""

import math

from mathutils import Matrix, Vector

from .tex import ELBOW_V


def short_arm(part, key, sx, aw, sleeve, cuff, armtex, pad, look, seated, pose, th,
              shoulder_z, M_rot, grow=0.0, tube_only=False, ink_cell='sleeve'):
    """One continuous short-sleeved arm, shoulder to hand.

    Built in the arm part's pivot frame (the shoulder is the origin): a swept
    octagonal tube along shoulder-elbow-wrist, the elbow a fillet, the forearm
    tapering below the upper arm. The sleeve is a slightly proud cloth tube
    from the shoulder to mid upper arm, with a clean hem the skin starts
    inside. The left arm of an inked person samples the atlas along its
    length: watch at the wrist, snake on the forearm, lines above the elbow.

    `tube_only` builds the arm tube alone (no sleeve, hand or mug) and `grow` pushes its vertices out by
    that much in the ring plane after the picture is wrapped on the exact tube: the tattoo part's shell over
    the swept arm of the mug pose. `ink_cell` is the atlas cell the picture is taken from (`sleeve` in the legacy
    atlas, `extras.tattoo-l` in the character atlas).
    """
    short = look.get('short_sleeve', 0.45)
    hand_scale = look.get('hand_scale', 1.0)
    if seated:
        fz = look.get('arm_z', 76.5) - 76.5
        fore_z = 76.5 + fz + aw / 2
        elbow_z = fore_z - 1.0
        E = max(1.2, shoulder_z - elbow_z)
        P0 = Vector((0.0, 0.0, 0.0))
        P1 = Vector((0.0, 0.0, -E))
        P2 = Vector((0.0, 26.0, -(E + 1.0)))
        half_elbow = aw / 2 * 0.94
        br = min(3.9, max(half_elbow + 0.15, E - 1.2))
        br = max(0.6, min(br, E - 0.35))
        sleeve_len = min(short * E + 0.5, max(0.9, E - br + 0.8))
    elif pose == 'mug' and sx > 0:
        Lu = th * 0.86 * 0.5
        ang = math.radians(35)
        d2 = Vector((math.sin(ang), math.cos(ang), 0.0))
        P0 = Vector((0.0, 0.0, 0.0))
        P1 = Vector((0.0, 0.0, -Lu))
        P2 = P1 + d2 * 15.0
        half_elbow = aw / 2 * 0.94
        br = min(3.9, max(half_elbow + 0.15, Lu * 0.35))
        sleeve_len = short * Lu
    else:
        L = th * 0.85
        P0 = Vector((0.0, 0.0, 0.0))
        P1 = Vector((0.0, 0.0, -L * 0.52))
        P2 = Vector((0.0, 0.0, -L))
        half_elbow = aw / 2 * 0.94
        br = 0.0
        sleeve_len = short * (L * 0.52)

    d1 = P1 - P0
    upper_len = d1.length
    d1.normalize()
    d2 = P2 - P1
    fore_len = d2.length
    d2.normalize()

    angle = 0.0
    axis = Vector((1.0, 0.0, 0.0))
    if br > 0.05:
        angle = math.acos(max(-1.0, min(1.0, d1.dot(d2))))
    if angle > 1e-4:
        axis = d1.cross(d2)
        if axis.length < 1e-6:
            angle = 0.0
        else:
            axis.normalize()
    if angle > 1e-4:
        A = P1 - d1 * br
        B = P1 + d2 * br
        n1 = d2 - d1 * d1.dot(d2)
        n1.normalize()
        C = A + n1 * br
        L1 = (A - P0).length
        Larc = br * angle
        L2 = (P2 - B).length
    else:
        A = P1
        B = P1
        C = P1
        L1 = upper_len
        Larc = 0.0
        L2 = fore_len
    total = L1 + Larc + L2

    def sample(s):
        s = max(-1.0, min(total, s))
        if s <= L1:
            return P0 + d1 * s, d1
        if s <= L1 + Larc:
            a = (s - L1) / max(br, 1e-6)
            rot = Matrix.Rotation(a, 4, axis)
            return C + (rot @ (A - C)), (rot @ d1)
        return B + d2 * (s - L1 - Larc), d2

    def half_at(s):
        s = max(0.0, s)
        if s <= upper_len:
            f = min(1.0, s / max(upper_len, 1e-6))
            return aw / 2 * (1.0 - 0.06 * f)
        f = min(1.0, (s - upper_len) / max(fore_len, 1e-6))
        return aw / 2 * (0.94 - 0.16 * f)

    def ring(center, tangent, half):
        ref = Vector((1.0, 0.0, 0.0))
        u = ref - tangent * ref.dot(tangent)
        if u.length < 1e-6:
            ref = Vector((0.0, 1.0, 0.0))
            u = ref - tangent * ref.dot(tangent)
        u.normalize()
        v = tangent.cross(u)
        v.normalize()
        c = half * 0.40
        pts = ((half, -half + c), (half, half - c), (half - c, half),
               (-half + c, half), (-half, half - c), (-half, -half + c),
               (-half + c, -half), (half - c, -half))
        return [center + u * a + v * b for a, b in pts]

    arm_group = armtex or cuff
    if angle > 1e-4:
        ss = [0.0, L1, L1 + Larc * 0.5, L1 + Larc, total]
    else:
        ss = [0.0, upper_len, upper_len + fore_len * 0.5, total]
    rings = []
    for s in ss:
        center, tangent = sample(s)
        rings.append(ring(center, tangent, half_at(s)))
    part.tube(key + 'arm%d' % sx, rings, arm_group, M=M_rot, caps=True, closed=False)
    arm_faces = list(part.last_faces)

    if armtex:
        bounds = part.bounds(arm_group)
        fore_faces = []
        upper_faces = []
        for face in arm_faces:
            c = Vector((0.0, 0.0, 0.0))
            for vert in face.verts:
                c += vert.co
            c /= len(face.verts)
            if (c - M_rot @ P1).dot(M_rot @ d2) > 0.0:
                fore_faces.append(face)
            else:
                upper_faces.append(face)
        if fore_faces:
            part.uv_along(ink_cell, M_rot @ P2, M_rot @ P1, (0.0, ELBOW_V),
                          bounds=bounds, faces=fore_faces)
        if upper_faces:
            part.uv_along(ink_cell, M_rot @ P1, M_rot @ P0, (ELBOW_V, 1.0),
                          bounds=bounds, faces=upper_faces)

    if grow > 0.0:
        # the picture is already wrapped on the exact tube; now push every ring vertex out by `grow` in its
        # ring plane, so the shell wears the same texels as the legacy arm
        inv = M_rot.inverted()
        seen = set()
        for face in arm_faces:
            for vert in face.verts:
                if vert in seen:
                    continue
                seen.add(vert)
                local = inv @ vert.co
                best = None
                for s in ss:
                    center, tangent = sample(s)
                    off = local - center
                    along = abs(off.dot(tangent))
                    if best is None or along < best[0]:
                        best = (along, off - tangent * off.dot(tangent))
                radial = best[1]
                if radial.length > 1e-9:
                    vert.co = vert.co + M_rot.to_3x3() @ (radial.normalized() * grow)
    if tube_only:
        return

    # short sleeve: proud cloth tube, capped at the shoulder and at the hem
    slv = [-0.5, sleeve_len * 0.5, sleeve_len]
    srings = []
    for s in slv:
        center, tangent = sample(s)
        half = (half_at(max(0.0, s)) + pad +
                0.12 * max(0.0, s) / max(sleeve_len, 1e-6))
        srings.append(ring(center, tangent, half))
    part.tube(key + 'slv%d' % sx, srings, sleeve, M=M_rot, caps=True, closed=False)

    # one block hand, a little wider than the wrist and flatter on the desk
    wrist_half = half_at(total)
    hand_u = wrist_half * 2.0 * 1.15
    hand_v = wrist_half * 2.0 * (0.80 if seated else 1.05)
    hand_len = 7.0 * hand_scale
    center, tangent = sample(total)
    ref = Vector((1.0, 0.0, 0.0))
    u = ref - tangent * ref.dot(tangent)
    if u.length < 1e-6:
        ref = Vector((0.0, 1.0, 0.0))
        u = ref - tangent * ref.dot(tangent)
    u.normalize()
    v = tangent.cross(u)
    v.normalize()
    R = Matrix((u, v, tangent)).transposed().to_4x4()
    M_hand = Matrix.Translation(center) @ R
    v_off = -0.7 if seated else 0.0
    part.box(key + 'hand%d' % sx,
             (-hand_u / 2, v_off - hand_v / 2, -0.6),
             (hand_u / 2, v_off + hand_v / 2, hand_len),
             look.get('skin', 'skin'), M=M_rot @ M_hand, rv=1.0, seg=1)

    if pose == 'mug' and sx > 0:
        M_elbow = (Matrix.Translation(P1) @
                   Matrix.Rotation(math.radians(-35), 4, 'Z'))
        mug_col = look.get('mugcol', 'mug-w')
        part.cyl(key + 'mug', Vector((0, 17.5, 0.6)), 4.2, 9.4, mug_col,
                 M=M_rot @ M_elbow)
        part.box(key + 'mugh', (3.5, 16.5, 2.6), (7.2, 18.5, 7.2), mug_col,
                 M=M_rot @ M_elbow)
