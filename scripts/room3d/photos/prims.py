"""Per-primitive bounds and material names for selected nodes of a glb. Usage: python3 prims.py room.glb node [node...]"""
import json, struct, sys
import numpy as np
data = open(sys.argv[1], 'rb').read()
jlen = struct.unpack('<I', data[12:16])[0]
g = json.loads(data[20:20+jlen])
binoff = 20 + jlen + 8
for n in g['nodes']:
    if n.get('name') not in sys.argv[2:] or 'mesh' not in n: continue
    print('==', n['name'], n.get('translation'), n.get('rotation'), n.get('scale'))
    for p in g['meshes'][n['mesh']]['primitives']:
        a = g['accessors'][p['attributes']['POSITION']]
        mat = g['materials'][p['material']] if 'material' in p else {}
        col = mat.get('pbrMetallicRoughness', {}).get('baseColorFactor')
        idx = g['accessors'][p['indices']]['count']//3 if 'indices' in p else 0
        print(f"  {mat.get('name','?'):28s} min={[round(v,2) for v in a['min']]} max={[round(v,2) for v in a['max']]} tris={idx} col={[round(c,2) for c in col] if col else None}")
