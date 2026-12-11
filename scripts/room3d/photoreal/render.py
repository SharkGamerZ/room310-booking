#!/usr/bin/env python3
"""Photoreal still mockup of Room 310 (Blender Cycles, CPU, headless).

Run from the project root (see scripts/room3d/photoreal/README.md):

  flock scan/.blender.lock nice -n 19 blender -b --threads 4 --factory-startup \
      --python scripts/room3d/photoreal/render.py -- \
      --out design-shots/overnight/D --views photo-3,photo-4,photo-07,hero \
      --samples 96 --res 1600x1200

Input: public/room3d/habbo/room.glb (the habbo room: flat colours, named
`habbo-r-*` materials, no UVs). Every material is rebuilt as a PBR node tree
by name (see MATERIALS below): procedural wood, laminate, paint, leatherette,
ceramic tiles, glass, metal, emissive LED panels and screens. No textures on
disk, so nothing here is baked: it is a render-only mockup.

Frame: glTF is y up; Blender's importer maps three (x, y, z) -> blender
(x, -z, y). The photo poses are in the three frame (see photos/pose.py).

Options after `--`:
  --out DIR        output folder (default design-shots/overnight/D)
  --views a,b,c    photo-3 photo-4 photo-07 door-north hero hero-1..3 (default all)
  --samples N      Cycles samples (default 96) with OpenImageDenoise
  --res WxH        photo views resolution (default 1600x1200)
  --hero-res WxH   hero resolution (default 1800x1300)
  --scale F        resolution multiplier for quick tests (default 1)
  --people         add stylised clay mannequins at the seats (default off)
  --blend PATH     also save the prepared scene as a .blend
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

ROOT = os.getcwd()
ROOM_GLB = os.path.join(ROOT, 'public/room3d/habbo/room.glb')

# Camera poses solved from the owner's photos (design-shots/office-photos/
# 2026-12-09/poses.json + pass2/poses.json). Three frame: x east, y up, z south;
# yaw 0 = north, 90 = west; pitch negative = down; hfov in degrees.
POSES = {
    'photo-3': dict(x=4.1588, y=1.7258, z=3.3099, yaw=62.4285, pitch=-22.0007, roll=2.317, hfov=61.5992),
    'photo-4': dict(x=3.4684, y=1.7578, z=0.6078, yaw=118.3056, pitch=-29.0076, roll=0.8683, hfov=68.7313),
    'photo-07': dict(x=2.5263, y=1.6692, z=3.3319, yaw=67.9012, pitch=-23.0091, roll=0.0, hfov=69.0476),
    # not a photo pose: standing in the door recess looking north
    'door-north': dict(x=3.0, y=1.55, z=3.72, yaw=0.0, pitch=-6.0, roll=0.0, hfov=84.0),
}
PHOTO_FILES = {'photo-3': 'photo-3.png', 'photo-4': 'photo-4.png', 'photo-07': 'photo-07.jpg'}

# Habbo/app camera: orthographic, azimuth 45 + 90k, elevation 30.
HERO_ELEV = 30.0
ROOM_CENTRE = (3.0, 1.25, 1.85)  # three frame, metres


# --------------------------------------------------------------------------
# args
# --------------------------------------------------------------------------
def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opt = dict(out=os.path.join(ROOT, 'design-shots/overnight/D'), views='photo-3,photo-4,photo-07,door-north,hero',
               samples=96, res='1600x1200', hero_res='1800x1300', scale=1.0, people=False, blend=None)
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == '--people':
            opt['people'] = True
            i += 1
            continue
        key = a.lstrip('-').replace('-', '_')
        opt[key] = type(opt[key])(argv[i + 1]) if opt[key] is not None else argv[i + 1]
        i += 2
    return opt


# --------------------------------------------------------------------------
# node helpers
# --------------------------------------------------------------------------
class Mat:
    """Small builder around a material node tree."""

    def __init__(self, mat):
        self.mat = mat
        mat.use_nodes = True
        self.nt = mat.node_tree
        self.nt.nodes.clear()
        self.out = self.nt.nodes.new('ShaderNodeOutputMaterial')
        self.out.location = (900, 0)
        self.bsdf = self.nt.nodes.new('ShaderNodeBsdfPrincipled')
        self.bsdf.location = (600, 0)
        self.nt.links.new(self.bsdf.outputs['BSDF'], self.out.inputs['Surface'])
        self.coord = None

    def node(self, kind, **kw):
        n = self.nt.nodes.new(kind)
        for k, v in kw.items():
            setattr(n, k, v)
        return n

    def link(self, a, b):
        self.nt.links.new(a, b)

    def obj_coord(self, scale=1.0):
        if self.coord is None:
            tc = self.node('ShaderNodeTexCoord')
            self.coord = tc.outputs['Object']
        if scale == 1.0:
            return self.coord
        mp = self.node('ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (scale, scale, scale)
        self.link(self.coord, mp.inputs['Vector'])
        return mp.outputs['Vector']

    def set(self, **kw):
        for k, v in kw.items():
            sock = self.bsdf.inputs.get(k.replace('_', ' ').title().replace('Ior', 'IOR'))
            if sock is None:
                sock = self.bsdf.inputs.get(k)
            if sock is None:
                print('WARN no socket', k, 'on', self.mat.name)
                continue
            if isinstance(v, (int, float)):
                sock.default_value = v
            else:
                sock.default_value = tuple(v) + ((1.0,) if len(v) == 3 else ())
        return self

    def bump(self, scale, strength, distance=0.001, bevel=None, kind='noise', detail=8.0):
        """Procedural bump (+ optional bevel normal fed in as the base normal)."""
        coord = self.obj_coord(scale)
        if kind == 'noise':
            tex = self.node('ShaderNodeTexNoise')
            tex.inputs['Detail'].default_value = detail
            tex.inputs['Roughness'].default_value = 0.6
            self.link(coord, tex.inputs['Vector'])
        else:
            tex = self.node('ShaderNodeTexVoronoi')
            self.link(coord, tex.inputs['Vector'])
        bn = self.node('ShaderNodeBump')
        bn.inputs['Strength'].default_value = strength
        bn.inputs['Distance'].default_value = distance
        self.link(tex.outputs['Fac'] if kind == 'noise' else tex.outputs['Distance'], bn.inputs['Height'])
        if bevel:
            bv = self.node('ShaderNodeBevel')
            bv.inputs['Radius'].default_value = bevel
            bv.samples = 4
            self.link(bv.outputs['Normal'], bn.inputs['Normal'])
        self.link(bn.outputs['Normal'], self.bsdf.inputs['Normal'])

    def bevel_only(self, radius=0.002):
        bv = self.node('ShaderNodeBevel')
        bv.inputs['Radius'].default_value = radius
        bv.samples = 4
        self.link(bv.outputs['Normal'], self.bsdf.inputs['Normal'])

    def tint(self, base, variation=0.05, scale=1.5):
        """Base colour with a slow noise brightness variation."""
        coord = self.obj_coord(scale)
        tex = self.node('ShaderNodeTexNoise')
        tex.inputs['Detail'].default_value = 4.0
        self.link(coord, tex.inputs['Vector'])
        ramp = self.node('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].color = tuple(c * (1 - variation) for c in base) + (1.0,)
        ramp.color_ramp.elements[1].color = tuple(min(1.0, c * (1 + variation)) for c in base) + (1.0,)
        self.link(tex.outputs['Fac'], ramp.inputs['Fac'])
        self.link(ramp.outputs['Color'], self.bsdf.inputs['Base Color'])

    def wood(self, base, dark=0.72, rings=14.0, stretch=0.06, rough=0.55):
        """Pine / plywood grain along x: bands of the base colour, noise-warped."""
        coord = self.obj_coord(1.0)
        mp = self.node('ShaderNodeMapping')
        # stretch the grain along the object x axis: low x frequency, high y/z
        mp.inputs['Scale'].default_value = (stretch * 10.0, 10.0, 10.0)
        self.link(coord, mp.inputs['Vector'])
        wave = self.node('ShaderNodeTexWave')
        wave.wave_type = 'BANDS'
        wave.bands_direction = 'Y'
        wave.inputs['Scale'].default_value = rings
        wave.inputs['Distortion'].default_value = 6.0
        wave.inputs['Detail'].default_value = 3.0
        self.link(mp.outputs['Vector'], wave.inputs['Vector'])
        ramp = self.node('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].color = tuple(c * dark for c in base) + (1.0,)
        ramp.color_ramp.elements[1].color = tuple(min(1.0, c * 1.08) for c in base) + (1.0,)
        self.link(wave.outputs['Fac'], ramp.inputs['Fac'])
        self.link(ramp.outputs['Color'], self.bsdf.inputs['Base Color'])
        self.set(roughness=rough)
        bn = self.node('ShaderNodeBump')
        bn.inputs['Strength'].default_value = 0.25
        bn.inputs['Distance'].default_value = 0.0006
        self.link(wave.outputs['Fac'], bn.inputs['Height'])
        self.link(bn.outputs['Normal'], self.bsdf.inputs['Normal'])


def lin(hexstr):
    h = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


# --------------------------------------------------------------------------
# material rules (key = glb material suffix after "habbo-r-")
# --------------------------------------------------------------------------
PAINT = {'wall', 'cap', 'soffit', 'corridor', 'skirt', 'plinth', 'cupline', 'winframe', 'shutter', 'hook', 'sill_paint'}
GLASS_PANE = {'glass', 'sky'}
BLACK_PLASTIC = {'mon', 'mon-back', 'tower', 'tower-top', 'kbd', 'mouse', 'chair-k', 'castor', 'tube', 'printer', 'rail',
                 'fan', 'dell-front', 'cable-k', 'lamp-k', 'bottle-k', 'ink-k', 'brick', 'umbrella', 'hole'}
METAL = {'pole', 'steel', 'silver', 'alu', 'wbframe', 'handle', 'lock', 'screw', 'lift', 'port', 'rail-hole', 'drive',
         'printer-lg', 'dell-silver', 'grille', 'bauble-s', 'bauble-g', 'tower-logo'}
WOOD = {'wood': 0.72, 'wood-l': 0.78, 'pine': 0.74, 'pine-d': 0.7, 'cork': 0.8, 'riser': 0.8, 'planter-b': 0.8}
FABRIC = {'scarf', 'backpack', 'backpack-l', 'mesh', 'tree', 'tree-d'}
EMISSIVE = {  # name: (colour, strength)
    'led': ('#FFF6E4', 22.0),
    'led-blue': ('#5CA8E8', 4.0),
    'tower-led': ('#EEF4FA', 3.0),
    'strip-led': ('#3BCA6A', 3.0),
    'code-a': ('#86C6D2', 1.6),
    'code-b': ('#E9BB3A', 1.6),
    'code-c': ('#7FB55E', 1.6),
    'code-d': ('#D8D8D4', 1.4),
    'screen': ('#1E3340', 0.18),
}


def build_materials():
    for mat in list(bpy.data.materials):
        name = mat.name
        if not name.startswith('habbo-r-'):
            continue
        key = name[len('habbo-r-'):]
        # original base colour (linear) from the imported principled node
        base = (0.5, 0.5, 0.5)
        if mat.node_tree:
            for n in mat.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED':
                    base = tuple(n.inputs['Base Color'].default_value)[:3]
        m = Mat(mat)
        m.set(base_color=base, roughness=0.5)
        if key == 'shadow':
            m.nt.nodes.clear()
            out = m.node('ShaderNodeOutputMaterial')
            tr = m.node('ShaderNodeBsdfTransparent')
            m.link(tr.outputs['BSDF'], out.inputs['Surface'])
            continue
        if key in EMISSIVE:
            col, strength = EMISSIVE[key]
            m.nt.nodes.clear()
            out = m.node('ShaderNodeOutputMaterial')
            if key == 'screen':
                # dark glossy glass with a faint glow
                bs = m.node('ShaderNodeBsdfPrincipled')
                bs.inputs['Base Color'].default_value = (0.01, 0.012, 0.015, 1)
                bs.inputs['Roughness'].default_value = 0.08
                bs.inputs['Emission Color'].default_value = lin(col) + (1,)
                bs.inputs['Emission Strength'].default_value = strength
                m.link(bs.outputs['BSDF'], out.inputs['Surface'])
            else:
                em = m.node('ShaderNodeEmission')
                em.inputs['Color'].default_value = lin(col) + (1,)
                em.inputs['Strength'].default_value = strength
                m.link(em.outputs['Emission'], out.inputs['Surface'])
            continue
        if key == 'sky':  # window panes: invisible, the world sky shows through
            m.nt.nodes.clear()
            out = m.node('ShaderNodeOutputMaterial')
            tr = m.node('ShaderNodeBsdfTransparent')
            m.link(tr.outputs['BSDF'], out.inputs['Surface'])
            continue
        if key == 'glass':  # door glass
            m.set(base_color=(0.92, 0.97, 1.0), roughness=0.0, transmission_weight=1.0, ior=1.08)
            continue
        if key in ('bottle-pl', 'jar', 'bottle-purple'):
            m.set(roughness=0.08, transmission_weight=0.85, ior=1.45)
            continue
        if key in ('board', 'wb', 'bin', 'bin-d'):
            if key in ('board', 'wb'):
                m.set(base_color=base, roughness=0.12, specular_ior_level=0.8)
            else:  # orange bin: plastic
                m.set(roughness=0.45)
            if key in ('bin', 'bin-d'):
                m.bevel_only(0.0015)
            continue
        if key == 'red' or key == 'cap-red':
            m.tint(base, 0.06, 0.9)
            m.set(roughness=0.62)
            m.bump(40.0, 0.12, 0.0006, detail=4.0)
            continue
        if key in PAINT:
            m.tint(base, 0.025, 0.7)
            m.set(roughness=0.78)
            m.bump(55.0, 0.18, 0.0007, detail=5.0)
            continue
        if key in ('ceil', 'grid'):
            m.tint(base, 0.015, 3.0)
            m.set(roughness=0.92)
            m.bump(90.0, 0.25, 0.0005, detail=6.0)
            continue
        if key == 'floor':
            m.tint(base, 0.045, 0.9)
            m.set(roughness=0.26, specular_ior_level=0.55)
            m.bump(300.0, 0.05, 0.0003, detail=4.0)
            continue
        if key in ('grout', 'cup', 'cap_floor', 'shadow_floor'):
            m.set(roughness=0.9)
            m.tint(base, 0.06, 6.0)
            continue
        if key == 'desk':
            m.tint(base, 0.012, 2.0)
            m.set(roughness=0.3, specular_ior_level=0.55)
            m.bevel_only(0.0015)
            continue
        if key in ('ped', 'ped-top', 'ped-d', 'leg', 'lift'):
            m.set(roughness=0.42, metallic=0.25)
            m.bump(300.0, 0.06, 0.0003, bevel=0.0015, detail=3.0)
            continue
        if key in ('chair-red',):
            m.set(roughness=0.4, specular_ior_level=0.6, coat_weight=0.15, coat_roughness=0.3)
            m.bump(220.0, 0.3, 0.0004, bevel=0.003, kind='noise', detail=3.0)
            continue
        if key in ('chair-k',):
            m.set(roughness=0.38)
            m.bevel_only(0.003)
            continue
        if key in ('mon', 'mon-back', 'tower', 'tower-top', 'printer'):
            m.set(roughness=0.32, specular_ior_level=0.6)
            m.bevel_only(0.0015)
            continue
        if key in WOOD:
            m.wood(base, WOOD[key])
            continue
        if key in ('tree', 'tree-d'):
            m.tint(base, 0.18, 12.0)
            m.set(roughness=0.7)
            m.bump(380.0, 0.5, 0.002, detail=2.0)
            continue
        if key in ('bauble-b', 'star'):
            m.set(roughness=0.12, metallic=0.9 if key == 'bauble-b' else 0.6)
            continue
        if key in ('scarf', 'backpack', 'backpack-l', 'mesh'):
            m.set(roughness=0.92)
            m.bump(700.0, 0.8, 0.0006, detail=1.0, kind='noise')
            continue
        if key in ('card', 'card-d', 'kraft'):
            m.tint(base, 0.08, 4.0)
            m.set(roughness=0.92)
            m.bump(150.0, 0.4, 0.0008, detail=3.0)
            continue
        if key in ('paper', 'paper-l', 'plastic-bag'):
            m.set(roughness=0.85)
            continue
        if key in METAL:
            m.set(roughness=0.28, metallic=1.0)
            m.bevel_only(0.001)
            continue
        if key in BLACK_PLASTIC:
            m.set(roughness=0.38, specular_ior_level=0.5)
            m.bevel_only(0.001)
            continue
        if key in ('cable', 'cable-p', 'cable-w'):
            m.set(roughness=0.35)
            continue
        if key in ('green3d', 'brown3d', 'gear', 'apple', 'cap-green', 'yellow', 'orange', 'figure-y', 'crab', 'hippo',
                   'pi-w', 'pi-g', 'poe', 'giotto', 'hub', 'teal', 'purple'):
            m.set(roughness=0.5)
            m.bump(900.0, 0.35, 0.0003, detail=0.0)
            continue
        m.set(roughness=0.5)


SOFT_MATS = {'chair-red', 'chair-k', 'desk', 'ped', 'ped-top', 'ped-d', 'mon', 'mon-back', 'tower', 'tower-top',
             'printer', 'card', 'card-d', 'kraft', 'pine', 'pine-d', 'wood', 'wood-l', 'backpack', 'backpack-l', 'white',
             'silver', 'dell-silver', 'benq', 'orange', 'yellow', 'figure-y', 'green3d', 'brown3d', 'mug', 'pot', 'bin',
             'bin-d', 'pi-w', 'pi-g', 'hippo', 'cup-paper', 'planter-b', 'planter-g', 'kbd', 'kbd-key', 'mouse', 'hub',
             'lamp-k', 'lamp-w', 'bottle-k', 'bottle-purple', 'bottle-pl', 'apple', 'gear', 'cap-green', 'purple', 'teal'}


def mat_key(slot_mat):
    n = slot_mat.name if slot_mat else ''
    return n[len('habbo-r-'):] if n.startswith('habbo-r-') else n


def vgroup_for_materials(ob, keys, group='soft'):
    me = ob.data
    idx = {i for i, sl in enumerate(ob.material_slots) if mat_key(sl.material) in keys}
    if not idx:
        return False
    vg = ob.vertex_groups.new(name=group)
    verts = set()
    for poly in me.polygons:
        if poly.material_index in idx:
            verts.update(poly.vertices)
    vg.add(list(verts), 1.0, 'REPLACE')
    return True


def refine_geometry():
    """Soften the blocky source geometry without remodelling it.

    The habbo glb is built from boxes and low-poly lumps. Smooth shading by angle
    plus a vertex-group bevel on the plastic/laminate/upholstery parts rounds the
    silhouettes; the tree foliage gets subdivision + noise displacement, the
    baubles a subsurf so they read as spheres.
    """
    # separate the tree by material first
    tree = bpy.data.objects.get('tree')
    if tree:
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = tree
        tree.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.separate(type='MATERIAL')
        bpy.ops.object.mode_set(mode='OBJECT')
    for ob in [o for o in bpy.data.objects if o.type == 'MESH']:
        keys = {mat_key(sl.material) for sl in ob.material_slots}
        if ob.name.startswith('tree'):
            if keys & {'tree', 'tree-d'}:
                ob.modifiers.new('sub', 'SUBSURF').levels = 3
                ob.modifiers['sub'].render_levels = 3
                tex = bpy.data.textures.get('needles') or bpy.data.textures.new('needles', 'CLOUDS')
                tex.noise_scale = 0.03
                tex.noise_depth = 3
                d = ob.modifiers.new('needles', 'DISPLACE')
                d.texture = tex
                d.texture_coords = 'OBJECT'
                d.strength = 0.1
                d.mid_level = 0.5
                for poly in ob.data.polygons:
                    poly.use_smooth = True
            elif keys & {'bauble-b', 'bauble-s', 'bauble-g'}:
                ob.modifiers.new('sub', 'SUBSURF').levels = 2
                ob.modifiers['sub'].render_levels = 2
                for poly in ob.data.polygons:
                    poly.use_smooth = True
            continue
        if ob.name.endswith('-low') or ob.name in ('floor', 'floor-recess') or ob.name.startswith('wall') \
                or ob.name == 'ceiling':
            continue
        if vgroup_for_materials(ob, {'chair-red'}, group='pillow'):
            pv = ob.modifiers.new('pillow', 'BEVEL')
            pv.limit_method = 'VGROUP'
            pv.vertex_group = 'pillow'
            pv.width = 0.022
            pv.segments = 4
            pv.angle_limit = math.radians(30)
            for poly in ob.data.polygons:
                poly.use_smooth = True
        if vgroup_for_materials(ob, SOFT_MATS - {'chair-red'}):
            bv = ob.modifiers.new('soft', 'BEVEL')
            bv.limit_method = 'VGROUP'
            bv.vertex_group = 'soft'
            bv.width = 0.006
            bv.segments = 3
            bv.angle_limit = math.radians(30)
            for poly in ob.data.polygons:
                poly.use_smooth = True
    # smooth shading is set per polygon above; recompute normals by angle so flat faces stay flat
    bpy.ops.object.select_all(action='DESELECT')
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob.modifiers and not ob.name.startswith('tree'):
            ob.select_set(True)
            bpy.context.view_layer.objects.active = ob
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    except RuntimeError as e:
        print('WARN shade_smooth_by_angle', e)


def hide(*names, hide_in_render=True):
    for n in names:
        o = bpy.data.objects.get(n)
        if o:
            o.hide_render = hide_in_render
            o.hide_viewport = hide_in_render


# --------------------------------------------------------------------------
# world, lights, camera
# --------------------------------------------------------------------------
def three_to_blender(p):
    return Vector((p[0], -p[2], p[1]))


def build_world(hero):
    w = bpy.data.worlds.new('sky') if not bpy.context.scene.world else bpy.context.scene.world
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputWorld')
    bg = nt.nodes.new('ShaderNodeBackground')
    sky = nt.nodes.new('ShaderNodeTexSky')
    for t in ('MULTIPLE_SCATTERING', 'SINGLE_SCATTERING', 'NISHITA'):
        try:
            sky.sky_type = t
            break
        except TypeError:
            continue
    sky.sun_disc = False
    sky.sun_elevation = math.radians(28)
    sky.sun_rotation = math.radians(200)
    try:
        sky.air_density = 1.2
        sky.dust_density = 2.5
    except AttributeError:
        pass
    bg.inputs['Strength'].default_value = 1.0 if not hero else 0.55
    if hero:
        # soft studio backdrop for camera rays, sky for the light
        nt.links.new(sky.outputs['Color'], bg.inputs['Color'])
        bg2 = nt.nodes.new('ShaderNodeBackground')
        grad = nt.nodes.new('ShaderNodeTexGradient')
        tc = nt.nodes.new('ShaderNodeTexCoord')
        mp = nt.nodes.new('ShaderNodeMapping')
        mp.inputs['Rotation'].default_value = (math.radians(90), 0, 0)
        nt.links.new(tc.outputs['Window'], mp.inputs['Vector'])
        nt.links.new(mp.outputs['Vector'], grad.inputs['Vector'])
        ramp = nt.nodes.new('ShaderNodeValToRGB')
        ramp.color_ramp.elements[0].color = (0.80, 0.80, 0.80, 1)
        ramp.color_ramp.elements[1].color = (0.93, 0.92, 0.90, 1)
        nt.links.new(grad.outputs['Fac'], ramp.inputs['Fac'])
        nt.links.new(ramp.outputs['Color'], bg2.inputs['Color'])
        lp = nt.nodes.new('ShaderNodeLightPath')
        mix = nt.nodes.new('ShaderNodeMixShader')
        nt.links.new(lp.outputs['Is Camera Ray'], mix.inputs['Fac'])
        nt.links.new(bg.outputs['Background'], mix.inputs[1])
        nt.links.new(bg2.outputs['Background'], mix.inputs[2])
        nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    else:
        nt.links.new(sky.outputs['Color'], bg.inputs['Color'])
        nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    # sky seen through the window is bright, like a hazy December day


def add_area(name, loc, size, rot_euler, energy, color=(1, 1, 1), portal=False, shape='RECTANGLE'):
    ld = bpy.data.lights.new(name, 'AREA')
    ld.shape = shape
    ld.size = size[0]
    if shape == 'RECTANGLE':
        ld.size_y = size[1]
    ld.energy = energy
    ld.color = color
    if portal:
        for holder in (getattr(ld, 'cycles', None), ld):
            if holder is not None and hasattr(holder, 'is_portal'):
                holder.is_portal = True
                break
    ob = bpy.data.objects.new(name, ld)
    bpy.context.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = rot_euler
    return ob


def add_outside():
    """Across-the-street facade and a ground plane so the window does not show a bare sky/horizon."""
    names = []
    # ground plane 3 m below the floor (first floor), warm paving
    bpy.ops.mesh.primitive_plane_add(size=120, location=(3.0, 40.0, -3.0))
    g = bpy.context.object
    g.name = 'outside-ground'
    gm = bpy.data.materials.new('outside-ground')
    mg = Mat(gm)
    mg.set(base_color=lin('#6f6a64'), roughness=0.85)
    g.data.materials.append(gm)
    names.append(g.name)
    # facade across the street (north), 15 m away
    bpy.ops.mesh.primitive_cube_add(size=1, location=(3.0, 15.0, 11.0))
    f = bpy.context.object
    f.scale = (40.0, 1.0, 28.0)
    f.name = 'outside-facade'
    fm = bpy.data.materials.new('outside-facade')
    m = Mat(fm)
    m.set(roughness=0.8)
    tc = m.node('ShaderNodeTexCoord')
    sep = m.node('ShaderNodeSeparateXYZ')
    m.link(tc.outputs['Object'], sep.inputs['Vector'])

    def band(src, period, lo, hi):
        mod = m.node('ShaderNodeMath')
        mod.operation = 'PINGPONG'
        mod.inputs[1].default_value = period
        m.link(src, mod.inputs[0])
        a = m.node('ShaderNodeMath')
        a.operation = 'GREATER_THAN'
        a.inputs[1].default_value = lo
        m.link(mod.outputs[0], a.inputs[0])
        b = m.node('ShaderNodeMath')
        b.operation = 'LESS_THAN'
        b.inputs[1].default_value = hi
        m.link(mod.outputs[0], b.inputs[0])
        r = m.node('ShaderNodeMath')
        r.operation = 'MULTIPLY'
        m.link(a.outputs[0], r.inputs[0])
        m.link(b.outputs[0], r.inputs[1])
        return r.outputs[0]

    # object space of a scaled cube is -0.5..0.5: unscale so periods are metres
    sx = m.node('ShaderNodeMath')
    sx.operation = 'MULTIPLY'
    sx.inputs[1].default_value = 40.0
    m.link(sep.outputs['X'], sx.inputs[0])
    sz = m.node('ShaderNodeMath')
    sz.operation = 'MULTIPLY'
    sz.inputs[1].default_value = 28.0
    m.link(sep.outputs['Z'], sz.inputs[0])
    wx = band(sx.outputs[0], 1.9, 0.35, 1.5)
    wz = band(sz.outputs[0], 3.2, 0.9, 2.5)
    both = m.node('ShaderNodeMath')
    both.operation = 'MULTIPLY'
    m.link(wx, both.inputs[0])
    m.link(wz, both.inputs[1])
    plaster = m.node('ShaderNodeBsdfPrincipled')
    plaster.inputs['Base Color'].default_value = lin('#c4a074') + (1,)
    plaster.inputs['Roughness'].default_value = 0.9
    glass = m.node('ShaderNodeBsdfPrincipled')
    glass.inputs['Base Color'].default_value = lin('#1d252c') + (1,)
    glass.inputs['Roughness'].default_value = 0.05
    mix = m.node('ShaderNodeMixShader')
    m.link(both.outputs[0], mix.inputs['Fac'])
    m.link(plaster.outputs['BSDF'], mix.inputs[1])
    m.link(glass.outputs['BSDF'], mix.inputs[2])
    m.link(mix.outputs['Shader'], m.out.inputs['Surface'])
    f.data.materials.append(fm)
    names.append(f.name)
    return names


def add_window_portal():
    """Window: centred on x = 3.0, width 1.18, sill 0.8, top 2.4 (north wall, z = 0)."""
    # area light facing into the room (-Z of the light points down +y = south in blender: rotate X by +90 -> -Z -> -y)
    loc = three_to_blender((3.0, 1.6, 0.0))
    # an area light emits along its local -Z; Rx(-90) turns that to -Y_blender = into the room (south)
    return add_area('window-portal', (loc.x, loc.y, loc.z), (1.18, 1.6), (math.radians(-90), 0, 0), 1.0, portal=True)


def set_cam_pose(cam, pose, res):
    D = math.pi / 180
    cy, sy = math.cos(pose['yaw'] * D), math.sin(pose['yaw'] * D)
    cp, sp = math.cos(pose['pitch'] * D), math.sin(pose['pitch'] * D)
    cr, sr = math.cos(pose['roll'] * D), math.sin(pose['roll'] * D)
    Ry = Matrix(((cy, 0, sy), (0, 1, 0), (-sy, 0, cy)))
    Rx = Matrix(((1, 0, 0), (0, cp, -sp), (0, sp, cp)))
    Rz = Matrix(((cr, -sr, 0), (sr, cr, 0), (0, 0, 1)))
    R = Ry @ Rx @ Rz
    C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
    Rb = C @ R
    pos = three_to_blender((pose['x'], pose['y'], pose['z']))
    m = Matrix.Translation(pos) @ Rb.to_4x4()
    cam.matrix_world = m
    cd = cam.data
    cd.type = 'PERSP'
    cd.sensor_fit = 'HORIZONTAL'
    cd.lens_unit = 'FOV'
    cd.angle = pose['hfov'] * D
    cd.clip_start = 0.03
    cd.clip_end = 60
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res
    cd.shift_x = 0.0
    cd.shift_y = 0.0


def set_cam_hero(cam, view, res):
    a = math.radians(45 + 90 * view)
    e = math.radians(HERO_ELEV)
    d = Vector((-math.cos(a) * math.cos(e), -math.sin(e), -math.sin(a) * math.cos(e)))  # three frame, look dir
    centre = Vector(ROOM_CENTRE)
    eye = centre - d * 25.0
    # build orientation in three frame: forward d, up approx (0,1,0)
    fwd = d.normalized()
    right = fwd.cross(Vector((0, 1, 0))).normalized()
    up = right.cross(fwd).normalized()
    Rt = Matrix(((right.x, up.x, -fwd.x), (right.y, up.y, -fwd.y), (right.z, up.z, -fwd.z)))
    C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
    Rb = C @ Rt
    m = Matrix.Translation(three_to_blender(eye)) @ Rb.to_4x4()
    cam.matrix_world = m
    cd = cam.data
    cd.type = 'ORTHO'
    cd.sensor_fit = 'HORIZONTAL'
    cd.ortho_scale = 9.3
    cd.clip_start = 0.1
    cd.clip_end = 80
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = res


# --------------------------------------------------------------------------
# optional clay mannequins
# --------------------------------------------------------------------------
def add_people():
    """Skipped placeholder: see people.py in this folder (imported lazily)."""
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'people.py')
    if os.path.exists(path):
        ns = {'bpy': bpy, 'Vector': Vector, 'Matrix': Matrix, 'math': math, 'lin': lin, 'Mat': Mat}
        exec(compile(open(path).read(), path, 'exec'), ns)
        ns['add_people']()


# --------------------------------------------------------------------------
def main():
    opt = parse_args()
    out_dir = opt['out']
    os.makedirs(out_dir, exist_ok=True)
    views = [v.strip() for v in opt['views'].split(',') if v.strip()]

    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=ROOM_GLB)
    build_materials()
    refine_geometry()
    if opt['people']:
        add_people()

    # render settings
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = int(opt['samples'])
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except TypeError:
        pass
    sc.cycles.max_bounces = 8
    sc.cycles.diffuse_bounces = 4
    sc.cycles.glossy_bounces = 4
    sc.cycles.transmission_bounces = 6
    sc.cycles.transparent_max_bounces = 8
    sc.cycles.sample_clamp_indirect = 8.0
    sc.cycles.use_adaptive_sampling = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_depth = '8'
    sc.render.film_transparent = False
    sc.view_settings.exposure = 0.8
    for vt in ('AgX', 'Filmic', 'Standard'):
        try:
            sc.view_settings.view_transform = vt
            break
        except TypeError:
            continue
    try:
        sc.view_settings.look = 'AgX - Punchy' if sc.view_settings.view_transform == 'AgX' else 'None'
    except TypeError:
        pass

    cam_data = bpy.data.cameras.new('cam')
    cam = bpy.data.objects.new('cam', cam_data)
    bpy.context.collection.objects.link(cam)
    sc.camera = cam

    sw, sh = [int(v) for v in opt['res'].lower().split('x')]
    hw, hh = [int(v) for v in opt['hero_res'].lower().split('x')]
    k = float(opt['scale'])

    if opt['blend']:
        bpy.ops.wm.save_as_mainfile(filepath=opt['blend'], copy=True)

    for v in views:
        hero = v.startswith('hero')
        # visibility: interior = full walls + ceiling; hero = dollhouse cut-away
        lows = [o.name for o in bpy.data.objects if o.name.endswith('-low')]
        if hero:
            view = int(v.split('-')[1]) if '-' in v else 0
            back = [('n', 'w'), ('n', 'e'), ('s', 'e'), ('s', 'w')][view]
            hide('ceiling')
            for side in 'nesw':
                hide(f'wall-{side}', hide_in_render=side not in back)
                hide(f'wall-{side}-low', hide_in_render=side in back)
            if 's' not in back:  # the south wall carries the recess and the soffit; cut it down
                hide('wall-s')
                hide('wall-s-recess', 'floor-recess', hide_in_render=True)
        else:
            for n in lows:
                hide(n)
            hide('ceiling', hide_in_render=False)
            for side in 'nesw':
                hide(f'wall-{side}', hide_in_render=False)
        for nm in ('outside-ground', 'outside-facade'):
            o = bpy.data.objects.get(nm)
            if o:
                bpy.data.objects.remove(o, do_unlink=True)
        # lights: rebuild per view
        for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
            bpy.data.objects.remove(o, do_unlink=True)
        build_world(hero)
        sc.view_settings.exposure = 0.1 if hero else 0.8
        if hero:
            sun = bpy.data.lights.new('sun', 'SUN')
            sun.energy = 3.0
            sun.angle = math.radians(3)
            sun.color = (1.0, 0.95, 0.86)
            so = bpy.data.objects.new('sun', sun)
            bpy.context.collection.objects.link(so)
            # blender frame: x east, y north, z up. Sun in the south-east, high: light travels north-west and down.
            toward = Vector((-0.45, 0.55, -0.8)).normalized()
            so.rotation_euler = toward.to_track_quat('-Z', 'Y').to_euler()
            # the ceiling is cut away, so a big soft box above the room stands in for sky and LED panels
            add_area('top-fill', (3.0, -1.9, 4.6), (8.0, 6.0), (0, 0, 0), 900.0, color=(1.0, 0.97, 0.92))
            set_cam_hero(cam, view, (int(hw * k), int(hh * k)))
        else:
            add_window_portal()
            add_outside()
            set_cam_pose(cam, POSES[v], (int(sw * k), int(sh * k)))
        sc.render.filepath = os.path.join(out_dir, f'render-{v}.png')
        print('RENDER', v, sc.render.filepath, flush=True)
        bpy.ops.render.render(write_still=True)


main()
