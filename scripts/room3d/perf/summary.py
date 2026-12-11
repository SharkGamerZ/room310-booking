#!/usr/bin/env python3
"""Print a compact table of measure.mjs JSON files: summary.py <dir with data/> <label> [<label2> ...]."""
import json, os, sys
d, labels = sys.argv[1], sys.argv[2:]
rows = [
    ('shell req / KB', lambda r: f"{r['shell']['requests']} / {r['shell']['encodedBytes']/1024:.0f}"),
    ('room requests', lambda r: str(r['room']['requests'])),
    ('room total KB (wire)', lambda r: f"{r['room']['encodedBytes']/1024:.0f}"),
    ('  glb KB (wire)', lambda r: f"{r['room']['glbBytes']/1024:.0f} ({r['room']['glbRequests']} files)"),
    ('  js KB (wire)', lambda r: f"{r['room']['jsBytes']/1024:.0f}"),
    ('click->ready ms', lambda r: str(r['room']['clickToReadyMs'])),
    ('click->first scene frame ms', lambda r: str(r['room']['clickToFirstSceneFrameMs'])),
    ('idle fps / busy % / draws / kTris', lambda r: f"{r['idle']['fps']} / {r['idle']['mainThreadBusyPct']} / {r['idle']['drawsPerFrame']} / {r['idle']['trisPerFrame']/1000:.0f}"),
    ('GL calls / frame', lambda r: str(r['idle']['glCallsPerFrame'])),
    ('idle frames drawn / s', lambda r: str(r['idle']['fps'])),
    ('idle wakeups (rAF+timers) / s', lambda r: str(r['idle']['wakeupsPerSec'])),
    ('idle render cb ms avg', lambda r: str(r['idle']['renderCbMsAvg'])),
    ('pan fps / busy % / cb ms', lambda r: f"{r['pan']['fps']} / {r['pan']['mainThreadBusyPct']} / {r['pan']['renderCbMsAvg']}"),
    ('pan interval p50/p95 ms', lambda r: f"{r['pan']['frameIntervalMsP50']} / {r['pan']['frameIntervalMsP95']}"),
    ('turn fps', lambda r: str(r['turn']['fps'])),
    ('GPU tex+rb MB (approx)', lambda r: f"{r['gpuMemory']['textureBytesApprox']/1048576:.1f}"),
    ('JS heap MB', lambda r: str(r['jsHeapMB'])),
    ('long tasks n / ms', lambda r: f"{r['longTasks']['count']} / {r['longTasks']['totalMs']}"),
]
for theme in ('habbo', 'diorama'):
    for profile in ('phone', 'fast'):
        cols = []
        for label in labels:
            p = os.path.join(d, 'data', f'{label}-{theme}-{profile}.json')
            cols.append(json.load(open(p)) if os.path.exists(p) else None)
        print(f'\n### {theme} / {profile}')
        print('| metric | ' + ' | '.join(labels) + ' |')
        print('|---|' + '---|' * len(labels))
        for name, fn in rows:
            vals = []
            for c in cols:
                try: vals.append(fn(c))
                except Exception: vals.append('-')
            print(f'| {name} | ' + ' | '.join(vals) + ' |')
