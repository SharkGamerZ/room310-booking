#!/usr/bin/env python3
"""Write the reference tables the TypeScript side is checked against.

  python3 -I scripts/characters/lib/gen_reference.py          write the three files
  python3 -I scripts/characters/lib/gen_reference.py --check  fail when a file is out of date

Files, next to this script:
  reference-body.json  body frames of the 12 legacy people and a height x build x legs x head grid
                       (src/lib/characters/body.test.ts compares them with bodyFrame()).
  anchors.json         named anchor points of the reference body per pose (docs/characters/PARTS-SDK.md).
  atlas-layout.json    the 128 x 384 atlas cells (src/lib/characters/atlas-layout.test.ts pins ATLAS_LAYOUT to it).

Pure standard library; the numbers are rounded to 6 decimals so the files do not churn.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from lib import anchors as anchors_mod  # noqa: E402
from lib.atlas import LAYOUT  # noqa: E402
from lib.body import BUILD_SHAPES, HEAD_JAW, LEG_RATIO, LEGACY_BODIES, body_frame  # noqa: E402

# the keys of BodyFrame in src/lib/characters/body.ts that are plain numbers
NUMERIC = ['s', 'shh', 'hh', 'hw', 'hd', 'T', 'R', 'legl', 'th', 'sw', 'tw', 'td', 't0', 't1', 'h0',
           'h1', 'aw', 'armX', 'shoulderZ', 'legW', 'handLen', 'armZ', 'jaw']


def rounded(value):
    return round(value, 6)


def frames(body):
    out = {}
    for pose, seated in (('seated', True), ('standing', False)):
        frame = body_frame(seated=seated, **body)
        out[pose] = {key: rounded(frame[key]) for key in NUMERIC}
    return out


def reference_body():
    cases = []
    for name, (height, build, legs, head) in LEGACY_BODIES.items():
        body = dict(height=height, build=build, legs=legs, head=head)
        cases.append(dict(label='legacy %s' % name, body=body, frames=frames(body)))
    for height in (1.4, 1.6, 1.75, 1.9, 2.1):
        for build in BUILD_SHAPES:
            for legs in LEG_RATIO:
                for head in HEAD_JAW:
                    body = dict(height=height, build=build, legs=legs, head=head)
                    label = 'grid %.2f %s %s %s' % (height, build, legs, head)
                    cases.append(dict(label=label, body=body, frames=frames(body)))
    return dict(version=1, cases=cases)


def anchors():
    out = {}
    for pose, seated in (('seated', True), ('standing', False)):
        out[pose] = {name: [rounded(v) for v in point]
                     for name, point in anchors_mod.anchors(seated).items()}
    mug = anchors_mod.mug_anchor()
    out['mug'] = json.loads(json.dumps(mug))
    return dict(version=1, unit='cm', anchors=out)


def atlas_layout():
    return dict(version=1, **LAYOUT)


def render(data):
    return json.dumps(data, indent=1, sort_keys=False) + '\n'


def main():
    check = '--check' in sys.argv
    files = {
        'reference-body.json': render(reference_body()),
        'anchors.json': render(anchors()),
        'atlas-layout.json': render(atlas_layout()),
    }
    bad = 0
    for name, text in files.items():
        path = os.path.join(HERE, name)
        if check:
            current = open(path, encoding='utf-8').read() if os.path.exists(path) else None
            if current != text:
                print('out of date: %s (run gen_reference.py)' % name)
                bad += 1
        else:
            with open(path, 'w', encoding='utf-8') as handle:
                handle.write(text)
            print('wrote %s' % path)
    if check and not bad:
        print('reference tables OK')
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
