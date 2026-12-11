"""Dump room.glb nodes: world-space AABB per named node (metres, three.js frame). Usage: python3 dump_glb.py room.glb out.json"""
import json, struct, sys
import numpy as np

def quat_mat(q):
    x, y, z, w = q
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                     [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                     [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])

def local(n):
    if 'matrix' in n:
        return np.array(n['matrix']).reshape(4, 4).T
    m = np.eye(4)
    s = np.array(n.get('scale', [1, 1, 1]))
    m[:3, :3] = quat_mat(n.get('rotation', [0, 0, 0, 1])) * s
    m[:3, 3] = n.get('translation', [0, 0, 0])
    return m

data = open(sys.argv[1], 'rb').read()
jlen = struct.unpack('<I', data[12:16])[0]
g = json.loads(data[20:20+jlen])
nodes = g['nodes']
out = {}

def walk(i, parent, path):
    n = nodes[i]
    w = parent @ local(n)
    name = n.get('name', f'#{i}')
    lo = np.full(3, np.inf); hi = np.full(3, -np.inf)
    if 'mesh' in n:
        for p in g['meshes'][n['mesh']]['primitives']:
            a = g['accessors'][p['attributes']['POSITION']]
            mn, mx = np.array(a['min']), np.array(a['max'])
            for cx in (mn[0], mx[0]):
                for cy in (mn[1], mx[1]):
                    for cz in (mn[2], mx[2]):
                        v = w @ np.array([cx, cy, cz, 1])
                        lo = np.minimum(lo, v[:3]); hi = np.maximum(hi, v[:3])
    kids = []
    for c in n.get('children', []):
        clo, chi = walk(c, w, path + [name])
        lo = np.minimum(lo, clo); hi = np.maximum(hi, chi)
        kids.append(nodes[c].get('name', f'#{c}'))
    out['/'.join(path + [name])] = {
        'name': name, 'pos': [round(float(v), 3) for v in w[:3, 3]],
        'min': [round(float(v), 3) for v in lo] if np.isfinite(lo).all() else None,
        'max': [round(float(v), 3) for v in hi] if np.isfinite(hi).all() else None,
        'children': len(kids)}
    return lo, hi

for r in g['scenes'][g.get('scene', 0)]['nodes']:
    walk(r, np.eye(4), [])
json.dump(out, open(sys.argv[2], 'w'), indent=1)
for k, v in out.items():
    if k.count('/') <= 1:
        print(f"{k:40s} pos={v['pos']} min={v['min']} max={v['max']} kids={v['children']}")
