#!/usr/bin/env python3
"""Pixel diff of two screenshot folders: diff.py <ref dir> <new dir> [<diff out dir>]. Prints per-file changed pixel counts."""
import os, sys
import numpy as np
from PIL import Image
a, b = sys.argv[1], sys.argv[2]
out = sys.argv[3] if len(sys.argv) > 3 else None
for name in sorted(os.listdir(a)):
    pa, pb = os.path.join(a, name), os.path.join(b, name)
    if not name.endswith('.png') or not os.path.exists(pb):
        continue
    x = np.asarray(Image.open(pa).convert('RGB')).astype(int)
    y = np.asarray(Image.open(pb).convert('RGB')).astype(int)
    if x.shape != y.shape:
        print(f'{name}: SIZE DIFFERS {x.shape} {y.shape}'); continue
    d = np.abs(x - y).max(axis=2)
    changed = int((d > 0).sum())
    big = int((d > 24).sum())
    print(f'{name}: {changed} px differ ({100*changed/d.size:.4f}%), {big} px by more than 24 levels, max {int(d.max())}')
    if out and changed:
        os.makedirs(out, exist_ok=True)
        m = np.zeros(x.shape, dtype=np.uint8); m[d > 0] = (255, 0, 0)
        Image.fromarray(np.where((d > 0)[..., None], m, (x // 3).astype(np.uint8))).save(os.path.join(out, 'diff-' + name))
