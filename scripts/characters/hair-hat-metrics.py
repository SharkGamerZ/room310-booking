"""A number for "the hair pokes through, or covers, the hat" per pair (round 2026-12-12, stream W20).

Usage: python3 -I scripts/characters/hair-hat-metrics.py <grid-dir> [--colour dark] [--min 6] [--json out.json]

Reads the panels of render-hair-hat-grid.mjs. For one head part the hat pixels are the pixels where the hat on a
bald head differs from the bald head alone. A hair that is fully under the hat leaves those pixels as they are, so
every hat pixel that changes once the hair is added is hair that pokes through the hat or hangs over it. The count
is in art pixels (9 screen pixels each, the room view draws every art pixel 3 x 3) and sums the two views.
Prints the pairs at or above --min, worst first, and writes all counts as JSON with --json.
"""
import json
import pathlib
import sys

from PIL import Image, ImageChops

ART = 9
THRESHOLD = 24


def arg(name, default):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def changed(a, b):
    """Boolean grid of the pixels where two RGB images differ clearly."""
    diff = ImageChops.difference(a, b).convert('L').point(lambda v: 255 if v > THRESHOLD else 0)
    return diff


def count(mask_image, hat_mask):
    both = ImageChops.multiply(mask_image, hat_mask)
    return sum(1 for v in both.getdata() if v)


def main():
    root = pathlib.Path(sys.argv[1])
    colour = arg('--colour', 'dark')
    minimum = float(arg('--min', 6))
    manifest = json.loads((root / 'manifest.json').read_text())
    out = {}
    rows = []
    for head in manifest['heads']:
        out[head] = {}
        for view in manifest['views']:
            bald_alone = Image.open(root / 'panels' / '_plain' / f'bald.{colour}.{view}.png').convert('RGB')
            bald_hat = Image.open(root / 'panels' / head / f'bald.{colour}.{view}.png').convert('RGB')
            hat_mask = changed(bald_hat, bald_alone)
            for hair in manifest['hairs']:
                if hair == 'bald':
                    continue
                pair = Image.open(root / 'panels' / head / f'{hair}.{colour}.{view}.png').convert('RGB')
                n = count(changed(pair, bald_hat), hat_mask) / ART
                out[head].setdefault(hair, {})[view] = round(n, 1)
        for hair, views in out[head].items():
            total = sum(views.values())
            views['total'] = round(total, 1)
            if total >= minimum:
                rows.append((total, head, hair, views))
    rows.sort(reverse=True)
    for total, head, hair, views in rows:
        print(f'{total:7.1f}  {head:18s} {hair:22s} ' + ' '.join(f'{k}={v}' for k, v in views.items() if k != 'total'))
    print(f'{len(rows)} pairs at or above {minimum} art pixels')
    if '--json' in sys.argv:
        pathlib.Path(arg('--json', 'metrics.json')).write_text(json.dumps(out, indent=1) + '\n')


main()
