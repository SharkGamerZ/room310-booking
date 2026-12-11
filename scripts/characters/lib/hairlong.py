"""Curtains of hair for the medium and long styles (bob, long-sleek, pigtails), round the sides and the back.

Pure maths plus a Part method, no Blender import. Same conventions as `hairshell.py` (centimetres in the
person frame, azimuth in degrees from the face). A curtain is one skin hanging from a top edge (hidden under the
cap of the hair) to a hem, flaring out from `g_top` cm off the skull at the top to `g_hem` cm at the hem, so the
silhouette is a bell wider than the head.
"""


def curtain(part, name, group, M, S, lo, hi, g_top, g_hem, d0=62.0, na=20, rows=5, ease=1.6):
    """`lo(a)` and `hi(a)` are the hem and top heights at |azimuth| `a` degrees; the curtain runs from `d0`
    degrees either side of the face round the back."""
    verts, faces = [], []
    for k in range(na + 1):
        signed = d0 + (360.0 - 2 * d0) * k / na
        s = signed if signed <= 180.0 else signed - 360.0
        th = S.th(signed)
        zb, zt = lo(abs(s)), hi(abs(s))
        for r in range(rows):
            t = 1.0 - r / (rows - 1.0)
            z = zb + (zt - zb) * (1.0 - t)
            g = g_top + (g_hem - g_top) * t ** ease
            x, y = S.surf(th, z, g)
            verts.append((x, y, z))
    for k in range(na):
        for r in range(rows - 1):
            faces.append((k * rows + r, (k + 1) * rows + r, (k + 1) * rows + r + 1, k * rows + r + 1))
    part.mesh(name, verts, faces, group, M=M)
