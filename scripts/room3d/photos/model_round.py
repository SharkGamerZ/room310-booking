#!/usr/bin/env python3
"""Model round (2026-12-09): render a room glb from the photo poses and compare.

  python3 scripts/room3d/photos/model_round.py jobs <tag> <glb-url>   -> writes jobs-<tag>.json
  node scripts/room3d/photos/capture.mjs <out>/jobs-<tag>.json
  python3 scripts/room3d/photos/model_round.py compose                -> compare-<id>.png (photo | before | after)

<glb-url> is served by Vite from the project root, e.g.
/design-shots/office-photos/2026-12-09/model-round/room-before.glb or /room3d/habbo/room.glb.
Poses: pass-1 poses.json, pass-2 pass2/poses.json, plus rough hand poses for 17-19
(no solved pose yet; they are eyeballed from the photos).
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
SURVEY = os.path.join(ROOT, 'design-shots', 'office-photos', '2026-12-09')
OUT = os.path.join(SURVEY, 'model-round')
PHOTOS = os.path.join(ROOT, 'scan', 'office', '2026-12-09')
IDS = [str(i) for i in range(1, 20)]
HAND = {
    # from the door looking north, ultra-wide
    '17': dict(x=3.0, y=1.85, z=3.75, yaw=0, pitch=-14, roll=0, hfov=96),
    # from the window looking south at the door wall, ultra-wide
    '18': dict(x=3.05, y=1.75, z=0.35, yaw=180, pitch=6, roll=0, hfov=96),
    # plumjuice detail, from the passage looking down at the rack front
    '19': dict(x=2.45, y=1.35, z=1.45, yaw=105, pitch=-42, roll=0, hfov=60),
}
PORTRAIT = {'1', '2', '5', '6', '10', '12', '13', '14', '19'}


def poses():
    out = {}
    for path in (os.path.join(SURVEY, 'poses.json'), os.path.join(SURVEY, 'pass2', 'poses.json')):
        with open(path) as handle:
            for key, pose in json.load(handle).items():
                out[key.lstrip('0') or key] = pose
    out.update(HAND)
    return out


def photo_path(pid):
    for name in ('photo-%s.png' % pid, 'photo-%s.jpg' % pid, 'photo-%02d.jpg' % int(pid)):
        path = os.path.join(PHOTOS, name)
        if os.path.isfile(path):
            return path
    raise FileNotFoundError(pid)


def jobs(tag, url):
    table = poses()
    out = []
    for pid in IDS:
        pose = dict(table[pid])
        w, h = (525, 700) if pid in PORTRAIT else (700, 525)
        params = dict(src='room', file=url, w=w, h=h, **pose)
        out.append({'out': os.path.join(OUT, 'render-%s-%s.png' % (pid, tag)), 'params': params})
    path = os.path.join(OUT, 'jobs-%s.json' % tag)
    with open(path, 'w') as handle:
        json.dump(out, handle, indent=1)
    print(path)


def compose():
    for pid in IDS:
        before = os.path.join(OUT, 'render-%s-before.png' % pid)
        after = os.path.join(OUT, 'render-%s-after.png' % pid)
        tiles = [photo_path(pid)] + [p for p in (before, after) if os.path.isfile(p)]
        h = 700 if pid in PORTRAIT else 525
        cmd = ['magick']
        for tile in tiles:
            cmd += ['(', tile, '-resize', 'x%d' % h, ')']
        cmd += ['+append', os.path.join(OUT, 'compare-%s.png' % pid)]
        subprocess.run(cmd, check=True)
        print('compare-%s.png' % pid, len(tiles), 'tiles')


if __name__ == '__main__':
    if sys.argv[1] == 'jobs':
        jobs(sys.argv[2], sys.argv[3])
    else:
        compose()
