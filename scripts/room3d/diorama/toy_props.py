#!/usr/bin/env python3
"""Diorama person props: the habbo desk items, rounded and AO-baked.

Run from the project root (Blender 5):

  flock scan/.blender.lock nice -n 19 blender -b --threads 2 --factory-startup \
      --python scripts/room3d/diorama/toy_props.py > props.log 2>&1

Reads  public/room3d/habbo/props/<person>/<name>.glb + manifest.json
Writes <TOY_OUT>/props/<person>/<name>.glb + manifest.json

Same frames as the habbo props (see src/lib/room3d/person-props.ts): a `seat`
prop's origin is the seat's desk anchor at desk-top height, a `room` prop is
authored in room coordinates. Seat props get ambient occlusion against a
virtual desk top at y = 0; materials keep their names, the runtime lights
them like the people (toon ramp, unlit screens: the koi sheet included).
"""

import json
import math
import os
import shutil
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import toylib as T  # noqa: E402
import toy_people as P  # noqa: E402

ROOT = P.ROOT
# TOY_SRC: a plain (decompressed) copy of public/room3d/habbo, see decompress-glb.mjs
HABBO = os.environ.get('TOY_SRC') or os.path.join(ROOT, 'public', 'room3d', 'habbo')
SRC = os.path.join(HABBO, 'props')
OUT = os.path.join(P.OUT_DIR, 'props')
PROP_BEVEL = 0.0035


def convert(rel, frame):
    T.clear_scene()
    objs = T.import_glb(os.path.join(SRC, rel))
    for mat in list(bpy.data.materials):
        P.regrade(mat)
    meshes = [ob for ob in objs if ob.type == 'MESH']
    for ob in meshes:
        T.weld(ob)
        T.planar_quads(ob)
        T.bevel(ob, PROP_BEVEL, segments=1, angle=math.radians(35))
        T.triangulate(ob)
        T.smooth_by_angle(ob, math.radians(50))
    bpy.context.view_layer.update()
    # Blender z is up; the seat prop's desk top is z = 0.
    P.bake_ao(meshes, ground=0.0 if frame == 'seat' else None)
    path = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_yup=True, export_apply=False,
        export_materials='EXPORT', export_vertex_color='ACTIVE',
        export_active_vertex_color_when_no_material=True,
        export_normals=True, export_texcoords=True, export_animations=False,
        export_cameras=False, export_lights=False, export_skins=False)
    tris = 0
    for ob in meshes:
        ob.data.calc_loop_triangles()
        tris += len(ob.data.loop_triangles)
    print('PROP %-24s %5d tris %7d bytes' % (rel, tris, os.path.getsize(path)))
    return tris


def main():
    with open(os.path.join(SRC, 'manifest.json')) as handle:
        manifest = json.load(handle)
    tris = {}
    for person, entries in manifest['people'].items():
        for entry in entries:
            tris[entry['file']] = convert(entry['file'], entry['frame'])
    manifest['tris'] = tris
    manifest['theme'] = 'diorama'
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, 'manifest.json'), 'w') as handle:
        json.dump(manifest, handle, indent=2)
        handle.write('\n')


main()
