"""Triangulate a 3D point from pixels in several solved photos.
Usage: python3 -I triangulate.py poses.json id:u,v id:u,v ..."""
import json, sys, os
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from pose import rot, D

SIZES = {'1': (1200, 1600), '2': (1200, 1600), '3': (1600, 1200), '4': (1600, 1200), '5': (1200, 1600), '6': (1200, 1600)}

def main():
    poses = json.load(open(sys.argv[1]))
    A = np.zeros((3, 3)); b = np.zeros(3)
    for arg in sys.argv[2:]:
        pid, uv = arg.split(':'); u, v = map(float, uv.split(','))
        p = poses[pid]; w, h = SIZES[pid]
        f = (w / 2) / np.tan(p['hfov'] * D / 2)
        d = rot(p['yaw'], p['pitch'], p['roll']) @ np.array([(u - w / 2) / f, -(v - h / 2) / f, -1.0])
        d /= np.linalg.norm(d); c = np.array([p['x'], p['y'], p['z']])
        P = np.eye(3) - np.outer(d, d); A += P; b += P @ c
    print('xyz =', np.round(np.linalg.solve(A, b), 3))

if __name__ == '__main__':
    main()
