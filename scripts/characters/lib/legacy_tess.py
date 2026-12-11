"""The triangulation and shading of the legacy people, for the parts that wrap their builders (runs inside Blender).

The hand-built glbs were exported with Blender's glTF exporter: every quad is split along a fixed
diagonal (first and third corner) and both triangles keep the flat normal of the whole quad. The part
writer instead triangulates with 'BEAUTY' and takes one normal per triangle, which differs for the
non-planar quads of curls and bevels: a few triangles are split the other way and shade a little
differently, which the pixel pass shows as speckles in the hair. A wrapped legacy part calls
`fixed_diagonal(ctx)` at the end of its `build`: every mesh it made is then written the way the
exporter did, so the part's triangles and normals equal the legacy ones. Parts of new designs do not
need it.
"""

import types

import bmesh


def _legacy_triangles(self, uv_groups=()):
    """`Part.gltf_triangles` with the legacy fixed diagonal and the flat normal of the polygon."""
    bm = self.bm.copy()
    bm.normal_update()
    keep = bm.faces.layers.float_vector.new('polygon-normal')
    for face in bm.faces:
        face[keep] = face.normal
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method='FIXED', ngon_method='BEAUTY')
    uv_layer = bm.loops.layers.uv.active
    out = {group: [] for group in self.groups}
    for face in bm.faces:
        group = self.groups[face.material_index]
        n = face[keep]
        if n.length < 1e-9:
            continue
        corners = []
        for loop in face.loops:
            co = loop.vert.co
            u = v = None
            if uv_layer is not None and group in uv_groups:
                uv = loop[uv_layer].uv
                u, v = uv.x, 1.0 - uv.y
            corners.append((co.x * 0.01, co.z * 0.01, -co.y * 0.01, n.x, n.z, -n.y, u, v))
        out[group].append(corners)
    bm.free()
    return [(group, out[group]) for group in self.groups]


def fixed_diagonal(ctx):
    """Write every mesh of the part context the way the legacy exporter did."""
    for part in ctx._parts.values():
        part.gltf_triangles = types.MethodType(_legacy_triangles, part)
