"""Intersect a photo pixel ray with an axis plane. Usage: python3 -I rayplane.py poses.json id u,v axis=value ...
axis is x, y or z (e.g. y=0.75 = desk top, z=2.0)."""
import json, sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from pose import rot, D
from triangulate import SIZES  # noqa: E402  (module prints nothing when imported with no args)

def ray(p, pid, u, v):
    w, h = SIZES[pid]; f = (w / 2) / np.tan(p['hfov'] * D / 2)
    d = rot(p['yaw'], p['pitch'], p['roll']) @ np.array([(u - w / 2) / f, -(v - h / 2) / f, -1.0])
    return np.array([p['x'], p['y'], p['z']]), d / np.linalg.norm(d)

if __name__ == '__main__':
    poses = json.load(open(sys.argv[1])); pid = sys.argv[2]
    u, v = map(float, sys.argv[3].split(','))
    c, d = ray(poses[pid], pid, u, v)
    for spec in sys.argv[4:]:
        ax, val = spec.split('='); i = 'xyz'.index(ax); t = (float(val) - c[i]) / d[i]
        print(sys.argv[3], spec, '->', np.round(c + t * d, 2), f'dist={t:.2f}')
