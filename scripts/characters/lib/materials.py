"""Flat-colour and atlas materials, extracted from export.py (task T2).

Group names map to the palette; the prefix (`hair-`, `detail-`, `habbo-`) is
what the app's pixel pass reads. Runs inside Blender.
"""

import bpy

from .palette import G, GLASSES_DETAIL_GROUPS, HAIR_GROUPS
from .tex import TEX_IMAGES

MATS = {}


def srgb_to_linear(value):
    value = value / 255.0
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def hex_to_linear(text):
    text = text.lstrip('#')
    return tuple(srgb_to_linear(int(text[i:i + 2], 16)) for i in (0, 2, 4))


def textured_material(group):
    """One textured base-colour material: the person atlas, nearest filtered."""
    if group in MATS:
        return MATS[group]
    key = group[len('detail-'):]
    image = TEX_IMAGES.get(key)
    if image is None:
        raise RuntimeError('texture for %r was not built' % key)
    mat = bpy.data.materials.new(group)
    mat.use_nodes = True
    mat.diffuse_color = (1.0, 1.0, 1.0, 1.0)
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = nodes.get('Principled BSDF')
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = image
    tex.interpolation = 'Closest'
    tex.extension = 'EXTEND'
    tex.location = (-400, 200)
    if bsdf is not None:
        bsdf.inputs['Base Color'].default_value = (1.0, 1.0, 1.0, 1.0)
        bsdf.inputs['Roughness'].default_value = 1.0
        bsdf.inputs['Metallic'].default_value = 0.0
        links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    mat.roughness = 1.0
    mat.metallic = 0.0
    mat.use_backface_culling = True
    MATS[group] = mat
    return mat


def material(group):
    if group.startswith('detail-'):
        return textured_material(group)
    if group in MATS:
        return MATS[group]
    rgb = hex_to_linear(G[group][1])
    if group in HAIR_GROUPS:
        prefix = 'hair-'
    elif group in GLASSES_DETAIL_GROUPS:
        # flat colour, but flagged like the painted face detail so the pixel
        # pass keeps a sub-pixel rim alive at room scale
        prefix = 'detail-'
    else:
        prefix = 'habbo-'
    mat = bpy.data.materials.new(prefix + group)
    mat.use_nodes = True
    mat.diffuse_color = (*rgb, 1.0)
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf is not None:
        bsdf.inputs['Base Color'].default_value = (*rgb, 1.0)
        bsdf.inputs['Roughness'].default_value = 1.0
        bsdf.inputs['Metallic'].default_value = 0.0
    mat.roughness = 1.0
    mat.metallic = 0.0
    mat.use_backface_culling = True
    MATS[group] = mat
    return mat
