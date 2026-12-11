"""Write render jobs for solved poses and compose 50% blends.
Usage: python3 -I blend.py jobs <poses.json> <outdir> <jobs.json> [ids]   -> writes jobs file
       python3 -I blend.py compose <poses.json> <outdir> <photodir> [ids] -> writes blend PNGs
Renders are half size; blends are made at half size too.
"""
import json, sys, os
from PIL import Image

SIZES = {'1': (1200, 1600), '2': (1200, 1600), '3': (1600, 1200), '4': (1600, 1200), '5': (1200, 1600), '6': (1200, 1600)}

def main():
    mode, poses_path, outdir = sys.argv[1:4]
    poses = json.load(open(poses_path))
    if mode == 'jobs':
        jobs_path = sys.argv[4]; ids = sys.argv[5:] or list(poses)
        jobs = []
        for pid in ids:
            w, h = SIZES[pid]
            for src in ('room', 'scan'):
                params = dict(poses[pid]); params.update(src=src, w=w // 2, h=h // 2)
                jobs.append({'out': os.path.join(outdir, f'render-{pid}-{src}.png'), 'params': params})
        json.dump(jobs, open(jobs_path, 'w'))
    else:
        photodir = sys.argv[4]; ids = sys.argv[5:] or list(poses)
        for pid in ids:
            ph = Image.open(os.path.join(photodir, f'photo-{pid}.png')).convert('RGB')
            ph = ph.resize((ph.width // 2, ph.height // 2), Image.LANCZOS)
            for src in ('room', 'scan'):
                r = Image.open(os.path.join(outdir, f'render-{pid}-{src}.png')).convert('RGB')
                Image.blend(ph, r, 0.5).save(os.path.join(outdir, f'blend-{pid}-{src}.png'))

main()
