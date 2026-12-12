"""Wavy curtains for the medium and long styles of hair round 1212 (stream W12: wavy-medium, curly-long).

Pure maths plus a Part method (`mesh`), no Blender import, same conventions as `hairclump.py` (centimetres of the
person frame, azimuth `signed` in degrees from the face, 0 at the front).

Why: a straight curtain shades as vertical light and dark bands (combed locks). A wave pushes the sheet in and out
along its height, so the facets alternately face up (lit) and down (shaded) and the pixel pass draws horizontal
bands that read as waves at room size. The phase drifts from lock to lock, so the bands are not ruled lines, and
the silhouette at the sides ripples. The hem keeps the pointed locks of `strand_curtain`.
"""

import math

from lib.hairclump import round_point


def wavy_curtain(part, name, group, M, S, lo, hi, g_top, g_hem, d0=62.0, na=20, rows=9, ease=1.4, ridge=1.2,
                 tooth=2.6, every=2, amp=1.4, period=7.0, drift=0.9, p=2.4, grow=1.0):
    """A curtain from `hi(a)` down to `lo(a)` (|azimuth| `a`), `d0` degrees either side of the face round the back.

    `g_top` and `g_hem` are the gaps off the skull at the top and the hem (the bell), `ridge` and `tooth` the lock
    ridges and pointed ends as in `strand_curtain`, `amp` the in/out push of the waves (cm), `period` their height
    (cm), `drift` the phase step from one column to the next (radians). The wave fades in from the top (under the
    cap it is flat) to full strength at `grow` of the height."""
    verts, faces = [], []
    for k in range(na + 1):
        signed = d0 + (360.0 - 2 * d0) * k / na
        s = signed if signed <= 180.0 else signed - 360.0
        th = S.th(signed)
        lock = (k % every) == 0
        end = k == 0 or k == na
        zb, zt = lo(abs(s)), hi(abs(s))
        if not end:
            zb += -tooth if lock else 0.6 * tooth
        for r in range(rows):
            t = 1.0 - r / (rows - 1.0)
            z = zb + (zt - zb) * (1.0 - t)
            g = g_top + (g_hem - g_top) * t ** ease
            fade = min(1.0, t / max(1e-6, grow))
            if not end:
                g += (ridge if lock else -0.3 * ridge) * min(1.0, 1.4 * t)
            g += (0.0 if end else amp * fade) * math.sin(2.0 * math.pi * (zt - z) / period + drift * k)
            x, y = round_point(S, th, z, max(0.6, g), p)
            verts.append((x, y, z))
    for k in range(na):
        for r in range(rows - 1):
            faces.append((k * rows + r, (k + 1) * rows + r, (k + 1) * rows + r + 1, k * rows + r + 1))
    part.mesh(name, verts, faces, group, M=M)


__all__ = ['wavy_curtain']
